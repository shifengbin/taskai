# Design

## Context

动机见 `proposal.md`。当前实现的关键约束：

- 后端每个流式增量单独发送一个 `task-agent:event`（`internal/agent/claude.go`、`internal/agent/codex.go`），本次不改事件协议。
- `frontend/src/App.tsx` 统一订阅事件，每个增量都更新 `agentChatStates` 和 `agentSessions`，`App` 整棵树随之重渲染。
- `frontend/src/components/AgentChatView.tsx` 没有渲染隔离：每次重渲染都会重新执行全部 `ChatItemView`，每条代理消息的 `ReactMarkdown` 都会重新解析全文。
- `agent-chat.ts` 的 `applyAgentEvent` 已经采用不可变更新：未变化的 item 保持原对象引用，这是 memo 能生效的基础。
- 输入区、消息时间线和各类弹层都在 `AgentChatView` 内，输入状态变化会重渲染整个聊天视图。
- 实测（60 条消息、约 16 万字符）：全量重新解析约 245ms/token；只解析正在增长的一条约 7ms/token。

## Goals / Non-Goals

**Goals:**

- 一个流式增量只让所属消息重渲染和重新解析 Markdown。
- 输入框编辑不重渲染消息时间线，输入响应与历史消息数量解耦。
- 未选中会话的增量不改变当前会话时间线，但任务列表状态照常更新。
- 保持现有 Markdown、工具卡片、思考分组、滚动、附件、命令面板等行为不变。
- 仅改前端，不新增依赖。

**Non-Goals:**

- 不做后端事件合并/节流（后续单独讨论）。
- 不做长列表虚拟化（后续单独讨论）。
- 不调整背景视频的播放策略（后续单独讨论）。
- 不把聊天状态迁移到外部 store，不重写状态管理。
- 不改变流式期间单条消息的 Markdown 呈现方式（仍逐 token 解析这一条）。

## Decisions

### 1. 在聊天条目边界做 memo，而不是重写状态管理

- 给 `ChatItemView`、`ToolExecutionCard`、`Markdown` 加 `React.memo`；时间线整体包一层 memo 组件。
- 依赖 `applyAgentEvent` 已保证的“未变化 item 引用不变”，只有正在流式输出的那一条会重渲染。
- 备选：把会话状态移到 `useSyncExternalStore` 的外部 store，让事件绕过 `App`。收益略大但改动面大、容易引入状态同步问题，按“最少代码”原则不采用。
- 备选：流式期间用纯文本、完成后才解析 Markdown。能进一步降低单条解析成本，但会改变用户看到的流式效果，暂不采用。

### 2. 输入区拆成独立组件

- 把输入框、附件、命令面板、排队消息及其状态整体迁到子组件（如 `AgentComposer`），`AgentChatView` 只负责组合。
- 这样输入触发的状态更新只重渲染 composer，不进入消息时间线。
- 备选：只 memo 时间线子组件。改动更小，但 `AgentChatView` 顶层仍会因输入重渲染，且后续容易再次把状态放回顶层；整块拆分边界更清晰，代码量相近。

### 3. 用 ref 固定传给 memo 子组件的回调

- 现有 `App.tsx` 传入的 `onRespondApproval`、`onAnswerQuestion` 等是内联箭头函数，每次渲染都会变；`selectedAgentSession` 对象也会随事件变化。
- 采用“最新回调 ref”模式：子组件内部用 ref 保存最新 props，传给 memo 子组件的是稳定函数。避免 `useCallback` 依赖链随会话对象频繁变化。
- 备选：在 `App` 中 `useCallback` + 会话 ID 依赖。可行，但回调仍会随会话对象/状态变化，memo 效果不稳定。

### 4. 后台会话增量不重建会话数组

- `applyAgentSessionEvent` 对 `message.delta` 等事件返回原 session 对象；`setAgentSessions` 的 `map` 却每次都生成新数组。
- 改为：没有任何 session 对象变化时返回原数组；可选给 `TaskTree` 和 `AgentChatView` 加 memo，使后台增量不再刷新任务树。
- 备选：按事件类型白名单过滤，只有状态类事件才调用 `setAgentSessions`。行为等价但需要维护白名单，数组引用比较更简单可靠。

### 5. 分组条目用自定义比较，Markdown 渲染器定义提升到模块级

- `groupThinkingWithTools` 每次生成新的 `tools` 数组，默认浅比较会让 `ToolExecutionCard` 每次都重渲染；用自定义比较器比较 `thinking` 引用和 `tools` 元素引用。
- `Markdown` 内联定义的 `components` 每次渲染都会产生新的组件类型，导致链接、代码块、表格被卸载重建；把 `components` 和 `remarkPlugins` 提升到模块级常量。
- `Markdown` 自身 memo，只有文本变化才重新解析。

### 6. 滚动跟随改为按帧合并

- 保持“仅在底部时跟随”的现有行为，把 `scrollToBottom` 放进 `requestAnimationFrame`，同一帧内多个增量只布局一次。
- 不改现有的“上翻后不强制滚动”和“回到底部”逻辑。

## 数据流（改后）

```
Wails event (某个 session 的一个增量)
   v
只替换该 session 中正在流式的 item 引用（其他 item 引用不变）
   v
session 对象有变化吗？
   ├─ 否 -> agentSessions 保持原数组，任务树不刷新
   └─ 是 -> 任务树按状态更新
   v
当前可见会话的 chat.items 引用变了吗？
   ├─ 否 -> memo 时间线跳过，不重渲染
   └─ 是 -> 只有变化的那一条 ChatItemView 重渲染
              +--> 只解析这一条的 Markdown
输入框编辑 -> 只重渲染 AgentComposer
```

## Risks / Trade-offs

- [回调引用不稳定导致 memo 完全失效] → 用稳定 ref 包装；增加渲染计数测试，确认后台增量不触发当前时间线渲染。
- [未来有人原地修改 item，memo 看不到变化] → 保持“状态只读、变化必创建新对象”的约定，并在 `agent-chat.test.ts` 增加引用稳定性断言。
- [分组数组每次新建导致工具组仍重渲染] → 自定义比较器按元素引用比较，测试覆盖。
- [Markdown 内联组件每次重新挂载] → 组件映射提升为模块级常量，避免链接/代码块状态丢失和 DOM 重建。
- [jsdom 与 StrictMode 下渲染计数翻倍] → 渲染计数测试按“变化条目数 > 未变化条目数”或使用稳定的计数口径，不依赖绝对次数。
- [数据异常] 增量丢失、重复或乱序时，保持现有兜底：`message.completed` 以全量文本覆盖，`completeItem` 支持前缀匹配；未知事件类型继续忽略。本次不新增接口，也没有新的错误返回。
- [视频卡顿] 本变更只消除主线程的主要占用，不保证软件解码场景下的视频彻底流畅；如仍卡顿，按后续“视频背景策略”单独处理。

## Migration Plan

- 纯前端改动，无数据迁移、无持久化格式变化。
- 回滚方式：回退对应提交即可，后端和其他客户端不受影响。
- 发布后观察：长对话输入延迟、后台会话流式输出时当前会话是否稳定、任务列表状态是否正确更新。

## Open Questions

无。
