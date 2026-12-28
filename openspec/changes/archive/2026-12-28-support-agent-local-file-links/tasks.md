# Tasks

## 1. Go 端本地文件解析与校验

- [x] 1.1 新增任务本地文件链接解析与分类入口：支持去掉 `<>`、解析 `file://`、绝对路径和相对任务工作目录的路径，按任务工作目录做规范路径与符号链接校验，拒绝目录和越界路径，按扩展名分类为图片（png/jpg/jpeg/gif/webp/bmp）、本地 HTML（html/htm）和其他文件，并校验图片 5MB、HTML 2MB 上限；验证 `go test ./internal/desktopapi -run TestResolveAgentFileLink` 覆盖各类路径、相对路径、`..` 越界、符号链接越界、目录、大小上限和不存在的文件
- [x] 1.2 新增 PC 端任务文件资源路由 `/agent-task-files/<taskId>/<relative-path>` 并接入 `AssetServer.Handler`：仅允许 GET/HEAD，按 1.1 校验后流式返回图片或 HTML 及相对资源，根据 Referer 将根路径资源（如 `/preview.css`）映射到当前预览目录并再次校验，设置正确 Content-Type 和 `X-Content-Type-Options: nosniff`；验证 Go 测试覆盖正常读取、相对与根路径资源、越界拒绝、超限拒绝和 404
- [x] 1.3 新增 PC 端另存为下载方法并接入桌面适配层：校验目标后打开 Wails 另存为对话框，复制文件副本，目标已有同名文件时自动生成带序号的名称不覆盖；重新生成 Wails 前端绑定并运行 `go test ./internal/desktopapi -run TestSaveAgentFile` 覆盖保存成功、重名序号、取消和失败返回，检查 `git diff -- frontend/wailsjs/` 绑定更新正确

## 2. PC 前端 Markdown 本地文件展示

- [x] 2.1 调整 `AgentChatView.tsx` 的 Markdown 地址过滤与本地目标识别：自定义地址过滤放行本地路径写法但继续拦截 `javascript:`、`data:` 等危险协议，从会话取 `taskId`，流式输出期间先按普通链接显示，消息完成后再调用本地文件解析方法获取类型和访问地址；验证 `AgentChatView.test.tsx` 覆盖 `[]()`、`![]()`、`file://`、Windows 路径、危险协议、外部链接保持原行为和流式期间不解析
- [x] 2.2 实现本地图片内嵌显示：直接加载任务文件资源地址，按需加载，点击复用现有放大图片弹层，加载中显示占位，超限或加载失败退回原链接文字；验证组件测试覆盖图片渲染、点击放大、懒加载和失败回退
- [x] 2.3 实现本地 HTML 隔离预览与全屏查看：消息内固定高度 sandbox iframe（放行脚本、表单、弹窗，不放同源访问和顶层导航），设置 referrer 策略以支持根路径资源，提供放大入口和全屏层，加载失败显示“页面无法预览”和重试入口；验证组件测试覆盖 iframe 隔离属性、放大与关闭、失败占位和重试
- [x] 2.4 实现其他本地文件下载交互：点击链接调用另存为下载方法，处理保存成功、用户取消和失败提示；验证组件测试覆盖成功、取消和错误提示
- [x] 2.5 统一本地文件解析结果与图片/预览的按需加载缓存：同一条消息重复渲染不重复解析或读取，不可见区域不发起加载，滚动到可见后再加载；验证组件测试覆盖重复渲染复用解析结果和可见性触发加载

## 3. 远程文件接口

- [x] 3.1 远程服务新增任务文件读取能力：注册 `ResolveAgentFileLink` RPC，并新增需要登录 Cookie 的 GET 路由 `/api/v1/agent-files/<taskId>/<relative-path>`，复用 1.1 的校验与分类；图片和 HTML 校验大小后返回内容，其他普通文件流式返回并带文件名；未登录、任务不存在、越界、目录、超限、不存在的请求返回明确中文错误；验证远程服务测试覆盖成功读取、流式下载头、各错误分支和未登录拒绝

## 4. 安卓端展示与下载

- [x] 4.1 扩展 `Markdown.kt` 解析：识别 `![文字](目标)` 图片语法、尖括号包裹的目标以及本地图片/HTML 链接，保留现有标题、列表和行内样式解析；验证 `MarkdownTest.kt` 覆盖图片语法、尖括号路径、普通链接和异常输入不崩溃
- [x] 4.2 安卓端本地图片内嵌显示：调用远程解析方法获取类型和地址，通过带登录 Cookie 的请求读取图片字节并解码显示，按路径缓存、滚动可见时再加载、流式完成后才解析，点击复用现有图片预览弹层，失败退回原链接文字；验证 Android JVM 单元测试覆盖解析分类与缓存，并在模拟器验证图片显示、放大和失败回退
- [x] 4.3 安卓端本地 HTML 隔离预览：消息内嵌入限高 WebView，不注入原生桥接、关闭文件与内容访问、限制页面停留在预览地址，请求拦截中补登录 Cookie 并将根路径资源映射到当前预览目录；提供“放大”入口打开全屏预览，加载失败显示失败占位和重试；验证模拟器覆盖页面加载、交互、全屏、根路径资源和无法访问 TaskAI 接口
- [x] 4.4 安卓端其他文件下载：点击下载链接通过带登录 Cookie 的 GET 请求流式下载并保存到手机“下载”目录，重名自动加序号，完成后提示结果，失败提示且不影响会话；验证 Android JVM 单元测试覆盖保存文件名去重逻辑，并在模拟器或设备验证文件出现在下载目录

## 5. 集成验证

- [x] 5.1 运行 `go test -race ./...`、`cd frontend && npm test && npm run build`、`scripts/build-linux.sh`、Android 构建脚本和 `:app:testDebugUnitTest`，确认全部通过
- [x] 5.2 用包含本地截图、本地 HTML 页面和其他文件链接的真实代理会话在 PC 和安卓端验证：PC 图片内嵌放大、HTML 预览全屏、其他文件另存为；安卓图片显示、HTML 预览全屏、文件下载到“下载”目录；确认外部链接和工具卡片行为不变
- [x] 5.3 运行 `openspec validate support-agent-local-file-links --strict`，确认三个规格增量与实现一致

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更并同步规格。
- 确认 `openspec/specs/agent-chat-window/spec.md`、`android-client/spec.md` 和 `remote-client-protocol/spec.md` 已包含新增要求。
