# Spec Delta

## ADDED Requirements

### Requirement: Codex 文件变更通知兼容对象形式变更类型

系统 MUST 在解析 Codex `fileChange` 项的 `changes` 时只依赖 `path` 和 `diff`；`kind` 为对象、字符串或缺失时 MUST 正常解析并推送工具开始与完成事件，MUST NOT 因 `kind` 结构将通知计入坏行或终止会话。

#### Scenario: 对象形式 kind

- **WHEN** Codex 返回 `item/started` 或 `item/completed` 的 `fileChange` 项，且 `changes[].kind` 为对象
- **THEN** 系统解析路径和 diff，推送对应的工具开始或完成事件，不计入坏行

#### Scenario: 字符串或缺失 kind

- **WHEN** Codex 返回的 `changes[].kind` 为字符串或缺少该字段
- **THEN** 系统同样正常解析路径和 diff，不报错

#### Scenario: 多文件变更

- **WHEN** 一次 `fileChange` 的 `changes` 包含多个文件
- **THEN** 系统按现有汇总规则推送路径、增删行数和完整 diff

### Requirement: Codex 文件修改过程更新显示

系统 MUST 处理 Codex `item/fileChange/patchUpdated` 通知，并将最新 `changes` 转换为工具更新事件。前端 MUST 刷新对应文件变更卡片的路径、增删行数和 diff；更新后的行数为 0 时 MUST 正确显示为 0，MUST NOT 沿用旧值。`changes` 为空或字段异常时 MUST 跳过本次更新，不得终止会话；已弃用的 `item/fileChange/outputDelta` MUST NOT 作为实时更新来源。

#### Scenario: 单文件更新

- **WHEN** Codex 返回同一 `itemId` 的 `patchUpdated` 通知并携带新的 diff
- **THEN** 系统推送工具更新事件，前端更新文件变更卡片的路径、行数和 diff

#### Scenario: 多文件更新

- **WHEN** `patchUpdated` 的 `changes` 包含多个文件
- **THEN** 前端按汇总 diff 显示文件数量和合计增删行数

#### Scenario: 行数归零

- **WHEN** 更新后的新增行数或删除行数为 0
- **THEN** 界面显示为 0，不保留上一次更新的行数

#### Scenario: 卡片尚未创建

- **WHEN** 文件修改更新到达时对应卡片还没有创建
- **THEN** 前端按更新中的路径、diff 和行数创建文件变更卡片

#### Scenario: 空更新或异常负载

- **WHEN** `patchUpdated` 的 `changes` 为空或事件负载无法解析
- **THEN** 系统跳过本次更新，不报错，不计入坏行

### Requirement: Codex 错误通知映射为请求失败与重试状态

系统 MUST 读取 Codex `error` 通知中的 `error.message` 和 `willRetry`，并转换为模型请求失败与重试状态事件。`willRetry` 为 true 时 MUST 显示正在重试；后续文本输出或回合完成时 MUST 清除提示。错误说明为空时 MUST 使用兜底文案或跳过；负载解析失败时 MUST 跳过且不计入坏行。

#### Scenario: 自动重试

- **WHEN** Codex 返回 `error` 通知且 `willRetry` 为 true
- **THEN** 前端显示模型请求失败并正在重试的提示，包含错误说明

#### Scenario: 非重试错误

- **WHEN** Codex 返回 `error` 通知且 `willRetry` 为 false
- **THEN** 前端显示模型请求失败提示，并在回合完成时清除

#### Scenario: 连续重试不刷屏

- **WHEN** 同一回合连续收到多次自动重试的 `error` 通知
- **THEN** 重试提示更新为最新内容，不追加多条重复的聊天错误记录

#### Scenario: 输出恢复后清除

- **WHEN** 重试提示显示后收到文本增量或回合完成事件
- **THEN** 前端清除模型请求失败提示

#### Scenario: 空错误说明

- **WHEN** `error` 通知的错误说明为空
- **THEN** 系统使用兜底文案或跳过该通知，不报错，不计入坏行
