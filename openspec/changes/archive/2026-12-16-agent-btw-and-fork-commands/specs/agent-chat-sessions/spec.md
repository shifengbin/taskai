# Spec Delta

## MODIFIED Requirements

### Requirement: Claude 会话支持旁问
Claude 会话 MUST 支持旁问请求：根据当前会话已有上下文回答用户问题，MUST NOT 使用工具，MUST NOT 把旁问和答案写入主会话记录或主会话时间线。旁问 MUST 在主会话空闲或执行中都可以执行，且 MUST NOT 中断当前回合。再次旁问时 MUST 携带此前旁问问答历史。CLI 返回空、超时、被取消或报错时 MUST 只作为旁问失败处理，不得影响主会话状态。

#### Scenario: 执行中旁问不中断主会话
- **WHEN** Claude 会话正在执行回合，用户发起 `/btw` 问题
- **THEN** 系统通过 `side_question` 返回答案，主回合继续执行且主会话记录不包含旁问

#### Scenario: 多次旁问携带历史
- **WHEN** 用户在同一会话再次发起旁问
- **THEN** 系统把之前的旁问问答作为历史传给 Claude

#### Scenario: 旁问不写入主记录
- **WHEN** 旁问完成
- **THEN** 主会话时间线和 Claude 会话记录不包含该问题和答案

#### Scenario: 旁问失败不影响主会话
- **WHEN** 旁问超时、被取消或报错
- **THEN** 只在旁问区域显示失败，主会话不被标记异常

### Requirement: Codex 会话支持侧边旁聊

Codex 会话 MUST 支持 `/btw` 侧边旁聊：通过临时 fork 线程继承主线程对话历史并附加边界说明，与主线程隔离，不写入主线程记录或时间线。旁聊线程 MUST 允许读取/搜索文件和执行只读检查，MUST NOT 修改工作区状态；旁聊 MUST 在主会话空闲或执行中可用且不中断当前回合。同一会话的多次旁聊 MUST 复用同一个旁聊线程。主会话没有消息时 MUST 提示先发送消息；创建、执行超时或失败时 MUST 只影响本次旁问，不得影响主会话状态。

#### Scenario: 创建临时旁聊线程

- **WHEN** Codex 会话已有消息，用户执行 `/btw` 问题
- **THEN** 系统通过 `thread/fork` 创建临时旁聊线程，携带边界说明和只读沙箱，并在旁问面板返回答案

#### Scenario: 执行中旁聊不中断主会话

- **WHEN** Codex 会话正在执行回合，用户发起 `/btw` 问题
- **THEN** 旁聊在线程中执行，主回合继续且主会话记录不包含旁聊内容

#### Scenario: 多轮旁聊复用线程

- **WHEN** 用户在同一 Codex 会话再次发起旁聊
- **THEN** 系统复用同一个旁聊线程继续对话

#### Scenario: 空会话旁聊

- **WHEN** Codex 会话没有可复制消息，用户执行 `/btw`
- **THEN** 系统提示先发送消息，不创建旁聊线程

#### Scenario: Codex 旁聊失败

- **WHEN** 旁聊线程创建、回合执行失败或超时
- **THEN** 只在旁问面板显示错误，主会话状态不受影响

### Requirement: Claude 与 Codex 支持复制会话
系统 MUST 支持将当前会话复制为新会话：Claude MUST 使用 `--fork-session` 复制当前会话并生成新的会话 ID，Codex MUST 使用 `thread/fork` 复制当前线程。复制出的新会话 MUST 属于同一任务、与当前会话共用任务工作目录，并复制当前已经写入会话记录的内容；当前会话 MUST 保持选中和继续可用。当前会话没有可复制内容时 MUST 提示先发送消息，不得创建空副本。复制失败时 MUST 不留下半成品会话或进程。

#### Scenario: Claude 复制会话
- **WHEN** Claude 会话有对话内容，用户执行 `/fork` 指令
- **THEN** 系统使用 `--fork-session` 创建新会话 ID 并保留原会话

#### Scenario: Codex 复制会话
- **WHEN** Codex 会话有对话内容，用户执行 `/fork` 指令
- **THEN** 系统调用 `thread/fork` 创建新线程并保留原会话

#### Scenario: 空会话复制
- **WHEN** 会话没有可复制消息，用户执行 `/fork`
- **THEN** 系统提示先发送消息，不创建新会话

#### Scenario: 复制失败
- **WHEN** 复制会话启动失败
- **THEN** 系统清理已创建的资源，当前会话继续可用

#### Scenario: 执行中复制
- **WHEN** 当前回合正在执行，用户执行 `/fork`
- **THEN** 系统复制当前已落盘对话内容，创建新会话且当前回合继续

### Requirement: Fork 新会话支持可选指令
Fork 创建的新会话 MUST 支持可选首条指令：带指令时 MUST 自动发送该指令并后台执行，不带指令时 MUST 保持空闲等待用户输入。新会话 MUST 在当前会话保持选中的同时独立运行。新会话发送指令失败时 MUST 保留新会话并显示错误，不得影响当前会话。

#### Scenario: 带指令 fork
- **WHEN** 用户执行 `/fork 指令`
- **THEN** 系统创建新会话并自动发送该指令，新会话在后台执行

#### Scenario: 无指令 fork
- **WHEN** 用户执行不带指令的 `/fork`
- **THEN** 系统创建空闲新会话，当前会话保持选中

#### Scenario: 新会话指令发送失败
- **WHEN** fork 后自动发送指令失败
- **THEN** 新会话保持打开并显示错误，当前会话不受影响
