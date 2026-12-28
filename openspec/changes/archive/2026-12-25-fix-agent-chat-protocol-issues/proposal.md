# Proposal

## Why

当前聊天页只覆盖了两种代理协议的主路径：Codex 的未知服务端请求会收到空对象响应，MCP 授权请求、动态工具调用等场景可能一直等待或报协议错误；Codex 的 `webSearch`、`imageView`、`contextCompaction` 实时事件被直接丢弃；Claude 的 `conversation_reset`（`/clear`）、压缩状态与 `compact_boundary`、`commands_changed` 和工具结果图片没有处理，导致会话引用可能指向旧记录、实时显示与历史恢复不一致。

## What Changes

- Codex 未知服务端请求不再返回空结果：未知方法返回 JSON-RPC 错误；`item/tool/call` 返回失败结果；`mcpServer/elicitation/request` 返回合法的拒绝响应。
- Codex 归一化 `webSearch`、`imageView`、`contextCompaction` 和 `mcpToolCall.error`；`reasoning` 的正文、摘要和分段摘要分开累计。
- Claude 处理 `conversation_reset`（更新会话引用、清除缓存标题和消息定位）、`commands_changed`（替换命令和 skill 列表）、合并命令描述而不是互相覆盖、处理 `system/status` 与 `compact_boundary` 压缩状态。
- Claude 未知 `control_request` 返回错误 `control_response`，不再静默等待。
- 两种代理工具结果中的图片转换为受限缩略图显示在工具卡片中；超出大小或数量限制时显示占位说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 增加未知协议请求响应、Codex 扩展项与错误字段、Claude 会话重置/命令变更/压缩状态等协议归一化要求。
- `agent-chat-window`: 增加扩展项与压缩边界显示、工具结果图片预览要求。

## Impact

- 后端：`internal/agent/claude.go`、`internal/agent/codex.go`、`internal/agent/types.go`、`internal/agent/manager.go` 及对应测试。
- 前端：`frontend/src/agent-chat.ts`、`frontend/src/components/AgentChatView.tsx` 及测试。
- 不修改数据库、持久化格式或 Wails 绑定；新事件沿用现有 `task-agent:event` 推送通道。
- 远程与 Android 端通过现有事件通道收到新事件；在 Android 界面适配前不影响现有展示。
