# Design

## Context

见 `proposal.md` 的 Why。当前实现分为几处：

- 前端 `App.tsx` 的 `agentSessionTitleFromMessage` 在首次发送消息时把文本截断成 40 字并写入会话记录和 localStorage 的 `title`，之后不再更新。
- 显示优先级是 `alias`（手动标题）> 本地 `title` > 原生标题，导致旧的占位标题会盖住原生标题。
- 后端 `internal/agent/history_claude.go` 已经能读取 Claude JSONL 的 `custom-title`、`ai-title`、`summary`；`history_codex.go` 只读取第一条用户消息，尚未读取 Codex 线程名。
- Claude 以 `-p --input-format stream-json --output-format stream-json` 运行，可接收控制请求；实测 2.1.347 的 `sdk-cli` 会话不会自动写 `ai-title`，但发送 `generate_session_title` 控制请求可以返回标题并写入会话记录。
- Codex 以 `codex app-server` 运行；`thread/start`、`thread/resume` 返回线程对象，协议支持 `thread/name/set` 和 `thread/name/updated` 通知，线程名会写入 `~/.codex/session_index.jsonl`。app-server 本身不自动生成线程名；Codex 终端界面是客户端开临时线程、让模型按结构化输出生成标题后再调用 `thread/name/set`。

约束：不新增数据库和持久化文件；不修改任务与设置数据；标题生成不能阻塞聊天回合；需要兼容 Linux、Windows、macOS 和旧版本 CLI。

## Goals / Non-Goals

**Goals:**

- 明确区分"用户手动标题"和"自动标题"，手动标题清空后可以回退到自动标题。
- 后端负责触发和读取 Claude/Codex 的自动标题，前端只负责展示和保存。
- 自动标题生成失败时不影响会话状态和用户输入。

**Non-Goals:**

- 不把用户手动标题写回 Claude/Codex 会话记录。
- 不跟随每个回合重复生成标题。
- 不为所有历史会话批量生成标题，只在恢复读取或后续回合触发。
- 不修改任务/设置持久化结构，不处理非 Claude/Codex 代理。

## Decisions

### 决策 1：标题字段和优先级

- `alias` 继续只表示用户手动标题，仅保存在 TaskAI 本地。
- `title` 表示自动标题；自动标题未生成时前端显示中性的“新会话”占位，不把第一条消息当作标题。
- 统一显示顺序：`alias`（非空）> `title`（自动标题）> 中性未命名占位。
- 后端 `SessionInfo` 增加可选的 `title` 字段，启动或恢复会话时带回从原生记录读到的标题；前端恢复会话时用后端返回的标题覆盖本地保存的旧占位标题，但不会覆盖 `alias`。
- 旧版本 localStorage 里的 `title` 无法区分来源，按"占位标题"处理：有原生标题时被覆盖；只有确实没有原生标题且尚未生成时才继续展示。

### 决策 2：Claude 标题读取与生成

- 已有标题：复用 `history_claude.go` 的标题读取逻辑（`custom-title` > `ai-title` > `summary`），在会话启动、恢复和保存检查时读取；有标题就直接使用，不再发控制请求。
- 自动生成：发送首条用户消息后，如果没有已有标题、尚未成功生成，发控制请求 `generate_session_title`，参数 `description` 传首条用户消息（少于 10 个字符时补充“用户发送的消息内容：”前缀，避免 Claude CLI 直接返回空标题）和 `persist: true`，让 Claude 自己生成并写回会话记录。
- 控制请求按 `request_id` 记录待处理状态；`control_response.response.title` 非空即成功。返回空、超时（如 30 秒）或错误时清掉进行中状态，安排有限次自动重试；后续回合结束时继续重试。
- 一旦成功标记该会话标题已确定，后续回合不再请求。Claude 在会话文件里追加的 `ai-title` / `custom-title` 也可以通过已有历史读取在恢复时采用。
- 选择该方案而不是 TaskAI 自己拼提示词：标题由 Claude 自己生成，符合需求，且复用 CLI 已有的会话记录和恢复列表展示。

### 决策 3：Codex 标题读取与生成

- 已有标题：启动/恢复线程时读取返回线程对象的 `name`；同时处理 `thread/name/updated` 通知（其他客户端或 TaskAI 改名时更新）。历史列表读取 `$CODEX_HOME/session_index.jsonl`（默认 `~/.codex/session_index.jsonl`），按线程 ID 取 `thread_name`，没有时才回退第一条用户消息。
- 自动生成：发送首条用户消息后，如果线程没有名字且未成功生成，复用与 Codex 终端界面相同的流程：
  1. 在当前 app-server 进程上创建临时隐藏线程（`thread/start` 带 `ephemeral`）。
  2. 用该线程当前模型调用 `turn/start`，`outputSchema` 限定为 `{title: string, minLength: 1, maxLength: 36}`，提示词使用与 Codex 终端界面相同的标题指令（单行、祈使句、尽量 5 个词内、使用用户语言）。
  3. 从 `item/completed` 的代理消息里解析 `{title}`，调用 `thread/name/set` 写回原线程，再清理临时线程（unsubscribe/delete）。
  4. 所有临时线程通知按 `threadId` 过滤，不能混入主会话时间线。
- 失败、超时或解析失败时清理临时线程并清除进行中状态，后续回合重试；写回成功后 `thread/name/updated` 也会触发标题更新。
- 不修改主线程消息，避免把标题提示词写进用户对话。

### 决策 4：标题事件与前端更新

- 后端新增统一事件 `session.title`（数据包含 `title`），通过现有 `task-agent:event` 通道推送。
- 前端 `applyAgentSessionEvent` 只更新 `title`，不改变 `state`、`status`、消息条目和选中状态；`applyAgentSessionEventToSessions` 的必要重渲染逻辑不改。
- 事件到达后现有防抖保存逻辑把 `title` 写入 localStorage 历史元数据；用户手动标题仍保存在 `alias`。
- 启动恢复时优先采用 `SessionInfo.title`，没有时再使用本地保存的标题作为占位；之后收到事件继续更新。
- 迟到结果处理：后端在生成完成时检查会话是否已关闭或已有新状态，关闭则丢弃；前端对已不存在的 `sessionId` 按数组 map 自然忽略。

### 决策 5：手动重命名与清空

- 手动重命名继续只修改 `alias`，不调用 Claude/Codex 的改名接口。
- 清空手动标题（提交空字符串）时写入 `alias: undefined`，界面立即按优先级回退到已生成的 `title`；自动标题生成不受 `alias` 是否存在影响，因此清空后通常已经可用。

## Risks / Trade-offs

- [CLI 内部协议变化] Claude 控制请求和 Codex app-server 方法都不是公开稳定协议 → 把协议交互隔离在各自代理文件中，所有失败只记录日志并保留占位，不影响聊天主流程；测试覆盖超时和错误响应。
- [Codex 临时线程干扰主会话] 临时线程的通知可能混入主会话 → 按 `threadId` 过滤事件，临时线程使用 `ephemeral`，结束必须清理；测试使用 fake app-server 验证过滤和清理。
- [额外模型调用] Codex 和 Claude 标题生成各多一次小模型请求 → 只在发送首条消息后触发一次，成功后不再重试；Claude 失败时自动重试有限次数，并在后续回合结束后继续重试。
- [旧本地标题迁移] 旧 `title` 与自动标题同字段 → 恢复时以 `SessionInfo.title` 和标题事件覆盖占位，规格和前端测试覆盖该场景。
- [平台差异] Codex 索引路径和 Claude 项目目录在 Windows 上大小写和分隔符不同 → 复用现有配置目录解析和 `sameHistoryText` 逻辑。

## Migration Plan

- 无需数据库迁移；旧 localStorage 数据直接兼容，旧 `title` 只作为占位。
- 已存在的历史会话在下次打开或后续回合时更新标题；Claude/Codex 已有的原生标题会被直接采用。
- 回滚时删除新事件处理即可，原有 `title`/`alias` 字段仍可用。
