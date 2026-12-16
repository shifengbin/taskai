# Tasks

## 1. Markdown 渲染隔离

- [x] 1.1 把 `AgentChatView.tsx` 中 `Markdown` 的 `remarkPlugins`、`components` 提升为模块级常量，并用 `React.memo` 包装 `Markdown`；验证：`npm test -- AgentChatView` 通过，链接、代码块复制、表格等现有行为不变。
- [x] 1.2 新增渲染计数测试：父组件重渲染但 `text` 未变化时 `Markdown` 不重新渲染；验证：新增用例通过，且覆盖普通文本和代码块两种消息。

## 2. 消息条目渲染隔离

- [x] 2.1 用 `React.memo` 包装 `ChatItemView`，并为 `ToolExecutionCard` 增加自定义比较（比较 `thinking` 引用和 `tools` 元素引用）；验证：新增用例中只给一条消息追加增量时，其余消息条目渲染计数不增加。
- [x] 2.2 在 `agent-chat.test.ts` 增加不可变更新断言：`applyAgentEvent` 应用增量后，未变化的 item 保持原对象引用；验证：新增断言通过。
- [x] 2.3 用最新回调 ref 模式稳定传给聊天条目的 `onRespondApproval`、`onAnswerQuestion`、`onRetryLastMessage` 等回调；验证：父组件因无关状态重渲染时，条目渲染计数不增加，审批和重试交互测试通过。

## 3. 输入区独立渲染

- [x] 3.1 把输入框、附件、命令面板、排队消息及其状态从 `AgentChatView` 拆到独立 composer 组件，聊天视图只负责组合；验证：现有 Enter 发送、Shift+Enter 换行、输入法组合、附件、斜杠命令、排队消息测试全部通过。
- [x] 3.2 新增渲染计数测试：在输入框输入文字时消息时间线不重新渲染；验证：新增用例通过，时间线渲染计数保持不变。

## 4. 会话状态与滚动更新

- [x] 4.1 调整 `App.tsx` 的 `setAgentSessions`：没有任何 session 对象变化时返回原数组；验证：新增用例中 `message.delta` 不改变 `agentSessions` 引用，`session.state` 事件仍更新会话状态。
- [x] 4.2 用 `React.memo` 包装 `AgentChatView`（配合 2.3 的稳定回调），必要时包装 `TaskTree`；验证：新增用例中后台会话增量不触发当前时间线渲染，任务列表状态点仍按状态事件更新。
- [x] 4.3 把 `scrollToBottom` 合并到 `requestAnimationFrame` 执行；验证：现有滚动跟随、“回到底部”和上翻不强制滚动测试通过。

## 5. 集成验证

- [x] 5.1 运行 `npm test` 和 `npm run build`（含 `tsc`），验证全部测试通过且构建成功。
- [x] 5.2 按设计中的实测口径复测：60 条消息下单 token 只解析一条，记录改前约 245ms、改后约 7ms 的数字；验证：复测结果与设计预期一致。
- [x] 5.3 手工验证长对话和多会话场景：加载 300 条历史并同时运行两个流式会话，确认输入框可连续输入、当前时间线稳定、任务列表状态正常、背景视频卡顿明显改善；验证：按上述场景逐项记录结果。
- [x] 5.4 运行 `openspec validate optimize-agent-chat-rendering --strict`，验证 change 校验通过。

## Workflow follow-up

- 评审通过后归档该 change。
