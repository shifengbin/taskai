# Spec Delta

## MODIFIED Requirements

### Requirement: 聊天命令面板支持 /btw 和 /fork
代理聊天命令面板 MUST 提供 `/fork`（Claude 和 Codex）和 `/btw`（仅 Claude）；Codex 命令面板 MUST NOT 提供 `/btw`。这两个命令 MUST 在会话空闲或执行中都能执行，且 MUST NOT 把命令本身作为普通消息发送给代理，MUST NOT 打断或排队到当前回合。在 Codex 会话输入 `/btw` MUST 提示暂不支持。

#### Scenario: Claude 命令面板
- **WHEN** 打开 Claude 会话命令面板
- **THEN** 显示 `/fork` 和 `/btw` 及说明

#### Scenario: Codex 命令面板
- **WHEN** 打开 Codex 会话命令面板
- **THEN** 显示 `/fork`，不显示 `/btw`

#### Scenario: 执行中使用命令
- **WHEN** 会话正在执行，用户发送 `/btw` 问题或 `/fork` 指令
- **THEN** 命令立即执行，不进入普通消息或消息队列

#### Scenario: Codex 使用 /btw
- **WHEN** 用户在 Codex 会话输入 `/btw`
- **THEN** 系统提示暂不支持

### Requirement: 旁问面板显示问答历史
Claude 会话的旁问 MUST 在聊天区右侧的抽屉面板显示问题和答案，抽屉 MUST 覆盖在聊天区上方、不改变主工作区宽度，且 MUST NOT 写入主对话时间线。面板 MUST 显示当前会话本次应用运行期间的旁问历史，答案 MUST 支持复制；旁问历史 MUST NOT 跨应用重启保留。不带问题的 `/btw` MUST 在有历史时打开面板，没有历史时提示用法。同一会话存在正在等待答案的旁问时 MUST 提示等待，不得影响主会话。切换会话时面板 MUST 只显示该会话的旁问历史。非等待中的旁问 MUST 提供“在后台确认”操作，创建带工具权限的 fork 会话并发送包含问题和已有答案的确认指令，当前会话保持不变。

#### Scenario: 显示答案
- **WHEN** Claude 返回旁问答案
- **THEN** 旁问面板显示问题和答案，主对话时间线不出现该内容

#### Scenario: 不带问题打开面板
- **WHEN** 当前会话有旁问历史，用户输入 `/btw`
- **THEN** 打开旁问面板并显示历史；没有历史时提示用法

#### Scenario: 复制答案
- **WHEN** 用户点击旁问答案的复制按钮
- **THEN** 答案写入剪贴板

#### Scenario: 重启清空
- **WHEN** 应用重启或关闭后重新打开
- **THEN** 之前的旁问历史不再显示

#### Scenario: 切换会话隔离
- **WHEN** 用户切换到另一个会话并打开旁问面板
- **THEN** 只显示目标会话的旁问内容

#### Scenario: 在后台确认旁问
- **WHEN** 用户点击某条旁问的“在后台确认”
- **THEN** 系统创建复制当前对话的后台会话，自动发送包含问题和已有答案的工具确认指令，当前会话保持选中

### Requirement: Fork 会话标题和列表展示
`/fork` 创建的新会话 MUST 出现在同一任务的会话列表中，当前会话 MUST 保持选中。带指令 fork 的新会话标题 MUST 按指令自动生成；不带指令 fork 的新会话标题 MUST 继承当前标题并显示“副本”后缀，当前标题为“新会话”时保持“新会话”。新会话 MUST 可独立选中、继续对话和接收事件。

#### Scenario: 带指令 fork 标题
- **WHEN** 用户执行 `/fork 检查登录测试`
- **THEN** 新会话标题按该指令自动生成

#### Scenario: 无指令 fork 标题
- **WHEN** 当前会话标题为“分析项目结构”，用户执行 `/fork`
- **THEN** 新会话标题显示“分析项目结构 副本”

#### Scenario: 当前标题为新会话
- **WHEN** 当前会话标题为“新会话”，用户执行不带指令的 `/fork`
- **THEN** 新会话标题保持“新会话”

#### Scenario: 当前会话保持选中
- **WHEN** fork 创建新会话
- **THEN** 任务树新增会话行，当前会话仍保持选中
