# Design

## Context

- Claude Agent SDK 消息（`sdk-typescript.md`）：
  - `system/task_started`：`task_id`、`tool_use_id`、`description`、`subagent_type`、`task_type`、`is_backgrounded`、`parent_task_id` 等。
  - `system/task_progress`：`task_id`、`description`、`usage{total_tokens, tool_uses, duration_ms}`、`last_tool_name`、`summary`。
  - `system/task_updated`：`task_id`、`patch{status(pending/running/completed/failed/killed), description, error, is_backgrounded}`。
  - `system/task_notification`：`task_id`、`tool_use_id`、`status(completed/failed/stopped)`、`output_file`、`summary`、`duration_ms`、`usage`。
  - `system/background_tasks_changed`：`tasks[]`。
  - `tool_progress`：`tool_use_id`、`tool_name`、`parent_tool_use_id`、`elapsed_time_seconds`、`task_id`、`heartbeat`、`subagent_type`。
  - 子代理消息：`assistant`/`user`/`stream_event` 带 `parent_tool_use_id`；默认包含子代理的 `tool_use`/`tool_result`，开启 `--forward-subagent-text`（或 `CLAUDE_CODE_FORWARD_SUBAGENT_TEXT`）后包含文本和思考。以 `/skill` 启动的 forked skill 的 `parent_tool_use_id` 以 `forked-command-` 开头且没有对应的工具调用。
- Codex 0.179 schema：
  - `collabAgentToolCall` item：`tool`（spawnAgent/sendInput/resumeAgent/wait/closeAgent/sendMessage/followupTask/interruptAgent/listAgents）、`status`、`senderThreadId`、`receiverThreadIds`、`prompt`、`agentsStates`。
  - `subAgentActivity` item：`kind`（started/interacted/interrupted/completed）、`agentPath`、`agentThreadId`、`model`、`reasoningEffort`。
  - `item/commandExecution/terminalInteraction`：`itemId`、`stdin`。
- 当前代码：`claudeArguments` 未开启 `--forward-subagent-text`；`handleClaudeLine` 不处理任务类 system 子类型；`handleClaudeAssistant`、`handleClaudeStreamEvent`、`handleClaudeToolResult` 都忽略了 `parent_tool_use_id`。Codex `handleCodexItem` 未处理 `collabAgentToolCall`/`subAgentActivity`，`handleCodexNotification` 未处理 `terminalInteraction`。前端工具卡片没有嵌套子代理区域。

## Goals / Non-Goals

**Goals:**

- 后台任务和子代理状态以统一任务列表呈现在聊天页并可停止 Claude 运行中任务。
- 子代理消息按父工具归属展示，不污染主时间线。
- Codex 多代理工具调用和交互输入可见。
- PC、远程接口和 Android 端都能查看任务并停止 Claude 任务。

**Non-Goals:**

- 不做历史会话中的子代理过程恢复（现有文本通知卡片和历史恢复逻辑保持不变）。
- 不处理 Codex `process/spawn`、`process/outputDelta`、`process/exited`（TaskAI 未调用该接口）。
- 不做子代理消息的搜索、导出或单独会话视图。
- 不修改 `--forward-subagent-text` 之外的其他子代理配置（嵌套深度、并发等）。

## Decisions

### 1. 统一任务快照事件 `task.updated`

```text
TaskEntry {
  id, kind(subagent|background|workflow|other), description,
  subagentType?, status(pending|running|stopping|completed|failed|stopped),
  isBackgrounded, parentId?, toolUseId?, stoppable,
  summary?, error?, lastToolName?, tokens?, toolUses?, durationMs?,
  startedAt?, outputFile?
}
```

事件携带完整任务列表（最多 50 条，超出时丢弃最旧的已结束任务），前端替换 `chat.tasks`；回放按最后一条为准。任务 `id` 使用 Claude 的 `task_id` 或 Codex 的 `agentThreadId`。

- Claude 字段映射：`task_started` 新增/更新为 `running`；`task_progress` 更新 `tokens`、`toolUses`、`durationMs`、`lastToolName`、`summary`；`task_updated.patch` 更新状态（`killed` → `stopped`）、描述、错误、后台标记；`task_notification` 更新最终状态、摘要、耗时；`background_tasks_changed` 补充缺失任务，不删除仍可能完成的任务；`tool_progress` 按 `task_id` 更新任务，同时向对应工具发 `durationMs` 更新（前端 `updateTool` 增加 `durationMs` 合并）。
- Codex 映射：`subAgentActivity` 更新 `agentThreadId` 对应任务（started/interacted → running，completed → completed，interrupted → stopped）；`stoppable=false`。`collabAgentToolCall` 作为普通工具卡片（name=`subagent`，title 由 tool 与目标线程组成，状态按 inProgress/completed/failed/interrupted 映射），不进入任务面板。
- 所有新增通知解析失败调用跳过逻辑，不调用 `noteBadLine`。

### 2. Claude 子代理消息归属

- `claudeArguments` 增加 `--forward-subagent-text`。
- 解析 `stream_event`、`assistant`、`user` 外层或消息中的 `parent_tool_use_id`：
  - 非空时所有事件数据携带 `parentToolUseId`；`stream_event` 的 itemId 加前缀 `sub:{parent}:`，避免与主消息和不同子代理冲突。
  - 子代理的 `tool_use`/`tool_result` 仍发工具事件，但带 `parentToolUseId`；`user` 消息中非 `tool_result` 的文本块（子代理提示词）不显示。
  - `parent_tool_use_id` 以 `forked-command-` 开头的消息没有父工具调用，也按子代理事件推送。
- 前端 `applyAgentEvent` 对带 `parentToolUseId` 的消息/思考/工具事件，路由到父工具条目的 `subagentItems`（工具条目增加该字段）：
  - 父工具不存在时创建虚拟容器条目（id=parentToolUseId，name=`subagent`，标题区分“子代理”和“子代理技能”），并挂到时间线；收到对应 `task_notification`（`tool_use_id` 匹配）时更新虚拟容器最终状态。
  - 每个父工具的子代理过程最多保留 200 条，超出后截断并追加一条“内容已省略”提示，避免长对话内存膨胀。
- 工具卡片组件在 `subagentItems` 非空时显示可折叠的“子代理过程（N）”，展开后复用到嵌套的文本、思考和工具行渲染；默认折叠，出错项自动展开。

### 3. 任务通知卡片去重

- Claude `task_notification` 除了更新任务列表，还发 `notice` 事件（`noticeKind=task-notification`，带 taskId、status、summary、outputFile、durationMs）。
- 现有文本通知卡片（`<task-notification>` / `[SYSTEM NOTIFICATION - NOT USER INPUT]`）继续保留。前端追加通知卡片时按 `taskId + status`（无 taskId 时按原文摘要）检查已有通知，已存在则跳过，避免同一任务同时出现结构化与文本两条通知。

### 4. 停止后台任务

- 新增 Wails 方法 `StopAgentChatBackgroundTask(taskID, sessionID, taskID)` 与远程接口 `stopAgentChatBackgroundTaskAs`（校验会话归属）。
- Claude：在任务状态写入 `stopping` 并推送任务快照，发送 `stop_task` 控制请求（`task_id` 字段以真实 CLI 实测为准），用请求 ID 跟踪失败响应；超时（10 秒）或错误响应时恢复为 `running` 并发出错误提示。成功则等待任务更新或 `task_notification` 到达最终状态。
- CLI 返回“不支持”或任务已不存在时，将该任务标记为不可停止并提示用户；会话继续可用。
- Codex 任务 `stoppable=false`，前端不显示停止按钮，远程接口对 Codex 任务返回明确错误。
- Android：`Models.kt` 增加任务状态，`Reducers.kt` 处理 `task.updated` 与通知去重，聊天页复用面板组件样式展示任务和停止按钮；`RemoteApi` 增加停止接口。

### 5. 面板布局

- 在计划面板上方（时间线 → 任务面板 → 计划面板 → 执行状态 → 输入框）增加可折叠 `AgentTaskPanel`，标题显示“后台任务 运行中 N / 共 M”，列表显示状态图标、描述、类型、进度（token/工具次数/最近工具）、耗时、摘要或错误；运行中且可停止的任务显示停止按钮。
- 没有任务时隐藏；任务按会话保存在聊天状态中；详细与精简样式分别使用现有视觉体系。
- `conversation_reset`（`/clear`）移除已完成/已停止任务，保留运行中任务。

## Risks / Trade-offs

- [`--forward-subagent-text` 增加事件量] → 子代理内容只进入父工具嵌套区，并限制每个父条目 200 条；大文本沿用输出分块与截断规则。
- [`stop_task` 控制请求字段与真实 CLI 不一致] → 实现任务中先用真实 CLI 验证请求字段和错误响应格式，不一致时调整适配层；错误时回退状态并提示。
- [虚拟子代理容器没有完成事件（forked skill）] → 用 `task_notification.tool_use_id` 或任务列表变化补齐最终状态；找不到时保持运行态，用户可在任务面板看到实际状态。
- [通知卡片可能重复] → 结构化通知与文本通知按任务 ID + 状态去重，前端补充测试覆盖两种到达顺序。
- [Android 与远程接口改动面较大] → 仅新增停止接口与任务面板的最小展示，不改动现有会话与审批逻辑；补充归属校验测试。
