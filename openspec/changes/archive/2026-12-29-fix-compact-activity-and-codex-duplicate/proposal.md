# Proposal

## Why

统一时间线改造后，精简样式的活动行在运行中轮次也显示“共 N 步”，没有保留原来的思考预览/执行工具状态和流光效果；展开步骤详情时桌面端详情被 flex 布局挤到标题右侧，安卓端也有多余缩进。另外 Codex 会话启动通知会先创建临时轮次，发送消息时后端改名导致客户端重复显示同一条用户消息。

## What Changes

- 精简样式轮次摘要区分运行状态：只有已结束轮次显示 `共 N 步 · 耗时`；运行中轮次显示活动行（思考文本预览、`正在执行：<工具摘要>`、`正在分析刚才的工具结果…`、`思考中…`）并应用流光文字动画。
- 收起状态只展示截断后的摘要或预览，不返回/渲染完整思考与工具内容；完整步骤详情仍在展开步骤时按需加载。
- 修正展开步骤详情的布局：内容显示在步骤标题正下方并占满可用宽度，移除右侧挤压和多余缩进（桌面端与安卓端一致）。
- 修复 Codex 启动通知/临时轮次导致的用户消息重复：稳定实时轮次标识，并按用户消息标识合并乐观轮次与历史/实时轮次，清理空的临时轮次。
- 补充桌面端、安卓端与 Go 测试，并在模拟器验证精简/详细样式和 Codex 发送流程。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-chat-window`: 更新精简样式活动行规则（运行中活动文案、完成后共 N 步、流光、预览截断）和展开详情位于标题下方、按需加载的布局要求。
- `android-client`: 增加安卓端精简样式活动行与展开详情布局要求，与桌面端行为保持一致。
- `agent-chat-sessions`: 增加实时轮次标识稳定与用户消息去重要求，避免 Codex 启动通知等临时轮次导致重复显示或残留轮次。

## Impact

- 后端 Go：`internal/agent/timeline.go`、`internal/agent/timeline_service.go`、`internal/agent/codex.go`、`internal/agent/manager.go` 及对应测试。
- 桌面前端：`frontend/src/components/AgentChatView.tsx`、`frontend/src/agent-timeline.ts`、`frontend/src/compact-chat.css` 及测试。
- 安卓端：`android/app/src/main/java/com/taskai/remote/ui/CompactChat.kt`、`android/app/src/main/java/com/taskai/remote/state/AgentTimelineState.kt`、`TaskAIViewModel.kt` 及 JVM 测试。
- 无数据库、设置格式和接口字段变更。
