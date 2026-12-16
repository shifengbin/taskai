# Design

## Context

动机与背景见 `proposal.md` 的 Why。当前实现的关键结构：

- `frontend/src/App.tsx` 的右侧内容区 `.taskai-content-pane` 根据当前选中项渲染 `SelectedAgentChatView`、`TerminalView` 或 `TaskDetail`；后两者与代理聊天互斥。
- 背景由 `settings.agentChatBackground` 决定类型：图片用相对路径 `/agent-chat-background/<name>`，视频使用本机 HTTP 服务 `getAgentChatBackgroundBaseURL()` 返回的 `http://127.0.0.1:<port>` 地址。
- `SelectedAgentChatView` 以会话 id 作为 key；`AgentChatView` 内部持有 `backgroundImage`/`backgroundVideo`、`videoReady`/`videoFailed` 状态、`visibilitychange` 播放控制和视频/遮罩 DOM。每次切换会话，整个组件卸载重建，视频元素随之销毁重建。
- 当前视频播放逻辑：`showVideo = Boolean(backgroundVideo) && !reducedMotion && !videoFailed`；`videoReady` 初始 false，元素 opacity-0，`onCanPlay` 后才 opacity-100；页面隐藏时 `pause()`，恢复可见 `play()`；`onError` 设置 `videoFailed` 隐藏视频。
- `AgentChatView` 根节点带 `bg-snap-surface`；背景图片使用 `.agent-chat-view-with-background` 叠加 `linear-gradient(var(--snap-surface), var(--snap-surface)), var(--agent-chat-background-image)`；视频在元素上覆盖一层 `backgroundColor: var(--snap-surface)` 的遮罩。
- 终端：`.taskai-terminal` 使用 `var(--snap-detail)`，终端内容区使用不透明的 `resolvedTerminalTheme.background`；任务详情根节点透明。右侧内容区 `.taskai-content-pane` 已设置 `position: relative`，默认背景为画布色和网格纹理。

## Goals / Non-Goals

**Goals:**

- 将背景图片/视频改为右侧内容区常驻公共背景，切换会话、终端或任务详情时不销毁重建媒体元素。
- 保留现有图片/视频外观、遮罩、减少动态效果、页面隐藏暂停和加载失败回退行为。
- 终端主体保持现有终端主题背景并盖住公共背景；进入终端视图时暂停视频，返回后恢复。

**Non-Goals:**

- 不优化 1080p60 视频在 Linux WebKitGTK 上的持续解码 CPU 占用（本变更只解决切换重建与资源累积；后续可单独讨论视频规格或暂停开关）。
- 不调整背景文件存储、设置字段、后端资源接口或本机 HTTP 服务。
- 不改变终端主题设置、终端透明度和任务详情布局。
- 不合并或节流代理事件流，也不改变聊天历史渲染策略。

## Decisions

### 1. 背景层放在 `.taskai-content-pane`，保持常驻

在 `App.tsx` 的 `.taskai-content-pane` 内固定渲染一个背景层组件（位于内容条件渲染之前），内容区包一层 `relative z-10 h-full min-h-0 min-w-0` 的容器以承载三种视图。背景层使用 `absolute inset-0 pointer-events-none`，不设置随会话变化的 `key`；其 props 只依赖背景设置和当前视图是否终端。

- 备选：继续留在 `AgentChatView` 内，只去掉 `SelectedAgentChatView` 的 `key` 或把 `key` 下移。
  - 不采用：切到终端/任务详情时 `AgentChatView` 仍会卸载，背景无法成为右侧公共背景；同时移除 key 会让输入草稿、滚动位置、弹窗状态等在会话间残留，需要额外重置逻辑。
- 备选：用全局 Context 或外部状态管理保存背景组件。
  - 不采用：背景只是 `App` 内的一个固定层，直接传 props 即可，按最少代码原则不引入新状态层。

### 2. 抽出独立背景组件，`AgentChatView` 不再处理背景

新增/拆出右侧内容区背景组件（例如 `ContentPaneBackground`），由它负责：

- 图片：渲染带背景图与主题遮罩的绝对定位层；
- 视频：渲染 `<video autoPlay loop muted playsInline>`，保留 `videoReady`/`videoFailed`、opacity 过渡和 `onError` 回退；
- 播放控制：接收 `paused` 属性（终端视图时为 true），在 effect 中结合 `document.hidden` 统一决定 `pause()`/`play()`；保留 `visibilitychange` 监听和减少动态效果判断；
- 卸载时移除监听，并在视频元素卸载前暂停；只作为守护清理，不依赖它在会话切换时触发（因为组件常驻）。

`AgentChatView` 删除 `backgroundImage`/`backgroundVideo` 相关 props、DOM、状态和 effects；`App.tsx` 不再向 `SelectedAgentChatView` 传递背景 props。

- 备选：保留 `AgentChatView` 的 props，仅由 `App` 传固定值。
  - 不采用：背景 DOM 仍在会话重建的子树内，无法解决视频重建问题。

### 3. 右侧内容区的层叠与遮罩

```text
.taskai-content-pane (position: relative)
  ├─ ContentPaneBackground (absolute inset-0, pointer-events-none)
  │    ├─ 图片 CSS 背景 或 <video>
  │    └─ 主题色半透明遮罩 (var(--snap-surface))
  └─ 内容层 (relative z-10, h-full, min-h-0, min-w-0)
       ├─ SelectedAgentChatView (key = session.id)
       ├─ TerminalView
       └─ TaskDetail
```

- 设置背景时，背景层覆盖内容区原有画布网格；未设置背景时保持内容区原有画布/网格外观。
- `AgentChatView` 根节点在公共背景启用时使用透明背景，避免在公共遮罩之上再叠一层 `bg-snap-surface` 导致背景过暗；未启用背景时保持原有 `bg-snap-surface` 聊天表面外观。可通过内容区上的 `data-has-background` 或类似样式切换实现。
- 终端保持现有样式：终端主体不透明主题背景盖住公共背景；标题栏等半透明区域允许轻微透出公共背景。

### 4. 终端视图暂停视频

`App` 向背景组件传入 `paused={Boolean(selectedTerminal)}`。终端覆盖公共背景时暂停视频，切回代理聊天或任务详情时恢复播放；暂停只调用 `video.pause()`，不卸载元素，因此恢复不会重建 GStreamer/VAAPI 管线。

- 备选：切到终端时卸载背景组件。
  - 不采用：回到聊天时会重建视频管线，重新引入本变更要解决的资源累积问题。
- 备选：终端下继续播放。
  - 不采用：背景被终端完全遮挡，继续解码会白白占用约一个 CPU 核心。

### 5. 测试与规格同步

- 背景相关测试从 `AgentChatView.test.tsx` 迁移到背景组件测试（或 `App.test.tsx`）：覆盖图片/视频渲染、减少动态效果、`onError` 回退、`visibilitychange`、终端暂停与恢复。
- 在 `App` 层补测试：切换两个代理会话时背景 `<video>`/图片元素不卸载重建（例如通过元素引用或 `onCanPlay`/挂载次数断言），切到任务详情背景仍在，切到终端视频暂停、切回恢复。
- 更新设置文案及对应测试断言（“聊天代理背景”及提示改为右侧内容区背景说明）。

## Risks / Trade-offs

- [1080p60 视频在 Linux WebKitGTK 上仍持续占用约一个 CPU 核心] → 本变更只消除切换重建和资源累积；复杂性能优化单独讨论，可考虑降低视频规格或提供暂停开关。
- [任务详情/空状态透出公共背景影响可读性] → 保留主题色半透明遮罩；必要时通过视觉检查微调遮罩，不改内容布局。
- [终端标题栏半透明仍会透出背景] → 已确认终端可以盖住；若观感不合适，后续单独调整终端样式，不在本次范围。
- [AgentChatView 默认外观变化] → 未设置背景时保持原有 `bg-snap-surface` 外观，并在测试/视觉检查中确认。
- [视频 `play()` 返回 rejected Promise] → 沿用现有 `catch` 处理；`onError` 仍会隐藏视频回退默认外观；切换终端只调用 `pause()`/`play()`，不重建元素。
- [切换会话时视频暂停状态被误恢复] → 统一由背景组件的 `sync()` 根据 `paused`、`document.hidden`、`reducedMotion`、`videoFailed` 计算播放/暂停，避免多处 effect 互相覆盖。

## Migration Plan

- 纯前端改动，无数据迁移、无设置格式变化、无后端接口变化。
- 回滚方式：回退前端提交即可恢复为 `AgentChatView` 内渲染背景。
- 发布后观察：反复切换代理会话/终端/任务详情时 WebKit 进程的 GStreamer 线程数和 `dmabuf` 数量不再随切换增长；切换时界面不再卡死，背景不再闪烁或重新加载。

## Open Questions

无。
