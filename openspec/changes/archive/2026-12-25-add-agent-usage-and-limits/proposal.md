# Proposal

## Why

聊天页目前不显示上下文占用、token 用量、费用、额度和模型变化。用户只能在 Claude 自动压缩或 Codex 报限额错误后才知道上下文快满了；模型被路由、被降级或账号限额告警时页面也没有提示，导致对输出和费用缺乏预期。

## What Changes

- 新增统一的用量事件与会话状态：Claude 的每轮 `usage`、累计费用和模型用量、`/context` 返回的上下文占用、`rate_limit_event`、模型回退通知；Codex 的 `thread/tokenUsage/updated`、`account/rateLimits/updated`、`model/rerouted`、模型验证/安全缓冲和 `warning`/`configWarning`/`deprecationNotice`。
- 聊天窗口头部增加上下文占用入口，打开后展示占用与上限、分类明细、最近一轮 token、累计费用和限额重置时间；Claude 提供 `/context` 命令入口和用量面板刷新。
- 模型路由、限额告警/拒绝、配置警告展示为时间线提示卡片，并合并重复提示。
- 没有数据或字段缺失时隐藏对应信息；`/clear` 后重置累计费用基线；异常负载跳过且不累计坏行。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 增加用量、上下文、限额与警告事件的归一化要求，以及 Claude `/context` 上下文获取要求。
- `agent-chat-window`: 增加上下文与用量展示、模型变化与警告提示要求。

## Impact

- 后端：`internal/agent/claude.go`、`internal/agent/codex.go`、`internal/agent/types.go`、`internal/agent/manager.go` 及测试。
- 前端：`frontend/src/agent-chat.ts`、`frontend/src/components/AgentChatView.tsx`、相关类型和测试。
- 不修改数据库、持久化格式或 Wails 绑定；用量只保存在会话内存和事件回放中。
- Android 端后续可复用同一事件展示；本次不要求 Android 界面改动。
