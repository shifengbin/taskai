# Tasks

## 1. 抽出公共背景组件

- [x] 1.1 新增右侧内容区背景组件（`frontend/src/components/ContentPaneBackground.tsx`），负责图片/视频层、主题色遮罩、`onCanPlay`/`onError` 状态、减少动态效果、页面可见性播放控制和 `paused` 属性；验证：新增组件测试覆盖图片/视频渲染、暂停与恢复、播放失败回退和减少动态效果。
- [x] 1.2 背景组件卸载时移除 `visibilitychange` 监听并暂停视频作为清理保护；验证：测试断言卸载后监听已移除、视频已暂停且不会继续调用 `play()`。

## 2. 接入右侧内容区并移除聊天窗口内背景

- [x] 2.1 在 `frontend/src/App.tsx` 的 `.taskai-content-pane` 中固定挂载公共背景层，并用 `relative z-10` 的内容容器包裹代理聊天、终端和任务详情；背景层只依赖背景设置与 `selectedTerminal` 暂停状态，不随 `selectedAgentSession.id` 重建；验证：`App.test.tsx` 覆盖切换两个代理会话时背景元素不重新挂载、切到任务详情仍显示背景、切到终端暂停并在切回后恢复。
- [x] 2.2 从 `AgentChatView.tsx` 和 `App.tsx` 移除 `backgroundImage`/`backgroundVideo` props、内部背景 DOM 和相关状态与 effects；在启用公共背景时让聊天窗口根节点透明，未启用背景时保持原有 `bg-snap-surface` 外观；验证：迁移/更新 `AgentChatView.test.tsx` 后通过，且聊天窗口不再接收背景 props。
- [ ] 2.3 将背景图片/视频样式从聊天窗口根节点迁移到右侧内容区（`frontend/src/App.css`、`frontend/src/style.css` 及背景组件样式），保持终端主题背景盖住公共背景；验证：前端构建通过，并人工检查亮暗模式下聊天、任务详情、终端三种视图的遮罩与可读性。
- [x] 2.4 更新设置中的背景标签与提示文案，从“聊天代理背景/代理聊天页面”改为右侧内容区背景说明，并同步测试断言；验证：相关设置测试通过且旧文案不再出现。

## 3. 集成验证

- [x] 3.1 运行 `cd frontend && npm test && npm run build`，确认全部前端测试和构建通过。
- [ ] 3.2 启动桌面应用，反复切换多个 Claude 会话、任务详情和终端，确认背景不重建、切换不卡死，并观察 WebKit 进程线程数与 `dmabuf` 数量不再随会话切换增长。

## Workflow follow-up

- 验证通过后按项目流程同步 `openspec/specs/agent-chat-window/spec.md` 并归档本变更。
- 如需要，单独评估 1080p60 背景视频在 Linux WebKitGTK 上持续占用约一个 CPU 核心的优化方案。
