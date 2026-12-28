# Proposal

## Why

页面目前只提供“需要审批”和“跳过权限”两种模式，无法使用 Claude 的 `acceptEdits`、`plan`、`auto`、`dontAsk`，也没有 Codex 的只读模式；Claude 的“本次会话始终允许”按工具名整体放行（例如批准一次 `Bash` 后所有命令都不再询问），与 CLI 提供的 `permission_suggestions` 语义不一致；Claude 计划审批没有专门展示，Codex 的命令目录、命令动作、execpolicy 和网络放行等审批信息与选项也被丢弃。

## What Changes

- 扩展会话级权限模式：Claude 支持跳过权限、需要审批、自动接受编辑、仅规划、不询问直接拒绝、自动；Codex 支持跳过权限、需要审批、只读分析，并在 CLI 支持时提供仅规划。全局默认设置仍保持“跳过权限/需要审批”两个值。
- Claude 模式切换等待 CLI 确认，失败时恢复原模式并提示；Codex 模式切换从下一回合生效并提示。
- Claude 审批改用 `permission_suggestions` + `updatedPermissions` 实现会话级始终允许，仅在建议规则可用且未被禁用时显示该选项，不再按工具名整体放行。
- Claude 计划审批卡片显示计划正文，支持“批准并自动接受编辑”“批准并逐项审批”“继续规划”。
- Codex 审批卡片展示命令目录、命令动作、审批类型、授权根目录和申请权限内容，并支持 execpolicy 同类命令放行、网络主机放行和受管人工命令的三选项审批。
- Claude `permission_denied` 转为提示卡片；远程接口与 Android 端同步新的模式列表和审批操作。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 修改权限模式与审批处理要求，增加 Claude 计划审批和审批详情/拒绝事件归一化要求。
- `agent-chat-window`: 修改权限模式切换与审批卡片展示要求，增加权限拒绝提示显示要求。
- `remote-client-protocol`: 增加远程权限模式校验与桌面一致的要求。
- `android-client`: 增加安卓端权限模式与扩展审批要求。

## Impact

- 后端：`internal/settings/settings.go`、`internal/agent/claude.go`、`internal/agent/codex.go`、`internal/agent/types.go`、`internal/agent/manager.go`、`internal/desktopapi/{app.go,remote_ownership.go}` 及测试。
- 前端：`frontend/src/agent-chat.ts`、`frontend/src/components/AgentChatView.tsx`、相关类型和测试。
- Android：`model/Models.kt`、`state/Reducers.kt`、`ui/AgentChatScreen.kt`、`ui/CompactChat.kt`、`net/RemoteApi.kt` 及测试。
- 全局默认设置字段和值保持向后兼容；新增会话模式为内存状态，不涉及数据库迁移。
