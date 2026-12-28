# Spec Delta

## ADDED Requirements

### Requirement: 后台任务与子代理事件归一化

系统 MUST 将 Claude 的 `task_started`、`task_progress`、`task_updated`、`task_notification`、`background_tasks_changed`、`tool_progress` 和带 `parent_tool_use_id` 的子代理消息归一化：后台任务与子代理 MUST 汇总为会话任务列表，包含标识、描述、类型、状态、进度、耗时、摘要或错误；子代理消息 MUST 带上父工具标识供前端嵌套展示。Claude 会话启动时 MUST 开启 `--forward-subagent-text`。Codex MUST 将 `collabAgentToolCall`、`subAgentActivity` 映射为工具或任务状态，并将 `terminalInteraction` 的输入追加到对应命令输出。异常负载 MUST 跳过且不累计坏行。

#### Scenario: Claude 后台任务生命周期

- **WHEN** Claude 先后发送 `task_started`、`task_progress`、`task_updated` 和 `task_notification`
- **THEN** 任务列表中的同一任务更新状态、进度、耗时和摘要，不产生重复任务

#### Scenario: 后台任务列表变更

- **WHEN** Claude 发送 `background_tasks_changed` 或 `tool_progress`
- **THEN** 系统更新任务列表和当前工具耗时/心跳信息

#### Scenario: 子代理消息归属

- **WHEN** Claude 返回 `parent_tool_use_id` 非空的助手文本、思考或工具调用
- **THEN** 系统附带父工具标识推送事件，主对话时间线不出现未归属的子代理内容

#### Scenario: Codex 多代理工具调用

- **WHEN** Codex 发送 `collabAgentToolCall` 或 `subAgentActivity`
- **THEN** 系统推送对应的子代理工具或任务状态事件

#### Scenario: Codex 交互输入

- **WHEN** Codex 发送 `item/commandExecution/terminalInteraction`
- **THEN** 对应命令工具卡片追加显示输入内容

#### Scenario: 异常负载跳过

- **WHEN** 任务或子代理通知缺少必要字段或格式异常
- **THEN** 系统跳过该条，保持会话继续且不累计坏行

### Requirement: 停止后台任务

系统 MUST 允许用户停止运行中的 Claude 后台任务或子代理，通过 CLI 控制请求结束对应任务。停止请求 MUST 有失败与超时处理；任务不存在、已结束或 CLI 不支持时 MUST 返回可读错误且不影响会话继续运行；任务状态 MUST 在停止成功或收到结束通知后更新。

#### Scenario: 停止运行中的任务

- **WHEN** 用户对运行中的任务点击停止
- **THEN** 系统发送停止请求，任务状态变为停止中或已停止

#### Scenario: 停止失败或任务已结束

- **WHEN** 停止请求返回错误、超时或任务已不在运行
- **THEN** 前端显示可读错误或更新为最新状态，会话继续可用

#### Scenario: Codex 任务不可停止

- **WHEN** 用户查看 Codex 会话的子代理任务
- **THEN** 不提供停止操作，任务按收到的状态展示
