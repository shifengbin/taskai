# Proposal

## Why

代理聊天的背景图片或视频当前渲染在 `AgentChatView` 内部，而 `AgentChatView` 以会话 id 作为 key，每次切换 Claude/Codex 会话都会整块卸载重建。切换时会销毁并重新创建 `<video>`，WebKitGTK 随之重新创建 GStreamer/VAAPI 播放管线；实测 1080p60 背景视频持续占用约一个 CPU 核心，切换 3 次后 `dmabuf` 缓冲从 381 增至 386、文件描述符从 434 增至 441，并新增了播放管线线程，旧线程仍未释放干净。这会让切换时有概率卡住 WebKit 渲染/媒体处理：新会话内容已显示但背景一直透明，整个界面和窗口按钮都无法操作，只能在任务管理器中结束应用。

背景本质上是右侧内容区的公共视觉层，不应该跟随会话切换反复销毁和重建。

## What Changes

- 将代理聊天背景（图片和视频）从 `AgentChatView` 内部提升为右侧内容区的公共常驻背景层，覆盖代理聊天、终端、任务详情共同所在的区域。
- 切换 Claude/Codex 会话、终端或任务详情时，背景层保持挂载，不销毁、不重建图片或视频元素；仅背景设置变化时重新创建。
- 终端保持现有终端主题背景，不透明主体盖住公共背景；任务详情和代理聊天区正常透出公共背景。
- 切到终端视图时暂停公共背景视频（此时被终端盖住不可见），切回代理聊天或任务详情时恢复播放；页面隐藏暂停、减少动态效果、加载/播放失败回退默认外观等既有行为保持不变。
- 移除 `AgentChatView` 的背景 props、背景渲染和视频播放逻辑，由右侧内容区的背景组件统一负责；同步更新前端测试。
- 设置项文案从“聊天代理背景”调整为右侧内容区背景说明；`agentChatBackground` 设置字段、文件存储和资源服务不变。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-window`: 背景图片/视频从单个代理聊天窗口内部改为右侧内容区公共常驻背景；切换会话、终端或任务详情不重建背景媒体；终端盖住背景时暂停视频并在返回聊天或任务详情时恢复。

## Impact

- 前端：
  - `frontend/src/App.tsx`：在右侧内容区 `.taskai-content-pane` 挂载常驻背景层，不再向 `AgentChatView` 传背景 props。
  - `frontend/src/components/AgentChatView.tsx`：移除内部背景/视频渲染与播放 effects，将背景逻辑拆到独立组件。
  - `frontend/src/App.css`、`frontend/src/style.css`：背景样式从聊天窗口根节点移到右侧内容区，避免原有半透明背景与公共遮罩叠加过暗。
  - `frontend/src/App.test.tsx`、`frontend/src/components/AgentChatView.test.tsx`：背景测试迁移到公共背景层。
- 规格：更新 `agent-chat-window` 中背景应用范围和视频播放控制要求；设置文案同步调整。
- 后端不修改，不涉及数据库查询、索引、接口协议或持久化格式变更。
- 异常处理：视频加载或播放失败继续通过 `onError` 隐藏并回退默认外观，不影响聊天和终端；背景层常驻后不会因会话切换中的数据变化重新挂载。
