# Design

## Context

当前协议适配位于 `internal/agent/codex.go` 和 `internal/agent/claude.go`：

- Codex `handleCodexServerRequest` 的 `default` 分支对未知请求响应 `{}`；`item/tool/call` 返回的 `{}` 不满足 `DynamicToolCallResponse`，`mcpServer/elicitation/request` 返回的 `{}` 缺少必需的 `action`。
- Codex `handleCodexItem` 只处理 `agentMessage`、`reasoning`、`commandExecution`、`fileChange`、`mcpToolCall`、`plan`；`webSearch`、`imageView`、`contextCompaction` 等 0.179 已实际产生的 item 会静默丢弃。`codexItem` 不解析 `mcpToolCall.error`。`reasoning` 的 `textDelta` 和 `summaryTextDelta` 写入同一 itemId，并忽略 `summaryPartAdded`。
- Claude `handleClaudeLine` 只分派 `system/init|api_error|api_retry`、`stream_event`、`assistant`、`user`、`result`、`control_request`、`control_response`、`command_lifecycle`；`conversation_reset`、`commands_changed`、`system/status`、`compact_boundary` 等未处理。`handleClaudeControlRequest` 对非 `can_use_tool` 的 subtype 直接 return，不回复。
- Claude `claudeContentText` 只拼接文本块；Claude 工具结果图片和 Codex MCP 结果中的图片当前无法显示。

协议依据：Claude Agent SDK TypeScript 参考（`SDKConversationResetMessage`、`SDKCommandsChangedMessage`、`SDKCompactBoundaryMessage`、`SDKStatusMessage`、`SDKPermissionDeniedMessage` 等）、Codex 0.179.0 app-server schema（`ThreadItem`、`CommandExecutionRequestApprovalParams`、`McpServerElicitationRequestParams`、`DynamicToolCallResponse` 等）。

## Goals / Non-Goals

**Goals:**

- 所有协议请求都有合法响应，不再出现“代理一直等”或无效响应。
- Codex 的搜索、看图、上下文压缩、MCP 错误在实时时间线可见，并与历史恢复一致。
- Claude `/clear` 后会话引用、标题、截断和恢复指向新记录。
- Claude 命令列表更新时不丢描述；压缩过程有可见状态和边界提示。
- 工具结果中的图片可预览，且对事件大小有明确上限。

**Non-Goals:**

- 不在本次实现 MCP 授权交互表单（本次先返回合法拒绝，完整交互放到 `add-agent-rewind-and-mcp-tools`）。
- 不实现子代理、后台任务、用量统计、计划面板、权限模式扩展（分别属于后续变更）。
- 不改历史恢复中的工具图片（历史解析保持文本输出）。

## Decisions

### 1. Codex 服务端请求按协议返回，而不是空对象

- 未知方法：新增 `rpcRespondError(id, code, message)`，返回 JSON-RPC `error`（`-32601`，`Method not supported: <method>`）。
- `item/tool/call`：返回 `{"success": false, "errorMessage": "TaskAI 未声明可调用的动态工具"}`。
- `mcpServer/elicitation/request`：返回 `{"action": "decline"}`（合法且最少字段；表单/URL 交互后续变更再做）。
- `attestation/generate`、`account/chatgptAuthTokens/refresh` 等未声明能力的请求也走未知方法错误；不向代理返回空结果。
- 备选：对未知请求返回 `{}` 或直接不回复。前者违反协议约束，后者会让代理永久等待，均不采用。

### 2. Codex 扩展 item 归一化

- `webSearch`：`item/started` 发 `tool.started`（name=`web-search`，title 取 `query` 或动作 URL），`item/completed` 发 `tool.completed`，输出为动作/结果摘要（超长截断）。前端 ToolCard 增加“搜索”标签。
- `imageView`：完成时发 `tool.completed`（name=`image-view`，`filePath=path`），并尝试读取本地图片生成受限缩略图（与决策 5 共用 `ToolImage`）；读取失败只显示路径。
- `contextCompaction`：完成时发统一 `compaction.state` 事件（`state=completed`），前端渲染为时间线分隔提示，不当作工具卡片。
- `mcpToolCall`：解析 `error.message`；完成时 `status=failed` 则发 `tool.completed` 且 `status=error`、`error=message`，输出仍保留 `result` 中的文本。结果中 `content` 为数组时按 MCP 标准提取 text/image 项（见决策 5）。
- `reasoning`：拆成两个流 ID：`<itemId>:summary` 和 `<itemId>:content`。`summaryPartAdded` 向 summary 流追加 `\n\n`；`item/completed` 按实际存在的 Summary/Content 分别发 `reasoning.completed`。前端现有思考分组会合并连续 reasoning 条目，预期显示为一个思考区域内的分段文本。
- 所有新增分支的字段解析失败一律跳过，不调用 `noteBadLine`；仅外层 JSON-RPC 行解析失败累计坏行，保持现有规则。

### 3. Claude 会话重置、命令与压缩

- `handleClaudeLine` 增加顶层 `conversation_reset`：解析 `new_conversation_id`；更新 `sessionRef`；清空缓存标题（`title=""`、`titleResolved=false`、`titleGenerating=false`、`titleRequests`）；清空 `messageLocators`、`pendingSteerUUIDs`、`pendingSteers`、`questionToolUses`；发送 `session.ready`（新 sessionRef、当前 mode/model）与 `session.title`（空）。不在这里清空前端消息列表（前端 `/clear` 时已清空）。
- `commands_changed`：解析 `commands[]`（`name`、`description`、`argumentHint`、`builtin`）替换命令列表；保留已有 skills。`handleClaudeInit` 构造命令时按 name 合并已有元数据（优先保留描述、参数提示、builtin），不再整体覆盖；skills 同样按 name 保留描述。
- `system/status`：`status="compacting"` 发 `compaction.state`（`state=started`）；`status=null` 且带 `compact_result` 时，成功只发 `state=idle` 用于清除进行中状态（`compact_boundary` 负责推进度边界），失败发 `state=failed` 并带 `error`。
- `compact_boundary`：发 `compaction.state`（`state=completed`，带 `trigger`、`preTokens`）；前端为空闲状态时追加边界提示，连续重复事件合并为一条。
- 未知 `control_request`：回复 `{"type":"control_response","response":{"subtype":"error","request_id":...,"error":"unsupported control request: <subtype>"}}`，与 `handleClaudeControlResponse` 的错误解析保持一致。

### 4. 工具结果图片与 `ToolImage`

- `ToolEventData` 增加 `Images []ToolImage`：`{mediaType, dataUrl, name, omitted?}`。
- 提取规则：支持 Claude `image` 块的 `source.type=base64` 与 `source.type=url`，Codex MCP `content` 中 `type=image` 的 `data`/`mimeType`；最多保留 3 张，单张原始字节不超过 2 MiB，总 data URL 不超过 6 MiB。超过限制的数量以 `omitted` 或附加文本行提示。
- 受限原因是事件会经 Wails 和远程通道传输；不采用写临时文件再由前端读取的方式，避免远程端无法访问本机路径，也与现有用户附件缩略图机制保持一致。
- 前端 `AgentChatItem` 增加 `images`；`ToolCard` 展示缩略图，点击复用现有图片放大弹层（把 `onOpenImage` 传入工具卡片）。历史记录中的工具图片本次不恢复。

## Risks / Trade-offs

- [base64 图片导致事件偏大] → 限制单张 2 MiB、最多 3 张、总量 6 MiB，超限显示占位。
- [思考流拆成两个 item 后前端仍按单个 item 合并] → `groupThinkingWithTools` 按顺序合并连续 reasoning/tool 条目；补充前端测试覆盖“只有摘要”“摘要+正文”“分段摘要”三种情况。
- [Claude 压缩同时发 `status` 和 `compact_boundary`，可能重复提示] → `status` 只负责进行中状态与失败信息，`compact_boundary` 负责边界条目，前端对相邻重复边界条目去重。
- [`conversation_reset` 的其它 trigger（非 `/clear`）] → 统一按“更新引用、清标题、清定位”处理，不推断 UI 是否清空。
- [新增响应改变 MCP 行为：从挂起到明确拒绝] → 符合协议；用户可在聊天中看到 MCP 未授权提示，后续变更再提供交互授权。
