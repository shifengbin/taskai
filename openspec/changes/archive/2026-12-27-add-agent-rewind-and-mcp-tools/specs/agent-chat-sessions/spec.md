# Spec Delta

## ADDED Requirements

### Requirement: MCP 状态与授权请求归一化

系统 MUST 将两种代理的 MCP 服务状态归一化为统一列表事件：Claude 从初始化响应和 `mcp_status` 查询获取，Codex 从 `mcpServerStatus/list`、`mcpServer/startupStatus/updated` 和刷新获取；列表包含名称、连接或认证状态、工具数量和错误信息。Codex 的 `mcpServer/elicitation/request` MUST 转为等待用户处理的授权请求（表单或 URL 模式），用户选择后返回 `accept`（可带内容）、`decline` 或 `cancel`；不支持的模式或异常负载 MUST 返回合法拒绝响应。异常负载 MUST 跳过且不累计坏行。

#### Scenario: Claude MCP 状态

- **WHEN** Claude 初始化响应包含 MCP 服务或用户刷新 MCP 状态
- **THEN** 系统推送服务名称、状态和错误信息

#### Scenario: Codex MCP 状态

- **WHEN** Codex 会话就绪、收到启动状态通知或用户刷新
- **THEN** 系统推送 MCP 服务状态、认证状态、工具数量和错误信息

#### Scenario: 表单授权

- **WHEN** Codex 发送表单模式的 MCP 授权请求，用户填写并接受
- **THEN** 系统返回 `accept` 动作和用户填写的内容

#### Scenario: URL 授权

- **WHEN** Codex 发送 URL 模式的 MCP 授权请求，用户选择接受或拒绝
- **THEN** 系统返回对应的 `accept` 或 `decline` 动作

#### Scenario: 拒绝或取消授权

- **WHEN** 用户拒绝或取消 MCP 授权请求
- **THEN** 系统分别返回 `decline` 或 `cancel` 动作

#### Scenario: 异常授权请求

- **WHEN** MCP 授权请求模式未知或负载无法解析
- **THEN** 系统返回合法拒绝响应，跳过异常字段且不累计坏行

### Requirement: Codex 审查、会话管理与目标命令

系统 MUST 支持 Codex 的 `review/start`（目标为未提交变更、基准分支、提交或自定义说明）、`thread/name/set` 重命名、`thread/archive` 归档、`thread/delete` 删除、`thread/goal/set|get|clear` 目标管理，并将 `enteredReviewMode`/`exitedReviewMode`、`thread/goal/updated`/`cleared` 与 `skills/changed` 转为统一事件（技能列表刷新）。删除会话 MUST 二次确认并在成功后移除本地会话记录与当前行；归档 MUST 关闭会话并从当前列表移除；异常负载 MUST 跳过且不累计坏行。

#### Scenario: 启动代码审查

- **WHEN** 用户为 Codex 会话选择审查目标并确认
- **THEN** 系统发送 `review/start`，审查回合在会话中运行

#### Scenario: 审查模式标记

- **WHEN** Codex 输出进入或退出审查模式 item
- **THEN** 系统推送对应事件，时间线显示审查开始和结束标记

#### Scenario: 重命名会话

- **WHEN** 用户执行重命名并提交新名称
- **THEN** 系统发送 `thread/name/set`，成功后会话标题更新

#### Scenario: 归档与删除会话

- **WHEN** 用户确认归档或删除当前 Codex 会话
- **THEN** 系统调用对应接口，成功后关闭并移除当前会话行；删除必须经过二次确认

#### Scenario: 设置与清除目标

- **WHEN** 用户设置或清除会话目标，或收到目标更新通知
- **THEN** 系统调用 `thread/goal/set|clear` 或推送目标状态，前端显示最新目标

#### Scenario: 技能列表刷新

- **WHEN** Codex 发送 `skills/changed`
- **THEN** 系统重新读取 `skills/list` 并更新命令面板中的技能

#### Scenario: 命令失败或负载异常

- **WHEN** 审查目标非法、线程不存在或通知负载异常
- **THEN** 系统返回可读错误或跳过异常通知，会话继续可用

### Requirement: Claude 压缩命令支持说明

系统 MUST 支持为用户提供压缩说明的输入：Claude 带说明执行压缩时 MUST 发送 `/compact <说明>`，不带说明时发送 `/compact`；Codex 不支持说明时 MUST 提示将忽略说明并执行普通压缩，或要求用户清空说明。压缩请求失败 MUST 显示可读错误且不影响会话继续。

#### Scenario: Claude 带说明压缩

- **WHEN** 用户在 Claude 会话执行 `/compact 保留接口设计`
- **THEN** 系统发送带说明的 `/compact` 命令并更新压缩状态

#### Scenario: Claude 普通压缩

- **WHEN** 用户执行不带说明的 `/compact`
- **THEN** 系统发送 `/compact`，行为与现有压缩一致

#### Scenario: Codex 忽略说明

- **WHEN** 用户在 Codex 会话执行带说明的 `/compact`
- **THEN** 系统提示 Codex 不支持压缩说明，仅执行普通压缩或等待用户清空

#### Scenario: 压缩失败

- **WHEN** 压缩命令发送失败或 CLI 返回压缩失败
- **THEN** 前端显示可读错误，会话继续可用
