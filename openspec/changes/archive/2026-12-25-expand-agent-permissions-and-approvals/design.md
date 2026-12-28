# Design

## Context

- Claude `claude --help` 支持的 `--permission-mode` 取值：`acceptEdits`、`auto`、`bypassPermissions`、`manual`、`dontAsk`、`plan`。SDK `PermissionMode` 使用 `default` 表示手动审批；`can_use_tool` 提供 `permission_suggestions`（`PermissionUpdate[]`）、`tool_use_id`、`agent_id`、`blocked_path`、`decision_reason`、`suppressAlwaysAllowRule` 等字段，响应支持 `updatedPermissions`（`destination` 可为 `session`、`localSettings` 等）。`permission_denied` 为 system 消息。
- Claude 计划模式：在仅规划模式下，计划通过 `ExitPlanMode` 呈现；文档中的选项包括“批准并自动接受编辑/自动模式”“批准并逐项审批”“继续规划”，批准后退出计划模式并切换到对应权限模式。新版 CLI 的输入/输出可能包含 `plan`/`planFilePath`，实现时需用真实 CLI 验证事件形态。
- Codex 0.179 schema：
  - `CommandExecutionRequestApprovalParams` 含 `command`、`cwd`、`reason`、`commandActions`、`kind`（`command`/`writeStdin`/`humanCommand`）、`approvalId`、`proposedExecpolicyAmendment`、`proposedNetworkPolicyAmendments`（`{action: allow|deny, host}`）、`networkApprovalContext` 等。
  - `CommandExecutionApprovalDecision` 支持 `accept`、`acceptForSession`、`{acceptWithExecpolicyAmendment: {execpolicy_amendment: [...]}}`、`{applyNetworkPolicyAmendment: {network_policy_amendment: {action, host}}}`、`decline`、`cancel`；`humanCommand` 只接受 `accept`/`decline`/`cancel`，且客户端必须在 `initialize` 声明 `requiredHumanApproval: true`。
  - `PermissionsRequestApprovalParams` 带 `permissions`（文件系统和网络权限）和 `reason`；`FileChangeRequestApprovalParams` 带 `reason`、`grantRoot`。
- 当前实现（`internal/agent/claude.go`、`codex.go`、`manager.go`、`settings.go`）：
  - `settings.AgentChatPermissionMode` 只有 `bypass`、`approval`；`NormalizeAgentChatPermissionMode` 把未知值归一为 `bypass`。
  - Claude 审批的“本次会话始终允许”通过 `session.allowedTools[toolName] = true` 按工具名整体放行，忽略 `permission_suggestions`。
  - Claude `set_permission_mode` 请求不等待确认；Codex 只有两套固定策略组合。
  - 前端 `AgentChatView` 的权限下拉固定两个选项，`ApprovalCard` 固定四个按钮。

## Goals / Non-Goals

**Goals:**

- 按代理提供更多会话级权限模式，并保证切换失败可回滚。
- 让“本次会话始终允许”使用 CLI 建议规则和会话范围权限更新，修复按工具名整体放行的安全问题。
- 支持 Claude 计划审批的完整展示与决策。
- 展示并映射 Codex 审批详情、execpolicy/网络放行和受管人工命令。
- PC、远程接口和 Android 端保持一致。

**Non-Goals:**

- 不改全局默认设置的两个取值与设置页交互。
- 不实现 Codex `plan` 协作模式的设置（当前 0.179 客户端请求里没有找到直接设置入口，实现时若确认支持再补；本次 Codex 提供只读分析）。
- 不实现审批规则管理页面（查看/编辑 allow/deny 规则）。
- 不实现 Claude `auto` 模式的独立分类器配置；CLI 不支持时按切换失败处理。

## Decisions

### 1. 按代理声明会话权限模式

- `settings.AgentChatPermissionMode` 增加常量：`acceptEdits`、`plan`、`dontAsk`、`auto`、`readOnly`；全局默认设置仍只接受 `bypass`/`approval`（`NormalizeAgentChatPermissionMode` 保持不变）。
- 新增按代理的模式表（放在 `internal/agent`）：
  - Claude：`bypass` → `bypassPermissions`，`approval` → `manual`（控制请求 `default`），`acceptEdits` → `acceptEdits`，`plan` → `plan`，`dontAsk` → `dontAsk`，`auto` → `auto`。
  - Codex：`bypass` → `never` + `danger-full-access`，`approval` → `on-request` + `workspace-write`，`readOnly` → `on-request` + `read-only`。`codexSandboxMode` 与 `codexSandboxPolicy` 增加 `read-only`/`{"type":"readOnly"}` 映射。
- 会话模式校验函数同时用于本机与远程：不在该代理模式表内的值返回错误；本机 UI 只展示该代理支持的模式。会话模式仅保存在内存，不需要迁移持久化数据。
- 前端 `AgentChatView` 头部下拉按 `session.agent` 生成选项（标签、简短说明），只读会话禁用。远程协议 `setAgentChatMode` 复用同一校验，非法值返回 400。

### 2. Claude 模式切换确认与回滚

- `sendClaudePermissionMode` 改为带请求 ID 的 `control_request`，在会话上维护待确认模式映射（请求 ID → 原模式/新模式）和 10 秒超时。
- 控制响应成功：更新 `session.Mode` 并发出 `session.state`；错误或超时：恢复原模式并发错误事件。
- 用户连续切换时以后一次为准，旧的待确认请求结果只清理不覆盖新选择。
- Codex 继续在 `turn/start` 和 `thread/resume` 携带当前模式，从下一回合生效，界面保留提示。

### 3. Claude 审批建议规则

- `handleClaudeControlRequest` 解析 `permission_suggestions`、`tool_use_id`、`agent_id`、`blocked_path`、`decision_reason`、`suppress_always_allow_rule` 并存入 `pendingApproval`；`ApprovalEventData` 增加相应字段和 `allowSession` 可用标记（有建议且未被禁用）。
- 移除 Claude 的 `session.allowedTools[toolName]` 自动放行；`DecisionAllowSession` 在 Claude 侧把 `permission_suggestions` 逐项复制并把 `destination` 改为 `session`，通过 `updatedPermissions` 返回；没有建议时返回错误。
- 目标 `localSettings` 等持久化目的地一律改为 `session`，不写 `.claude/settings.local.json`。
- 审批卡片按 `allowSession` 显示或隐藏“本次会话始终允许”；`options` 继续作为可用操作列表。
- 备选：保留按工具名放行并在前端提示风险。无法表达“只放行这一类命令”，不采用。

### 4. Claude 计划审批

- 审批事件新增 `kind="plan"`：当 `can_use_tool` 的 `tool_name` 为 `ExitPlanMode` 时生成。计划正文优先取输入中的 `plan` 字段；否则若 `planFilePath` 是会话工作目录内的绝对路径且文件不超过 256 KiB，读取文件内容；都不满足时展示输入摘要。
- 新增计划审批决策：`plan-approve-auto`（allow + 切换为 `acceptEdits`）、`plan-approve-manual`（allow + 切换为 `approval`）、`plan-continue`（deny，消息“请继续完善计划”，保持 `plan` 模式）。
- 批准流程：先发送 `allow` 控制响应并携带原 `updatedInput`，成功后再发送 `set_permission_mode` 并等待确认；模式切换失败时提示错误但不撤销已批准的工具调用。
- 计划文件路径只允许在 `session.Directory` 内解析（使用现有工作目录边界检查思路），防止读取任意本地文件；不满足时当作无正文。
- 实现前用真实 Claude 2.1.358 验证 `ExitPlanMode` 是否经 `can_use_tool` 到达以及输入字段名称，必要时调整解析；保持前端决策值不变。

### 5. Codex 审批详情与扩展决策

- `handleCodexServerRequest` 解析并下发完整详情：命令审批的 `command`、`cwd`、`reason`、`commandActions`、`kind`、`proposedExecpolicyAmendment`、`proposedNetworkPolicyAmendments`、`networkApprovalContext`；文件审批的 `reason`、`grantRoot`；权限申请的 `reason`、`permissions`。
- 审批 `options` 根据可用决策计算：
  - `kind=humanCommand`：`allow-once`、`deny`、`deny-interrupt`。
  - 常规命令：`allow-once`、`allow-session`、`deny`、`deny-interrupt`；存在 `proposedExecpolicyAmendment` 时追加 `allow-execpolicy`；存在 `proposedNetworkPolicyAmendments` 且首项为 allow 时追加 `allow-network`。
  - 文件修改/权限申请保持现有四个决策。
- 响应映射：`allow-once` → `accept`；`allow-session` → `acceptForSession`；`allow-execpolicy` → `{acceptWithExecpolicyAmendment:{execpolicy_amendment: [...]}}`；`allow-network` → `{applyNetworkPolicyAmendment:{network_policy_amendment: 首项建议}}`；`deny` → `decline`；`deny-interrupt` → `cancel`。
- `codexInitializeParams` 增加 `requiredHumanApproval: true`，以接收 `humanCommand` 审批；收到后按三选项处理。
- 权限申请响应继续回显 `permissions` 并根据“始终允许”设置 `scope=session`。

### 6. 审批详情与拒绝提示

- `ApprovalEventData` 增加可选字段：`cwd`、`commandActions`、`approvalKind`、`grantRoot`、`permissions`、`blockedPath`、`decisionReason`、`agentID`、`toolUseID`、`execPolicyAmendment`、`networkPolicyAmendments`、`allowSession`。
- 前端 `ApprovalCard` 按 `kind` 渲染不同详情区：计划正文用 Markdown；命令显示命令行与目录、动作摘要；权限申请显示文件/网络权限摘要；字段缺失隐藏对应区块。
- Claude `system/permission_denied` 转为 `notice` 事件（复用 `add-agent-usage-and-limits` 的提示卡片），显示工具名、原因与决定来源；不改变会话状态。
- Android 端按相同字段展示模式选择与审批操作，`RemoteApi` 提交对应决策；远程接口复用桌面校验。

## Risks / Trade-offs

- [Claude `ExitPlanMode` 的实际事件形态可能随版本变化] → 实现任务中先用真实 CLI 探测并补充测试；解析失败时退回原始审批卡片，不阻断审批。
- [Claude `auto` 模式在自定义模型网关上可能不可用] → 切换等待确认，失败时回滚原模式并提示；不影响其它模式。
- [`ExitPlanMode` 批准后模式切换失败] → 计划已退出但保持原模式，用户可手动再选模式并看到错误提示。
- [Codex `proposedNetworkPolicyAmendments` 可能有多条] → 本次只提供“允许首条 allow 主机”的快捷操作，其它建议仍可在后续审批中处理；不解析拒绝类建议为按钮。
- [会话模式值增多影响旧设置] → 全局默认设置仍只有两个值，`NormalizeAgentChatPermissionMode` 行为不变；会话模式仅存在内存。
- [升级后 Android 旧版本提交未知模式] → 远程接口返回 400，旧客户端保持原模式，不崩溃。
