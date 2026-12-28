# Spec Delta

## ADDED Requirements

### Requirement: 计划和待办事件归一化

系统 MUST 将两种代理的计划数据归一化为统一计划状态并推送给前端。Claude MUST 识别 `TaskCreate`、`TaskUpdate`、`TaskList`、`TaskGet` 与 `TodoWrite` 的输入和结果，维护待办项；Codex MUST 处理 `turn/plan/updated` 的步骤与状态、`plan` item 的增量与完成内容。计划状态 MUST 包含步骤文本、状态（待处理、进行中、已完成）和可选说明或计划正文；`status` 为 `deleted` 或已完成全量替换时 MUST 正确移除旧项；异常负载 MUST 跳过且不累计坏行。

#### Scenario: Claude 创建和更新任务

- **WHEN** Claude 调用 `TaskCreate` 创建任务，再调用 `TaskUpdate` 修改状态
- **THEN** 系统按任务 ID 更新待办项，并推送最新计划状态

#### Scenario: Claude TodoWrite 全量替换

- **WHEN** Claude 调用 `TodoWrite` 提交完整待办列表
- **THEN** 系统用新列表替换当前待办，保持顺序并推送计划状态

#### Scenario: 删除任务

- **WHEN** Claude 调用 `TaskUpdate` 将任务状态设为 `deleted`
- **THEN** 该任务从计划状态中移除

#### Scenario: Codex 计划步骤更新

- **WHEN** Codex 发送 `turn/plan/updated`，包含步骤、状态和说明
- **THEN** 系统替换计划步骤并推送最新计划状态

#### Scenario: Codex 计划正文流式更新

- **WHEN** Codex 发送 `item/plan/delta` 或 `plan` item 完成事件
- **THEN** 系统更新计划正文，完成时以最终内容替换草稿

#### Scenario: 计划负载异常

- **WHEN** 任务工具参数或计划通知缺少必要字段或格式异常
- **THEN** 系统跳过该条，保持会话继续且不累计坏行

### Requirement: Claude 会话启用任务跟踪工具

系统启动 Claude 会话时 MUST 默认向进程环境设置 `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`（环境已有该变量时 MUST 保留原值），使未默认提供任务跟踪工具的模型也能使用待办能力。该设置 MUST NOT 修改模型选择、思考等级或其他会话配置。

#### Scenario: 默认启用任务工具

- **WHEN** 系统启动 Claude 会话且环境中没有 `CLAUDE_CODE_ENABLE_TODO_TOOLS`
- **THEN** 子进程环境包含 `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`

#### Scenario: 保留用户配置

- **WHEN** 启动环境中已设置 `CLAUDE_CODE_ENABLE_TODO_TOOLS`
- **THEN** 子进程沿用已有值，不被覆盖
