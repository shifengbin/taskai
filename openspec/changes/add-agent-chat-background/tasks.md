# Tasks

## 1. 后端：设置字段和背景文件

- [x] 1.1 `settings.Settings` 增加 `AgentChatBackground` 字段，`Default` 为空，`Validate` 允许空值并校验受管理文件名格式（拒绝路径分隔符和 `..`）。验证：设置单元测试覆盖空值、合法文件名和非法路径名。
- [x] 1.2 `App` 保存应用数据目录，新增背景文件服务：严格文件名校验、读取文件头识别 PNG/JPEG/WEBP/GIF、边复制边计算 SHA-256、按内容哈希写入 `backgrounds/`、启动时清理未引用文件。验证：单元测试覆盖格式识别、同图复用、换图生成新文件、非法文件名和清理。
- [x] 1.3 新增 Wails asset handler：在 `assetserver.Options` 注册 `/agent-chat-background/<name>`，只接受 GET，校验文件名，返回正确的 Content-Type、缓存头和 Range 支持；缺失/非法返回 404，非 GET 返回 405。验证：`httptest` 覆盖正常读取、404、405、路径穿越和缓存头。
- [x] 1.4 新增 `SelectAgentChatBackground` Wails 绑定：打开图片选择框，校验并复制图片，返回文件名；取消选择返回空。运行 `wails generate module` 并同步前端 API 类型。验证：绑定生成成功，前端类型检查通过。

## 2. 前端：设置页和聊天背景

- [x] 2.1 `SettingsRecord` 增加 `agentChatBackground`；在“工作区与外观”页增加“聊天代理背景图”：缩略图、“选择图片”、“清除背景”、选择中的加载状态和错误提示。验证：组件测试覆盖选择、预览、清除、加载、错误和取消。
- [x] 2.2 `AgentChatView` 增加可选背景 URL，在根节点用“主题色半透明遮罩 + 图片”两层背景铺满整个聊天页面。验证：组件测试覆盖有背景和无背景渲染、遮罩层和样式。
- [x] 2.3 处理设置草稿与已保存背景的关系：选择后立即预览，取消设置恢复已保存背景，保存后聊天窗口更新；背景文件缺失时设置页提示、聊天窗口回退默认外观。验证：App/设置组件测试覆盖保存、取消、缺失文件。

## 3. 集成验证

- [x] 3.1 运行完整验证：`go test -race ./...`、`cd frontend && npm test && npm run build`、`PATH=$HOME/go/bin:$PATH ./scripts/build-linux.sh`，修复所有失败。验证：三组命令全部成功。
- [ ] 3.2 使用真实图片手动验证：选择普通图片和大图片，确认整个聊天页面显示背景且文字可读；切换亮暗模式；清除背景；删除背景文件后确认回退默认；选择非图片文件确认被拒绝。验证：逐项记录结果。
- [x] 3.3 归档前检查：`openspec validate add-agent-chat-background --strict` 通过，主规格与实现一致。

## 4. 视频背景

- [x] 4.1 后端视频格式支持：MIME 识别和扩展名映射增加 `video/mp4`、`video/webm`，文件选择框接受 MP4/WebM，文件名校验、清理正则和资源路由 Content-Type 同步扩展；继续复用内容哈希存储，不限制大小。验证：单元测试覆盖视频 MIME、同视频复用、换视频新文件、路由 Content-Type/Range/404/405 和清理。
- [x] 4.2 前端视频背景：根据扩展名区分图片和视频；`AgentChatView` 增加 `<video autoPlay loop muted playsInline>` 背景层、主题遮罩和内容包装层；视频加载失败时隐藏并回退默认背景；图片背景保持现有渲染。验证：组件测试覆盖视频层、图片回归、加载失败回退和内容布局。
- [x] 4.3 设置页视频预览和减少动态效果：视频用 `<video>` 预览，处理加载中和播放失败提示；读取 `prefers-reduced-motion`，开启时不自动播放视频并回退默认背景。验证：设置组件测试覆盖视频预览、错误提示、减少动态效果和清除。
- [x] 4.4 修复 Linux WebKit 视频来源：新增只监听 127.0.0.1 随机端口的本机 HTTP 媒体服务，复用背景 handler 和 Range；新增 `GetAgentChatBackgroundBaseURL` 绑定，前端视频使用该地址，图片继续走 Wails 自定义路由。验证：HTTP 服务单元测试覆盖 Range/Content-Type，前端 App 测试覆盖视频基础地址。
- [x] 4.5 完整验证和手动验证：运行 `go test -race ./...`、`cd frontend && npm test && npm run build`、`PATH=$HOME/go/bin:$PATH ./scripts/build-linux.sh`；使用真实 MP4/WebM（普通和大文件）验证整页背景、静音循环、亮暗模式、减少动态效果、播放失败回退和清除。验证：命令全部成功，逐项记录结果。

- [x] 4.6 修复视频播放一段时间后停止：保留 `loop`，并在 `ended` 时重置到开头重新播放；检测到非预期 `paused` 时恢复播放，解码失败仍回退默认背景；避免卸载或关闭时误触发。验证：组件测试覆盖 ended 重播和暂停恢复，使用真实 MP4/WebM 验证持续循环。

## Workflow follow-up

- 完成实现和手动验证后归档本变更。
- 后续评估 MOV/OGV、动态背景暂停开关、背景可见度滑块和视频海报帧。

## 验证记录（2026-12-08）

- 视频循环：dev 模式浏览器加载真实 MP4 背景，视频时长 24.65 秒，`loop` 为 true 且正在播放；把播放位置移到结尾前 0.4 秒，2 秒后播放位置回到约 1.07 秒并继续播放，没有停在最后一帧。
- 实现保留 `ended` 重播和非预期 `paused` 恢复；解码失败仍回退默认背景。
