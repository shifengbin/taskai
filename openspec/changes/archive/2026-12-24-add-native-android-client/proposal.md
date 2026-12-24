# Proposal

## Why

当前安卓应用只是原生外壳，任务、终端和 Agent 等全部界面由 WebView 加载远程网页提供。网页前端约 2.7MB（主 JS 1.2MB、CSS 98KB、字体和图片约 1MB），远程静态资源没有缓存头，每次冷启动都要经隧道完整下载再交给 WebView 解析执行，带宽受限时首屏和交互都明显变慢。

## What Changes

- 安卓端改用原生界面（Kotlin + Jetpack Compose）直接调用现有远程 HTTPS RPC 和 WebSocket 事件，不再下载和运行远端网页前端。
- 保留现有 cpolar 登录、隧道列表、手动输入地址和“记住密码”等原生能力。
- 原生实现 TaskAI 登录、任务列表与详情、生命周期操作、模板与额外信息、快捷输入、设置、Git 与 GitLab 操作、会话目录与所有权转移、Agent 聊天（审批、提问、附件、模型、权限、思考等级、旁问、压缩截断）以及断线重连和快照恢复。
- 终端视图保留 WebView，但只加载打包在 APK 内的 xterm.js 资源，不访问网络；WebSocket 由原生层持有，通过窄 JS 桥传递输入输出和尺寸变化。
- 登录会话改为原生加密保存，不再依赖 WebView Cookie；原生界面不再向网页暴露读取或保存管理员密码的接口。
- 页面结构改为任务列表页（未执行 / 执行中 / 已完成标签）加内容页（任务详情 / 终端 / Agent 聊天），设置、信息管理、GitLab 导入为独立页面，使用页面栈和系统返回键导航。
- **BREAKING**：安卓端界面由远端网页替换为原生实现，原 WebView 中的登录会话不再沿用，升级后需要重新登录一次。
- 更新 `android-client` 规格，将界面承载、登录、凭证保存、文件选择和系统能力适配改为原生实现，并保留终端本地 WebView 的安全边界。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `android-client`: 界面承载从“WebView 加载远程页面”改为“原生界面直接调用远程接口”；登录页与会话存储改为原生实现；终端改为加载 APK 内置 xterm.js 的本地 WebView；文件选择、剪贴板、外部链接和返回键等系统能力适配到原生界面。

## Impact

- `android/`：主要改动。新增 Compose/AndroidX 依赖、原生网络与会话层、界面页面和内置终端静态资源；保留 `cpolar/`、`CredentialStore`、`AndroidKeystoreCipher`。
- 远程服务端（Go）和 `frontend/`（React）：协议不变，无需修改。
- 构建：需要打开 AndroidX 并在首次同步时联网下载 Compose 依赖，之后可继续使用 `scripts/build-android.sh` 的离线构建。
- 文档：更新 `docs/remote-access.md` 的安卓端说明和验证步骤。
