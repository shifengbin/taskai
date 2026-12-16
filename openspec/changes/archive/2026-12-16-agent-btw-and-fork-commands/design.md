# Design

## Context

见 `proposal.md`。当前实现的相关前提：

- `AgentChatView.tsx` 的命令面板由 `appCommands`（`resume`、`clear`，Codex 还有 `new`、`compact`、`stop`）和代理提供的 `session.commands`、`session.skills` 组成；应用级命令目前只在会话空闲时执行，其余命令作为普通消息发送。
- Claude CLI 的 `initialize` 响应不包含 `/btw` 和 `/fork`，它们属于终端本地命令；实测 Claude stream-json 控制协议支持 `side_question` 请求，空闲或执行中都可返回答案，参数为 `question` 和 `history`，返回 `response`，且不会写入主会话 JSONL。
- Claude CLI 支持 `--resume <旧ID> --fork-session --session-id <新ID>` 复制会话；实测在首个新消息前不会创建新的 JSONL 文件。
- Codex app-server 没有单独旁问接口，但 Codex 内部 `/btw`（`/side` 别名）通过 `thread/fork` 创建继承历史的临时侧边线程并注入边界说明实现；旁聊可读文件/只读检查、支持多轮，不污染主线程。
- TaskAI 一个任务可以同时打开多个代理会话，所有会话共用任务工作目录，会话可以在后台继续执行并接收统一代理事件。

## Goals / Non-Goals

**Goals:**

- `/btw` 在 Claude 中复用原生 `side_question`，在 Codex 中使用临时 fork 旁聊线程，两者都显示在抽屉面板且不污染主会话。
- `/fork` 在 Claude/Codex 中都创建同一任务下的独立后台会话，并支持可选首条指令和标题规则。
- 两个命令在会话执行中可用，不打断、不排队到当前回合。

**Non-Goals:**

- 不为 fork 会话创建额外 git worktree 或分支。
- 旁问历史不跨应用重启保留；不实现旁问面板的“发到主对话”操作；旁问面板只提供复制和“在后台确认”（创建 fork 会话）。
- 不把用户手动标题写回 Claude/Codex 原生记录。

## Decisions

### 决策 1：应用级命令和可用时机

- 命令面板中 `/fork` 和 `/btw` 对所有代理展示。`isAppLevelCommand` 将两者识别为应用级命令：所有代理都拦截，不作为普通消息发送。
- 允许 `/btw` 和 `/fork` 在会话 `idle` 或 `working` 时执行；其它应用级命令保持原来只在空闲时执行。执行 `/btw` 不写入主时间线、不进入消息队列、不中断当前回合；执行 `/fork` 不改变当前选中会话和当前回合。
- `/btw` 解析规则：`/btw` 后内容作为问题；无内容时仅打开面板或显示用法。
- `/fork` 解析规则：`/fork` 后的文本作为可选指令；无指令时创建空闲副本。

### 决策 2：Claude 旁问协议与面板状态

- 后端新增旁问接口（例如 `AskAgentSideQuestion(taskID, sessionID, question, history)`）按代理类型分发：Claude 通过已有控制通道发送 `control_request`：`subtype: "side_question"`，携带 `question` 和 `history`（前端传入之前保存的 `{question, response}` 列表）。
- 在 `handleClaudeControlResponse` 中按 `request_id` 关联旁问响应，成功返回 `response.response` 文本；`control_request_progress` 等系统消息忽略；错误、超时、`side_question_cancelled`、busy 只返回给这次旁问调用，不推送主会话错误事件，不改变主会话状态。
- 前端按会话 ID 在内存状态里保存旁问记录（仅在本次应用运行期间有效）；切换会话时只读取当前会话记录；会话关闭时清理。面板显示问题、答案和复制按钮；非等待中的条目提供“在后台确认”按钮，复用 fork 流程创建带工具的会话并发送包含问题和已有答案的确认指令；请求等待期间再次 `/btw` 提示等待。
- 旁问面板做成聊天区右侧的覆盖式抽屉，不压缩主工作区宽度，不写入 `AgentChatSession` 时间线和本地存储；`/btw` 不带问题且无历史时显示用法提示。
- Codex 旁问：通过现有 app-server 的 `thread/fork` 为当前线程创建临时旁聊线程（`ephemeral: true`、`sandbox: "read-only"`、`approvalPolicy: "never"`），附带 Codex 的侧聊边界说明；同一会话的多次 `/btw` 复用该线程；旁聊线程通知按 `threadId` 隔离，不进入主时间线。

### 决策 2.1：Codex 旁聊线程

- Codex 会话首次执行 `/btw` 且主线程已有对话时，在同一个 Codex app-server 上调用 `thread/fork` 创建 `ephemeral: true` 的临时旁聊线程，传入 `threadId`、`cwd`、`model`、`approvalPolicy: "never"`、`sandbox: "read-only"` 和包含边界说明的 `developerInstructions`，并复用该线程处理同一会话后续 `/btw`，实现多轮侧聊。
- 旁聊线程的 turn 通过 `turn/start` 发送；按 `threadId` 过滤旁聊通知，收集 `item/completed` 的最终 `agentMessage` 文本并等待 `turn/completed`，不让旁聊消息、工具事件或状态进入主会话事件流。超时后尝试 `turn/interrupt` 并返回旁问错误。
- 主会话没有消息或没有线程 ID 时提示先发送消息；旁聊线程只读沙箱允许读取/搜索文件和执行检查，不修改工作区，也不在主会话中弹出审批卡片。
- 旁聊线程只在本次应用运行期间存在；主会话关闭时随 app-server 进程一起释放，不写入主会话记录或历史列表。

### 决策 3：Fork 会话创建

- 新增 fork 接口（例如 `ForkAgentChat(taskID, sessionID)`），由后端读取源会话的代理、权限模式、模型、启动命令和工作目录，创建新的 TaskAI 会话记录并返回 `SessionInfo`；源会话和当前选中保持不变。
- Claude fork：为新会话生成新的 session ID，使用 `--resume <源sessionRef> --fork-session --session-id <新sessionRef>` 启动新进程；继承源会话的权限模式、模型和启动命令；重置自动标题和首次消息状态。
- Codex fork：在源 Codex 会话的 app-server 上调用 `thread/fork`（传入源 threadId、cwd、模型、权限/沙箱、非 ephemeral），拿到新线程 ID 后用现有 Codex 启动/恢复流程创建新的 TaskAI 会话；继承源会话的权限模式、模型和启动命令。
- 源会话没有可复制内容时（没有已发送消息/可读取对话记录）返回错误，不创建新会话；创建失败清理已启动的进程和会话记录。
- 新会话在任务树中作为独立会话行出现，当前选中会话不变；前端可复制当前已加载的时间线到新会话的初始聊天状态，后续消息走新会话事件流。若当前会话只加载了最近一页，复制内容也以已加载内容为准。

### 决策 4：Fork 指令和标题

- `/fork 指令`：新会话创建成功后，前端调用现有发送消息流程向新会话发送指令，不改变当前选中会话；新会话后台执行并触发自动标题生成（复用 Claude/Codex 现有标题生成逻辑，指令作为首条用户消息）。
- 不带指令：新会话保持空闲等待输入，不触发标题生成。前端计算标题：当前显示标题（alias 或自动标题）不是“新会话”时，新会话显示“原标题 副本”；当前显示标题是“新会话”时保持“新会话”。
- 新会话创建后，前端复制的聊天时间线只用于展示；新会话的原生记录由 CLI 负责复制，后续恢复仍以原生记录为准。

### 决策 5：并发和事件隔离

- 当前会话执行 `/fork` 时，复制的是当时已经写入会话记录的内容，不等待当前回合结束；当前回合继续执行，其后续事件仍只进入当前会话。
- 新会话使用独立的 TaskAI 会话 ID 和原生 session/thread ID，事件按 `sessionId` 分流，不复用源会话的 `SuppressAgentEvents` 状态；源会话的事件和未读状态不受 fork 影响。
- Codex thread/fork 在当前 app-server 上执行；新会话使用新进程恢复新线程，避免两个会话共享一个 app-server 进程的会话状态。

## Risks / Trade-offs

- [Claude fork 无指令时原生记录延迟创建] 实测新 JSONL 要到首次用户消息后才写入；若此时应用重启，新会话可能因没有原生记录而无法恢复 → 作为已知限制，带指令 fork 会在创建后立即产生记录；不额外写自定义存储兜底。
- [Codex thread/fork 行为需验证] 需要集成测试或手动验证 `thread/fork` 对活动线程的返回结构和历史持久化 → 实现时先用协议 schema/真实 app-server 验证再接入。
- [共享工作目录冲突] fork 会话和当前会话共用任务目录，可能同时修改同一文件 → 这是已确认的取舍，任务本身是隔离单位；后续如需隔离再引入 worktree。
- [旁问超时/并发] Claude 旁问可能返回 busy、超时或被取消 → 后端按请求 ID 隔离错误，前端面板显示失败，不污染主会话。
- [旁问历史仅内存] 应用重启后旁问历史和 Codex 临时旁聊线程清空 → 符合已确认范围，不写 localStorage 或任务文件。
- [Codex 旁聊工具权限] 旁聊线程使用只读沙箱且不弹出审批，无法在旁聊里改文件 → 与“只做非修改检查”的定位一致，需要修改时使用主会话或 `/fork`。

## Migration Plan

- 无需数据库或持久化文件迁移；新增 Wails 绑定后前端重新生成类型。
- 原有会话命令和会话恢复行为保持不变；没有旁问或 fork 操作时行为与现状一致。
- 回滚时移除新增命令、接口和面板即可，不影响已有会话和任务数据。
