# Design

## Context

TaskAI 目前已经在启动时检测 `codex` 和 `claude`，并把自动菜单项持久化到任务设置（`internal/settings/agent_task_menu.go`、`internal/storage/repository.go`）。点击这些菜单项统一走 `App.ExecuteTaskMenuCommand`（`app.go`），在任务操作目录创建 PTY 终端并运行 `codex --yolo` 或 `claude --dangerously-skip-permissions`。终端行显示在任务树下，主区域用 xterm 渲染；任务结束时由 `internal/lifecycle` 先关闭终端再清理工作目录。

本次要保留检测、菜单补充、删除记录和设置并发规则，只改变自动菜单项的类型和点击后的执行路径。两种 CLI 的协议能力已经在本机核实：

- Claude Code 2.1.336 支持常驻 `--input-format stream-json --output-format stream-json`，需要 `--verbose`，每个回合以 `result` 结束。
- Codex CLI 0.173.0 提供 `codex app-server`，支持 `initialize`、`thread/start`、`turn/start`、`skills/list`、审批请求和流式通知。

项目使用本地 JSON 持久化，没有数据库；聊天记录和打开会话状态保存在前端 localStorage。

## Goals / Non-Goals

**Goals:**

- 自动菜单项变成代理聊天入口，点击后在应用内打开聊天窗口。
- Claude 走常驻 stream-json 子进程，Codex 走 app-server JSON-RPC 子进程。
- 两种协议归一化为统一事件，前端只处理一套事件模型。
- 支持 Markdown、工具卡片、`/` 命令与 skill、附件、权限模式切换和审批卡片。
- 允许用户在菜单设置中自建代理聊天项，并保留自建项的启动命令。
- 任务菜单项支持拖动排序，同时保留上移/下移按钮。
- 每次选择菜单项创建新的聊天会话；同一任务同一代理允许多个会话。
- 任务结束和应用退出时可靠关闭代理进程。
- 退出后重新打开可以恢复退出前打开的聊天会话和消息，并继续对话。
- 不改变用户自建命令菜单和终端行为。

**Non-Goals:**

- 不做同一任务同一代理的会话自动复用、去重或自动清理。
- 不做模型选择、MCP 配置、子代理可视化等扩展功能。
- 不支持自建聊天项的额外命令行参数、环境变量或自定义工作目录；启动命令只替换可执行文件。
- 不改动终端 TUI 的启动参数和 xterm 行为。
- 不实现代码语法高亮。
- 不修改工作区外的其他项目。

## Decisions

### 决策 1：菜单项新增 `agent-chat` 类型并做一次性迁移

`TaskMenuItem` 增加：

```go
const TaskMenuItemKindAgentChat TaskMenuItemKind = "agent-chat"

type TaskMenuItem struct {
    // 现有字段保持不变
    Agent string `json:"agent,omitempty"` // "claude" 或 "codex"
}
```

自动项继续使用稳定 ID `auto.agent.codex` 和 `auto.agent.claude`，名称继续为 `codex`、`claude`，但 `Kind` 改为 `agent-chat`，并清空 `Command`、`Arguments`、`ShowTerminal`。

迁移只处理仍然匹配默认值的旧自动项：

- 稳定 ID 匹配；
- `Kind == command`；
- 命令分别为 `codex` / `claude`；
- 参数精确为 `["--yolo"]` / `["--dangerously-skip-permissions"]`；
- `ShowTerminal == true`；
- 没有前置或后置脚本。

满足条件时保留 ID、名称和位置，改为 `agent-chat`。用户改过其中任何一项时保留为普通命令项。删除记录 `dismissedAgentTaskMenuItemIds` 保持不变。

设置校验允许两个自动稳定 ID 和用户自建 ID 使用 `agent-chat`。自动 ID 的 `Agent` 由 ID 决定，并清空命令、参数、显示终端和脚本；自建 ID 必须提供 `claude` 或 `codex` 的 `Agent` 和非空启动命令，系统清空参数、显示终端和脚本。缺少名称、缺少代理类型或缺少启动命令时拒绝保存。这样既保留自动项的唯一语义，也允许用户在自动检测失败时手动补入口。

不采用“复用 `command` 类型加 `openMode` 字段”的方案，因为用户可以组合出“代理命令 + 聊天模式”的无效配置。也不采用“按稳定 ID 在执行时特判”的方案，因为设置界面仍会把自动项显示成普通终端命令，用户改“显示终端”开关或参数会产生矛盾。

**降级不兼容**：旧版本不认识 `agent-chat`，可能无法加载设置。迁移前先备份一份 `tasks.json`，并在迁移文档中说明回滚方式。

### 决策 2：每次选择菜单项创建独立会话

前端每次点击代理聊天菜单项都会调用 `StartAgentChat` 创建新的聊天会话；后端 `Manager` 允许同一任务同一代理同时存在多个会话。任务树按会话显示行，用标题或别名区分；关闭会话后再次点击菜单项创建新会话。恢复聊天会话时按保存的会话 ID 调用 `ResumeAgentChat`，不新建。

不采用“每个任务每个代理只保留一个会话”的方案。现有实现、后端测试和恢复流程都按多会话语义运行，强制复用会改变已经验证过的行为；用户在自建聊天项时也可能希望同一代理有多个入口。

### 决策 3：新增 `internal/agent`，按协议分文件，不建立复杂接口层

建议结构：

```
internal/agent/
  manager.go      // 会话注册、查找、关闭、任务/应用级清理
  session.go      // 单个会话的进程、stdin 写入、状态
  claude.go       // Claude 启动参数、输入消息、控制请求、stdout 解析
  codex.go        // Codex 启动、JSON-RPC 请求/通知、线程与回合
  events.go       // 统一事件类型和 JSON 载荷
  attachments.go  // 附件选择、复制、类型识别和发送内容构造
  process_unix.go // Unix 进程组和终止
  process_windows.go
```

考虑到项目对 Go 可读性的要求，不为两种代理建立多层 `Adapter` 接口。使用一个 `session` 结构保存公共字段，Claude 和 Codex 的差异放在各自的函数里；启动命令保存在 `Session.Command`，为空时使用代理默认命令。测试通过启动假的 CLI 脚本验证协议，而不是依赖接口 mock。

进程必须使用管道，不使用 PTY：

- PTY 会回显输入并混入控制序列，破坏 JSONL/JSON-RPC。
- stdout 用 `bufio.Reader.ReadBytes('\n')` 读取，避免 `bufio.Scanner` 默认 64KB 行上限。
- stderr 单独读取并保留最近若干行，用于错误提示。
- stdin 写入串行化，避免多行 JSON 交错。

### 决策 4：Claude 适配

启动参数：

```bash
claude -p \
  --input-format stream-json \
  --output-format stream-json \
  --verbose \
  --include-partial-messages \
  --permission-prompt-tool=stdio \
  --allow-dangerously-skip-permissions \
  --permission-mode <bypassPermissions|manual> \
  --session-id <uuid>
```

说明：

- `--verbose` 必需，否则 stream-json 输出模式直接报错。
- 始终加 `--permission-prompt-tool=stdio` 和 `--allow-dangerously-skip-permissions`，这样运行中可以在“跳过权限”和“需要审批”之间双向切换。跳过权限模式下不会产生审批请求。
- 命令行参数使用 `manual` 表示需要审批；控制消息里的 `set_permission_mode` 使用 `default` 表示同一模式。
- `--include-partial-messages` 用于打字机效果；完整 `assistant` 事件仍会到达，用作权威内容校正。
- `--session-id` 使用后端生成的 UUID，保存在内存中并显示在会话信息里。
- 自建聊天项保存了启动命令时，用该命令替换默认的 `claude` 可执行文件；协议参数保持不变。

会话启动后发送 `initialize` 控制请求，获取命令、skill、模型和账户信息；如果失败，回退到每个回合的 `system/init` 中的 `slash_commands` 和 `skills`。

输入消息：

```json
{"type":"user","message":{"role":"user","content":[{"type":"text","text":"..."}]},"uuid":"..."}
```

图片使用 `image` 内容块，base64 不带前缀；PDF 尝试 `document` 内容块，失败时降级为路径文本。

输出处理：

- `system/init`：刷新命令和 skill 列表；每个回合都会重新发送，按最新一条覆盖。
- `stream_event`：按 `message.id` 和内容块索引聚合文本、思考和工具参数增量。
- `assistant`：按内容块校正流式内容，避免重复显示。
- `user` 中的 `tool_result`：更新工具卡片状态和输出，不作为用户聊天消息显示。
- `result`：标记回合完成，读取 `is_error`、`subtype`、`usage`、`total_cost_usd` 等字段。
- `control_request` 的 `can_use_tool`：转换为审批事件。
- `control_response`：匹配 `request_id`，更新控制请求状态。
- `keep_alive`、未知 `system` 子类型：忽略。

中断使用 `{"type":"control_request","request":{"subtype":"interrupt"}}`；权限模式切换使用 `{"subtype":"set_permission_mode","mode":"..."}`。

### 决策 5：Codex 适配

启动 `codex app-server`（默认 stdio 传输）。进程继承本机配置和凭证，不做登录检测。自建聊天项保存了启动命令时，用该命令替换默认的 `codex` 可执行文件，仍然追加 `app-server` 参数。

握手：

1. 发送 `initialize`，`clientInfo` 为 `{name:"taskai", title:"TaskAI", version:<应用版本>}`。
2. 收到响应后发送 `initialized` 通知。
3. 调用 `thread/start`，传入 `cwd`、`approvalPolicy`、`sandbox`：
   - 跳过权限：`approvalPolicy: "never"`，`sandbox: "danger-full-access"`。
   - 需要审批：`approvalPolicy: "on-request"`，`sandbox: "workspace-write"`。
4. 调用 `skills/list`，传入任务目录作为 `cwds`。
5. 保存返回的线程 ID，后续回合复用。

每个用户回合调用 `turn/start`，`input` 数组按附件类型构造：

- 文本：`{"type":"text","text":"..."}`。
- 图片：`{"type":"localImage","path":"..."}`。
- skill：`{"type":"skill","name":"...","path":"..."}`。
- PDF 和其他文件：在文本中附绝对路径。

权限模式切换使用 `thread/settings/update`，修改 `approvalPolicy` 和 `sandboxPolicy`。该修改从后续回合生效；当前回合不受影响，界面需要提示。

审批请求是 app-server 发来的 JSON-RPC 请求：

- `item/commandExecution/requestApproval` → `accept` / `acceptForSession` / `decline` / `cancel`。
- `item/fileChange/requestApproval` → 同上。
- `item/permissions/requestApproval` → 返回授予的权限和 `turn` 或 `session` 范围。
- `item/tool/requestUserInput` → 返回问题答案。

事件来源包括 `turn/started`、`item/started`、`item/*/delta`、`item/completed`、`turn/completed`、`thread/tokenUsage/updated` 等。未知通知忽略。

### 决策 6：统一事件模型

后端定义统一事件，通过 Wails 事件 `task-agent:event` 推送：

```go
type Event struct {
    TaskID    string          `json:"taskId"`
    SessionID string          `json:"sessionId"`
    Agent     string          `json:"agent"`
    Type      string          `json:"type"`
    Data      json.RawMessage `json:"data,omitempty"`
}
```

事件类型和载荷：

| 类型 | 载荷要点 |
|---|---|
| `session.ready` | 模型、命令、skill、会话 ID、当前权限模式 |
| `session.state` | `starting`、`idle`、`working`、`exited` |
| `message.delta` | 消息项 ID、文本增量 |
| `message.completed` | 消息项 ID、完整文本 |
| `reasoning.delta` | 消息项 ID、文本增量 |
| `tool.started` | 工具项 ID、名称、输入摘要 |
| `tool.updated` | 状态、输出增量、进度 |
| `tool.completed` | 状态、完整输出、退出码、耗时、文件修改摘要 |
| `turn.started` | 回合 ID |
| `turn.completed` | 回合 ID、状态、错误、用量 |
| `approval.requested` | 请求 ID、类型、标题、详情、可用决策 |
| `question.requested` | 请求 ID、问题、选项 |
| `error` | 错误消息、可选的原始错误 |
| `exited` | 退出码、退出原因 |
| `commands.updated` | 命令和 skill 列表 |

大输出按不超过 64KB 切块推送；前端按顺序拼接。坏行跳过并计数，连续 10 行或累计 100 行坏行时终止会话。

### 决策 7：前端状态与界面

新增会话记录类型：

```ts
interface AgentSessionRecord {
  id: string
  taskId: string
  agent: 'claude' | 'codex'
  state: 'starting' | 'idle' | 'working' | 'exited'
  status: 'idle' | 'working' | 'unread' | 'error'
  sessionRef?: string
  mode: 'bypass' | 'approval'
}
```

`App.tsx` 维护 `agentSessions` 和按会话 ID 索引的聊天状态。事件监听放在 `api.ts` 的 `onAgentEvent`，更新聊天状态。只有当前选中的会话渲染聊天窗口，其他会话保留状态但不渲染大列表。

任务树增加聊天会话行，与终端并列；选中会话时清除终端选中，选中终端时清除会话选中。主区域优先级为：聊天会话、终端、任务详情。

聊天窗口使用 `react-markdown` + `remark-gfm`，不渲染原始 HTML；代码块使用现有等宽字体，提供复制按钮，暂不做语法高亮。工具卡片、思考过程、文件修改摘要按规格折叠。输入框用 `compositionstart` / `compositionend` 或 `nativeEvent.isComposing` 防止中文输入法误发送。

菜单编辑器在命令项的启动命令为 `claude`/`codex` 或路径最后一段匹配时显示“设为代理聊天”；点击后把草稿类型改为 `agent-chat` 并记录代理类型，保留命令文本。编辑已有自建聊天项时显示代理类型和启动命令，并提供“改回普通命令”；自动项只显示名称。

### 决策 8：权限模式与审批

设置新增：

```go
AgentChatPermissionMode string `json:"agentChatPermissionMode"` // "bypass" 或 "approval"
```

默认 `bypass`。旧设置缺少该字段时按 `bypass` 加载。聊天窗口头部的切换只修改当前会话内存状态，不写回设置。

审批卡片四个操作映射：

| 用户操作 | Claude | Codex 命令/文件 | Codex 权限请求 |
|---|---|---|---|
| 允许一次 | `behavior: allow` | `accept` | 授予本次权限，范围 `turn` |
| 本次会话始终允许 | `behavior: allow` + `updatedPermissions` | `acceptForSession` | 授予权限，范围 `session` |
| 拒绝并继续 | `behavior: deny`, `interrupt: false` | `decline` | 不授予权限，返回拒绝 |
| 拒绝并中断 | `behavior: deny`, `interrupt: true` | `cancel` | 不授予权限并中断 |

“始终允许”只影响当前会话，不写全局设置。关闭会话或任务结束时，未处理审批按“拒绝并中断”响应。默认不设置审批超时。

### 决策 9：附件

选择入口：

- 文件选择器：后端新增 `SelectAgentAttachments(taskID, sessionID)`，使用 Wails 文件对话框，多选，返回附件元数据。
- 拖放：前端通过 Wails `OnFileDrop` 获取路径，调用 `AddAgentAttachmentPaths(taskID, sessionID, paths)`。

类型识别按扩展名和内容嗅探分为图片、文本/代码、PDF、其他。限制建议：

- 每条消息最多 5 个附件。
- 单文件最大 20MB，总大小最大 50MB。
- 文本内联阈值 32KB。
- 图片预览上限 2MB，超过时只显示文件信息。

存储规则：

- 附件已经在任务操作目录内：直接引用原路径。
- 附件在任务操作目录外：复制到 `os.MkdirTemp("", "taskai-agent-<sessionID>-")`，会话关闭时删除。
- 会话启动时就创建该临时目录，并把目录传给 Claude 的 `--add-dir`；Codex 在审批模式下如果需要读取，会触发一次权限请求，用户可以允许。
- 应用启动时清理残留的 `taskai-agent-*` 临时目录。

发送规则：

- Claude：图片 base64 内容块；小文本作为文本块；PDF 尝试 document 块，失败降级路径；其他文件在文本中附路径。
- Codex：图片 `localImage`；skill `skill` 输入；其他文件在文本中附路径。
- 附件路径使用绝对路径，文本中以“附件：<路径>”单独一行列出。

移除未发送附件时，如果文件是复制的临时文件则删除；任务目录内的原文件不删除。

### 决策 10：生命周期集成

`internal/lifecycle` 当前注入一个只有 `CloseTask` 的关闭器。在 `app.go` 中注入组合关闭器：

```go
type taskSessionCloser struct {
    agents    *agent.Manager
    terminals *terminal.Manager
}

func (closer taskSessionCloser) CloseTask(taskID string) error {
    if err := closer.agents.CloseTask(taskID); err != nil {
        return err
    }
    return closer.terminals.CloseTask(taskID)
}
```

顺序是先代理、后终端，最后才允许工作目录清理。`app.shutdown` 和 `PrepareQuit` 增加 `agents.CloseAll()`。关闭会话时：

1. 如果有未处理审批，按拒绝并中断处理。
2. 发送中断或关闭 stdin。
3. 等待 3 秒。
4. 超时后强制终止进程。
5. 清理临时附件目录。
6. 发出 `exited` 事件。

### 决策 11：错误处理与终端退路

- 命令不存在、版本不支持、握手超时、认证或本机配置错误：会话标记异常，显示原始错误，提供重试。
- 自建聊天项的启动命令不存在、不可执行或与代理类型不匹配：沿用启动失败和协议错误处理，显示原始错误和重试，不静默改用默认命令或终端。
- 自动菜单项额外提供“用终端打开”，使用 `CreateCommandTerminal` 和代理默认参数（codex `--yolo`，claude `--dangerously-skip-permissions`）。
- 不静默降级为终端。
- 进程异常退出：保留已显示消息，显示退出码和重启入口。
- 协议坏行：跳过并记录；超过阈值终止。
- 未知事件：跳过。
- 附件读取失败：只拒绝该附件，不阻塞消息。
- 设置中的权限模式异常：回退为 `bypass`。
- 旧自动项迁移失败：保留为普通命令项，不阻止设置加载。

### 决策 12：平台和依赖

- Windows：使用 `internal/backgroundprocess.Configure` 隐藏控制台窗口。`.cmd`/`.bat` 形式的 CLI 通过 `cmd.exe /C` 启动，不使用交互式 Shell，避免启动脚本输出污染协议；`.ps1` 使用 `powershell -NoLogo -NoProfile`。
- Unix：直接执行 `exec.LookPath` 解析到的命令；为减少残留进程，可设置进程组并在关闭时终止整个进程组。
- 不通过配置的交互式 Shell 启动协议进程，避免 Shell 初始化输出混入 JSONL。
- 新增前端依赖 `react-markdown`、`remark-gfm`；不引入语法高亮库。
- Wails 绑定新增 agent 相关方法，修改后执行 `wails generate module` 并检查 `frontend/wailsjs/`。

### 决策 13：输入消息队列

回合执行中允许继续输入，但不能直接把消息交给 CLI；后端 `Session.Send` 在回合执行中会返回“回合正在执行”。因此队列放在前端 `App.tsx`，按会话 ID 保存，不新增后端接口：

- 队列项保存消息文字、已经构造好的 `parts` 和附件元数据。执行中按 Enter 或点击“加入队列”时，沿用空闲发送的 parts 构造规则；Codex 已匹配的 skill 保存为 skill 部分，附件按 ID 引用。
- 队列按先进先出排列，显示在输入框上方；发送前可以原地编辑文字（保留 skill 和附件部分），或删除整条消息。
- 自动发送时机由工具调用完成和会话状态变化驱动：每当收到一个 `tool.completed`，如果会话仍在执行中且队列非空，就取队首一条通过“立即发送”路径写入当前回合；会话从 `working` 变为 `idle` 时，再把剩余队首一条作为新消息发送。等待回答或审批时不发送。这样队列不必等整个回合结束，同时每个插入时机只发一条。前端用每个会话的发送中标记，避免同一时刻重复附加。
- 用户停止或回合报错后也会回到空闲，队列继续发送下一条；用户可以在消息发出前删除。
- 应用级命令（`/new`、`/compact`、`/stop`、`/resume`、`/model`、`/clear`）只在空闲时处理，执行中不会加入队列。
- 队列中的每条消息提供“立即发送”。前端调用新增的 `SteerAgentMessage` 绑定把消息直接交给当前会话，成功后从队列移除并追加到时间线；失败时保留并显示错误。
- 后端立即附加：
  - Codex 使用 `turn/steer`，携带当前 `threadId`、`expectedTurnId` 和与 `turn/start` 相同的输入项，消息插入正在执行的回合。
  - Claude 在回合执行中把用户消息写入 stdin，并带上 `priority: "next"` 和 `origin: {"kind":"human"}`。CLI 会在当前回合的下一个工具结果后读取；如果回合已经结束，则作为下一回合处理。后端根据结果里的 `queued_turn_count`（以及 `user_message_uuids`）判断是否还有排队消息，在此期间保持会话为执行中，避免当前回合的 `result` 让前端误以为已经空闲并提前自动发送下一条；`command_lifecycle` 作为旧版 CLI 的兜底。
  - 会话空闲时“立即发送”等同于普通发送。
- 发送失败时沿用现有错误卡片；消息已经显示在时间线中，队列不自动重试，避免失败循环。
- 关闭会话或结束任务时删除该会话的队列；队列不持久化，应用重启后丢失。

不采用“后端队列”方案，因为需要新增绑定、事件和附件生命周期处理，当前需求用不上；不把队列放在 `AgentChatView` 组件内，因为窗口按会话 ID 挂载，切换任务或会话会丢失队列。

### 决策 14：聊天记录持久化与启动恢复

聊天记录继续由 `agent-history.ts` 保存在 localStorage，按任务、代理和会话 ID 索引，最多保留 200 条消息并把未完成的工具标记为中断；每条记录同时保存启动命令，供 `/resume` 列表恢复时使用。新增 `agent-session-state.ts`，在同一个 localStorage 中保存退出前打开的会话列表和上次选中的会话：

- 每个打开会话保存任务 ID、代理、会话 ID、标题、别名和启动命令。
- 会话或选中项变化时立即保存；应用关闭前再保存一次，避免最后一次切换丢失。
- 启动加载任务后，逐个调用 `ResumeAgentChat` 恢复会话，传入保存的启动命令，用历史记录填充时间线，并选中上次选中的会话。
- 任务已删除、任务已完成或恢复失败的会话直接跳过，保留在 `/resume` 历史列表中，不阻塞启动。
- 恢复完成前不写打开会话状态，避免用启动时的空列表覆盖退出前的记录。
- 恢复的是聊天会话和消息，不恢复终端输出和界面布局。
- 最多恢复 20 个打开会话，避免异常数据导致启动时创建大量进程。

不把打开会话状态写入 `tasks.json`，因为它是界面运行状态而不是任务数据；不自动恢复终端输出，因为输出量不可控且与“继续对话”的目标无关。

### 决策 15：自建代理聊天菜单项与启动命令

`agent-chat` 菜单项继续使用现有 `TaskMenuItem`，自建项额外保存启动命令：

- 自建项：`ID` 使用现有自定义 ID 规则，`Kind = agent-chat`，`Agent` 为 `claude` 或 `codex`，`Command` 为非空启动命令；保存时清空 `Arguments`、`ShowTerminal`、`BeforeScript`、`AfterScript`。
- 自动项：稳定 ID 不变，`Agent` 由 ID 决定，`Command` 始终为空，启动时使用代理默认命令。

编辑器识别启动命令：

- 去掉首尾空格后等于 `claude` 或 `codex`，或路径最后一段（按 `/` 和 `\` 分割，忽略大小写，去掉 `.exe`、`.cmd`、`.bat` 扩展名）等于这两个名称时，显示“设为代理聊天（claude/codex）”。
- 点击后只修改草稿的 `Kind` 和 `Agent`，保留命令文本；对话框显示代理类型和只读启动命令，并提供“改回普通命令”。
- 保存时自建聊天项必须带非空命令；自动项忽略传入的命令。

启动和恢复：

- `App.StartAgentChat(taskID, agent, command)` 把命令传给 `agent.Manager.Start`；`ResumeAgentChat` 增加同样的命令参数。启动命令为空时使用 `claude` 或 `codex`。
- `Session.Command` 保存启动命令，`startAgentProcess` 使用它解析可执行文件；Windows 继续复用 `.cmd`/`.bat`/`.ps1` 包装处理。
- `SessionInfo.Command` 返回启动命令；前端把命令保存在聊天历史和打开会话状态里，重启恢复时继续传给 `ResumeAgentChat`。

自动补充去重：

- 启动检测补充自动项前，先检查设置中是否已有同代理的自建聊天项；有则跳过该代理的自动项。
- 自建命令项不影响自动项，保持现有“精确命令配置也追加聊天项”的行为。

不使用“只设置代理类型、启动仍用默认命令”的方案，因为无法解决代理命令不在应用 PATH 中的场景。不通过配置的 Shell 解析启动命令，因为 Shell 初始化输出可能污染 JSONL/JSON-RPC 协议；需要时填绝对路径或包装脚本路径。

示例：`/opt/claude/bin/claude` 作为自建项命令，启动参数仍由适配层追加 `-p --input-format stream-json ...`；如果该路径不存在，聊天窗口显示“找不到代理命令 /opt/claude/bin/claude”，用户可以重试或编辑菜单项。

### 决策 16：任务菜单项拖动排序

设置中的任务菜单列表复用生命周期命令链“执行顺序”已有的 HTML5 拖动方式：

- 每一行设置为可拖动，拖动开始时记录源索引，拖到目标行时把该项移动到目标索引。
- 保留上移/下移按钮，键盘操作和无障碍不受影响。
- 抽取 `moveTaskMenuItemTo(from, to)` 纯函数处理数组移动；拖动只修改 `settingsDraft.taskMenuItems`，点“保存”后才写入 `tasks.json`，取消对话框丢弃。
- 不引入 dnd-kit 等新依赖；不实现触摸拖动和拖动动画。

示例：`[编辑任务, 新增终端, claude, codex]` 中把 `codex` 拖到 `claude` 上，草稿变为 `[编辑任务, 新增终端, codex, claude]`；保存后右键菜单和任务操作下拉菜单按新顺序显示。

## Risks / Trade-offs

- [启动恢复会重新启动 CLI 进程] → 最多恢复 20 个打开的会话，逐个恢复；任务不存在、已完成或恢复失败的会话跳过，历史仍可在 `/resume` 中找到。
- [localStorage 可能被清理或不可用] → 恢复是便利功能，读取失败时按无历史启动，不影响新建会话。
- [自建聊天项的启动命令失效或路径变更] → 显示原始错误和重试；用户可以编辑菜单项、改回普通命令或删除自建项。
- [同一任务同一代理存在多个会话] → 任务树可能出现多个同名行，用标题或别名区分；恢复数量仍受 20 个上限限制。
- [自建聊天项阻止自动补充] → 自建项优先；删除自建项后，下次启动会按检测结果补充自动项。
- [菜单拖动误操作] → 拖动只改变未保存的草稿，取消设置对话框即可丢弃；上移/下移按钮保留。
- [自建启动命令使用相对路径] → 按应用进程环境解析，建议填写绝对路径；文档和编辑器提示中说明。

- [旧版本无法读取 `agent-chat` 设置] → 迁移前备份 `tasks.json`，文档说明回滚方式；升级前提示降级不兼容。
- [Claude 的 `--permission-prompt-tool=stdio` 是隐藏参数，未来版本可能变化] → 启动时检测握手结果，失败时提示升级或切换跳过权限；设计上把参数集中在 Claude 适配层。
- [Codex app-server 标记为实验性，协议可能变化] → 只依赖已确认的核心方法；未知通知忽略；解析失败不崩溃。
- [Codex 运行中切换权限模式只影响后续回合] → 界面明确提示，避免用户误以为当前回合已生效。
- [Approval 模式下 Codex 可能读不到任务目录外的临时附件] → 允许用户批准读取权限；如果实测仍不行，退路是把附件复制到任务工作目录下的隐藏目录。
- [Claude PDF document 块未实测] → 失败时降级为路径，不阻塞消息。
- [大输出占用内存和渲染性能] → 事件分块、卡片内部滚动、超长输出折叠；后续可加窗口化。
- [应用崩溃可能留下代理子进程] → 正常退出和任务结束都会关闭；崩溃场景作为已知风险，后续可用进程组或父进程退出信号增强。
- [GUI 启动时 PATH 可能少于交互 Shell] → 沿用现有启动检测规则；检测不到时用户仍可手动创建命令菜单或自建代理聊天项（填写绝对路径）。
- [Markdown 依赖增加打包体积] → 只引入必要依赖，不做语法高亮。
- [审批默认关闭（跳过权限）] → 与现有自动菜单项的信任级别一致；需要更严格控制的用户可在设置中改为需要审批。

## Migration Plan

1. 新版本加载设置时，对两个自动稳定 ID 执行迁移：匹配默认值的旧命令项转换为 `agent-chat`，其余保留。
2. 迁移前把当前 `tasks.json` 复制为带时间戳的备份文件，便于降级或回滚。
3. 启动同步只为缺失稳定 ID 的代理追加 `agent-chat` 项；已删除项和已有同代理自建聊天项继续跳过。
4. 用户自建命令菜单、自建聊天项、系统菜单、顺序和删除记录不变。
5. 聊天记录和打开会话状态不需要数据迁移；旧记录没有启动命令时按代理默认命令恢复。
6. 回滚：恢复迁移前的 `tasks.json` 备份，或手动删除 `agent-chat` 项并重新创建命令项；旧版本不应直接读取新设置。

## Open Questions

- Codex 审批模式的 `workspace-write` 沙箱是否能直接读取任务目录外的临时附件，需要在实现阶段用真实 CLI 验证；如果不行，按风险中的退路处理。
- Claude 的 PDF document 内容块是否在当前版本可用：已用真实 CLI 验证，自定义模型（`cc/deepseek-flash`）会在收到 document 块后挂起。实现按模型前缀判断，Anthropic 模型尝试 document 块，其他模型直接发送 PDF 路径，避免会话卡死。
- Codex `thread/settings/update` 在回合执行中调用时，具体从哪一步开始生效，需要在实现阶段用真实 CLI 确认；界面先按“后续回合生效”提示。
- 不同 CLI 版本的统一事件字段可能略有差异，归一化层需要保持宽松解析；具体字段在实现时以本机版本输出为准。
