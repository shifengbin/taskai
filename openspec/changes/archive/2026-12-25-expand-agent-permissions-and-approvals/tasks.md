# Tasks

## 1. 权限模式模型与映射

- [x] 1.1 在 `internal/settings/settings.go` 增加会话模式常量并按代理提供模式表与校验函数，保持全局默认设置只接受 `bypass`/`approval`；验证 Go 测试覆盖全局归一化不变、各代理合法与非法模式
- [x] 1.2 在 `internal/agent/claude.go` 和 `codex.go` 映射新模式（Claude：acceptEdits/plan/dontAsk/auto；Codex：read-only 沙箱和 on-request 审批）；验证 Go 测试断言启动参数、`set_permission_mode` 模式和 `turn/start`/`thread/resume` 沙箱参数
- [x] 1.3 在 `internal/agent/manager.go` 的 `SetMode` 和远程入口接入按代理校验，非法模式返回错误且不改变当前模式；验证 Go 测试覆盖本机与远程非法值

## 2. Claude 模式切换确认、审批建议与详情

- [x] 2.1 让 `sendClaudePermissionMode` 跟踪请求 ID、成功确认、10 秒超时和失败回滚；验证 Go 测试覆盖成功、错误响应、超时、连续切换和会话关闭忽略迟到响应
- [x] 2.2 解析 `can_use_tool` 的 `permission_suggestions`、`tool_use_id`、`agent_id`、`blocked_path`、`decision_reason`、`suppress_always_allow_rule` 并下发详情和 `allowSession` 标记；验证 Go 测试覆盖有建议、无建议、禁止始终允许和字段缺失
- [x] 2.3 移除 Claude 按工具名 `allowedTools` 放行，`DecisionAllowSession` 使用建议规则并把 destination 改为 `session` 返回 `updatedPermissions`；验证 Go 测试断言响应包含 updatedPermissions、不包含 localSettings 目的地、无建议时返回错误
- [x] 2.4 将 Claude `system/permission_denied` 转为提示事件（复用 `notice` 事件结构）；验证 Go 测试覆盖字段映射、缺失字段和坏行计数不变

## 3. Claude 计划审批

- [x] 3.1 识别 `ExitPlanMode` 审批并提取计划正文（`plan` 字段或工作目录内受限读取 `planFilePath`），生成 `kind=plan` 审批事件；验证 Go 测试覆盖正文、文件读取、越界路径拒绝、超大文件和读取失败
- [x] 3.2 实现计划审批三个决策的响应与模式切换（批准自动接受编辑、批准逐项审批、继续规划）；验证 Go 测试覆盖三种决策的响应体、模式更新、模式切换失败提示和保持 plan 模式
- [x] 3.3 用真实 Claude CLI 验证 `ExitPlanMode` 是否经 `can_use_tool` 到达及输入字段，必要时调整解析并补充测试

## 4. Codex 审批详情与扩展决策

- [x] 4.1 解析命令、文件、权限和受管人工命令审批的完整详情并下发；`codexInitializeParams` 增加 `requiredHumanApproval: true`；验证 Go 测试覆盖各类参数映射、缺失字段和初始化能力
- [x] 4.2 按协议计算可用决策并实现响应映射（accept、acceptForSession、acceptWithExecpolicyAmendment、applyNetworkPolicyAmendment、decline、cancel；humanCommand 三选项）；验证 Go 测试覆盖每类响应体和非法决策

## 5. 前端权限模式与审批卡片

- [x] 5.1 在 `agent-chat.ts` 按代理生成模式选项和标签，更新会话状态处理模式切换失败事件；验证前端测试覆盖两种代理的选项、模式切换状态和非法值
- [x] 5.2 在 `AgentChatView.tsx` 头部按代理渲染模式选择器（含说明），只读会话禁用，切换失败恢复原模式并提示；验证 `AgentChatView.test.tsx` 覆盖切换、失败恢复和只读禁用
- [x] 5.3 更新 `ApprovalCard`：按请求显示或隐藏始终允许、展示 Claude/Codex 详情、增加 execpolicy/网络/humanCommand 操作、渲染计划审批 Markdown 和三个计划操作；验证前端测试覆盖每类审批卡片与决策提交
- [x] 5.4 在时间线显示 `permission_denied` 提示卡片，不触发重试按钮；验证前端测试覆盖提示展示和字段缺失

## 6. 远程与安卓

- [x] 6.1 在 `internal/desktopapi/remote_ownership.go` 按代理校验模式并更新远程审批/模式接口，非法值返回 400；验证 Go 测试覆盖合法切换、非法模式、归属校验和决策映射
- [x] 6.2 在 Android `Models.kt`、`Reducers.kt`、`RemoteApi.kt`、`AgentChatScreen.kt`、`CompactChat.kt` 支持代理模式选项、计划审批卡片和 Codex 扩展审批；验证 `./gradlew :app:testDebugUnitTest` 覆盖模式切换、失败恢复、计划审批和扩展决策
- [x] 6.3 更新受影响的规格与文档，确认 `openspec validate` 通过

## 7. 集成验证

- [x] 7.1 运行 `go test -race ./...`，确认后端测试全部通过
- [x] 7.2 运行 `cd frontend && npm test && npm run build`，确认前端测试与构建通过
- [x] 7.3 运行 `scripts/build-linux.sh` 和 Android 构建脚本，确认两端构建成功
- [x] 7.4 用真实 Claude 会话验证模式切换、计划审批、始终允许建议规则与权限拒绝提示；用真实 Codex 会话验证命令审批详情、execpolicy/网络放行和受管人工命令

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更并同步规格。
- 确认 `openspec/specs/agent-chat-sessions/spec.md`、`agent-chat-window/spec.md`、`remote-client-protocol/spec.md` 和 `android-client/spec.md` 已包含新增要求。
