# Design

## Context

动机见 `proposal.md`，这里只列影响实现的现状和约束：

- 远程服务端已提供完整协议：`POST /api/remote/v1/auth/login|logout`、`GET /api/remote/v1/auth/me`、`POST /api/remote/v1/rpc/<方法名>`（白名单约 70 个方法，覆盖任务、模板、额外信息、快捷输入、生命周期、设置、Git、GitLab、终端、Agent、会话目录、所有权转移、快照、目录浏览、附件上传）、WebSocket `/api/remote/v1/events`、聊天背景媒体 `/agent-chat-background/*`。
- 非 GET/HEAD 请求和 WebSocket 握手都会校验 `Origin` 头，必须等于配置的对外访问地址（支持通配符主机）；会话保存在 `HttpOnly; Secure; SameSite=Strict` 的 Cookie `taskai_remote_session` 中。
- 事件帧为 `{"event","data"}`；终端和 Agent 会话按设备归属，支持快照与序号去重；终端事件含 ANSI 输出流，Agent 事件是结构化增量（消息、推理、工具、审批、提问等）。
- 安卓工程当前：`compileSdk 34`、`minSdk 26`、Kotlin 1.9.10、AGP 8.2.1、`android.useAndroidX=false`；只依赖 OkHttp、jsoup、JUnit，界面用系统 View；`scripts/build-android.sh` 使用 `--offline` 构建。现有 `cpolar/`、`CredentialStore`、`AndroidKeystoreCipher` 可复用。
- 前端 `frontend/src` 是行为参考：`transport.ts` 管远程调用和重连，`agent-chat.ts` 是 Agent 事件状态归约，`terminal-session.ts` 管 xterm 输出合批，`api.ts` 列出全部远程方法参数；`frontend/node_modules/@xterm` 提供 xterm.js 6、addon-fit 和 CSS。

## Goals / Non-Goals

**Goals:**

- 原生界面覆盖远程客户端规格中的全部手机端功能，仅终端视图使用本地 WebView 承载 xterm.js。
- 直接复用现有远程协议，不改变服务端和桌面端行为。
- 保持现有安全约束：HTTPS 证书校验、会话凭证不暴露给页面脚本、TOTP 不保存、密码加密保存、终端本地页不访问网络。
- 断线重连、前后台切换和会话所有权规则与现有规格一致。

**Non-Goals:**

- 不改造服务端接口或数据结构，不做服务端联调之外的协议扩展。
- 不实现后台常驻、后台通知或推送。
- 不提供桌面专属入口（打开任务文件夹、自动更新、退出桌面应用、修改 PC 端聊天背景、终端路径拖放），安卓端不显示服务端聊天背景图片或视频；安卓端可在本机设置静态图片或视频动态背景，只作用于本机，不读取或修改服务端聊天背景设置。
- 不追求与网页端像素级一致的样式，按手机竖屏重新组织原生布局。

## Decisions

### 1. 复用现有远程协议，不改服务端

原生客户端只使用现有 HTTP RPC、WebSocket 事件、快照和媒体路由。选择理由：服务端已把桌面业务规则封装成白名单方法，另写接口会重复校验与状态流转逻辑，违反“远程接口复用桌面业务规则”。

- 每次写操作和 WebSocket 握手显式带 `Origin`：由配置的服务器地址推导 `https://host[:port]`。服务端按配置的通配符/精确地址校验，不需要服务端改动。
- `auth/login` 传 `deviceName`（例如手机型号或“Android 手机”），并设置带 `Android` 的 User-Agent，避免设备列表显示为“远程设备”。
- HTTPS 使用系统默认信任链，不自定义 `HostnameVerifier`/`TrustManager`；明文 HTTP 继续由 `network_security_config.xml` 禁止。
- 保存设置时必须带上当前 `remoteAccessEnabled`、`remoteAccessPort`、`remoteAccessPublicOrigin` 三个字段的当前值，否则服务端的远程设置保护检查会返回 403（网页端通过整份回传满足这一点）。

### 2. 界面技术栈：Kotlin + Jetpack Compose

使用单 Activity + Compose Navigation + 每页面 ViewModel，共享数据放在应用级状态容器。选择理由：任务树、流式聊天、多个表单弹窗用声明式 UI 代码量更少、状态更新更直观；当前网络可下载依赖，首次同步一次后可继续离线构建。备选系统 View 不新增依赖但手写列表、聊天、表单工作量明显更大。

- 打开 `android.useAndroidX=true`，加入 Compose（Material3）、Activity Compose、Lifecycle/ViewModel Compose、Navigation Compose、AndroidX WebKit（`WebViewAssetLoader`），以及 kotlinx.serialization JSON（与选定的 Kotlin/Compose 版本兼容，实现时按兼容矩阵锁定）。
- 保留现有 `android/` 单模块结构，按职责分包：`net/`（RPC、WebSocket、会话存储）、`model/`（数据类）、`state/`（共享状态、事件归约、ViewModel）、`ui/`（页面）、`terminal/`（WebView 宿主与桥接）、`assets/terminal/`（内置 xterm 资源）。
- 备选：每页面独立 Activity/Fragment（样板代码多，状态共享麻烦，否决）；底部导航（终端和 Agent 会话从属任务，与现有数据组织不符，否决）。

### 3. 页面结构

沿用当前手机网页的心智模型，用页面栈代替弹窗：

- 入口流程保留：cpolar 登录 → 隧道列表 → 连接或手动输入地址。
- 原生 TaskAI 登录页（密码、TOTP、记住密码）→ 任务列表页。
- 任务列表页尽量按 PC TaskTree 实现：分段状态标签与数量、顶部“任务与终端”操作区（选择删除、展开/收起全部、新建任务）、任务组任务卡（任务色边条、标题描述、生命周期标签、状态色/呼吸动画、选中边框与开始反馈）、左侧任务色连接线连接的子项（44dp 代理头像或终端图标、代理类型标签、状态文字、关闭按钮、对方会话归属标签）、折叠聚合状态色和“在 App 中展示”菜单过滤；保留上移/下移排序。新增任务页的额外信息列表使用受限高度的懒加载列表，避免一次渲染数百条信息导致卡顿。
- 内容页：点击任务进入任务详情页；点击终端进入终端页；点击 Agent 会话进入聊天页；点击对方会话先弹应用内转移确认框。
- 任务详情页按 PC 详情样式重排：顶部标题区（任务色标记、标题、状态标签、描述与元信息）、主操作按钮行、生命周期执行横幅、项目信息与 Git 标签页；项目信息用统一分区卡片展示任务模板、额外信息（按分类分组）、系统环境变量、生命周期输入复制、工作目录和会话；Git 页按仓库卡片展示分支/远程标签、状态、提示、提交信息和单个操作按钮。
- 独立页面：设置（本机背景、工作区、Shell、快捷键、备注、任务菜单、状态管理、生命周期、模板；隐藏远程访问区）、信息管理（额外信息、模板、目录）、GitLab 导入。
- 应用整体使用沉浸式全屏：隐藏系统状态栏和系统导航栏，所有页面使用 44dp 紧凑半透明顶部栏（返回、紧凑标题、操作按钮），内容占据其余屏幕空间；精简样式聊天输入区将附件按钮、输入框和发送/排队/停止按钮放在同一行，输入框多行最多展开两行。
- 返回键按页面栈返回；有对话框/菜单时先关闭它们；不在可返回页面时退到后台。
- 启动加载完成后恢复上次停留的任务详情、终端或 Agent 聊天页面；应用被关闭或重启后仍可继续上次操作。
- 确认和提示统一用 Compose 主题对话框，不使用系统原生 `AlertDialog` 外观或浏览器提示。

### 4. 网络与会话层

- `RemoteApiClient`：共享 OkHttpClient，提供 `call(method, args)`，按远程协议发送 `{"args":[...]}` 并把 `{"error":{"code","message"}}` 转成带状态码的业务异常；401 统一触发会话失效事件并回到登录页。
- `SessionStore`：用 OkHttp `Cookie` 格式持久化会话 Cookie，使用现有 `AndroidKeystoreCipher` 加密后存 SharedPreferences；HTTP 和 WebSocket 请求从该存储注入 `Cookie` 头。登录成功写入，退出登录/收到 401/清除数据时删除。不再向 WebView 暴露密码或 Cookie 接口。
- `RemoteEventSocket`：OkHttp WebSocket 连接 `/api/remote/v1/events`；解析 `{"event","data"}` 分发；断开后按 1s 起指数退避到 30s 重连，重连前先查 `/auth/me`，401 则停止并通知登录页；连接状态暴露给界面显示“已断开，重连中”。
- 前后台：应用进入后台时断开 WebSocket（允许后台断线），回到前台重新连接并走重连流程；断线期间草稿保留在 ViewModel/本地状态中。
- 数据归约：共享数据（任务、设置、会话目录）由服务端为准；`task-catalog:event` 触发重新拉 `ListTasks`，`session-catalog:event` 触发重新拉 `ListSessionCatalog`，`task-lifecycle:event` 和 `task-realtime-status:event` 直接更新对应任务；`session-transferred:event` 关闭对应会话并提示。本地界面状态（选中项、滚动位置、草稿、终端/会话别名、终端备注）只存在本机。

### 5. 终端本地 WebView

- 资源：将 `@xterm/xterm` 的 `xterm.js`、`xterm.css` 和 `@xterm/addon-fit` 复制到 `android/app/src/main/assets/terminal/`（约 350KB），由脚本从 `frontend/node_modules` 同步并提交到仓库，避免重复维护。
- 加载方式：用 `WebViewAssetLoader` 把 `assets/terminal` 映射为固定的本地 HTTPS 地址加载，`shouldInterceptRequest` 拦截并拒绝所有非本地资源请求，确保页面不访问网络；关闭文件访问和内容访问，禁止混合内容。
- 桥接：只暴露一个窄 JS 接口，包含终端输入、尺寸变化、复制文本和就绪通知；原生向页面注入输出、重置和主题/字体设置。不提供会话凭证、密码、文件或任意网络能力。
- 原生负责协议：持有 WebSocket，先订阅事件再取 `GetTerminalSnapshot`，用快照 `seq` 丢弃更早的实时事件；输出按约 32ms 合批后注入页面；页面尺寸变化调用 `ResizeTerminal`。选择复制走系统剪贴板和上述桥接；终端页按 PC 样式布局：顶部紧凑栏放置快捷输入、备注（带数量角标）和更多菜单（粘贴/重命名/关闭），终端内容占满剩余空间，底部为紧凑移动按键条，仅在用户上滚时悬浮显示回到底部按钮，状态异常以悬浮提示展示。
- 备选：纯原生实现 VT/ANSI 渲染（工作量大、易出兼容问题，当前不做）；远端 xterm 页面（仍有下载问题，否决）。

### 6. Agent 聊天

- 原生 Compose 聊天页，状态归约沿用网页 `agent-chat.ts` 的规则：历史分页（`ListAgentSessionHistory` / `ReadAgentSessionHistory`）加回放事件，按 `itemId`/`requestId` 去重，处理消息增量、推理、工具调用、审批、提问、轮次状态、错误和会话退出；重连或接管会话时用 `GetAgentSessionSnapshot` 补齐。
- 流式增量在短时间窗口内合批后再更新界面，避免每个 delta 触发一次重排。
- Markdown 用精简的 Compose 渲染器（段落、标题、粗体/斜体、行内代码、代码块、列表、链接），不引入完整的 Markdown 库；表格等复杂语法降级为纯文本显示。
- 附件：系统文件选择器选择多个文件，客户端先检查 20MB 单文件上限，读取后以 base64 调用 `AddAgentAttachmentData`；失败时保留输入文本和原有附件。
- 聊天背景：安卓端在设置页“本机背景”提供本地图片或视频选择及清除；图片压缩保存、视频复制到应用私有目录，均只保存在本机并显示在应用页面和聊天区域；视频静音循环播放，系统开启减少动态效果时暂停。背景不读取、不展示、不上传也不修改服务端聊天背景，保存设置时保持服务端背景值不变；不提供修改 PC 端聊天背景的入口。
- 展示样式（详细/精简）遵循 `agent-chat-display-style` 规格：空值或非法值按未选择处理，首次启动弹出不可跳过的样式选择框并立即保存所选样式，设置页提供跟随亮暗模式的静态预览卡片；选定后的详细/精简布局、审批与提问卡片、斜杠命令面板、消息引用与指令、对话备注等与网页端行为对齐。
- 权限模式、模型、思考等级、旁问、压缩、截断、fork、编辑重发等操作都调用现有同名 RPC。

### 7. 测试与验证

- JVM 单元测试（复用现有 JUnit + MockWebServer）：RPC 请求格式、`Origin`/Cookie/错误映射、401 处理、会话加密存储、重连退避、终端和 Agent 事件归约去重、设置保存保留受保护字段、精简 Markdown 渲染。
- 模拟器手动验证：更新 `docs/remote-access.md` 第八节步骤，覆盖原生登录、任务列表实时更新、任务操作、终端快照/输入/快捷键栏、Agent 聊天与审批、会话转移、切后台再回前台、断网重连、退出登录和设备注销。
- 设置页补齐终端配色完整编辑与预览、终端快捷键多步骤编辑、任务菜单/生命周期/任务模板完整增删改和排序、状态管理 HTTP 帮助弹窗；信息管理页用“额外信息管理 / 快捷输入管理”两个页签组织并支持搜索与排序；网络异常统一转为中文提示。

## Risks / Trade-offs

- [原生功能面大，Agent 聊天和任务表单细节多] → 按“基础层 → 任务 → 终端 → Agent 聊天 → 设置与辅助功能 → 整体验证”拆分任务，先跑通客户端和主流程再补细节。
- [事件归约漏掉或重复渲染某个 Agent 事件] → 以网页 `agent-chat.ts` 为行为基准写表驱动测试，覆盖增量、完成、审批/提问已处理、重连快照和重复事件。
- [终端 WebView 仍有 JS 但需要保证不触网、不泄露凭证] → 本地资源拦截、白名单式窄桥接接口、关闭文件访问；测试检查非本地请求被拦截。
- [Compose 依赖导致离线构建失效] → 首次联网同步依赖并验证 `--offline` 构建通过；在文档中记录同步步骤。如果环境无法联网则回到系统 View 方案。
- [后台断开后漏事件] → 依赖服务端快照与事件序号规则，回前台先拉快照再接收实时事件。
- [升级后原 WebView 会话失效需重新登录] → 在变更说明中注明；已保存的管理员密码仍可自动填入，用户只需输入 TOTP。

## Migration Plan

- 服务端数据、任务文件和远程鉴权文件均不变，无需迁移；旧 APK 可继续使用。
- 安卓端替换为原生界面后，原 WebView 中的会话 Cookie 不迁移，首次打开需要重新登录一次；勾选过“记住密码”的用户会自动填入管理员密码。
- 回滚：重新安装旧版 APK 即可，服务端协议兼容，不影响任务和会话数据。
- 构建迁移：先联网同步 Compose/AndroidX 依赖并确认 `scripts/build-android.sh --offline` 构建成功，再把依赖同步结果留在本机 Gradle 缓存中。
