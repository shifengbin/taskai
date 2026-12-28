# agent-session-history Specification

## Purpose

定义 TaskAI 如何按任务目录发现 Claude/Codex 的原生会话记录，读取完整历史，并在聊天窗口中恢复和继续这些会话。

## Requirements

### Requirement: 按任务操作目录列出本机会话

系统 MUST 从 Claude/Codex 自己的会话记录中发现会话，并且只列出工作目录等于当前任务操作目录的会话。工作目录不同的会话 MUST NOT 出现在列表中。系统 MUST 同时支持 Claude 和 Codex，并在列表中标注代理类型。

#### Scenario: 列出同目录的 CLI 会话

- **WHEN** 用户在任务工作目录中用 Claude 或 Codex 启动过会话，然后打开该任务的 `/resume`
- **THEN** 列表显示这些会话，并标注它们所属的代理

#### Scenario: 不列出其它目录的会话

- **WHEN** 某个 Claude/Codex 会话的工作目录不是当前任务操作目录
- **THEN** 该会话不出现在当前任务的 `/resume` 列表中

#### Scenario: 目录写法不同但实际相同

- **WHEN** 任务操作目录和会话记录中的工作目录通过符号链接、大小写或相对路径写法指向同一目录
- **THEN** 系统仍将该会话视为同一目录并列出

### Requirement: 会话记录不存在时不可见、不可选

系统 MUST 以原生会话记录的存在作为列表和恢复的前提。会话记录不存在、已被清理或无法读取元数据时，系统 MUST NOT 列出该会话，也 MUST NOT 提供恢复入口；系统 MUST NOT 使用本地缓存的聊天内容替代原生记录。

#### Scenario: 记录被清理

- **WHEN** 用户删除了某个 Claude/Codex 会话的原生记录后打开 `/resume`
- **THEN** 该会话不再出现在列表中，无法选择恢复

#### Scenario: 记录无法读取

- **WHEN** 某个会话记录文件存在但元数据无法解析
- **THEN** 系统跳过该会话，不显示选择入口，也不影响其它会话的列出

### Requirement: 完整读取并分批展示历史

系统 MUST 读取会话的完整原生记录，MUST NOT 按固定条数截断历史。聊天窗口 MUST 提供查看更早消息的方式，使用户最终能够访问记录中的全部会话内容。单条消息或工具输出的完整内容 MUST 保留，界面默认折叠大段内容。

#### Scenario: 超过 200 条的历史

- **WHEN** 会话记录包含超过 200 条消息或工具记录
- **THEN** 用户可以通过分批加载查看最早一条到最新一条的全部内容，不会在 200 条处被截断

#### Scenario: 大段工具输出

- **WHEN** 历史中包含大段工具输出
- **THEN** 该输出完整保存在记录中，界面默认折叠，展开后可以查看全部内容

### Requirement: 合并同一会话的多段记录

系统 MUST 将同一会话的多段原生记录合并为一个列表项和一个时间线。对 Codex 同一 thread 的多个 rollout 文件，系统 MUST 按时间顺序合并。系统 MUST 按会话 ID 去重，并 MUST NOT 把已经在 TaskAI 中打开的会话重复列入历史列表。

#### Scenario: Codex thread 有多个 rollout

- **WHEN** 同一个 Codex thread 在续接后产生了多个 rollout 文件
- **THEN** 列表只显示一个会话，时间线包含这些文件合并后的完整历史

#### Scenario: 会话已经打开

- **WHEN** 某个会话已经在 TaskAI 中打开
- **THEN** 它不会再次出现在 `/resume` 的历史列表中

### Requirement: 在 TaskAI 中恢复并继续会话

用户选择历史会话后，系统 MUST 显示该会话的历史，并使用同一个会话 ID、在同一个任务操作目录中恢复 CLI，使用户可以继续对话。系统 MUST NOT 创建新的会话 ID 或开启新的对话。恢复失败时，系统 MUST 显示原始错误并保留已读取的历史供查看，MUST NOT 静默改为新建会话或改用其它代理。

#### Scenario: 恢复后继续对话

- **WHEN** 用户选择一个历史会话并发送一条新消息
- **THEN** CLI 使用原会话 ID 继续该会话，消息和回复追加到同一段历史中

#### Scenario: Codex provider 不匹配

- **WHEN** 选中的 Codex 会话记录使用的 provider 与当前 Codex 配置不一致，导致恢复失败
- **THEN** 界面显示原始错误，历史仍可查看，不会静默新建会话

### Requirement: 历史列表展示会话信息

历史列表 MUST 展示每个会话的标题、代理类型和最后活动时间，并按最后活动时间从新到旧排序。标题 MUST 优先使用用户在 TaskAI 中设置的别名，其次使用 CLI 记录中的标题，最后使用第一条用户消息。

#### Scenario: 列表显示标题和时间

- **WHEN** 用户打开 `/resume`
- **THEN** 每个会话显示标题、Claude/Codex 类型和最后活动时间，最近使用的会话排在前面

#### Scenario: 用户修改过别名

- **WHEN** 某个会话在 TaskAI 中被设置过别名
- **THEN** 列表优先显示该别名，而不是原生记录里的标题

### Requirement: 历史会话恢复计划与待办

打开历史会话或恢复外部会话时，系统 MUST 从会话记录中推导最终计划状态并随最新一页历史返回：Claude 按任务跟踪工具调用和结果重放，Codex 在记录包含计划项时尽力恢复。记录缺少计划数据时 MUST 隐藏计划面板；推导失败 MUST NOT 影响消息历史加载和会话恢复；加载更早分页时 MUST NOT 清空最新计划状态。

#### Scenario: Claude 历史恢复待办

- **WHEN** 用户打开包含任务工具调用记录的 Claude 历史会话
- **THEN** 页面显示与记录最终状态一致的待办面板

#### Scenario: Codex 历史含计划数据

- **WHEN** Codex 本地记录包含计划项且可解析
- **THEN** 页面显示对应的计划内容或步骤

#### Scenario: 记录没有计划数据

- **WHEN** 打开的历史会话记录中没有计划或待办数据
- **THEN** 不显示计划面板，消息历史正常显示

#### Scenario: 计划推导失败

- **WHEN** 记录中的计划数据格式异常或无法解析
- **THEN** 跳过计划状态，不影响消息历史加载和会话恢复

#### Scenario: 加载更早历史

- **WHEN** 用户向上滚动加载更早分页
- **THEN** 已显示的计划状态保持不变，不被分页结果覆盖
