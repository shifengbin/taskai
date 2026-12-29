# Design

## Context

动机见 `proposal.md`，行为要求见 `specs/`。影响实现的当前情况：

- 桌面端与安卓端都已接入统一时间线：后端按轮次返回条目、`stepsSummary` 和 `fileChanges`；展开总步骤请求 `GetAgentTurnSteps`，展开文件更改请求 `GetAgentTurnFileChanges`，客户端按 `turnId`/`stepId` 缓存详情。
- 桌面端精简样式在 `AgentChatView.tsx` 的 `renderCompactTurn` 中分别渲染步骤汇总块（带头像）和文件更改块（无头像）；步骤列表只在 `chat.stepLists[turnId]` 不存在时拉取，`timeline.summary` 只更新步数不刷新列表；安卓端 `toggleTurnSteps`、`applyTimelineEvent` 有同样逻辑。
- 后端时间线的卡片条目统一走 `appendCardEntry`，没有活动轮次时 `currentTurnForItems` 会通过 `ensureActiveTurn` 创建一个 `status = running` 的新轮次且不会收到完成事件；Codex 的 `handleCodexTurnCompleted` 先发 `EventTurnCompleted` 再发 `EventError`。
- 精简样式头像目前渲染在步骤汇总行上，运行中和已完成轮次都有；文件更改 `+x -x` 在汇总行没有颜色，文件列表 `+` 用了蓝色。
- 规格基线：`openspec/specs/` 尚未归档 `unify-agent-chat-timeline-api` 的增量；本 change 的 `agent-chat-window` 增量以该 change 中的最新 requirement 文本为基础修改同名 requirement。

## Goals / Non-Goals

**Goals:**

- 修复 6 个精简样式展示与后端轮次归属问题，桌面端与安卓端行为一致。
- 保持统一时间线的响应结构和接口不变，只修正客户端拉取时机、展示规则和后端事件归属。
- 补齐可验证的桌面端、安卓端与 Go 测试。

**Non-Goals:**

- 不改变详细样式的布局与交互，不调整标题栏和任务列表中的代理头像。
- 不新增时间线字段或新的事件类型；不引入前端/后端持久化存储。
- 不重构问题工具分组、历史合并等时间线核心逻辑。

## Decisions

### 1. 步骤列表：展开即刷新，步数变化刷新，旧页前置

- 桌面端 `toggleCompactSteps` 展开时不再检查 `chat.stepLists[turnId]` 是否存在，总是请求第一页（`cursor = ''`）；收起时保留已加载列表用于展示，但再次展开仍重新请求并替换。`loadTimelineTurnSteps` 对每个轮次记录请求序号，只有最新一次请求的响应能写入状态，避免旧响应覆盖新列表。
- 轮次处于展开状态时，收到 `timeline.summary` 且步数与该轮步骤列表不一致（列表无更多页时 `steps.length !== stepCount`，有更多页时 `stepCount` 超过已加载数量）则重新请求第一页。
- 分页顺序：保留后端“第一页返回最新一页步骤、游标指向更早步骤”的语义（运行中展开能立刻看到最新步骤），客户端把后续页插入到列表前面：桌面端 `[...page.steps, ...previous]`，安卓端 `page.steps + previous.steps`。
- 安卓端 `toggleTurnSteps` 改为展开时总是请求第一页；在 `applyTimelineEvent` 的 `timeline.summary` 分支检查已展开轮次的步数变化并触发刷新。

备选：后端改为从最早步骤开始分页（运行中展开看不到最新步骤，否决）；后端为已展开轮次新增步骤列表推送事件（改动大，当前按需刷新已足够，后续有需要再加）。

### 2. 完成后汇总行合并与互斥展开

- 桌面端轮次完成后，若同时存在步骤和文件更改，在同一个 `.agent-compact-activity` 内容行里渲染两个按钮：步骤汇总按钮和文件更改按钮，各自带箭头；完成后不渲染头像。只保留一个展开状态（按轮次记录 `'steps' | 'files' | null` 或两个状态互相置反），展开其中一个时收起另一个并同步 `SetAgentDetailWatch` 的 `turnIds` / `fileChangeTurnIds`。
- 运行中保持现有布局：带头像的活动行显示实时文案，文件更改行在下方（如有）；展开规则同样互斥。
- 箭头旋转从挂在整块 `.agent-compact-activity[data-open]` 改为按按钮自身 `aria-expanded="true"` 旋转，避免同一行两个箭头同时旋转。
- 无头像的完成行展开面板去掉 48px 头像缩进，改为与行首文字对齐；保留现有 `data-testid`，更新测试断言。
- 安卓端在 `CompactTimelineTurnView` 中把已完成轮次的总步骤和文件更改合并为一个组合行，`expandedTurnSteps` 与 `expandedFileTurns` 互斥；运行中保持当前活动行 + 文件更改行。

备选：运行中也把文件更改合并到活动行（用户只要求完成后合并，实时文案空间有限，暂不做，否决）。

### 3. 头像只跟随正在执行的活动行

- 桌面端 `renderCompactTurn` 仅在 `running` 时渲染 `AgentCompactAvatar`；已完成轮次的步骤/文件汇总行不渲染头像。标题栏 28px 头像和任务列表头像保持不变。
- 安卓端 `CompactStepsSummaryRow` 仅在 `running` 时渲染 `CompactAvatar`；已完成行取消头像和 44dp 缩进；已完成且无步骤、无文件更改的轮次不渲染总步骤行，与桌面端一致。
- 更新 avatar 相关规格文本与场景，明确已完成轮次没有头像。

备选：保留完成行头像但缩小尺寸（不符合用户要求，否决）。

### 4. 文件增删颜色复用现有颜色变量

- 桌面端汇总行与文件列表的 `+x` / `-x` 分别使用已有的 `agent-compact-steps-add`、`agent-compact-steps-del` 样式（对应 `--compact-success-text` 与 `--compact-danger-text`），文件列表移除原来的 `text-snap-cobalt`。
- 安卓端把 `CompactFilesSummaryRow` 的合并文案拆成多段文本，`+x` 用 `successText`、`-x` 用 `dangerText`，与旧版保持一致。

### 5. MCP 弹层限制宽度与高度

- 桌面端 MCP 弹层内容增加最大高度和内部纵向滚动（如 `max-h-[70vh] overflow-y-auto`）；`AgentMCPPanel` 根节点、服务卡片加 `min-w-0`；刷新失败提示和 `server.error` 使用 `break-all`（或 `overflow-wrap: anywhere`）并保留 `whitespace-pre-wrap`，避免无空格长串把 Grid 列撑出弹层。
- 安卓端确认现有 AlertDialog 已有 `heightIn(max = 360.dp).verticalScroll`；为服务名行补 `weight`/省略兜底，长错误文本保持换行。

### 6. 清理回合外事件产生的幽灵轮次

- 后端 `handleCodexTurnCompleted` 调整顺序：先发 `EventError` 再发 `EventTurnCompleted`，使错误卡片挂到当前活动轮次并随该轮一起结束。
- 时间线 `appendCardEntry` 在 `t.active == nil` 时不再创建 `running` 轮次：优先把卡片追加到最后一个已有轮次（不改变其状态）；若尚无任何轮次，则创建状态为 `completed` 的轮次并补发 `timeline.turn` 事件，让客户端拿到非运行状态。`ensureActiveTurn` 继续用于用户消息、思考、工具和文本等真实回合事件。
- 前端兜底：桌面端 `renderCompactTurn` 的 `pending` 条件增加“该轮存在用户消息且会话处于 `working`”；安卓端 `CompactStepsSummaryRow` 只在有用户消息且会话 `working` 时显示“思考中…”/活动文案，其余按完成态显示。

备选：只在前端隐藏空轮次的“思考中…”（后端幽灵轮次仍留在时间线快照中，重新加载还会出现，否决）。

## Risks / Trade-offs

- [展开时总是请求步骤列表，增加接口调用] → 后端已有 singleflight 合并，单页数据量小；请求序号保证旧响应不覆盖新列表。
- [刷新期间旧列表可能短暂显示] → 刷新时保留已有列表直到新响应替换，避免面板空白闪烁。
- [互斥展开与监听订阅联动易错] → 切换展开时同时更新 `turnIds` 与 `fileChangeTurnIds`，补充收起/切换订阅测试。
- [Codex 失败回合错误顺序调整可能改变事件消费顺序] → 前端对错误卡片和回合完成分别处理，补充 Go 时间线与桌面端事件测试。
- [桌面端与安卓端同步修改，测试断言需一起更新] → 两端分别补充组件/JVM 测试，并按仓库要求运行完整验证。

## Migration Plan

- 无数据迁移，无接口字段或存储格式变化；桌面端与安卓端随同一版本发布。
- 如需回滚，同时回退后端事件顺序/卡片归属与两端展示逻辑，已有会话数据不受影响。
