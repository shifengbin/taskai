# Design

## Context

- Claude 文件检查点（`checkpointing` 文档）：
  - 通过 `Write`、`Edit`、`NotebookEdit` 修改文件时创建备份，每个开始回合的用户消息 UUID 是一个检查点。
  - 直接运行 `claude -p` 时必须设置 `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true`；SDK 的 `rewindFiles(userMessageId)` 通过控制请求执行，可返回 `canRewind`、`error`、`filesChanged`、`insertions`、`deletions`、`skippedLinks`。
  - 不还原 `sed -i` 等 Bash 改动、子代理编辑（`context: fork` 技能在前台运行时除外）；会话里已经有 `--replay-user-messages` 之外的 UUID 生成方式（TaskAI 自己生成并发送用户消息 UUID）。
- Claude MCP：`initialize` 响应和 `system/init` 带 `mcp_servers` 状态；控制请求支持 `mcp_status`（实测响应字段）。MCP prompts 通过 `commands_changed` 进入命令列表。
- Codex 0.179 schema：
  - `mcpServerStatus/list` 返回 `McpServerStatus`（`name`、`runtimeStatus`、`authStatus`、`tools`、`toolsError`、`httpUrl` 等）；`mcpServer/startupStatus/updated` 通知 `{name, status: starting|ready|failed|cancelled, error, failureReason?, durationMs?}`；`config/mcpServer/reload` 无参数。
  - `mcpServer/elicitation/request` 有 `form`（`requestedSchema`）、`openai/form`、`openaiForm` 和 `url`（`elicitationId`、`url`、`message`）模式；响应 `{action: accept|decline|cancel, content?}`。
  - `review/start` `{threadId, target}`，`ReviewTarget` 支持 `uncommittedChanges`、`baseBranch{branch}`、`commit{sha,title?}`、`custom{instructions}`；返回 `{reviewThreadId, turn}`。
  - `thread/name/set` `{threadId, name}`；`thread/archive`/`thread/delete` `{threadId}`；`thread/goal/set` `{threadId, objective?, status?, tokenBudget?}`、`thread/goal/get`、`thread/goal/clear`；通知 `thread/goal/updated`（`ThreadGoal`）、`thread/goal/cleared`、`skills/changed`。
  - item 类型还有 `enteredReviewMode`、`exitedReviewMode`（`{id, review}`）。
- 当前实现：`claudeArguments` 未设置检查点环境变量；消息编辑/删除只做对话截断（`message_edit.go`），确认框文案提示“不会还原文件”；没有 MCP 状态和 elicitation 交互（`change 1` 先把 elicitation 自动拒绝）；Codex 未处理上述请求和通知；Claude 压缩固定发送 `/compact`（`manager.Compact`）。

## Goals / Non-Goals

**Goals:**

- 在编辑/删除消息时可选地还原 Claude 文件改动，并与现有对话截断流程安全衔接。
- MCP 服务状态在页面可见，Codex MCP 授权可交互响应。
- Codex 支持代码审查、重命名、归档、删除、目标管理；Claude 支持带说明的压缩。
- 远程接口与 Android 端保持同等能力和错误处理。

**Non-Goals:**

- 不为 Codex 实现文件回退：`thread/revert` 只回退历史且按回合边界，不还原文件；现有消息级对话截断继续保留。
- 不替换或改造 Codex 现有消息截断实现。
- 不实现 Codex 目标的自动续跑或预算限制，只展示和设置/清除。
- 不实现 Claude agents 选择、output style 切换、fast mode、插件市场等低频配置。
- 不实现 MCP 服务器增删改配置，只展示状态、刷新和响应授权请求。

## Decisions

### 1. Claude 文件检查点与回退

- 在 Claude 子进程环境注入 `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true`（已有值时保留）。
- 用户消息 UUID 解析：实时消息优先查 `messageLocator(messageID)` 的 `nativeRef`；没有定位记录时，如果 `messageID` 是 UUID 格式（历史消息的 ID 即 Claude 用户消息 UUID）则直接使用；否则报“无法定位消息检查点”。
- 新增会话方法 `RewindFiles(userMessageID)`：发送 `control_request` `rewind_files`（字段 `user_message_id`，实现时用真实 CLI 复核）并跟踪请求；超时 60 秒；解析 `canRewind`、`error`、`filesChanged`、`insertions`、`deletions`、`skippedLinks`。`canRewind=false` 或 `error` 非空时按错误返回。错误文案覆盖 `File rewinding is not enabled`、`No file checkpoint found for this message` 等常见情况，未识别错误保留原文。
- 仅支持实时 Claude 会话：Codex、只读会话或无实时会话直接返回可读错误；前端在这些情况下隐藏或禁用选项并说明原因。
- 新增 `RewindAgentChatFiles(taskID, sessionID, messageID)`（桌面 Wails 绑定 + 远程归属校验 + Android）：前端在编辑/删除确认勾选后先调用该接口，成功后再执行现有 `TruncateAgentChat`（编辑场景随后发送编辑后的消息）；还原失败立即中止，不截断。
- 结果展示：还原成功后在聊天中给出提示（文件数、增删行数、跳过链接数），并说明只还原主对话 Write/Edit/NotebookEdit。

### 2. MCP 状态与授权

- 统一 `mcp.updated` 事件：服务列表 `{name, status, authStatus?, toolCount?, error?, url?}`；前端头部在有服务时显示 MCP 入口。
- Claude：`system/init` 与 `initialize` 响应中的 `mcp_servers` 映射状态；`mcp_status` 控制请求用于刷新（响应字段以真实 CLI 实测为准，解析失败忽略）。
- Codex：会话就绪时异步请求 `mcpServerStatus/list`（`detail: "toolsAndAuthOnly"` 或默认完整，失败忽略），收到 `mcpServer/startupStatus/updated` 时局部更新列表；刷新时重新请求并调用 `config/mcpServer/reload` 后再次读取。
- 授权请求：`handleCodexServerRequest` 对 `mcpServer/elicitation/request` 生成 `elicitation.requested` 事件（含 requestId、serverName、message、mode、schema 或 url），存入 `pendingApprovals` 类似结构；新增 `RespondAgentChatElicitation(taskID, sessionID, requestID, action, content)`，后端校验动作合法（`accept`/`decline`/`cancel`）并按 `McpServerElicitationRequestResponse` 回复；未知请求或非法动作返回错误。
  - `form` 模式解析 `requestedSchema.properties`（字符串、数字、整数、布尔、枚举、必填列表），前端渲染输入并做必填/类型校验后提交 `content`；`url` 模式前端展示链接（复用现有打开外链方式）并提交动作；`openai/form`、`openaiForm` 能解析 schema 时按表单处理，否则显示说明并提供拒绝/取消。
  - 关闭会话或结束任务时未处理的授权请求按 `cancel` 回复。
- 兼容 `change 1`：请求负载异常或模式未知时仍返回 `decline`，不挂起。

### 3. Codex 审查、会话管理与目标

- `/review`：前端命令打开审查对话框（目标类型：未提交变更 / 基准分支 / 提交 / 自定义说明；分支和提交需要输入，自定义需要填写说明），确认后调用 `StartAgentChatReview(taskID, sessionID, target)`；后端发送 `review/start`（`delivery` 省略为 inline），失败返回可读错误。`enteredReviewMode`/`exitedReviewMode` item 转为时间线标记（复用 notice/分隔提示）；审查结果作为普通助手消息进入时间线。
- `/rename <名称>`：调用 `thread/name/set`，成功后由现有 `thread/name/updated` 更新标题；空名称提示用法。
- `/archive`、`/delete`：确认对话框后调用 `thread/archive`/`thread/delete`，成功后关闭会话并从任务会话列表和本地历史元数据移除；`/delete` 必须二次确认。远程接口校验归属。
- `/goal`：`/goal` 查看当前目标，`/goal <文本>` 调用 `thread/goal/set`（objective），`/goal clear` 调用 `thread/goal/clear`；`thread/goal/updated`/`cleared` 转为 `goal.updated` 事件（`ThreadGoal`：objective、status、tokensUsed、tokenBudget、timeUsedSeconds）；前端在头部或面板显示。
- `skills/changed`：重新请求 `skills/list` 并更新命令面板技能列表。
- 会话管理操作通过新增桌面 Wails 绑定和远程接口实现；参数非法、线程不存在等错误返回可读信息，不影响当前会话继续使用。

### 4. Claude 压缩说明

- `manager.Compact` 改为接受可选说明：Claude 发送 `/compact` 或 `/compact <说明>`；Codex 在说明非空时忽略说明并通过事件/接口告知“Codex 不支持压缩说明”（前端提示），仍执行 `thread/compact/start`。
- 命令面板为两个代理都显示 `/compact` 条目；Claude 条目支持继续输入说明文本。

### 5. 前端与 Android

- 桌面前端：
  - 消息确认对话框（编辑/删除）增加“同时还原文件改动”选项，按代理和会话状态显示/禁用；删除确认文案同步更新。
  - 头部增加 MCP 入口与弹出面板；时间线增加 MCP 授权卡片（表单/URL）；审查对话框、时间线审查标记、会话目标显示；新增命令面板条目。
- Android：
  - 编辑/删除确认复用还原选项；任务、MCP 状态与授权卡、审查对话框、重命名/归档/删除/目标/压缩入口通过远程接口实现；缺少对应界面能力时至少保证授权卡片可操作（不能出现阻塞会话但无法处理的情况）。

## Risks / Trade-offs

- [旧会话或未开启检查点的会话无法还原] → `canRewind=false`/错误返回可读提示并中止截断，用户可不勾选继续；新建/新启动的 Claude 会话默认开启。
- [`rewind_files` 控制请求字段与真实 CLI 版本不一致] → 实现任务中先用真实 CLI 探测请求与响应字段并补充测试；解析失败不截断。
- [还原成功后截断失败会留下已还原文件] → 还原与截断是两个操作；提示用户截断失败但文件已还原，允许重试截断。
- [MCP 授权卡阻塞会话] → 多个请求按顺序显示、切换会话保持可操作、关闭会话自动取消；前端展示提交状态避免重复点击。
- [归档/删除影响本地历史文件与列表状态] → 仅在服务端成功返回后清理本地记录；失败保持原状态并提示。
- [审查模式 item 与普通轮次混杂] → 仅对 `enteredReviewMode`/`exitedReviewMode` 显示标记，审查正文仍按消息展示。
