# Spec Delta

## MODIFIED Requirements

### Requirement: 斜杠命令与 skill 面板按代理展示

输入框开头输入 `/` 时，系统 MUST 显示命令与 skill 面板；输入路径等非命令文本 MUST NOT 触发面板。Claude 面板 MUST 显示初始化返回的命令和 skill，并隐藏终端专用命令；Codex 面板 MUST 显示启用的 skill 以及 `/new`、`/compact`、`/stop` 三个应用级命令。选择项后 MUST 补一个空格。用户手动输入 `/` 文本时，Claude MUST 原样发送；Codex 匹配已知 skill 时 MUST 发送结构化 skill 输入，否则按文本发送。面板打开时 MUST 默认选中第一项；选中项 MUST 显示可见的背景高亮；`ArrowUp` / `ArrowDown` MUST 切换选中并自动滚动到可见区域；`Tab` / `Enter` MUST 确认当前选中项。

#### Scenario: 输入 / 弹出面板

- **WHEN** 会话空闲，用户在输入框开头输入 `/`
- **THEN** 系统显示当前代理的命令和 skill 面板

#### Scenario: 输入路径不弹出

- **WHEN** 用户在输入框输入 `/usr/bin` 等路径文本
- **THEN** 系统不显示命令面板

#### Scenario: Claude 命令列表

- **WHEN** Claude 会话就绪
- **THEN** 面板显示 CLI 返回的斜杠命令和 skill，并隐藏终端专用命令

#### Scenario: Codex skill 与三个命令

- **WHEN** Codex 会话就绪
- **THEN** 面板显示启用的 skill 和 `/new`、`/compact`、`/stop`

#### Scenario: 手动输入 skill

- **WHEN** 用户手动输入 `/某个已启用的-skill 参数` 并发送
- **THEN** Codex 会话发送结构化 skill 输入，Claude 会话按原样发送文本

#### Scenario: 默认选中第一项

- **WHEN** 用户在输入框开头输入 `/`，命令面板打开
- **THEN** 面板默认选中第一项，并显示可见的背景高亮

#### Scenario: 键盘切换选中

- **WHEN** 命令面板打开，用户按 `ArrowDown` 或 `ArrowUp`
- **THEN** 选中项按方向移动，并自动滚动到列表可见区域

#### Scenario: 键盘确认选择

- **WHEN** 命令面板打开，用户按 `Tab` 或 `Enter`
- **THEN** 系统选择当前选中项，并把命令填入输入框

## ADDED Requirements

### Requirement: 清空对话后隐藏历史分页入口

Claude 聊天执行 `/clear` 后，系统 MUST 清空该会话的历史分页状态；聊天窗口 MUST NOT 再显示“加载更早消息”，MUST NOT 使用清空前的游标请求历史。清空后的后续消息 MUST 按新的会话记录保存。

#### Scenario: 清空后按钮消失

- **WHEN** 聊天窗口显示“加载更早消息”，用户执行 `/clear`
- **THEN** 消息列表清空，“加载更早消息”按钮立即消失

#### Scenario: 清空后不再使用旧游标

- **WHEN** 用户执行 `/clear` 后继续聊天
- **THEN** 系统不会用清空前的历史游标请求历史，也不会显示“历史游标无效”

### Requirement: Ask 问题卡片使用左选项右详情布局

Ask 问题卡片 MUST 竖向逐行展示选项；每行左侧 MUST 为选项文字，右侧 MUST 为选项详情；详情 MUST 始终可见，MUST NOT 依赖鼠标悬停提示。窗口较窄或文字较长时 MUST 保持两列，并允许文字在各自列内换行；选项没有详情时 MUST 只显示选项文字。

#### Scenario: 详情始终可见

- **WHEN** 代理通过 Ask 工具提出问题，选项带有详情
- **THEN** 问题卡片按行显示选项和详情，不需要鼠标悬停就能看到详情

#### Scenario: 窄窗口保持两列

- **WHEN** 聊天窗口较窄，选项或详情文字较长
- **THEN** 选项和详情仍然左右两列显示，文字在列内换行，不截断、不撑破卡片

#### Scenario: 没有详情的选项

- **WHEN** 某个选项没有详情
- **THEN** 该行正常显示选项文字，右侧留空

### Requirement: 选中文本后的备注按钮跟随鼠标

用户在聊天时间线中用鼠标选中文本后，系统 MUST 在鼠标松开位置附近显示“添加备注”按钮；按钮 MUST 限制在窗口可见范围内。键盘选中文本时 MUST 按选区位置显示；没有选中文字时 MUST NOT 显示按钮。

#### Scenario: 鼠标选中后按钮靠近鼠标

- **WHEN** 用户用鼠标拖选聊天内容并在某个位置松开
- **THEN** “添加备注”按钮出现在鼠标松开位置旁边

#### Scenario: 靠近窗口边缘时自动收回

- **WHEN** 鼠标松开位置靠近窗口右侧或底部边缘
- **THEN** 按钮自动调整位置，完整显示在窗口内

#### Scenario: 键盘选中

- **WHEN** 用户用键盘选中聊天文本
- **THEN** 按钮按选区位置显示
