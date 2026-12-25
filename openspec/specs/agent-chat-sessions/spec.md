# agent-chat-sessions Specification

## Purpose

定义 TaskAI 内代理聊天会话的后端行为，包括会话创建与复用、Claude 与 Codex 协议适配、统一事件、权限模式、审批请求、进程生命周期和错误处理。

## Requirements

### Requirement: 每次选择菜单项创建独立聊天会话

系统 MUST 在用户每次选择代理聊天菜单项时创建新的聊天会话和进程；同一任务和同一代理 MAY 同时存在多个会话。关闭会话后再次选择菜单项 MUST 创建新会话。应用重启恢复已打开的会话时 MUST 复用保存的会话，不得创建新会话。

#### Scenario: 首次选择创建会话

- **WHEN** 执行中的任务还没有 Claude 聊天会话，用户选择 Claude 聊天菜单项
- **THEN** 系统在任务操作目录创建 Claude 会话进程，并在前端选中该会话

#### Scenario: 重复选择创建新会话

- **WHEN** 任务已经存在 Claude 聊天会话，用户再次选择 Claude 聊天菜单项
- **THEN** 系统创建并选中新的 Claude 会话，不复用已有会话

#### Scenario: 关闭后重新创建

- **WHEN** 用户关闭了任务已有的 Claude 聊天会话，随后再次选择 Claude 聊天菜单项
- **THEN** 系统创建新的 Claude 会话，旧会话不会恢复

#### Scenario: 重启恢复不新建会话

- **WHEN** 应用重启并恢复退出前打开的聊天会话
- **THEN** 系统按保存的会话 ID 恢复会话，不创建新的会话进程

### Requirement: Claude 会话使用常驻 stream-json 协议

系统 MUST 以 `-p --input-format stream-json --output-format stream-json --verbose` 启动 Claude 子进程，并保持标准输入打开以接受多个回合。系统 MUST 为每个会话指定唯一 `--session-id`，并在启动时请求初始化信息以获取命令和 skill 列表。系统 MUST 将用户消息写成一行用户 JSONL，收到 `result` 事件时视为当前回合结束，中断后进程 MUST 保持可继续使用。

#### Scenario: 启动并完成首个回合

- **WHEN** 用户创建 Claude 聊天会话并发送第一条消息
- **THEN** 系统启动常驻 Claude 进程，写入用户消息，并接收文本、工具调用和 `result` 事件

#### Scenario: 连续两个回合

- **WHEN** 第一个回合以 `result` 结束后，用户发送第二条消息
- **THEN** 系统复用同一 Claude 进程发送第二条消息，并收到第二个 `result`

#### Scenario: 中断后继续

- **WHEN** 用户在一个回合执行中点击停止
- **THEN** 系统发送中断控制请求，回合以中断结果结束，进程仍然存活并可接受下一条消息

#### Scenario: 初始化信息包含命令和 skill

- **WHEN** Claude 会话启动完成
- **THEN** 系统获得斜杠命令和 skill 列表，并推送给前端用于 `/` 面板

### Requirement: Codex 会话使用 app-server JSON-RPC 协议

系统 MUST 启动 `codex app-server` 并通过标准输入输出完成 `initialize` 和 `initialized` 握手，使用 `thread/start` 创建线程，使用 `turn/start` 发送每个用户回合，使用 `skills/list` 获取 skill 列表。系统 MUST 在线程生命周期内复用线程 ID。系统 MUST 使用本机 Codex 配置和凭证，不要求应用内登录。

#### Scenario: 握手并创建线程

- **WHEN** 用户创建 Codex 聊天会话
- **THEN** 系统启动 app-server，完成握手，并在任务操作目录创建线程

#### Scenario: 发送回合

- **WHEN** 用户在 Codex 会话中发送消息
- **THEN** 系统调用 `turn/start` 发送用户输入，并接收流式通知直到 `turn/completed`

#### Scenario: 获取 skill 列表

- **WHEN** Codex 会话就绪
- **THEN** 系统调用 `skills/list` 获取任务目录下启用的 skill，并推送给前端

#### Scenario: 使用本机配置

- **WHEN** 本机 Codex 已配置自定义模型 provider 或凭证
- **THEN** app-server 直接使用该配置，应用不要求额外登录

### Requirement: 聊天会话使用菜单项保存的启动命令

系统 MUST 在创建聊天会话时使用代理聊天菜单项保存的启动命令；菜单项没有启动命令时 MUST 使用代理默认命令（`claude` 或 `codex`）。系统 MUST 使用应用启动时合并后的 PATH 解析启动命令；桌面启动环境缺少用户 Shell 配置的目录时，不得因此误报命令不存在。会话信息 MUST 返回启动命令，聊天历史和打开会话状态 MUST 保存该命令。恢复会话 MUST 使用保存的启动命令。启动命令无法解析或启动失败时 MUST 沿用现有错误处理，不得静默改用其他命令或终端。

#### Scenario: 自建项使用绝对路径启动

- **WHEN** 用户选择启动命令为 `/opt/claude/bin/claude` 的自建 Claude 聊天项
- **THEN** 系统使用该路径启动 Claude 协议进程，并继续按统一事件推送消息和工具调用

#### Scenario: 自动项使用默认命令

- **WHEN** 用户选择没有启动命令的自动 Claude 或 Codex 聊天项
- **THEN** 系统分别使用 `claude` 或 `codex` 作为可执行命令

#### Scenario: 桌面启动后解析默认命令

- **WHEN** 应用由桌面启动器启动，codex 和 node 位于用户 Shell 配置的目录中
- **THEN** 系统使用合并后的 PATH 启动 codex 会话，不显示命令不存在错误

#### Scenario: 恢复使用保存的命令

- **WHEN** 应用重启并恢复一个由自建项创建的聊天会话
- **THEN** 系统使用保存的启动命令恢复该会话，不使用代理默认命令

#### Scenario: 启动命令不存在

- **WHEN** 自建聊天项的启动命令在创建会话时无法解析或执行
- **THEN** 系统把会话标记为异常，显示原始错误和重试入口，不改用默认命令或终端

### Requirement: 协议事件归一化为统一事件

系统 MUST 将两种代理的原始事件归一化为统一事件并通过 Wails 事件推送给前端。统一事件 MUST 至少覆盖会话就绪、文本增量、文本完成、工具开始、工具更新、工具完成、思考增量、回合开始、回合完成、审批请求、错误和进程退出。未知事件 MUST 被跳过；单行协议解析失败 MUST 被记录并跳过；连续或累计坏行超过阈值时 MUST 将会话标记为异常并终止进程。大输出 MUST 分块推送，单次事件不得携带无上限的文本。

#### Scenario: 文本流式更新

- **WHEN** Claude 或 Codex 输出文本增量
- **THEN** 前端收到文本增量事件，并按到达顺序追加到当前消息

#### Scenario: 工具调用卡片

- **WHEN** 代理开始、更新或结束一次工具调用
- **THEN** 前端收到对应的工具事件，并更新工具卡片状态

#### Scenario: 未知事件跳过

- **WHEN** CLI 输出了前端不认识的新事件类型
- **THEN** 系统跳过该事件，不终止会话

#### Scenario: 坏行超限终止

- **WHEN** 协议输出连续或累计出现超过阈值的无法解析行
- **THEN** 系统将会话标记为异常，终止进程并显示错误

#### Scenario: 大输出分块

- **WHEN** 工具输出或消息文本超过单次事件上限
- **THEN** 系统按块推送，前端按顺序拼接

### Requirement: 权限模式支持全局默认与会话内切换

系统 MUST 在设置中保存代理聊天默认权限模式，取值为“跳过权限”或“需要审批”，缺少设置时 MUST 使用“跳过权限”。新会话 MUST 按默认模式启动。聊天窗口 MUST 允许按会话临时切换模式，切换不得改变全局默认值。Claude 模式切换 MAY 立即生效；Codex 模式切换 MUST 从后续回合生效，并 MUST 在界面提示。

#### Scenario: 默认跳过权限

- **WHEN** 设置中没有保存默认权限模式，用户创建新的代理聊天会话
- **THEN** 会话以跳过权限模式启动

#### Scenario: 默认需要审批

- **WHEN** 设置中默认权限模式为需要审批，用户创建新的代理聊天会话
- **THEN** 会话以审批模式启动，工具调用前需要用户确认

#### Scenario: 会话内切换不回写全局

- **WHEN** 用户在一个会话中把权限模式从跳过权限切换为需要审批
- **THEN** 只有当前会话使用新模式，设置中的默认值不变

#### Scenario: Codex 切换下一回合生效

- **WHEN** 用户在 Codex 回合执行中切换权限模式
- **THEN** 系统从后续回合开始使用新模式，并提示当前回合不受影响

### Requirement: 审批模式处理两种代理的审批请求

审批模式下，系统 MUST 将 Claude 的 `can_use_tool` 控制请求和 Codex 的命令执行、文件修改、权限提升审批请求转换为前端审批事件，并等待用户响应。用户 MUST 能选择允许一次、本次会话始终允许、拒绝并继续、拒绝并中断。系统 MUST 将四种选择映射为两种代理对应的决策；选择“本次会话始终允许” MUST 只影响当前会话，不得写入全局设置。关闭会话或结束任务时，未处理的审批 MUST 按“拒绝并中断”处理。

#### Scenario: 允许一次

- **WHEN** 审批模式下代理请求执行一次操作，用户选择允许一次
- **THEN** 系统只放行该次操作，后续同类操作仍然询问

#### Scenario: 始终允许仅当前会话

- **WHEN** 用户选择本次会话始终允许
- **THEN** 系统在该会话内放行同类操作，不修改全局设置，新会话仍然询问

#### Scenario: 拒绝并继续

- **WHEN** 用户选择拒绝并继续
- **THEN** 系统拒绝该次操作，代理可以继续当前回合尝试其他做法

#### Scenario: 拒绝并中断

- **WHEN** 用户选择拒绝并中断
- **THEN** 系统拒绝该次操作并立即中断当前回合

#### Scenario: 未处理审批在关闭时拒绝并中断

- **WHEN** 会话存在未处理的审批，用户关闭会话或任务结束
- **THEN** 系统按拒绝并中断处理该审批，然后关闭会话

### Requirement: Codex 向用户提问时显示问题卡片

审批模式下，Codex 的 `request_user_input` 请求 MUST 转换为前端问题事件，展示问题、选项和自由输入。用户提交答案后，系统 MUST 将答案返回 Codex 并继续回合。

#### Scenario: 选择选项并提交

- **WHEN** Codex 请求用户选择一个问题选项
- **THEN** 前端显示问题卡片，用户选择选项后答案返回 Codex，回合继续

#### Scenario: 自由输入并提交

- **WHEN** Codex 请求用户输入自由文本
- **THEN** 前端显示输入框，用户提交后答案返回 Codex，回合继续

### Requirement: 会话生命周期与任务结束一致

系统 MUST 在任务结束前关闭该任务的所有代理会话，再关闭终端并清理工作目录。关闭会话 MUST 先发送中断或关闭输入，等待有限时间后强制终止进程。应用退出 MUST 关闭所有代理会话，不得无限阻塞退出。关闭会话 MUST 清理该会话的临时附件目录。

#### Scenario: 任务结束关闭代理会话

- **WHEN** 执行中的任务被结束，且该任务存在代理会话
- **THEN** 系统先关闭代理会话，再关闭终端并清理任务工作目录

#### Scenario: 应用退出关闭所有会话

- **WHEN** 用户退出应用
- **THEN** 系统关闭所有代理会话，超时后强制终止，不无限阻塞退出

#### Scenario: 关闭超时强制终止

- **WHEN** 关闭会话时进程在限定时间内没有退出
- **THEN** 系统强制终止该进程并将会话标记为已退出

#### Scenario: 清理临时附件

- **WHEN** 会话关闭
- **THEN** 系统删除该会话复制到临时目录的附件

### Requirement: 会话失败时提供明确错误和退路

系统 MUST 在代理命令不存在、版本不支持所需协议、启动握手超时、认证或本机配置错误、进程异常退出时，将会话标记为异常并向用户显示原始错误。系统 MUST 提供重试；对自动检测的代理菜单项 MUST 提供“用终端打开”的退路，使用现有终端启动参数。系统 MUST NOT 静默降级为终端。

#### Scenario: 命令不存在

- **WHEN** 用户选择代理聊天菜单项，但对应命令已经不在命令查找路径中
- **THEN** 系统显示启动失败，提供重试和用终端打开

#### Scenario: 版本不支持

- **WHEN** 已安装的 CLI 不支持 stream-json 或 app-server 协议
- **THEN** 系统显示原始错误并提示升级，不静默切换为终端

#### Scenario: 握手超时

- **WHEN** 启动握手超过限定时间
- **THEN** 系统终止进程，将会话标记为异常并允许重试

#### Scenario: 进程异常退出

- **WHEN** 会话进程意外退出
- **THEN** 系统保留已显示的消息，将会话标记为已退出，并显示退出信息和重启入口

#### Scenario: 用终端打开

- **WHEN** 聊天会话启动失败，用户选择用终端打开
- **THEN** 系统使用现有终端启动逻辑和代理默认参数创建内嵌终端

### Requirement: 聊天记录保存在本地且会话 ID 可复制

系统 MUST 只把会话别名、自定义标题、启动命令、权限模式和打开/选中的会话列表保存在本地 localStorage；MUST NOT 把聊天消息内容写入 localStorage 或任务/设置的持久化数据文件。聊天历史的唯一来源是 Claude/Codex 自己的会话记录。应用重启时，系统 MUST 只恢复原生记录仍存在的会话；记录不存在或无法读取时 MUST 跳过，不列出、不恢复，也不使用本地缓存替代。聊天窗口 MUST 显示当前代理会话 ID（Claude 的 session ID 或 Codex 的线程 ID）并提供复制操作，供用户在终端手动恢复。

#### Scenario: 重启后恢复聊天记录

- **WHEN** 用户关闭并重新启动应用，且退出前打开的会话在 Claude/Codex 的原生记录中仍存在
- **THEN** 任务树下恢复这些代理聊天会话，聊天内容从原生记录读取，并可继续对话

#### Scenario: 原生记录已清理

- **WHEN** 用户关闭应用后删除了某个会话的原生记录，然后重新启动应用
- **THEN** 系统不恢复该会话，也不在 `/resume` 中显示它

#### Scenario: 任务数据不包含聊天记录

- **WHEN** 系统保存任务、设置或会话元数据
- **THEN** 持久化的数据中不包含聊天消息内容

#### Scenario: 复制会话 ID

- **WHEN** 用户打开会话信息
- **THEN** 系统显示当前会话 ID，并允许复制到剪贴板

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

### Requirement: 发送首条消息后自动生成会话标题
系统 MUST 在代理会话发送首条用户消息后，为尚未有自动标题的会话触发一次由 Claude 或 Codex 自己生成的标题；发送前若会话已有原生标题 MUST 直接采用而不重复生成。自动标题生成 MUST 异步执行，不得阻塞消息发送和回合执行。生成返回空、超时或失败时 MUST 保留中性占位标题，并 MUST 在有限次数内自动重试，后续回合结束后继续重试直到成功；成功后 MUST 固定，不再随每个回合重新生成。用户是否设置手动标题 MUST NOT 影响自动标题的生成和保存。

#### Scenario: 发送首条消息后生成标题
- **WHEN** 新会话发送首条用户消息且没有原生标题
- **THEN** 系统触发对应代理生成标题，并推送标题更新

#### Scenario: 已有原生标题不重复生成
- **WHEN** 会话恢复后已有 Claude 原生标题或 Codex 线程名
- **THEN** 系统直接采用已有标题，不触发新的标题生成请求

#### Scenario: 生成失败后续回合重试
- **WHEN** 自动标题生成返回空、超时或报错
- **THEN** 会话继续使用占位标题，不显示错误，后续回合结束时再次尝试生成

#### Scenario: 生成成功后固定
- **WHEN** 自动标题已经生成成功
- **THEN** 后续回合不再请求新的标题，直到用户手动重命名

#### Scenario: 已有手动标题仍生成自动标题
- **WHEN** 用户已设置手动标题后会话完成首个回合
- **THEN** 系统仍生成并保存自动标题，但界面继续显示手动标题

### Requirement: Claude 会话读取并生成标题
Claude 会话 MUST 优先读取会话记录中已有的 `custom-title` 或 `ai-title`。没有已有标题时，系统 MUST 通过 Claude CLI 的控制协议让 Claude 自己生成标题，并要求写入 Claude 会话记录。控制请求无响应、返回空标题或报错时 MUST 按失败处理，不得影响会话状态。

#### Scenario: 读取已有 Claude 标题
- **WHEN** Claude 会话记录中存在 `ai-title` 或 `custom-title`
- **THEN** 系统采用该标题作为自动标题

#### Scenario: 请求 Claude 生成标题
- **WHEN** Claude 会话发送首条用户消息且没有已有标题
- **THEN** 系统通过控制请求让 Claude 生成标题，保存到会话记录并更新 TaskAI 标题

#### Scenario: Claude 标题生成异常
- **WHEN** Claude 标题生成请求返回空、报错或超时
- **THEN** 系统保持占位标题，不把会话标记为异常

#### Scenario: Claude 标题生成失败后自动重试
- **WHEN** Claude 标题生成请求返回空或报错，且会话仍处于打开状态
- **THEN** 系统在延迟后自动重新请求标题生成，直到成功、达到重试上限或会话关闭

### Requirement: Codex 会话读取并生成标题
Codex 会话 MUST 优先读取已有线程名或会话索引中的线程名。没有已有标题时，系统 MUST 在发送首条用户消息后使用 Codex 模型生成标题并写回线程名，且 MUST 处理线程名更新通知。生成或写回失败时 MUST 清理临时资源并保持占位标题，不得影响主线程对话。

#### Scenario: 读取已有 Codex 线程名
- **WHEN** Codex 线程已有名称或会话索引中有 `thread_name`
- **THEN** 系统采用该名称作为自动标题

#### Scenario: 让 Codex 生成并写回标题
- **WHEN** Codex 会话发送首条用户消息且线程没有名称
- **THEN** 系统使用临时隐藏线程让 Codex 模型生成标题，写回原线程并监听线程名更新通知

#### Scenario: Codex 标题生成失败
- **WHEN** 临时标题线程创建、生成或写回线程名失败
- **THEN** 系统清理临时线程，保持占位标题，主线程继续正常对话

### Requirement: 会话标题更新事件
后端 MUST 在自动标题确定或变化时通过统一代理事件通知前端。会话已关闭或已开始新一轮标题生成时，迟到的标题结果 MUST 被忽略。标题更新事件 MUST NOT 改变会话执行状态、未读状态或消息时间线。

#### Scenario: 推送标题更新
- **WHEN** 自动标题生成成功或线程名发生变化
- **THEN** 前端收到标题更新事件并刷新会话标题

#### Scenario: 忽略迟到结果
- **WHEN** 标题结果返回时会话已经关闭
- **THEN** 系统忽略该结果，不产生错误或其它状态变化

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

### Requirement: 会话标题栏提供模型选择入口

聊天窗口 MUST 在会话标题栏提供模型下拉菜单，显示当前会话使用的模型，并在打开时默认选中当前模型。菜单 MUST 列出代理返回的可用模型；选择后 MUST 调用现有模型切换接口。模型列表为空或会话只读、已退出时，菜单 MUST NOT 执行切换。系统 MUST NOT 再把 `/model` 作为应用级命令或弹出独立模型选择对话框；用户输入 `/model` 时 MUST 作为普通消息发送给代理。

#### Scenario: 标题栏显示当前模型

- **WHEN** 会话已启动并返回可用模型列表
- **THEN** 会话标题栏显示当前模型的下拉按钮，打开后当前模型处于选中状态

#### Scenario: 选择模型

- **WHEN** 用户从标题栏下拉菜单选择另一个模型
- **THEN** 系统调用模型切换接口，成功后标题栏显示新模型，并按代理类型记住该选择

#### Scenario: 模型列表为空

- **WHEN** 会话还没有返回模型列表或列表为空
- **THEN** 下拉按钮显示当前模型名称但不可切换，不弹出错误

#### Scenario: 只读或已退出会话

- **WHEN** 当前会话是只读历史会话或已经退出
- **THEN** 模型下拉按钮不可用

#### Scenario: 输入 /model

- **WHEN** 用户在输入框手动输入 `/model`
- **THEN** 系统不打开模型选择界面，而是把该内容作为普通消息发送给代理

#### Scenario: Codex 上游模型网关报错

- **WHEN** Codex 返回上游模型网关错误
- **THEN** 错误提示指向会话标题栏的模型下拉菜单，而不是 `/model` 命令

### Requirement: 模型信息包含支持的思考等级
系统 MUST 从代理返回的模型列表中解析思考等级能力并向界面暴露：Claude 读取 `supportsEffort` 和 `supportedEffortLevels`，Codex 读取 `supportedReasoningEfforts`（含每档说明），并保留代理返回的档位顺序。等级名称 MUST 直接使用代理返回的英文原值，不做中文映射。模型不支持思考等级、列表为空或字段缺失时 MUST 按没有可用等级处理，MUST NOT 阻止会话启动或模型列表展示。

#### Scenario: Claude 模型等级信息
- **WHEN** Claude 初始化返回的模型信息包含 `supportsEffort` 和 `supportedEffortLevels`
- **THEN** 该模型项包含支持的等级列表，并保持代理返回的顺序

#### Scenario: Codex 模型等级选项
- **WHEN** Codex `model/list` 返回模型的 `supportedReasoningEfforts`
- **THEN** 该模型项包含每个等级的值和说明，并保持代理返回的顺序

#### Scenario: 字段缺失
- **WHEN** 模型信息缺少思考等级字段或解析失败
- **THEN** 模型仍正常显示，该模型按不支持思考等级处理

### Requirement: 会话暴露当前思考等级
系统 MUST 在会话信息、会话就绪事件和设置更新事件中暴露当前思考等级；空值表示「默认」，非空值为当前会话明确生效的等级。调整思考等级成功后 MUST 推送更新事件；调整失败时当前思考等级 MUST 保持原值。

#### Scenario: 默认状态
- **WHEN** 新建或恢复的会话没有明确思考等级
- **THEN** 会话思考等级为空，界面显示为「默认」

#### Scenario: 调整成功
- **WHEN** 用户把思考等级从「默认」调整为明确等级
- **THEN** 会话信息和更新事件返回新等级

#### Scenario: 调整失败
- **WHEN** 思考等级调整失败
- **THEN** 会话保持原等级并提示错误

### Requirement: Claude 会话调整思考等级
Claude 会话设置明确思考等级时，系统 MUST 通过 stream-json 控制协议发送 `apply_flag_settings`，在 `settings.effortLevel` 写入所选等级并用 `settings.env` 覆盖 `CLAUDE_CODE_EFFORT_LEVEL`，同时发送 `set_max_thinking_tokens` 正数预算以开启思考。选择「默认」时 MUST 清除 `effortLevel` 和 `env` 覆盖，并发送 `max_thinking_tokens: null` 恢复 CLI/用户默认思考状态。会话已退出或已关闭时 MUST 返回错误，MUST NOT 更新会话等级。

#### Scenario: 设置为明确等级
- **WHEN** 用户在 Claude 会话中选择 `high`
- **THEN** 系统发送 `apply_flag_settings`（`settings.effortLevel` 和 `settings.env.CLAUDE_CODE_EFFORT_LEVEL` 均为 `high`），并发送正的 `set_max_thinking_tokens` 预算开启思考

#### Scenario: 明确等级覆盖本机关闭思考配置
- **WHEN** 本机设置或环境默认关闭思考，用户在 Claude 会话中选择 `high`
- **THEN** 会话按 `high` 运行并开启思考，不受本机默认关闭配置影响

#### Scenario: 恢复默认
- **WHEN** 用户在 Claude 会话中选回「默认」
- **THEN** 系统发送 `effortLevel: null`、`env: null` 和 `max_thinking_tokens: null`，恢复 CLI/用户默认 effort 与思考状态

#### Scenario: 会话不可用
- **WHEN** Claude 会话已退出或关闭后用户调整思考等级
- **THEN** 返回错误且会话等级保持不变

### Requirement: Codex 会话调整思考等级
Codex 会话调整思考等级时，系统 MUST 更新当前会话状态，并在下一个回合 `turn/start` 请求中携带 `effort`；选择「默认」时 MUST NOT 携带明确的 `effort` 值。调整为明确等级后，后续回合的 `turn/start` MUST 持续携带该等级。

#### Scenario: 下一个回合生效
- **WHEN** 用户在 Codex 会话中选择 `xhigh` 并发送下一条消息
- **THEN** `turn/start` 请求携带 `effort: xhigh`

#### Scenario: 恢复默认
- **WHEN** 用户在 Codex 会话中选回「默认」并发送下一条消息
- **THEN** `turn/start` 请求不携带明确的 `effort` 值

#### Scenario: 后续回合持续生效
- **WHEN** 用户设置 `xhigh` 后连续发送两条消息
- **THEN** 两个回合的 `turn/start` 请求都携带 `effort: xhigh`

### Requirement: 明确等级隐含开启思考且默认跟随代理配置
用户选择明确思考等级时，系统 MUST 将其视为同时开启思考；用户选择「默认」时 MUST NOT 主动开启或关闭思考，并 MUST 清除会话级 effort 和思考覆盖，使代理自身环境、设置和默认配置生效。Codex 模型返回的 `none` 档位 MUST 视为显式关闭思考，不属于开启等级。

#### Scenario: Claude 默认不覆盖思考
- **WHEN** 用户在 Claude 会话中选择「默认」
- **THEN** 系统不发送开启或关闭思考的控制请求，由 CLI 和用户自身配置决定

#### Scenario: Codex 明确等级开启思考
- **WHEN** 用户为 Codex 会话选择 `high`
- **THEN** 后续 `turn/start` 携带 `effort: high`，覆盖代理默认配置并开启思考

#### Scenario: Codex 默认跟随配置
- **WHEN** 用户在 Codex 会话中选择「默认」
- **THEN** `turn/start` 不携带 `effort`，由线程和代理默认配置决定

#### Scenario: Codex 选择 none
- **WHEN** 模型返回的等级列表包含 `none`，用户选择 `none`
- **THEN** `turn/start` 携带 `effort: none`，按显式关闭思考处理

### Requirement: 思考等级按代理类型记住选择
聊天窗口调整思考等级成功后，系统 MUST 按代理类型（Claude 或 Codex）记住最近明确选择的思考等级。用户选择「默认」或因切换模型自动回退到「默认」时，系统 MUST 清除该代理保存的等级。不同代理的等级偏好 MUST 互不影响。保存偏好失败 MUST NOT 回滚当前会话已经生效的调整。

#### Scenario: 切换后新建会话
- **WHEN** 用户在一个 Claude 会话中选择 `high`，随后新建另一个 Claude 会话
- **THEN** 新会话使用保存的模型和 `high` 启动

#### Scenario: 不同代理互不影响
- **WHEN** 用户为 Claude 选择 `high`，为 Codex 选择 `low`
- **THEN** 新建 Claude 会话使用 `high`，新建 Codex 会话使用 `low`

#### Scenario: 选择默认清除
- **WHEN** 用户在某代理会话中选回「默认」
- **THEN** 系统清除该代理保存的等级，后续新建会话使用「默认」

#### Scenario: 保存偏好失败
- **WHEN** 思考等级调整在当前会话中已经生效，但保存偏好失败
- **THEN** 当前会话保持新等级，界面不回滚，后续新建会话按保存结果处理

### Requirement: 新建会话使用保存的思考等级
新建同类型会话时，系统 MUST 使用该代理保存的思考等级启动；没有保存过等级、或保存的等级不被当前模型支持时 MUST 使用「默认」，MUST NOT 因此阻止会话创建。Claude 明确等级 MUST 在首个回合前通过会话控制请求应用并开启思考，MUST NOT 通过 `--effort` 启动参数传入；Codex 明确等级 MUST 校验后随首个回合请求应用。

#### Scenario: 使用保存等级
- **WHEN** 用户保存了 Claude 的 `high` 后新建 Claude 会话
- **THEN** Claude 在首个回合前发送应用 `high` 和开启思考的控制请求，启动参数不包含 `--effort`

#### Scenario: 没有保存等级
- **WHEN** 用户从未选择过某个代理的思考等级
- **THEN** 新建会话使用「默认」，不向代理传入明确等级

#### Scenario: 保存等级不被模型支持
- **WHEN** 保存的思考等级不在当前模型支持列表中
- **THEN** 新建会话按「默认」启动且正常可用

### Requirement: 切换模型时回退不支持的思考等级
聊天会话切换模型时，系统 MUST 用新模型支持的等级列表校验当前思考等级：仍被支持 MUST 保留，不被支持 MUST 回到「默认」并清除该代理保存的等级。系统 MUST NOT 向 CLI 发送当前模型不支持的思考等级。

#### Scenario: 新模型支持当前等级
- **WHEN** 当前思考等级为 `high`，用户切换到同样支持 `high` 的模型
- **THEN** 滑块和会话等级保持 `high`

#### Scenario: 新模型不支持当前等级
- **WHEN** 当前思考等级为 `high`，用户切换到不支持 `high` 的模型
- **THEN** 会话等级回到「默认」，且不向 CLI 发送明确等级

#### Scenario: 切换后新建会话
- **WHEN** 切换模型导致思考等级回到「默认」，且用户没有后续调整
- **THEN** 新建同代理会话使用保存的新模型和「默认」

### Requirement: 恢复会话保持原有思考等级
应用重启恢复聊天会话或用户通过 `/resume` 打开历史会话时，系统 MUST 保持该会话原有的思考等级，MUST NOT 用按代理保存的等级偏好覆盖它。Codex 会话 MUST 从 `thread/resume` 返回读取 `reasoningEffort`；Claude 会话 MUST 从本机会话记录读取最后一条助手消息的 `effort`，恢复启动时通过会话控制请求应用该等级并开启思考。等级缺失、读取失败或不被当前模型支持时 MUST 按「默认」处理，不得阻止会话恢复。

#### Scenario: 恢复 Claude 会话
- **WHEN** 恢复的 Claude 会话记录中最后一条助手消息的等级为 `high`
- **THEN** 滑块显示 `high`，首个回合前发送应用 `high` 和开启思考的控制请求

#### Scenario: 恢复 Codex 会话
- **WHEN** `thread/resume` 返回 `reasoningEffort` 为 `xhigh`
- **THEN** 滑块显示 `xhigh`，后续回合适用 `xhigh`

#### Scenario: 读取不到等级
- **WHEN** 恢复的旧会话没有等级记录或读取失败
- **THEN** 会话按「默认」恢复，不显示错误且不阻止恢复

### Requirement: 思考等级异常值不发送给代理
系统 MUST 只展示模型返回的支持等级，MUST NOT 猜测或写死等级列表；代理拒绝思考等级调整时 MUST 恢复原等级并向用户显示错误；未知、无效或不兼容的等级值 MUST 按「默认」处理，不得发送给代理。

#### Scenario: 代理拒绝调整
- **WHEN** 代理控制请求或回合请求返回思考等级错误
- **THEN** 会话恢复原等级并向用户显示错误提示

#### Scenario: 未知等级值
- **WHEN** 恢复或保存的思考等级值不在当前模型支持列表中
- **THEN** 按「默认」处理，不向代理发送该值

#### Scenario: 没有可用等级
- **WHEN** 当前模型不支持思考等级或等级列表为空
- **THEN** 不显示思考等级滑块，会话按「默认」运行

### Requirement: 模型面板提供思考等级滑块
聊天窗口的模型入口 MUST 使用可交互面板，上方列出代理返回的可用模型并默认选中当前模型，下方提供思考等级离散滑块。滑块档位 MUST 为「默认」加当前模型支持的等级，按代理返回顺序排列，等级名称 MUST 使用英文原值；当前等级为空时 MUST 选中「默认」。拖动滑块 MUST 只更新界面预览，松手后 MUST 调用思考等级切换接口一次；调整失败 MUST 回到原档位并提示错误。模型不支持、等级列表为空或会话只读、启动中、已退出、执行中时 MUST NOT 允许调整思考等级。

#### Scenario: 打开面板
- **WHEN** 会话空闲且模型支持思考等级，用户打开模型入口
- **THEN** 面板上方显示模型列表且当前模型被选中，下方显示「默认」和模型支持的英文等级滑块

#### Scenario: 拖动滑块并松手
- **WHEN** 用户把滑块从「默认」拖到 `high` 后松手
- **THEN** 拖动过程中界面预览 `high`，松手后只调用一次思考等级切换接口并更新会话等级

#### Scenario: 调整失败回滚
- **WHEN** 思考等级切换接口返回错误
- **THEN** 滑块恢复到原档位并显示错误提示

#### Scenario: 会话不可调整
- **WHEN** 会话只读、正在执行、启动中或已退出
- **THEN** 模型和思考等级控件不可用

#### Scenario: 模型不支持思考等级
- **WHEN** 当前模型不支持思考等级或等级列表为空
- **THEN** 面板不显示思考等级滑块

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

### Requirement: Agent 特权命令通过 TaskAI 界面授权

TaskAI MUST 为 Agent 进程提供 pkexec 兼容的授权命令；Agent 调用 `pkexec` 或 `taskai-pkexec` 时，TaskAI MUST 在发起请求的 Agent 会话聊天记录中，以类似提问卡片的内嵌卡片显示密码授权提示（MUST NOT 使用独立弹窗），并标明 Agent 类型、任务和会话信息；如果当前不在该会话，界面 MUST 自动切换到该会话。授权后 MUST 使用本机 `sudo` 以目标用户身份执行命令。内嵌授权卡片 MUST 展示将要执行的命令并支持授权和取消。密码 MUST 只用于本机 sudo 认证，MUST NOT 写入 TaskAI 事件、回放、聊天历史、日志或本地存储，MUST NOT 传给 Agent 进程或大模型。密码错误 MUST 允许重新输入；用户取消、等待超时或 sudo 不可用时 MUST 返回失败并停止执行。

#### Scenario: 授权成功执行命令

- **WHEN** Agent 调用 `pkexec whoami`，用户在授权提示输入正确的系统登录密码
- **THEN** TaskAI 在本机验证密码后以 root 执行命令，命令输出返回给 Agent，命令退出码一致

#### Scenario: 在发起请求的 Agent 会话中显示授权

- **WHEN** 某个 Agent 会话调用特权命令，而用户当前正在查看其他会话或页面
- **THEN** 客户端自动切换到该 Agent 会话的聊天页面，并在聊天时间线中内嵌显示包含 Agent、任务、会话和命令的密码授权卡片

#### Scenario: 密码不进入事件和历史

- **WHEN** 用户通过授权提示提交密码
- **THEN** 密码只通过响应接口传给本机授权进程，不出现在事件数据、回放、Agent 原生聊天记录、TaskAI 日志或本地存储中，也不写入 Agent 进程标准输入

#### Scenario: 密码错误重试

- **WHEN** 用户输入的密码验证失败
- **THEN** 当前授权提示结束，命令发起新的授权提示并显示密码错误信息，用户可重新输入密码

#### Scenario: 取消或超时终止命令

- **WHEN** 用户在授权提示点击取消，或长时间没有响应导致超时
- **THEN** 授权命令返回失败并终止本次执行，不运行目标命令

#### Scenario: 仅限 Agent 会话授权

- **WHEN** 在不是由 TaskAI Agent 会话启动的进程中使用该授权命令
- **THEN** 命令返回明确错误，不弹出授权提示，不执行目标命令

#### Scenario: 无密码 sudo 直接执行

- **WHEN** 本机 sudo 配置允许当前用户无密码执行目标命令
- **THEN** 命令不弹出密码提示，直接通过 sudo 执行并返回结果
