# Design

## Context

参见 `proposal.md`。当前背景功能（已发布 v0.0.16）：

- 设置 `agentChatBackground` 只保存文件名，图片按内容哈希存放在应用数据目录的 `backgrounds/`。
- 后端 `agent_background.go` 只识别 PNG/JPG/WEBP/GIF，资源路由 `/agent-chat-background/<name>` 用 `http.ServeContent` 流式读取。
- 前端图片用根节点 CSS 背景和主题色半透明遮罩显示。

视频扩展的约束：

- WebView 的视频能力依赖操作系统/WebView 的编解码器，应用不内置。
- 本机已确认 GStreamer 有 `qtdemux`、`isomp4`、`avdec_h264`、`matroskademux`、`vp8dec`、`vp9dec`、`av1dec`；Go 的 `http.DetectContentType` 能识别 `video/mp4` 和 `video/webm`。
- WebKitGTK 的媒体播放器不支持 `wails://` 自定义 scheme（Wails issue #4412），视频请求不会进入资源处理器；用本机 HTTP + Range 时同一 WebKit 可以正常播放用户的 4K H.264 文件。
- 现有设置字段、文件存储和资源路由可以复用，不需要修改 `tasks.json` 结构。

## Goals / Non-Goals

**Goals:**

- 在现有背景设置中同时支持图片和 MP4/WebM 视频。
- 视频作为整页背景静音循环播放，主题遮罩保持可读。
- 视频播放失败、文件缺失和系统减少动态效果时都能安全回退。
- 不限制文件大小，不把媒体内容写进设置，不转 base64。

**Non-Goals:**

- 不支持 MOV、OGV、MKV 等其它视频容器；不做视频转码。
- 不内置编解码器，不保证所有系统都能播放 H.264/WebM。
- 不按任务/代理分别设置，不做背景可见度滑块、裁剪或焦点位置。
- 不提供视频声音、控制条、进度或暂停按钮（减少动态效果除外）。
- 不为视频生成缩略图或封面。

## Decisions

### 决策 1：支持 MP4 和 WebM，沿用现有存储

文件选择框接受图片和 `.mp4`、`.webm`。后端用 `http.DetectContentType` 识别：

- `video/mp4` → `.mp4`
- `video/webm` → `.webm`

图片继续映射到原有扩展名。文件仍按内容哈希复制到 `backgrounds/`，不限制文件大小，边复制边计算 SHA-256。文件名校验、清理正则和资源路由的正则增加视频扩展名。现有图片文件名保持不变。

不直接支持 MOV/OGV：浏览器和 WebKit 的容器支持不一致，容易出现“能选但不能播”。

### 决策 2：设置仍然只存文件名，按扩展名区分类型

`agentChatBackground` 继续是字符串。前端根据扩展名判断：

- 图片：`.png`、`.jpg`、`.jpeg`、`.webp`、`.gif`
- 视频：`.mp4`、`.webm`

这样旧设置完全兼容，不需要新增字段或迁移。选择图片/视频后后端只返回受管理的文件名；类型由同一个文件名推导。

### 决策 3：视频使用独立背景层，图片保持现有 CSS 背景

图片继续使用根节点的 `agent-chat-view-with-background` 和 `--agent-chat-background-image`，不改动已发布行为。

视频需要在内容下面放一个 `<video>` 元素，因此 `AgentChatView` 增加一个始终存在的内容包装层：

```
<div data-testid="agent-chat-view" class="relative ... bg-snap-surface">
  {video ? <video class="absolute inset-0 h-full w-full object-cover pointer-events-none" .../> : null}
  {video ? <div class="absolute inset-0" style="background: var(--snap-surface)"/> : null}  // 遮罩
  <div class="relative z-10 flex h-full min-h-0 min-w-0 flex-col">
    ...现有标题栏、时间线、输入区...
  </div>
</div>
```

- 视频属性：`autoPlay loop muted playsInline`、无 controls、`object-fit: cover`、`aria-hidden`、`tabIndex=-1`。
- 视频未成功加载时不显示，避免黑块；`onCanPlay` 后显示，`onError` 时保持隐藏并回退默认背景。
- 图片路径不渲染视频/额外遮罩，保持现有 CSS 效果。
- 内容包装层始终存在，保证视频层永远在内容下面；不改变现有布局断点。
- 保留 `loop`；不再用 `ended` / `paused` 事件立即重播，改由决策 9 按会话状态控制：代理执行中暂停，回合结束后恢复。卸载或切换视频时解除控制，避免误触发。

### 决策 4：减少动态效果

读取系统 `prefers-reduced-motion`。开启时：

- 不渲染或立即暂停视频背景，按无动态背景处理（保留默认外观）。
- 设置页的视频预览同样不自动播放。

这满足系统级无障碍偏好，不需要额外设置项。

### 决策 5：设置页预览按类型切换

- 图片继续用 `<img>` 预览。
- 视频用 `<video autoPlay loop muted playsInline>` 预览，不显示控制条。
- 视频 `onError` 显示“背景视频无法播放，可能是系统缺少对应编解码器。”，但允许用户继续保存或清除；聊天窗口会按播放失败回退。
- 选择期间按钮显示“正在读取背景…”，不限制大小，大视频复制/哈希可能等待较久。

### 决策 6：图片走 Wails 资源路由，视频走本机 HTTP 服务

图片继续使用 Wails 自定义资源路由 `/agent-chat-background/<name>`。视频不能走同一个路由，因为 WebKitGTK 的媒体播放器不实现 `wails://` 自定义 scheme（Wails issue #4412），视频请求根本不会进入资源处理器。

视频使用一个只绑定 `127.0.0.1` 随机端口的本机 HTTP 服务：

- 复用同一个背景资源 handler，继续用 `http.ServeContent` 提供 Range、HEAD、Last-Modified 和内容哈希缓存。
- 首次请求 `GetAgentChatBackgroundBaseURL` 时惰性启动，返回 `http://127.0.0.1:<port>`；应用退出时关闭。
- 只提供 `/agent-chat-background/<name>`，带 `Access-Control-Allow-Origin: *`，不对外监听。
- 前端视频地址使用该 HTTP 地址；图片仍使用相对的自定义 scheme 地址。

Content-Type 增加 `.mp4` → `video/mp4`、`.webm` → `video/webm`。内容哈希文件名继续使用一年 immutable 缓存。

不采用 blob URL：大视频会整体进内存；不采用开发服务器：生产环境没有；不依赖自定义 scheme 注册：媒体播放器不会走它。

编解码器由 WebView/操作系统提供：本机已确认可播放 H.264 和 VP9；其它 Linux 环境可能缺少插件。前端在视频 `onError` 时回退，不把“能选择”当成“一定能播放”。应用不引入 FFmpeg 或其它转码依赖。
- [视频持续解码增加 CPU/电量消耗] → 只有用户主动设置视频背景时才启用；减少动态效果时停用；后续可考虑增加“暂停动态背景”开关。
- [本机 HTTP 服务端口/跨源问题] → 只绑定 127.0.0.1 随机端口并设置 CORS；页面通过 `GetAgentChatBackgroundBaseURL` 获取地址；退出时关闭。

### 决策 7：清理和兼容

启动清理逻辑的正则增加视频扩展名，未被设置引用的视频和图片都会被删除。旧版本的图片背景文件名继续有效；旧版本遇到视频文件名时会按图片加载失败并回退默认背景，不需要数据迁移。

### 决策 8：测试

- 后端：视频 MIME 识别、扩展名生成、同视频复用、换视频新文件、视频资源路由的 Content-Type/Range/404/405、清理。
- 前端：扩展名判断；设置页图片和视频预览；视频层渲染；播放失败隐藏；减少动态效果不自动播放；现有图片背景回归；代理执行中暂停、回合结束恢复、等待回答保持暂停、可见性切换。
- 集成：真实 MP4/WebM 手动验证整页背景、静音循环、亮暗模式、减少动态效果、播放失败、清除、大文件，以及长聊天负载下确认执行期暂停、空闲恢复、CPU 不再空转。

### 决策 9：代理执行期间暂停背景视频

背景视频保留 `loop`，移除 `ended` / `paused` 上的立即 `play()`。视频播放由会话状态和页面可见性控制：

- 会话处于 `starting` 或 `working`（代理回合执行中、等待回答或审批）时，背景视频 MUST 暂停。
- 会话回到 `idle` 或 `exited`（用户查看历史）且页面可见时，背景视频 MUST 恢复播放。
- 页面隐藏或窗口最小化时暂停；恢复可见时按会话状态决定是否播放。
- 暂停和恢复不视为播放失败；视频解码失败仍通过 `onError` 回退默认背景。
- 组件卸载或切换视频时移除可见性监听，避免误触发。

备选：一直播放 + 播放看门狗。实测在长聊天负载下恢复效果不好，否决。

备选：只在窗口隐藏时暂停。不能解决代理执行期间的资源争抢，否决。

## Risks / Trade-offs

- [代理执行期间背景静止] → 有意的取舍；回合结束后恢复播放，优先保证聊天界面流畅。
- [长聊天空闲时仍可能占用主线程] → 暂停只覆盖执行期；如果空闲时仍卡顿，后续单独优化长聊天时间线的渲染。
- [等待回答或审批期间暂停] → 会话仍在回合中，保持暂停；回合结束后恢复。
- [暂停和恢复时序] → 用一个同步函数统一处理 `session.state` 和 `document.hidden`，避免 `onPause` / `onEnded` 与状态控制互相打架。

- [系统缺少 H.264/VP9 编解码器] → 视频无法播放时隐藏并回退默认背景；设置页显示错误；不内置编解码器。
- [视频持续解码增加 CPU/电量消耗] → 只有用户主动设置视频背景时才启用；减少动态效果时停用；后续可考虑增加“暂停动态背景”开关。
- [本机 HTTP 服务端口/跨源问题] → 只绑定 127.0.0.1 随机端口并设置 CORS；页面通过 `GetAgentChatBackgroundBaseURL` 获取地址；退出时关闭。
- [超大视频复制和哈希耗时] → 不限制大小，设置页显示加载状态；复制只走一次流式读取，不额外占内存。
- [视频格式伪装成图片扩展名] → 以后端检测到的 MIME 决定扩展名，前端按文件名的扩展名判断类型。
- [减少动态效果行为] → 使用 `prefers-reduced-motion`，不自动播放。
- [设置页预览大视频开销] → 预览和聊天窗口共用同一资源 URL，浏览器会缓存；用户关闭设置后视频卸载。

## Migration Plan

1. 后端识别和存储增加视频格式；现有图片文件名不变。
2. 前端按扩展名判断类型；旧设置自动按图片处理。
3. 没有 `tasks.json` 字段变化，不需要迁移。
4. 回滚：旧版本会把视频文件名当图片加载失败并回退默认背景；可手动删除 `backgrounds/` 中的视频文件。

## Open Questions

- 后续是否支持 MOV/OGV。
- 后续是否增加“暂停动态背景”开关或可见度滑块。
- 后续是否为视频生成海报帧，避免设置页预览加载完整视频。
