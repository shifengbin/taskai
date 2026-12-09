# Spec Delta

## ADDED Requirements

### Requirement: 切换模型后按代理类型记住选择

聊天窗口切换模型成功后，系统 MUST 按代理类型（Claude 或 Codex）记住最近选择的模型。新建同类型会话 MUST 使用该模型启动；没有保存过模型时 MUST 使用 CLI 默认模型；不同代理的模型偏好 MUST 互不影响。模型偏好 MUST 作为用户设置保存，MUST NOT 保存聊天内容。保存偏好失败 MUST NOT 回滚当前会话已经生效的模型切换。

#### Scenario: 切换后新建会话

- **WHEN** 用户在一个 Claude 会话中把模型切换为模型 A，随后新建另一个 Claude 会话
- **THEN** 新会话使用模型 A 启动

#### Scenario: 不同代理互不影响

- **WHEN** 用户为 Claude 选择模型 A，为 Codex 选择模型 B
- **THEN** 新建 Claude 会话使用模型 A，新建 Codex 会话使用模型 B

#### Scenario: 没有保存过模型

- **WHEN** 用户从未切换过某个代理的模型，然后新建该代理的会话
- **THEN** 会话使用 CLI 默认模型启动

#### Scenario: 保存偏好失败

- **WHEN** 模型切换在当前会话中已经生效，但保存模型偏好失败
- **THEN** 当前会话保持已切换的模型，界面不回滚，后续新建会话按保存结果处理

### Requirement: 恢复会话保持原有模型

应用重启恢复聊天会话，或用户通过 `/resume` 打开历史会话时，系统 MUST 保持该会话原本的模型，MUST NOT 用按代理类型保存的模型偏好覆盖它。

#### Scenario: 重启恢复旧会话

- **WHEN** 用户重启应用，系统恢复退出前打开的聊天会话
- **THEN** 恢复的会话继续使用它原本的模型

#### Scenario: 打开历史会话

- **WHEN** 用户通过 `/resume` 打开一个历史会话
- **THEN** 该会话继续使用它原本的模型，不会被模型偏好覆盖

### Requirement: 保存的模型不可用时回退默认模型

新建 Codex 会话前，系统 MUST 校验保存的模型是否可用；模型不存在或校验失败时 MUST 使用默认模型启动，MUST NOT 因此阻止会话创建。Claude 的 `default` 取值 MUST 表示使用 CLI 默认模型，启动时 MUST NOT 作为具体模型名传入。

#### Scenario: Codex 保存的模型不可用

- **WHEN** 用户保存的 Codex 模型已经不在可用模型列表中，用户新建 Codex 会话
- **THEN** 系统使用默认模型启动会话，会话正常可用

#### Scenario: Codex 模型校验失败

- **WHEN** 新建 Codex 会话时无法获取可用模型列表
- **THEN** 系统不传保存的模型，使用默认模型启动，不阻塞会话创建

#### Scenario: Claude 使用默认模型

- **WHEN** 用户上次为 Claude 选择的模型是 `default`，随后新建 Claude 会话
- **THEN** 系统不向 CLI 传具体模型名，会话使用 CLI 默认模型启动
