# Proposal

## Why

两种代理都已有计划/待办能力，但聊天页看不到：Claude 的 `TaskCreate`、`TaskUpdate`、`TaskList`、`TaskGet` 和 `TodoWrite` 只显示为普通工具折叠卡；Codex 的 `plan` item 只在完成后显示为“计划”工具卡，`turn/plan/updated` 和 `item/plan/delta` 被忽略。用户无法在执行中看到步骤进度。

## What Changes

- Claude 会话默认启用任务跟踪工具（`CLAUDE_CODE_ENABLE_TODO_TOOLS=1`），识别 `TaskCreate`、`TaskUpdate`、`TaskList`、`TaskGet` 与 `TodoWrite` 的输入和结果，维护会话级待办列表，不再渲染为普通工具卡。
- Codex 处理 `turn/plan/updated`（步骤、状态、说明）和 `plan` item（`item/plan/delta` 流式内容、完成后完整计划），不再渲染为普通“计划”工具卡。
- 新增统一计划状态和 `plan.updated` 事件；聊天窗口增加可折叠的计划/待办面板，展示步骤文本、状态和完成数量，支持详细与精简样式。
- 历史会话恢复时从 Claude 会话记录推导最终待办状态；Codex 在本地记录包含计划数据时尽力恢复；无数据或解析失败时不显示面板，不影响消息历史。
- `/clear` 或会话重置时清空计划状态。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 增加计划和待办事件归一化、Claude 会话启用任务跟踪工具的要求。
- `agent-chat-window`: 增加计划和待办面板展示要求。
- `agent-session-history`: 增加历史会话恢复计划和待办的要求。

## Impact

- 后端：`internal/agent/claude.go`、`internal/agent/codex.go`、`internal/agent/types.go`、`internal/agent/manager.go`、`internal/agent/history*.go` 及测试。
- 前端：`frontend/src/agent-chat.ts`、`frontend/src/components/AgentChatView.tsx`、`frontend/src/agent-history.ts`、相关类型和测试。
- `agent.HistoryPage` 增加可选计划字段，需要重新生成 Wails 前端绑定并检查 `frontend/wailsjs/` 变更。
- 不修改数据库和设置持久化；计划状态保存在会话内存与历史读取结果中。
