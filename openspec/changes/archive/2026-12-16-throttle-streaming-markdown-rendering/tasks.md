# Tasks

## 1. 流式 Markdown 节流

- [x] 1.1 在 `AgentChatView.tsx` 新增 `StreamingMarkdown` 和长度分档函数：流式期间按 100/250/500ms 刷新，完成时立即解析；助手消息改用该组件。
- [x] 1.2 新增测试：短消息 100ms 内不重复解析、长消息使用更长间隔、完成事件立即解析、非流式消息即时渲染；验证：`npm test -- AgentChatView` 通过。

## 2. 集成验证

- [x] 2.1 运行 `npm test` 和 `npm run build`，验证全部测试通过且构建成功。
- [x] 2.2 运行 `openspec validate throttle-streaming-markdown-rendering --strict`，验证 change 校验通过。

## Workflow follow-up

- 评审通过后归档该 change。
