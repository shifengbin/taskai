# Tasks

## 1. 协议请求响应健壮性

- [x] 1.1 在 `internal/agent/codex.go` 增加 JSON-RPC 错误响应能力，未知 server request 返回 `-32601`，`item/tool/call` 返回失败结果，`mcpServer/elicitation/request` 返回 `decline`，其它未声明能力的请求同样返回错误；验证 `go test ./internal/agent -run TestCodexServerRequest` 覆盖各请求响应体且不增加坏行
- [x] 1.2 在 `internal/agent/claude.go` 对未知 `control_request` 返回错误 `control_response`；验证 `go test ./internal/agent -run TestClaudeUnknownControlRequest` 断言回复包含 `request_id` 和 `error`

## 2. Codex 扩展项与思考流

- [x] 2.1 扩展 `codexItem` 解析 `mcpToolCall.error`，失败时完成事件带 `status=error` 和错误说明；验证 Go 测试覆盖 `status=failed` 带错误与不带错误两种情况
- [x] 2.2 在 `handleCodexNotification` / `handleCodexItem` 归一化 `webSearch`、`imageView`、`contextCompaction`；验证 Go 测试断言分别产生搜索工具事件、图片工具事件和压缩事件，非法负载跳过且不计坏行
- [x] 2.3 将 `reasoning` 的正文与摘要分开累计，处理 `item/reasoning/summaryPartAdded` 分段；验证 Go 测试覆盖只有摘要、只有正文、摘要+正文、分段摘要，并确认前端 `applyAgentEvent` 测试覆盖两个 reasoning item 合并显示

## 3. Claude 会话重置、命令与压缩状态

- [x] 3.1 在 `handleClaudeLine` 处理 `conversation_reset`：更新 `sessionRef`、清空缓存标题与消息定位、发送 `session.ready`；验证 Go 测试覆盖 `/clear` 后的引用、标题、截断定位和后续恢复目标
- [x] 3.2 处理 `commands_changed` 并在 `handleClaudeInit` 中按名称合并命令描述与参数提示；验证 Go 测试覆盖 `system/init` 与 `initialize` 响应先后到达两种顺序，命令描述不丢失
- [x] 3.3 处理 Claude `system/status` 与 `compact_boundary` 并发出压缩状态/边界事件；验证 Go 测试覆盖开始、成功、失败、边界字段和异常负载

## 4. 工具结果图片

- [x] 4.1 在 `internal/agent/types.go` 增加 `ToolImage` 与工具事件图片字段，扩展 Claude `tool_result`、Codex MCP 结果和 `imageView` 的图片提取，落实 3 张/2 MiB/6 MiB 限制；验证 `go test ./internal/agent -run TestToolResultImages` 覆盖 base64、URL、超限、解析失败和占位提示
- [x] 4.2 在前端 `agent-chat.ts` 和 `AgentChatView.tsx` 支持工具图片缩略图、点击放大和超限占位；验证 `npm test -- AgentChatView` 覆盖缩略图展示、放大和占位文案

## 5. 前端渲染与状态

- [x] 5.1 在 `frontend/src/agent-chat.ts` 处理压缩状态事件，维护进行中状态并追加压缩边界条目（相邻重复合并）；验证 `frontend/src/agent-chat.test.ts` 覆盖开始/成功/失败/重复边界
- [x] 5.2 在 `AgentChatView.tsx` 渲染搜索与图片查看工具卡片、压缩边界提示，并补充对应测试；验证 `npm test -- AgentChatView` 覆盖卡片标签、路径预览和压缩分隔提示

## 6. 集成验证

- [x] 6.1 运行 `go test -race ./...`，确认后端测试全部通过
- [x] 6.2 运行 `cd frontend && npm test && npm run build`，确认前端测试与构建通过
- [x] 6.3 运行 `scripts/build-linux.sh` 完成一次编译，确认构建产物生成成功
- [x] 6.4 用真实 Claude 与 Codex 会话验证：`/clear` 后继续对话与恢复正常、工具图片可预览、压缩边界可见、`/mcp` 工具失败有原因显示

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更并同步规格。
- 确认 `openspec/specs/agent-chat-sessions/spec.md` 与 `openspec/specs/agent-chat-window/spec.md` 已包含新增要求。
