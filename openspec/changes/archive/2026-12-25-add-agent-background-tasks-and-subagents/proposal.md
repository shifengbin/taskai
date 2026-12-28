# Proposal

## Why

Claude 的后台任务与子代理状态（`task_started`、`task_progress`、`task_updated`、`task_notification`、`background_tasks_changed`、`tool_progress`）没有处理，子代理的工具调用混在主时间线里，也没有启用子代理文字转发；Codex 的 `collabAgentToolCall`、`subAgentActivity` 完全不可见。用户无法知道哪些后台工作在运行、进度如何，也无法停止任务。

## What Changes

- Claude 会话启动时开启 `--forward-subagent-text`，按 `parent_tool_use_id` 将子代理消息归属到父工具调用，不再混入主对话。
- 处理 Claude 后台任务系统消息与 `tool_progress`，归一化为统一任务列表；结构化任务通知卡片与文本通知去重；支持停止运行中的任务。
- 处理 Codex 的 `collabAgentToolCall`、`subAgentActivity` 和 `item/commandExecution/terminalInteraction`，展示多代理工具调用和运行中命令的输入。
- 聊天窗口增加可折叠的后台任务面板（状态、进度、耗时、摘要、停止按钮），并在父工具卡片内展示子代理过程；详细与精简样式均支持。
- 新增停止任务的 Wails 绑定、远程接口和 Android 端任务面板入口，保持移动端功能覆盖。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 增加后台任务、子代理与 Codex 多代理事件归一化要求，以及停止后台任务要求。
- `agent-chat-window`: 增加后台任务面板和子代理过程展示要求。
- `android-client`: 增加安卓端后台任务面板与停止任务要求。

## Impact

- 后端：`internal/agent/claude.go`、`internal/agent/codex.go`、`internal/agent/types.go`、`internal/agent/manager.go`、`internal/desktopapi/{app.go,remote_ownership.go}` 及测试。
- 前端：`frontend/src/agent-chat.ts`、`frontend/src/components/AgentChatView.tsx`、相关类型和测试。
- Android：`model/Models.kt`、`state/Reducers.kt`、`ui/AgentChatScreen.kt`、`ui/CompactChat.kt` 及测试。
- 新增 Wails 绑定与远程接口，需要重新生成绑定并更新远程客户端协议处理；不修改数据库和设置持久化。
