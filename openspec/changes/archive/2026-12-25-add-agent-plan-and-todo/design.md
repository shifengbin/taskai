# Design

## Context

- Claude 文档（todo tracking / SDK 工具参考）：
  - 任务工具为 `TaskCreate`、`TaskUpdate`、`TaskList`、`TaskGet`；`TodoWrite` 是全量替换列表的旧式工具。
  - `TaskCreate` 输入 `{subject, description, activeForm?}`，结果包含 `{task: {id, subject, description?}}`（v2.1.317+ 带 description）。
  - `TaskUpdate` 输入包含 `taskId`、`status`（`pending`/`in_progress`/`completed`/`deleted`）、可选 `subject`、`description`、`activeForm`。
  - 新模型默认不提供这些工具，需要设置 `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` 或在 allowedTools 中列出。
  - `TodoWrite` 输入 `{todos: [{content, status, activeForm}]}`，全量替换。
- Codex 0.179 schema：
  - `plan` item `{id, type:"plan", text}`；`item/plan/delta` `{threadId, turnId, itemId, delta}`（experimental，完成内容以最终 item 为准）。
  - `turn/plan/updated` `{threadId, turnId, explanation?, plan: [{step, status}]}`，状态为 `pending` / `inProgress` / `completed`。
- 当前实现：Claude 的任务工具通过 `claudeToolCall` 变成普通工具卡；Codex 仅在 `plan` item 完成时发出 `tool.completed`（name=`plan`）。两者都没有计划状态。

## Goals / Non-Goals

**Goals:**

- 统一计划状态与事件，实时展示步骤/状态/说明/正文。
- Claude 会话启用任务跟踪工具并正确还原两种任务工具的数据流。
- Codex 计划步骤与流式计划正文实时可见。
- 历史会话打开时尽量恢复最终计划状态。

**Non-Goals:**

- 不做计划编辑、手动勾选或拖拽排序（只读展示）。
- 不实现 Claude plan 权限模式与 `ExitPlanMode` 审批交互（属于 `expand-agent-permissions-and-approvals`）。
- 不改 Codex 计划模式切换与 `collaborationMode` 配置。
- 不改 Android 界面（事件通道可复用，后续适配）。

## Decisions

### 1. 统一 PlanState 与全量快照事件

```text
PlanState {
  steps: [{id, text, status: pending | in_progress | completed}]
  explanation?: string
  text?: string          // 计划正文（Markdown）
  draft?: boolean        // Codex 流式计划草稿
}
```

新增事件 `plan.updated`，每次携带完整 `PlanState`（空状态表示清空）。前端直接替换 `chat.plan`，回放按最后一条为准。选择全量快照而不是增量事件：两种代理的数据形态不同，快照让去重、回放和历史恢复共用同一套逻辑。

### 2. Claude 任务工具处理

- 在 `agentProcessEnvironment` 为 Claude 子进程注入 `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`（已存在时保留原值）。
- 在 `handleClaudeAssistant` 和 `handleClaudeToolResult` 中识别任务工具（大小写不敏感），不发送普通 `tool.started` / `tool.completed` 事件，改由计划状态机处理；用 `tool_use_id` 去重，避免恢复或重复消息导致重复应用。
- 状态机（在线会话与历史重放共用）：
  - `TaskCreate`：工具调用出现时按输入 `subject`/`description` 插入待办，临时 ID 用 `tool_use_id`；收到结果后解析 `task.id` 与 `task.subject` 更新 ID 和文本（结果缺失或解析失败保留临时 ID）。
  - `TaskUpdate`：按输入 `taskId`（兼容 `id`、`task_id`）查找；更新 `status`、`subject`、`description`；`deleted` 移除；找不到 ID 但输入带 `subject` 时新增；找不到且无 `subject` 时忽略。
  - `TodoWrite`：用 `todos` 全量替换步骤，ID 使用 `todo-1..n`。
  - `TaskList` / `TaskGet`：不改变计划状态。
- 状态变化后发送 `plan.updated`（与上一次相同则不重复发送）。`conversation_reset` 清空计划并推送空状态。
- 备选：保留任务工具卡片并同时显示面板。会重复展示且时间线噪声大，不采用；工具失败时计划保持原状态，失败信息仍由助手文字体现。

### 3. Codex 计划处理

- `turn/plan/updated`：替换 `steps`（ID `step-1..n`）和 `explanation`，保留已有 `text`（如果是同一计划）。
- `plan` item：
  - `item/started`：对齐 itemId，清空旧草稿正文。
  - `item/plan/delta`：向当前 itemId 的正文追加内容，`draft=true`。
  - `item/completed`：用 `item.text` 覆盖正文，`draft=false`。
- 移除 `handleCodexItem` 中把 `plan` 作为工具卡的分支；计划事件同样按主线程 ID 过滤，侧聊线程的计划不进入主会话。
- `plan` item 与 `turn/plan/updated` 同时存在时，面板同时显示步骤列表和可展开的计划正文。

### 4. 历史恢复

- `agent.HistoryPage` 增加可选 `Plan *PlanState` 字段（`json:"plan,omitempty"`），只在最新一页（首次加载、光标为空）返回。
- Claude：`history_claude.go` 按顺序读取助手 `tool_use` 与用户 `tool_result`，复用同一状态机得到最终计划；任务工具不再生成普通历史工具条目。
- Codex：`history_codex.go` 尽力解析本地记录中的 `plan` 类型 item（`response_item` 或 `event_msg.item_completed`），有则生成正文；没有则返回空，不影响现有历史解析。
- 前端仅在加载最新一页且返回 `plan` 时写入 `chat.plan`；加载更早分页返回的 `plan` 忽略；已收到实时事件时后续事件自然覆盖。
- 需要重新生成 Wails 前端绑定并检查 `frontend/wailsjs/` 变更。

### 5. 前端计划面板

- 新增 `AgentPlanPanel` 组件，位置在聊天时间线与执行状态/输入框之间（时间线 → 计划面板 → 执行状态 → 输入框），详细和精简样式共用结构，样式分别接入现有类名体系。
- 默认展开；标题显示“计划/待办”和完成数量 `已完成/总数`，点击折叠；折叠时不隐藏完成数量。
- 步骤状态图标：已完成（勾选）、进行中（高亮/旋转指示）、待处理（空心）；正文/说明放在可折叠区域内。
- `steps`、`text`、`explanation` 均为空时不渲染；全部完成保持可见直到新计划或清空。
- `chat.plan` 按会话保存在现有聊天状态中，切换会话自然隔离；本地清空对话时同时清空计划。

## Risks / Trade-offs

- [任务工具在不同 CLI 版本字段不同] → 使用兼容读取（`taskId`/`id`/`task_id`、`subject`/`content`、`activeForm`），缺 ID 时使用临时 ID，解析失败跳过。
- [抑制任务工具卡片会隐藏工具失败细节] → 计划状态不被破坏，失败原因仍由助手消息说明；后续如有需要再把失败作为提示卡片。
- [Codex `item/plan/delta` 为实验性接口，拼接内容可能不完整] → 以 `item/completed` 的 `text` 为最终值，流式阶段仅作草稿展示。
- [历史记录可能没有计划数据] → 计划字段为空时不显示面板，不影响消息加载；旧会话行为不变。
- [任务工具在自定义模型网关上不可用] → 已通过环境变量默认开启，若 CLI 版本不支持则没有任务工具调用，面板自然隐藏。
