# Proposal

## Why

流式回复期间，每来一个 token 都会把整条消息的 Markdown 重新解析一遍。消息越长成本越高：实测 19.5KB 的消息单次解析约 32ms，按 40 token/s 计算需要约 128% 的单核 CPU，长回复会再次出现明显卡顿。

## What Changes

- 流式消息的 Markdown 渲染按文本长度节流：小于 8KB 每 100ms 最多刷新一次，8–20KB 每 250ms 一次，超过 20KB 每 500ms 一次。
- 原始文本仍然每个 token 累积，节流只影响 Markdown 的展示频率，不丢失内容。
- 收到消息完成事件时立即解析并渲染完整 Markdown，不受节流限制。
- 非流式消息保持现有的即时渲染行为。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-window`: 新增“流式回复 Markdown 渲染节流”的行为要求。

## Impact

- 仅前端：`frontend/src/components/AgentChatView.tsx` 和 `AgentChatView.test.tsx`。
- 不修改后端、接口、持久化格式或依赖。
- 流式文字会以 100–500ms 的粒度刷新，最终内容与现在完全一致。
