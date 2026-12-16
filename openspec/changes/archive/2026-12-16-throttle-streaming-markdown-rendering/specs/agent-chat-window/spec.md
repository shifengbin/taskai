# Spec Delta

## ADDED Requirements

### Requirement: 流式回复的 Markdown 渲染节流

助手消息流式输出期间，系统 MUST 限制 Markdown 的重新解析频率：文本小于 8KB 时最多每 100ms 一次，8–20KB 时最多每 250ms 一次，超过 20KB 时最多每 500ms 一次。原始文本 MUST 持续累积，节流 MUST NOT 丢失已接收内容。收到完成事件后 MUST 立即解析并显示完整 Markdown，不受节流限制。非流式消息 MUST 保持即时渲染。

#### Scenario: 短回复流式输出按 100ms 刷新

- **WHEN** 一条 2.5KB 的助手回复正在流式输出，token 持续到达
- **THEN** Markdown 最多每 100ms 重新解析一次，最终内容完整

#### Scenario: 长回复使用更长间隔

- **WHEN** 一条 19.5KB 的助手回复正在流式输出
- **THEN** Markdown 最多每 250ms 重新解析一次，不会按每个 token 解析

#### Scenario: 完成时立即渲染完整内容

- **WHEN** 流式消息收到完成事件
- **THEN** 系统立即解析并显示完整 Markdown，不受当前节流间隔限制

#### Scenario: 节流期间不丢文本

- **WHEN** token 到达速度快于节流间隔
- **THEN** 展示文本可以暂时落后，但最终展示内容与累计文本一致

#### Scenario: 非流式消息不受影响

- **WHEN** 显示历史消息或已经完成的消息
- **THEN** Markdown 立即渲染，不经过节流
