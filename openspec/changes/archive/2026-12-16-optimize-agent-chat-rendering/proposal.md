# Proposal

## Why

多个代理会话同时流式输出、或单个会话历史较长时，每个流式 token 都会触发整个聊天界面重渲染，并把全部历史消息的 Markdown 重新解析一遍。实测 60 条消息（约 16 万字符）每个 token 的解析开销约 245ms，输入框明显卡顿，背景视频也因主线程被占满而掉帧。

## What Changes

- 聊天时间线引入渲染隔离：新增 token 只更新正在流式输出的那一条消息，已完成的其它消息保持原有引用，不重新渲染、不重新解析 Markdown。
- 输入区从消息时间线中拆分为独立组件：输入文字只重渲染输入区，不触发消息列表渲染。
- 后台会话的流式事件不再触发当前可见会话的时间线重渲染；没有状态变化的会话更新不刷新任务列表。
- Markdown、工具卡片、思考分组、滚动跟随、附件、命令面板等现有展示和交互行为保持不变。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-window`: 新增“流式更新与输入响应的渲染隔离”要求，约束长对话和多会话并行时的更新范围与响应行为。

## Impact

- 仅前端代码：`frontend/src/App.tsx`、`frontend/src/components/AgentChatView.tsx`、`frontend/src/agent-chat.ts`、`frontend/src/agent-thinking-tools.ts` 及对应测试。
- 不修改后端事件结构、Wails 接口、持久化格式和第三方依赖。
- 预期效果：可见会话每个 token 只需重渲染 1 条消息（实测约 7ms），输入响应与历史消息数量解耦。
