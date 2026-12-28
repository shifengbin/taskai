# Proposal

## Why

代理在回复里经常把本机截图、本地 HTML 页面或其他产物写成 Markdown 链接（例如 `[查看来电接听截图](</home/.../incoming.png>)`）。现在 PC 端点击会被 Wails 的地址校验拒绝，安卓端只显示蓝色下划线且不可点，标准图片语法也显示不出本地图片，用户只能看到一串链接文字，既不能在会话里直接查看结果，也不能把文件保存下来。

## What Changes

- 识别代理会话 Markdown 中的本地文件链接（`[文字](目标)` 和 `![文字](目标)`），支持绝对路径、`file://` 以及相对任务工作目录的路径，并校验目标位于任务工作目录内。
- 图片：在消息中直接显示，点击放大查看。
- 本地 HTML：在消息中嵌入隔离的页面预览（限定高度，可点击放大全屏），预览页面能正常加载同目录资源。
- 其他文件：显示为可点击的下载链接；PC 端弹出另存为窗口保存副本，安卓端下载到手机“下载”目录。
- PC 端和安卓端采用同一套规则；远程服务新增受登录校验的文件预览和下载能力。
- `http/https` 外链行为保持不变；本次只处理代理消息 Markdown 里的链接，不改变工具卡片里的文件路径。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-chat-window`: 代理消息中的本地文件链接按目标类型渲染：图片内嵌显示、本地 HTML 隔离预览、其他文件可点击下载。
- `android-client`: 安卓端代理会话支持本地图片和本地 HTML 的内嵌预览与全屏查看，其他文件可点击下载到手机。
- `remote-client-protocol`: 远程接口提供任务工作目录内文件的图片/页面预览与文件下载，带鉴权和路径边界校验。

## Impact

- `taskai` Go 端：`internal/desktopapi` 新增任务文件读取与校验、Wails 资源通道、另存为下载和远程文件接口。
- `taskai` 前端：`frontend/src/components/AgentChatView.tsx` 的 Markdown 渲染按类型分流，并增加预览、放大和下载交互。
- `taskai` 安卓端：`android/.../ui/Markdown.kt`、代理聊天页面、预览和下载实现。
- OpenSpec：`agent-chat-window`、`android-client`、`remote-client-protocol` 规格。
- 不涉及数据库结构和存储变更。
