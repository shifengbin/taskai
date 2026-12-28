# Design

## Context

当前后端已在 Claude `result` 中读取 `usage` 并放进 `TurnEventData.Usage`（`internal/agent/claude.go`），但前端 `applyAgentEvent` 在 `turn.completed` 分支只清除请求错误状态，没有保存或展示用量。Codex 的 `thread/tokenUsage/updated`、`account/rateLimits/updated`、`model/rerouted`、`warning` 等通知未在 `handleCodexNotification` 中处理。Claude 的 `context_usage`（`/context` 结果）、`rate_limit_event`、模型回退消息也未处理。

Claude 文档（cost tracking）说明：在 streaming input 模式下，`result.usage` 只覆盖当前回合的主对话；`total_cost_usd` 和 `modelUsage` 是整个 query 调用至今的累计值（包含恢复会话的历史花费），`/clear` 后重新累计。`/context` 命令返回的助手消息带 `context_usage`（`total_tokens`、`raw_max_tokens`、`percentage`、`categories` 等），计算时会额外发起不进入消息流的计数请求，因此只在用户主动触发时刷新。

Codex 0.179 schema：`thread/tokenUsage/updated` 提供 `ThreadTokenUsage{last, total, modelContextWindow}`；`account/rateLimits/updated` 提供稀疏更新的 `RateLimitSnapshot`（`primary`、`secondary` 窗口，`usedPercent`、`windowDurationMins`、`resetsAt`，`rateLimitReachedType`、`spendControlReached` 等）。

## Goals / Non-Goals

**Goals:**

- 用一个统一用量事件覆盖两种代理的上下文占用、token、费用、限额和耗时。
- 用量面板按会话展示，头部入口在有数据时才出现。
- 模型路由、限额告警/拒绝、配置警告在时间线可见且不刷屏。
- Claude 支持 `/context` 刷新，且不影响已有操作和会话状态。

**Non-Goals:**

- 不把用量持久化到设置或本地记录；重新打开历史会话不恢复旧用量（下次事件到达后重新出现）。
- 不实现费用预算上限、超额拦截、账号用量账单页面。
- 不处理 Claude `thinking_tokens` 预估、Codex 月度 spend 分组等低频信息。
- 不修改 Android 与远程协议；事件通过现有通道下发，Android 界面后续适配。

## Decisions

### 1. 统一用量数据与会话级状态

新增事件 `usage.updated`，数据为可部分更新的结构（字段均为可选，只覆盖本次携带的字段）：

- 上下文：`contextUsed`、`contextMax`、`contextPercentage`、`categories[]`（`name`、`tokens`）
- token：`last{inputTokens, outputTokens, cachedInputTokens, cacheCreationInputTokens, reasoningTokens, totalTokens}`、`total{...同结构}`
- 费用：`costUsd`、`modelUsage{model: {inputTokens, outputTokens, costUsd}}`
- 其他：`turns`、`durationMs`、`source`、`updatedAt`
- 限额：`limits[]{kind, scope, usedPercent, resetsAt, windowDurationMins, status, severity}`

前端把 `usage` 存在每个 `AgentSessionRecord` 上（与模型、权限模式同级），而不是全局聊天状态，这样多会话切换时互不影响。`usage.updated` 事件同时进入事件回放，所有权转移或重连后仍能还原。`conversation_reset` 清空 `costUsd`、`modelUsage`、累计 token 和上下文数据，但保留限额信息。

备选：把用量放进 `SessionInfo`。需要新增 Wails 类型字段并重生成绑定，且回放处理不统一；采用事件方式改动更小。

### 2. Claude 用量映射

- `result`：本轮 `usage` → `last`；`total_cost_usd` → `costUsd`；`modelUsage` → `modelUsage`；`num_turns`、`duration_ms` → 其他字段。`total_cost_usd` 是 CLI 累计估算值，不跨回合求和；前端标签说明“CLI 估算”。
- `assistant.context_usage`：只读 `total_tokens`、`raw_max_tokens`、`percentage`、`categories`，写入上下文字段；`/context` 的文本结果仍按普通助手消息显示。
- `rate_limit_event`：`rate_limit_info.status` 为 `allowed_warning` 或 `rejected` 时生成限额条目和提示卡片；`allowed` 时只更新限额条目；`resetsAt` 单位在真实会话中核对后统一转换为绝对时间。
- `model_refusal_fallback` / `model_refusal_no_fallback`：发模型路由提示事件，携带原模型、新模型（如有）；不修改用户选中的模型。
- 模型回退与警告只提示，不写入聊天错误记录。

### 3. Claude `/context` 刷新入口

不改后端控制请求：命令面板为 Claude 增加 `/context` 兜底项（`buildPalette` 已按名称去重）；用量面板的刷新按钮复用现有发送逻辑发送 `/context` 文本。刷新前检查会话状态必须为 `idle`，否则提示“当前状态无法刷新”；点击后按钮显示刷新中，直到收到带上下文数据的用量事件、回合结束或请求错误。

备选：新增 `get_context_usage` 控制请求和 Wails 绑定。需要新增绑定、远程接口和并发去重，且会额外消耗计数请求；当前 `/context` 已能满足需求，不采用。

### 4. Codex 用量与限额映射

- `thread/tokenUsage/updated`：`last`、`total` 分别映射到 token 明细，`modelContextWindow` 映射到 `contextMax`；`contextUsed` 取 `last.totalTokens`（实现时用真实 0.179 会话复核，若语义不符再调整），百分比在前后端根据两者计算，`totalTokens` 为 null 时隐藏上下文百分比。
- `account/rateLimits/updated`：按 schema 的稀疏更新规则合并到已有限额快照（nullable 字段不覆盖旧值）；`primary`/`secondary` 窗口映射为限额条目，`rateLimitReachedType` 非空时追加限额拒绝提示。会话就绪后非阻塞调用一次 `account/rateLimits/read` 获取初始快照，失败忽略。
- `model/rerouted`：提示卡片显示 `fromModel`、`toModel` 和 `reason`。
- `model/verification`、`model/safetyBuffering/updated`、`warning`、`configWarning`、`deprecationNotice`：映射为警告提示事件；字段残缺时只显示基础文本或跳过。
- 所有新分支解析失败调用跳过逻辑，不调用 `noteBadLine`。

### 5. 提示卡片与去重

新增统一 `notice` 事件与聊天条目（`kind: "notice"`），字段包含 `noticeKind`（`model-rerouted`、`rate-limit`、`config-warning`、`deprecation`、`model-verification` 等）、`level`（`info`/`warning`/`error`）、`text`、`details`、`key`。前端按 `key` 合并相邻相同提示，不追加重复卡片；提示不改变会话状态、不触发错误重试按钮。

### 6. 头部用量面板布局

头部模型按钮旁增加紧凑入口：有上下文数据时显示“上下文 42%”，只有 token 数据时显示“用量”。点击打开现有 `SnapPopover`：

- 上下文进度条与已用/上限、百分比
- 分类明细（Claude `categories`，按 token 降序取前 6 项，其余合并“其他”）
- 最近一轮 token（输入、输出、缓存）
- 会话累计 token、费用（Claude）和轮数/耗时
- 限额窗口：已用百分比与重置时间
- Claude 刷新按钮（仅 `idle` 可用）

没有数据时头部不显示入口；面板中未知字段隐藏对应行。

## Risks / Trade-offs

- [重新打开会话后用量不显示] → 用量不持久化；下次 Claude `result` 或 Codex 用量通知到达后恢复。符合本次“运行信息”定位。
- [Claude 累计费用包含恢复会话的历史花费且为估算值] → 文案标注“CLI 估算（/clear 后重置）”，不当作真实账单。
- [Codex `last`/`total` 与上下文占用口径可能理解有误] → 实现阶段用真实会话核对并在任务中安排验证；口径不符时调整映射。
- [`resetsAt` 时间单位未统一] → 实现时对 Claude 与 Codex 的真实事件取样，统一转换后再显示；无法识别时不显示时间。
- [`/context` 刷新可能额外发起计数请求] → 只在用户主动点击或手动输入时触发，不在每次回合结束自动请求。
