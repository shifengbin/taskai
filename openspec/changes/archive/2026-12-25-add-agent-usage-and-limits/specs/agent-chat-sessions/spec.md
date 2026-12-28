# Spec Delta

## ADDED Requirements

### Requirement: 用量、上下文与限额事件归一化

系统 MUST 将两种代理的用量信息归一化为统一事件：Claude 的每轮 `usage`、累计费用与模型用量、`context_usage`、限流事件和模型回退；Codex 的线程 token 用量与上下文窗口、账号限额更新、模型路由、模型验证/安全缓冲和警告通知。统计口径 MUST 区分本轮与会话累计；缺少字段 MUST 忽略，负载异常 MUST 跳过且不累计坏行；`conversation_reset` MUST 重置累计费用基线。

#### Scenario: Claude 回合结束更新用量

- **WHEN** Claude 完成一个回合并返回 `result`
- **THEN** 系统推送本轮 token 用量、累计费用、模型用量和耗时，前端更新当前会话用量

#### Scenario: Claude 上下文占用

- **WHEN** Claude 返回带 `context_usage` 的 `/context` 结果
- **THEN** 系统推送上下文已用、上限、百分比及分类明细

#### Scenario: Claude 限流与模型回退

- **WHEN** Claude 返回 `rate_limit_event` 或模型回退消息
- **THEN** 系统推送对应的限额状态和模型回退提示

#### Scenario: Codex 线程用量与限额

- **WHEN** Codex 发送 `thread/tokenUsage/updated` 或 `account/rateLimits/updated`
- **THEN** 系统推送上下文占用、累计 token 和限额窗口信息

#### Scenario: Codex 路由与警告

- **WHEN** Codex 发送 `model/rerouted`、模型验证/安全缓冲更新或 `warning` 类通知
- **THEN** 系统推送带说明和级别的提示事件

#### Scenario: 负载异常跳过

- **WHEN** 用量或警告通知缺少必要字段或格式异常
- **THEN** 系统跳过该条，保持会话继续且不累计坏行

#### Scenario: 清空对话重置费用基线

- **WHEN** 用户 `/clear` 后 Claude 发出 `conversation_reset`
- **THEN** 累计费用基线重置，后续结果按新的统计周期显示

### Requirement: Claude 上下文用量按需获取

系统 MUST 在命令面板为 Claude 提供 `/context` 入口，并 MUST 将用户发送 `/context` 后返回的 `context_usage` 解析为上下文用量。用量面板的刷新操作 MUST 通过发送 `/context` 获取最新数据；会话执行中、正在启动或已退出时 MUST 禁用刷新并提示，不得发送请求。`/context` 返回缺少 `context_usage` 时 MUST 保留已有数据并正常显示文本结果。

#### Scenario: 命令面板发送 /context

- **WHEN** 用户在 Claude 会话的命令面板选择 `/context` 并发送
- **THEN** 消息发送给 Claude，返回结果中的上下文数据更新用量面板

#### Scenario: 用量面板刷新

- **WHEN** 用户在用量面板点击刷新且会话空闲
- **THEN** 系统发送 `/context` 并更新上下文用量

#### Scenario: 会话执行中不可刷新

- **WHEN** 会话处于执行中、启动中或已退出状态，用户点击刷新
- **THEN** 不发送命令，并提示当前无法刷新

#### Scenario: 缺少结构化字段

- **WHEN** `/context` 结果只有文本没有 `context_usage`
- **THEN** 文本仍作为助手消息显示，已有用量数据保持不变
