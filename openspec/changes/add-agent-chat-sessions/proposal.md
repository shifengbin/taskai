# Proposal

## Why

TaskAI 已经能在启动时检测 `codex` 和 `claude` 并自动加入任务菜单，但点击后只能打开内嵌终端运行 TUI。用户希望在应用内直接与 agent 对话，使用斜杠命令和 skill、附带文件、查看工具执行过程并控制权限，而不必在终端里阅读 TUI。

另外，启动检测可能因为系统 PATH、安装方式或检测时机找不到代理命令，用户需要在菜单设置中自建代理聊天入口；菜单顺序目前只能用上移/下移按钮调整，拖动操作更直接。

## What Changes

- 新增任务菜单项类型 `agent-chat`，带 `agent` 字段（`claude` 或 `codex`）。自动检测项从命令项迁移为聊天项；用户自建的命令项保持原行为。
- 允许用户自建 `agent-chat` 菜单项：菜单编辑器在启动命令为 `claude`/`codex` 或路径最后一段匹配时提供“设为代理聊天”；自建项保留启动命令，会话启动和恢复使用该命令。已有同代理自建聊天项时不再自动补充自动项。
- 任务菜单设置支持拖动排序，并保留上移/下移按钮；拖动只修改未保存的草稿，保存后生效。
- **BREAKING**：旧版本 TaskAI 不认识 `agent-chat` 类型，降级到旧版本后可能无法加载任务菜单设置。
- 新增后端 agent 会话管理：
  - Claude 使用常驻子进程和 stdin/stdout 的 stream-json 协议。
  - Codex 使用 `codex app-server` 子进程和 JSON-RPC 协议。
  - 每次选择菜单项创建新的聊天会话；同一任务和同一 agent 允许多个会话，关闭后再次选择创建新会话。
  - 两种协议归一化为统一事件，通过 Wails 事件推送给前端。
- 新增前端聊天窗口：Markdown 渲染、工具调用卡片、思考过程折叠、文件修改摘要、自动滚动、中文输入法处理和会话状态。
- 新增输入消息队列：回合执行中可继续输入并排队，会话空闲时自动按顺序发送；发送前可以编辑文字或删除。
- 新增 `/` 命令与 skill 面板：Claude 展示 CLI 返回的原生命令和 skill；Codex 展示 `skills/list` 的 skill，并提供 `/new`、`/compact`、`/stop` 三个应用级命令。
- 新增附件：支持图片、文本/代码文件和 PDF，其他文件按路径引用；任务工作目录内的文件直接引用，目录外文件复制到会话临时目录并在会话结束时清理。
- 新增权限模式：设置中提供全局默认值（跳过权限或需要审批），聊天窗口可按会话临时切换；审批模式提供允许一次、本次会话始终允许、拒绝并继续、拒绝并中断四种操作。
- 聊天记录和打开中的会话保存在本地，退出后重新打开可以恢复聊天记录并继续对话；聊天窗口仍显示会话 ID。
- 任务结束和应用退出时先关闭 agent 进程，再执行工作目录清理。

## Capabilities

### New Capabilities

- `agent-chat-sessions`: 定义 agent 聊天会话的创建、恢复、启动命令、Claude 和 Codex 协议适配、统一事件、权限模式切换、审批请求、进程生命周期和错误处理。
- `agent-chat-window`: 定义聊天窗口的消息展示、Markdown 渲染、工具卡片、命令与 skill 面板、附件输入、滚动和会话状态显示。

### Modified Capabilities

- `detected-agent-task-menus`: 自动检测项从“显示终端的命令项”改为“代理聊天项”，并定义旧自动项迁移、删除记录、用户自定义命令保留、用户自建聊天项、自动补充去重以及点击执行行为。
- `configurable-system-task-menu-labels`: 任务菜单管理增加拖动排序，保留上移/下移按钮。

## Impact

- 后端：新增 `internal/agent`；修改 `app.go`、`internal/settings`、`internal/storage`、`internal/lifecycle`；新增 Wails 绑定和 agent 事件；代理会话支持自定义启动命令。
- 前端：新增 `AgentChatView`、聊天时间线、命令/skill 面板、附件输入；修改 `TaskTree`、`App.tsx`、`types.ts`、`api.ts`、菜单编辑器、聊天历史和打开会话状态；新增 `react-markdown`、`remark-gfm` 依赖。
- 数据：任务菜单设置新增 `agent-chat` 类型和 `agent` 字段，自建聊天项额外保存启动命令；新增“代理聊天默认权限模式”设置；聊天记录、打开会话列表、启动命令和上次选中的会话保存在前端 localStorage，任务和设置不涉及数据库查询或索引。
- 平台：覆盖 Linux、macOS 和 Windows；Windows 需要隐藏子进程控制台，并处理通过 `.cmd` 安装的 CLI。
- 不修改其他项目。
