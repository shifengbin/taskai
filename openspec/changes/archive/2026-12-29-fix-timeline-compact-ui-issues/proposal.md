# Proposal

## Why

统一时间线改造后，精简样式在真实使用中暴露出几处展示和状态问题：MCP 错误内容撑出弹层；步骤列表只在首次展开时拉取，步数增长后仍显示旧的少量步骤；已完成轮次的汇总行仍带头像且步数与文件更改分成两行；文件增删行数丢失颜色；Codex 回合外的错误、压缩等卡片事件会创建一个一直处于“思考中”的空轮次。需要在不改变统一时间线结构的前提下修复这些问题，并让桌面端与安卓端保持一致。

## What Changes

- 精简样式完成后，把总步骤汇总行和文件更改汇总行合并到同一行：左侧显示 `共 N 步 · 耗时`，右侧显示 `文件更改：N 个文件 · +x -y`；点击哪个只展开哪个，两者互斥展开；`+x` 恢复绿色、`-x` 恢复红色。
- 精简样式只有正在执行的活动行显示 36px 代理头像；已完成的轮次汇总行不显示头像，并调整展开区域的左侧缩进；聊天标题栏和任务列表中的头像保持不变。
- 步骤列表保持最新：展开总步骤或轮次执行中步数变化时重新拉取当前步骤列表；收起后再次展开不沿用旧缓存；同时修正超过一页时“加载更多步骤”导致的新旧顺序颠倒。
- MCP 状态弹层限制最大高度并允许内部滚动；错误文本包含无空格长串时也能在弹层宽度内换行，不再超出弹框。
- 后端修复回合外事件产生的运行中空轮次：Codex 失败回合的错误挂回刚结束的轮次；压缩、通知等卡片事件在没有活动轮次时不创建一直运行中的新轮次；前端不把只有卡片条目的轮次显示为“思考中…”。
- 桌面端与安卓端同步上述精简样式行为，并更新对应规格和测试。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-chat-window`: 精简样式汇总行合并与互斥展开、文件增删行数颜色、活动行头像范围、步骤列表刷新、MCP 弹层错误换行与滚动。
- `agent-chat-sessions`: 回合外错误、通知和压缩等卡片事件不创建运行中的空轮次，错误归属已结束回合。
- `android-client`: 安卓端精简样式同步汇总行合并、仅活动行显示头像、文件增删颜色、步骤列表刷新与 MCP 弹层错误换行。

## Impact

- 后端 Go：`internal/agent/codex.go`、`internal/agent/timeline.go` 及对应测试。
- 桌面前端：`frontend/src/components/AgentChatView.tsx`、`frontend/src/compact-chat.css`、`frontend/src/App.tsx`、`frontend/src/agent-timeline.ts` 及测试。
- 安卓端：`TaskAIViewModel.kt`、`AgentTimelineState.kt`、`AgentChatScreen.kt`、`CompactChat.kt` 及 JVM 测试。
- 不涉及数据库、设置格式和接口字段变更。
