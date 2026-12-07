# Design

## Context

现在的代理聊天历史是 TaskAI 自己维护的一套数据：`agent-history.ts` 把 `AgentChatItem` 写进 localStorage，最多 200 条，启动时用它填充时间线，并用 `suppressAgentEvents` 屏蔽 CLI 在恢复时的历史回放。Claude/Codex 自己其实已经保存了完整会话记录，但 TaskAI 没有读取。

同时，聊天窗口和任务菜单已经建立了这些前提：

- 代理进程统一在 `taskOperationDirectory`（有生命周期链时是任务工作目录，否则是 Home）启动。
- 每个会话用 `sessionRef` 对应 Claude 的 session ID 或 Codex 的 thread ID。
- `/resume` 对话框已存在，但目前只列出 localStorage 里的历史。
- 输入框的粘贴处理会把任何绝对路径当附件，导致文件夹路径被拒绝后文本也丢失。

约束：项目没有数据库，只有本地 JSON 持久化；应用需要同时支持 Linux、Windows、macOS；Claude/Codex 的记录格式是它们自己的内部格式，不是公开协议。

## Goals / Non-Goals

**Goals:**

- 以 Claude/Codex 原生会话记录作为聊天内容和恢复的唯一来源。
- 只列出并恢复与任务操作目录相同的会话。
- 完整读取历史，不按固定条数截断；界面可以分批加载。
- localStorage 只保存会话元数据和打开状态，不保存聊天内容。
- 修复粘贴文件夹路径不生效的问题。

**Non-Goals:**

- 不恢复其它目录的会话。
- 不解析 Cursor 等其它编辑器或客户端的专有历史格式。
- 不处理多 profile、多配置目录（第一版只支持默认 Home 和环境变量指定的目录）。
- 不自动迁移 Codex provider 不匹配的会话。
- 本期不支持 Codex 的 `.zst` 压缩 rollout（当前环境没有这类文件）。

## Decisions

### 决策 1：原生记录是聊天内容的唯一来源

聊天窗口的历史条目改为从 Claude/Codex 记录读取，localStorage 不再保存 `items`。恢复时如果原生记录不存在，就跳过该会话，不做本地内容兜底。

替代方案：继续用 localStorage 作为兜底。被否决，因为用户明确要求“有记录才能选，没有就不能选”，而且两份数据会不一致，200 条上限也无法满足完整历史。

替代方案：把完整记录复制一份到应用数据目录。被否决，因为这会重复存储，而且仍然要跟随 CLI 格式变化。

### 决策 2：目录匹配

Claude：

- 会话文件位于 `~/.claude/projects/<项目文件夹>/<session-id>.jsonl`。
- 项目文件夹名是会话工作目录经过 Claude 的 slug 规则转换：逐 UTF-16 单元处理，字母和数字保留，其它字符替换为 `-`。
- 用任务操作目录计算 slug，只扫描对应的项目文件夹。路径超过 200 字符时，扫描项目文件夹名以 slug 前 200 字符开头的目录，再读取记录里的 `cwd` 确认。
- 会话被 Claude 的 `/cd` 移动到别的目录后，文件会移动到新目录对应的项目文件夹；以文件当前所在的项目文件夹为准，和 Claude 自己 `--resume` 的查找目录一致。

Codex：

- 扫描 `~/.codex/sessions/**/rollout-*.jsonl` 和 `~/.codex/archived_sessions/**`。
- 读取第一行 `session_meta` 的 `cwd`，和任务操作目录做规范化比较（解析符号链接、清理路径；Windows 下忽略大小写）。
- 同一 thread 的多个 rollout 按 `session_id` 分组，按时间合并。

配置目录：优先使用 `CLAUDE_CONFIG_DIR`、`CODEX_HOME` 环境变量，否则使用 `os.UserHomeDir()` 下的 `.claude`、`.codex`。

### 决策 3：后端负责发现和解析

新增 `internal/agent/history`（或 `internal/agent` 内的独立文件），由 Go 负责文件扫描、格式解析和条目构造。不把文件读取放到前端，也不复用代理事件流。

替代方案：让 CLI 在恢复时回放历史事件，前端直接消费。被否决，因为回放内容受 CLI 版本和恢复模式影响，且现有 `suppressAgentEvents` 正是为了避免重复；历史展示不应依赖回放的完整性。

替代方案：前端通过 Wails 读原始文件再解析。被否决，因为前端没有文件系统访问能力，跨平台路径处理也会分散到两层。

### 决策 4：数据模型与分页

后端返回两类数据：

- `ExternalSessionSummary`：`agent`、`sessionRef`、`cwd`、`title`、`updatedAt`。
- `HistoryPage`：`items`（与前端 `AgentChatItem` 对齐的结构）、`nextCursor`、`hasMore`。

分页按条目序号：后端一次性解析并缓存完整条目，前端先取最近一页（默认 100 条），点“加载更早”再取下一页。缓存按文件路径、大小和修改时间失效；会话关闭后释放。

标题优先级：TaskAI 别名（localStorage 元数据）> CLI 自带标题 > 第一条用户消息。列表按最后活动时间从新到旧排序。

条目字段沿用现有聊天模型：`user`、`assistant`、`reasoning`、`tool`、`question`、`error`。历史里不保存审批/问题的交互中状态；`AskUserQuestion` 可以根据工具输入和结果重建为已提交的问题卡片。

### 决策 5：Claude 解析规则

逐行读取 JSONL，忽略无法解析的行：

- `user` 且内容为 `tool_result`：把结果关联到对应 `tool_use_id` 的工具条目，标记成功或失败。
- `user` 的普通文本：用户消息。
- `assistant` 的 `text`：助手消息；`thinking`：思考过程；`tool_use`：工具条目，保留名称、输入、diff 信息。
- 跳过 `isSidechain`（子代理）和 `isMeta`（系统注入）的行。
- 标题读取 `ai-title`、`custom-title`、`summary`。
- `relocated` 行表示会话被 `/cd` 移动，以文件当前项目文件夹为准。
- 没有对应结果的工具在末尾标记为中断，避免显示成永远执行中。

Claude 的 fork/分支会话可能共享消息 UUID；第一版按文件列举，后续再按 UUID 去重。

### 决策 6：Codex 解析规则

逐行读取 rollout，忽略无法解析的行：

- `session_meta`：会话 ID、cwd、时间、provider。
- `turn_context`：模型和 cwd。
- `response_item`：
  - `message` 且角色为 `user`/`assistant`：消息条目，跳过 `developer`/`system`。
  - `reasoning`：思考过程。
  - `function_call`、`custom_tool_call`：工具条目，用 `call_id` 关联。
  - `function_call_output`、`custom_tool_call_output`：补充工具输出和成功/失败状态。
- `event_msg` 的 `token_count`、`task_started`、`task_complete` 等内部事件不展示；`item_completed` 只用于补充工具退出码等展示信息，避免和 `response_item` 重复。
- 同一 thread 的多个 rollout 合并后按时间排序。

### 决策 7：去重

- 以 `sessionRef` 作为会话身份；列表里同一 `sessionRef` 只出现一次。
- 已经在 TaskAI 中打开的会话不再出现在 `/resume` 历史列表。
- localStorage 里的别名/标题按 `sessionRef` 匹配到原生会话；没有原生记录的元数据不再展示。

### 决策 8：恢复流程

选择历史会话后：

1. 读取第一页历史，失败则显示错误，不继续。
2. 调用现有 `ResumeAgentChat`，传入同一个 `sessionRef` 和任务操作目录，不新建会话。
3. 成功：创建会话记录，用第一页填充时间线，后续消息走现有事件流。
4. 失败：界面显示原始错误，并保留只读的历史预览；提供“重试恢复”，不静默新建会话或切换代理。

启动恢复：读取打开状态，对每个会话先检查原生日志是否存在；存在才恢复，不存在则跳过并从打开状态中移除。启动时只读第一页，避免一次解析大量历史。

### 决策 9：localStorage 只保留元数据

`AgentHistoryRecord` 去掉 `items`：

- 保留 `alias`、`title`、`command`、`mode`、`updatedAt`。
- `agent-session-state.ts` 继续保存打开/选中的会话。
- 停止写入新的聊天条目；旧版本留下的 `items` 键不主动删除，作为回滚空间，但代码不再读取。
- 不修改任务和设置的持久化文件。

### 决策 10：粘贴路径

新增一个轻量的后端检查绑定，例如 `CheckAgentAttachmentPaths(paths)`，返回每个路径是普通文件、文件夹还是不存在，同时返回文件大小。

前端粘贴时：

1. 用现有逻辑从 `text/uri-list`、`text/plain` 和原生剪贴板提取候选路径。
2. 普通文件的路径交给现有附件添加接口。
3. 文件夹或不存在的路径不调用附件接口，直接把对应的原始文本插入输入框，因此不会出现“附件不是普通文件”的错误卡片。
4. 普通文件附件失败（超限、复制失败）时保留现有错误提示，并把该路径文本插入输入框。
5. 多路径时逐个处理，文件和文本分别保留。

替代方案：捕获附件接口的错误后把所有文本插回输入框。被否决，因为会在聊天气泡里留下误导性的附件错误卡片，而且无法区分真正的附件失败。

### 决策 11：绑定与模块边界

新增 Wails 绑定：

- `ListAgentSessionHistory(taskID string) ([]agent.ExternalSessionSummary, error)`
- `ReadAgentSessionHistory(taskID, agentKind, sessionRef, cursor string) (agent.HistoryPage, error)`
- `CheckAgentAttachmentPaths(paths []string) ([]agent.AttachmentPathCheck, error)`

目录解析统一使用 `taskOperationDirectory`，避免前端和任务生命周期各自计算目录。

### 决策 12：测试策略

- 后端用固定 fixture 覆盖 Claude JSONL 和 Codex rollout 的发现、目录过滤、完整解析、工具结果、标题、多 rollout 合并和坏行跳过。
- 前端覆盖 `/resume` 列表、去重、分页加载、恢复失败只读预览和粘贴路径的多种组合。
- 目录匹配覆盖符号链接、相对路径写法、Windows 大小写和长路径。
- 用假 CLI 验证恢复使用原 `sessionRef` 和正确目录。

## Risks / Trade-offs

- [CLI 内部格式变化] → 只解析已知字段，未知行跳过，fixture 跟随实际记录更新；解析失败只影响对应会话。
- [Codex provider 不匹配] → `thread/resume` 失败时显示原始错误，保留只读历史，不自动迁移。
- [会话正在另一个 CLI 中使用] → 不检测进程锁，只在列表显示最后活动时间；用户自行判断。
- [大会话占用内存] → 流式解析后缓存条目，分页返回；超大会话首次读取可能较慢，但不会截断。
- [Claude fork/复制会话重复] → 第一版按文件列出，后续按 UUID 去重。
- [多配置目录/多 profile] → 第一版只支持默认 Home 和环境变量；用户在其它 profile 里的会话暂时看不到。
- [启动恢复变慢] → 只读取第一页，并保留现有的恢复数量上限（如果有）。
- [localStorage 旧条目] → 不再读取，保留一个版本用于回滚；后续版本再清理。

## Migration Plan

1. 老变更 `add-agent-chat-sessions` 已归档，主规格已落盘；本变更通过 MODIFIED 要求替换 localStorage 聊天记录规则。
2. 新版本停止写入聊天条目，旧 `items` 保留但不再读取。
3. 启动恢复先校验原生记录；缺失的会话从打开状态中移除。
4. 回滚：恢复旧代码即可继续读取旧条目（旧条目尚未删除）；新代码写入的元数据不影响旧版本。

## Open Questions

- 是否需要在后续版本支持 Codex `.zst` 压缩 rollout。
- Claude fork/复制会话的 UUID 去重是否需要尽快补上。
- 分页大小（默认 100 条）是否需要根据实际会话大小调整。
