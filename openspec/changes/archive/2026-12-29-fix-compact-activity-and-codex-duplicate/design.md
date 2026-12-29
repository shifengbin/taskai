# Design

## Context

统一时间线改造已由后端提供 `stepsSummary.latestStep`（`kind`、`title`、`status`）和轻量步骤/详情接口，但桌面端与安卓端精简样式当前对运行中轮次也显示 `共 N 步 · 最新：…`，与原有活动指示器行为不一致。桌面端旧 CSS `.agent-compact-step { display: flex }` 会把新的详情块作为标题按钮的 flex 兄弟节点放到右侧；安卓端展开列与步骤详情叠加了两层左缩进。Codex 会话启动时会先产生 `timeline.entry` 通知（临时 `turn-<timestamp>` 轮次），发送消息后后端又在 `applyUserMessage` 中把同一轮次改名为客户端 `messageId`，导致前端按轮次标识无法关联旧轮次并重复展示用户消息。详见 `proposal.md` 与 `specs/`。

## Goals / Non-Goals

**Goals:**

- 精简样式运行中轮次显示思考预览/执行工具/分析结果/思考中活动文案并带流光；仅已结束轮次显示 `共 N 步 · 耗时`。
- 收起状态只传/渲染截断摘要，完整详情展开时按需加载；展开内容在标题正下方占满宽度。
- 实时轮次标识在事件推送后保持稳定，桌面端与安卓端按用户消息标识合并乐观条目、实时条目和历史轮次，消除重复用户消息与空临时轮次。

**Non-Goals:**

- 不修改详细样式现有卡片外观与按需详情协议。
- 不新增持久化聊天存储、不改变数据库和设置格式。
- 不改变审批、提问、附件、命令面板等交互。

## Decisions

### 1. 活动行文案直接复用 `stepsSummary.latestStep`

后端已将推理步骤 `Summary` 截断为 100 字符预览（`timelinePreviewRunes`），工具步骤 `Summary` 取工具描述或命令摘要（最多 120/30 字符）。桌面端和安卓端在运行中轮次按以下规则生成单行活动文案，并只在运行中渲染流光：

- 无 `latestStep`：`思考中…`
- `latestStep.kind === 'reasoning'`：显示 `latestStep.title`（为空回退 `思考中…`）
- `latestStep.kind === 'tool'` 且 `status === 'running'`：`正在执行：<title>`
- `latestStep.kind === 'tool'` 且 `status` 为失败：`一个工具步骤失败；正在查看结果并决定下一步尝试什么…`
- 其他 `latestStep.kind === 'tool'`：`正在分析刚才的工具结果…`

已结束轮次显示 `共 N 步 · 耗时`（失败显示失败数），不再套用 `最新：`。[考虑过新增独立 `activity` 字段，但现有 `latestStep` 已包含所需信息，避免扩展协议。]

### 2. 展开面板布局统一到标题下方

- 桌面端：`.agent-compact-step` 改为纵向布局（标题行在上、详情块在下）；去掉详情块 `pl-5`；`.agent-compact-steps-panel` 在运行中与已结束轮次使用同一左对齐基准（与摘要标题文字左边缘对齐）并占满剩余宽度。
- 安卓端：保留展开面板与标题文字对齐的起始缩进，删除 `CompactStepDetailPanel` 额外的 `start = 18.dp`，步骤详情紧贴步骤标题下方并占满宽度。
- 收起状态仍只显示单行摘要/预览；展开总步骤只调用轻量步骤列表接口，展开单个步骤才调用详情接口，保持现有订阅登记/取消逻辑。

### 3. 实时轮次标识稳定与客户端按用户消息合并

- 后端 `Timeline.applyUserMessage` 不再在已有运行中临时轮次时改名；轮次一旦被事件引用就保持同一 ID：无活动轮次时仍用用户消息 ID 创建轮次，有临时轮次（启动通知或 `turn/started` 创建）时沿用临时轮次 ID 并追加用户条目。`timeline_service.mergeTimelineTurns` 会按 `NativeRef` 或相同用户内容与相近时间把历史轮次替换为实时轮次，避免历史/实时重复。
- 桌面端 `applyAgentTimelineEvent` 与安卓端 `applyTimelineEvent` 处理 `timeline.turn` 的用户条目时按用户条目 ID 去重：
  - 若目标 `turnId` 不存在但另一轮次包含相同用户条目 ID（乐观消息），则复用/改名该轮次，保留其已有通知等条目；
  - 若目标轮次已存在且另一轮次包含相同用户条目 ID，则移除重复用户条目、合并其他条目并将空轮次删除。
- 客户端乐观消息仍携带 `messageId`，后端 `emitUserMessage` 使用同一 ID，正常路径无需改动；该合并逻辑覆盖 Codex 启动通知、`turn/started` 先到以及历史/实时合并等时序。
- 备选方案：后端引入轮次改名事件。需要在协议上扩展事件字段并处理所有客户端；改用稳定 ID + 客户端按用户标识合并，改动更小且兼容现有快照回放。

## Risks / Trade-offs

- [运行中轮次不再显示步数，用户可能无法从摘要判断共执行了多少步] → 展开步骤列表仍可看到完整步骤；已结束轮次保留 `共 N 步`。
- [Codex 启动通知先创建临时轮次 ID，轮次 ID 不再是客户端 messageId] → 客户端按用户消息 ID 合并乐观条目；历史/实时合并已有内容与时间兜底匹配。
- [桌面端展开面板左对齐调整可能影响旧 CSS 选择器或深度布局测试] → 同时更新组件测试断言与快照，并验证详细样式不受影响。
- [安卓端 Compose 测试覆盖有限] → 增加纯函数/状态测试并在模拟器验证精简/详细样式与 Codex 发送流程。
- [与未归档的 unify-agent-chat-timeline-api 变更都修改 agent-chat-window 规格] → 归档时先归档 unify-agent-chat-timeline-api，再归档本变更，保证规格最终文本正确。

## Migration Plan

无需数据迁移。桌面端、安卓端和后端同版本发布；回滚时同步回退代码即可，原生历史记录格式不变。

## Open Questions

无。
