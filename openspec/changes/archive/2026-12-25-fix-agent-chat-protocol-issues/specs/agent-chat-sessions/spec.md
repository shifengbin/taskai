# Spec Delta

## ADDED Requirements

### Requirement: 未知协议请求返回合法响应

系统 MUST 对无法处理的服务端请求返回合法协议响应，不得静默丢弃或以空对象代替。Codex 未知 JSON-RPC 方法 MUST 返回 JSON-RPC 错误；`item/tool/call` MUST 返回失败结果；`mcpServer/elicitation/request` 在尚未支持交互时 MUST 返回 `decline` 动作；Claude 未知 `control_request` MUST 返回错误 `control_response`。单条负载解析失败 MUST 跳过且不计入坏行。

#### Scenario: Codex 未知服务端请求

- **WHEN** Codex app-server 发送客户端未实现的 JSON-RPC 请求方法
- **THEN** 系统返回 JSON-RPC 方法不存在错误，不向代理返回空结果

#### Scenario: Codex 动态工具调用

- **WHEN** Codex 向客户端调用 `item/tool/call`
- **THEN** 系统返回 `success` 为 false 和错误说明，代理收到明确的失败结果

#### Scenario: MCP 授权请求暂不支持交互

- **WHEN** Codex 发送 `mcpServer/elicitation/request` 且客户端未展示交互界面
- **THEN** 系统返回包含合法 `action` 字段的拒绝响应，不让 MCP 服务一直等待

#### Scenario: Claude 未知控制请求

- **WHEN** Claude CLI 发送非 `can_use_tool` 的 `control_request`
- **THEN** 系统返回错误 `control_response`，不静默忽略

### Requirement: Codex 扩展项与错误字段归一化

系统 MUST 将 Codex 的 `webSearch`、`imageView`、`contextCompaction` 和 `mcpToolCall.error` 归一化为前端可显示事件，实时显示 MUST 与历史恢复保持一致。`reasoning` 的正文和摘要 MUST 分开累计，`item/reasoning/summaryPartAdded` MUST 开启新的摘要段。无法识别的 item 类型 MUST 跳过且不终止会话。

#### Scenario: Web 搜索实时显示

- **WHEN** Codex 回合中执行 `webSearch` item
- **THEN** 时间线出现对应的搜索工具卡片，完成后显示搜索动作或结果

#### Scenario: 查看图片与上下文压缩

- **WHEN** Codex 输出 `imageView` 或 `contextCompaction` item
- **THEN** 时间线分别显示图片项和上下文压缩提示

#### Scenario: MCP 工具失败原因

- **WHEN** Codex 的 `mcpToolCall` 完成时带有 `error`
- **THEN** 工具卡片显示失败状态和错误说明，而不是只显示“失败”

#### Scenario: 思考摘要分段

- **WHEN** Codex 发送 `item/reasoning/summaryPartAdded` 后继续输出摘要增量
- **THEN** 新摘要段与已有内容分段显示，正文和摘要不混在同一段文本中

### Requirement: Claude 会话重置、命令变更与压缩状态

系统 MUST 处理 Claude 的 `conversation_reset`，用 `new_conversation_id` 更新会话引用并清除缓存标题和消息定位，后续恢复、标题和截断 MUST 指向新记录。系统 MUST 处理 `commands_changed` 并替换命令列表，命令描述 MUST 与 `system/init` 合并而不互相覆盖。系统 MUST 将 `system/status` 与 `compact_boundary` 转为压缩状态和边界提示。

#### Scenario: /clear 后会话引用更新

- **WHEN** 用户发送 `/clear`，Claude 返回 `conversation_reset`
- **THEN** 会话引用改为 `new_conversation_id`，标题缓存清除，后续截断和恢复针对新记录

#### Scenario: 命令列表变更

- **WHEN** Claude 发送 `commands_changed` 或 `system/init` 带最新命令
- **THEN** 命令面板更新为最新命令和 skill，并保留已有描述和参数提示

#### Scenario: 压缩状态与边界

- **WHEN** Claude 自动或手动压缩上下文
- **THEN** 界面展示压缩中进行状态、结果或错误，并在时间线显示压缩边界

#### Scenario: 未知字段或异常负载

- **WHEN** 上述消息缺少必要字段或格式异常
- **THEN** 系统跳过该条并保持会话继续，不累计坏行
