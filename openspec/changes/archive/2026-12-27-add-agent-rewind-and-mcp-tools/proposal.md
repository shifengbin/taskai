# Proposal

## Why

消息编辑和删除目前只修改对话记录，Claude 文档提供的文件检查点与回退能力没有启用；MCP 服务状态在页面完全不可见，Codex 的 MCP 授权请求（form/url）现在只能被自动拒绝，用户无法同意；Codex 的代码审查、重命名、归档、删除、会话目标和技能刷新，以及 Claude 带说明的压缩命令也都没有入口。

## What Changes

- Claude 会话启用文件检查点（`CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true`），消息编辑/删除确认增加“同时还原文件改动”选项；先回退文件再截断或重发，失败时中止并提示。
- 新增统一 MCP 服务状态：Claude 从初始化响应和 `mcp_status` 刷新，Codex 从 `mcpServerStatus/list`、启动状态通知和配置重载刷新；聊天窗口头部增加 MCP 状态面板。
- Codex `mcpServer/elicitation/request` 改为交互式授权卡片：支持表单模式（按 schema 渲染与校验）、URL 模式和接受/拒绝/取消响应，并新增对应后端与远程接口。
- Codex 支持 `/review`（选择未提交变更、基准分支、提交或自定义说明）、`/rename`、`/archive`、`/delete`、`/goal`（设置/查看/清除），处理审查模式与目标通知，`skills/changed` 触发技能列表刷新。
- Claude 支持 `/compact [说明]` 并在命令面板显示。
- 远程接口和 Android 端同步文件还原、MCP 授权、审查与会话命令能力。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-message-editing`: 增加消息截断时可选还原文件的要求。
- `agent-chat-sessions`: 增加 MCP 状态与授权请求归一化、Codex 审查/会话管理/目标命令、Claude 压缩说明的要求。
- `agent-chat-window`: 增加 MCP 状态面板与授权卡片、审查目标与会话目标展示要求。
- `remote-client-protocol`: 增加远程文件还原、MCP 授权与会话命令接口要求。
- `android-client`: 增加安卓端文件还原、MCP 授权与会话命令要求。

## Impact

- 后端：`internal/agent/{claude.go,codex.go,types.go,manager.go,message_edit.go,history_claude.go}`、`internal/desktopapi/{app.go,remote_ownership.go}` 及测试。
- 前端：`frontend/src/agent-chat.ts`、`frontend/src/components/AgentChatView.tsx`、相关类型和测试。
- Android：`model/Models.kt`、`state/Reducers.kt`、`net/RemoteApi.kt`、`ui/AgentChatScreen.kt`、`ui/CompactChat.kt` 及测试。
- 新增 Wails 绑定与远程接口，需要重新生成前端绑定；不修改数据库和设置持久化。
