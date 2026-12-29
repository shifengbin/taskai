# TaskAI 远程访问与安卓 App 使用说明

## 架构说明

TaskAI 桌面程序内置远程访问服务：

- 默认关闭，开启后只监听 `127.0.0.1:<端口>`（默认 `18766`），不会直接监听公网或局域网地址。
- 公网访问由反向代理或隧道终结 HTTPS 并转发到本机端口；代理需要支持 WebSocket 升级。
- 登录必须同时输入管理员密码和 TOTP 6 位验证码；登录成功后通过 `HttpOnly`、`Secure`、`SameSite=Strict` 的 Cookie 保持会话。
- 任务、设置等共享数据由桌面程序保存；同一任务下的终端和 Agent 会话归属于创建它的客户端，双方列表可见、点击对方会话需确认后转移所有权。
- 远程访问目前只支持安卓原生 App，不再提供网页远程页面和远程聊天背景媒体服务；颜色方案、聊天界面样式、终端外观和聊天背景由各端本地保存。
- Agent 会话调用管理员授权命令时，密码授权框只在拥有该会话的客户端（PC 或安卓端）弹出；密码不会进入事件、聊天历史或大模型，详见 `docs/privilege-authorization.md`。
- 远程接口支持 Claude 文件还原、刷新 MCP 状态、响应 MCP 表单/URL 授权、Codex 代码审查、会话重命名/归档/删除、目标设置与清除、技能刷新以及带说明的压缩；所有操作都会校验会话归属，非法参数、未知授权动作或不支持的操作返回可读错误。

```text
[安卓 App]
        | HTTPS + WSS
        v
[反向代理或隧道: https://taskai.example.com]
        | HTTP + WebSocket（本机回环）
        v
[taskai 桌面程序 127.0.0.1:18766]
        |
        +-- 登录/TOTP/会话/设备管理/审计
        +-- 远程 RPC 与 WebSocket 事件
        +-- tasks.json / 终端 PTY / Agent 进程
```

## 一、配置反向代理或隧道

先在反向代理中把 `https://taskai.example.com` 转发到 `http://127.0.0.1:18766`，并确保代理保留原始 `Host: taskai.example.com` 和安卓 App 发送的 `Origin: https://taskai.example.com`。

### Caddy 示例

Caddy 默认支持 WebSocket 升级并自动转发 Host 和来源地址：

```caddyfile
taskai.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:18766
}
```

### Nginx 示例

需要显式开启 HTTP/1.1 和 WebSocket 升级头：

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl http2;
    server_name taskai.example.com;

    ssl_certificate     /etc/nginx/certs/taskai.example.com/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/taskai.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:18766;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_read_timeout 3600s;
    }
}
```

注意：不要让 Nginx 改写 `Origin`，否则远程服务会返回 403 `origin_not_allowed`。

### frp 示例

`frpc.ini`：

```ini
[taskai]
type = http
local_ip = 127.0.0.1
local_port = 18766
custom_domains = taskai.example.com
```

`frps.ini` 需要开启 HTTPS 虚拟主机端口（通常 `vhost_https_port = 443`），由 frps 或前置代理提供证书。

### Cloudflare Tunnel 示例

```yaml
tunnel: taskai
credentials-file: /etc/cloudflared/taskai.json
ingress:
  - hostname: taskai.example.com
    service: http://127.0.0.1:18766
  - service: http_status:404
```

## 二、在 PC 上开启远程访问

1. 打开 TaskAI 设置 -> “远程访问”。
2. 在“登录密码”区域设置至少 8 位密码。PC 本机修改密码时不需要输入当前密码。
3. 在“TOTP 绑定”区域点击“生成 TOTP 二维码”，用手机验证器扫码并输入当前 6 位验证码，点击“确认绑定”。绑定生效后 PC 上会记录一条绑定审计。已绑定时可以点击“删除 TOTP 绑定”，删除后自动关闭远程访问并注销全部远程设备。
4. 填写“本地监听端口”（默认 18766）和“对外访问地址”（与反向代理域名一致，例如 `https://taskai.example.com`）。如果域名不固定（例如 cpolar 动态域名），可以填写通配符地址如 `https://*.cpolar.*` 或 `https://*.cpolar.cn`：`*` 必须作为完整标签，最左侧 `*` 匹配一个或多个子域名标签，其他位置的 `*` 只匹配单个标签；例如 `https://*.cpolar.*` 可以匹配 `abc.cpolar.cn`、`abc.cpolar.top` 和 `a.b.cpolar.cn`，但不会匹配 `cpolar.cn`、`evilcpolar.cn` 或 `abc.cpolar.evil.com`。
5. 点击“测试连接”确认本机能通过对外地址访问一次；通配符地址无法直接测试，需要使用实际公网域名访问验证。然后点击设置对话框底部“保存”。
6. 勾选“启用远程访问”后再次保存，服务开始监听 `127.0.0.1:<端口>`。

> 修改密码、重新绑定 TOTP 或删除 TOTP 绑定后，所有已登录的远程设备会话会立即失效，需要重新登录。

## 三、设备管理与审计

- “已登录设备”列出设备名称、最近活动时间和来源 IP，可逐个注销或“注销全部设备”。注销会立即断开该设备并关闭它拥有的终端和 Agent 会话。
- “最近登录记录”展示登录成功/失败、退出登录、注销设备、修改密码、TOTP 绑定/重新绑定/删除事件。
- 远程访问管理只能在 PC 本地操作；远程客户端设置页不显示这些入口，直接调用也会被拒绝。

## 四、登录远程设备

- 远程访问只支持安卓原生 App；服务端不提供网页前端页面、浏览器登录入口或远程聊天背景媒体。安卓 App 的任务列表、任务详情、Agent 聊天、设置等界面为原生 Compose 界面，直接调用远程 HTTPS 接口和 WebSocket 事件；只有终端内容视图加载打包在 APK 内的 xterm.js 本地页面。
- 安卓 App 首次打开时输入服务器地址（例如 `https://taskai.example.com`），进入原生登录页后输入管理员密码和 TOTP 验证码。
- 安卓 App 的 cpolar 登录页和 TaskAI 登录页都支持勾选“记住密码”：勾选后 cpolar 账号密码用于没有可恢复会话时自动登录，TaskAI 管理员密码用于自动填入登录页（仍需手动输入 TOTP 验证码）。密码以 Android Keystore 加密保存在应用私有存储，TOTP 验证码不保存，退出登录或取消勾选后清除已保存密码。
- 登录会话凭证由原生层使用 Android Keystore 加密保存在应用私有存储，不再依赖 WebView Cookie，也不会暴露给任何页面脚本。
- 登录会话默认 30 天滑动有效；在 PC 注销设备或修改密码/TOTP 后需要重新登录。从旧版 WebView 外壳升级后原会话不沿用，需要重新登录一次。
- 同一来源 IP 连续 5 次密码或 TOTP 错误会被暂停登录 5 分钟；提示统一为“账号或验证码错误”。
- 手机端不能打开任务文件夹、更新桌面程序或退出桌面应用；颜色方案、Agent 聊天界面样式、终端字体/字号/配色和聊天背景只保存在手机本机，不影响服务端和 PC 端，PC 端外观也不会同步到手机；安卓端可在设置页“本机背景”选择本机图片或视频作为应用和聊天背景，视频静音循环播放（减少动态效果时暂停），背景只保存在手机应用私有存储、不影响服务端；PC 端“菜单管理”可逐项关闭“在 App 中展示”，被关闭的菜单项仍保留在 PC 菜单但不会出现在手机 App；模板里的目录字段只通过服务器目录列表选择，不提供手动输入路径。
- 安卓端整体使用沉浸式全屏：隐藏系统状态栏和导航栏（边缘滑动可临时唤出），所有页面使用 44dp 紧凑半透明顶部栏；精简样式 Agent 聊天输入区把附件按钮、输入框和发送/排队/停止按钮放在同一行，输入框最多展开两行。
- 手机端添加 Agent 附件时会调用系统文件选择器读取本地文件并上传，单个文件上限 20MB。

## 五、构建与安装安卓 App

首次拉取代码后需要联网同步一次 AndroidX/Compose 依赖：

```sh
cd android && gradle :app:assembleDebug
```

依赖进入本机 Gradle 缓存后即可继续使用离线构建脚本：

```sh
./scripts/build-android.sh
```

终端视图使用的 xterm.js 资源从 `frontend/node_modules/@xterm` 同步到 APK，升级前端依赖后可重新执行：

```sh
./scripts/sync-android-terminal-assets.sh
```

脚本会离线构建 debug APK，输出路径：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

安装到已连接的设备或模拟器：

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

## 六、故障排查

| 现象 | 可能原因与处理 |
| --- | --- |
| PC 保存设置时报“请先设置远程访问登录密码”或“请先绑定 TOTP 验证码” | 先在“远程访问”页完成密码和 TOTP 绑定。 |
| 保存时提示监听端口失败 | 端口被其它程序占用，修改本地监听端口后重试。 |
| 访问返回 403 `host_not_allowed` | 反向代理转发的 `Host` 与配置的“对外访问地址”不一致；让代理保留原始域名，动态域名可配置 `https://*.cpolar.cn` 形式的通配符。 |
| 访问或 WebSocket 返回 403 `origin_not_allowed` | 代理改写了 `Origin`，或安卓 App 使用了不同域名；确保对外访问地址与实际访问的 `https://域名` 一致，动态域名可配置通配符。 |
| 接口返回 401 | 未登录、会话过期或被注销；重新登录。 |
| 登录返回 429 | 连续失败触发限流，等待 `Retry-After` 指定时间后再试。 |
| 输入正确验证码仍提示错误 | 检查手机与电脑时间是否一致；TOTP 允许前后 1 个 30 秒时间窗。 |
| App 能登录但实时输出不更新 | 反向代理未开启 WebSocket 升级（Nginx 需要 `Upgrade`/`Connection` 头，示例见上）。 |
| 手机来源 IP 显示为 127.0.0.1 | 反向代理未转发 `X-Forwarded-For` 或 `X-Real-IP`，按上例补齐代理头。 |
| 手机端一直提示“已断开，重连中…” | 网络中断或代理断开 WebSocket；恢复后 App 会自动重连并刷新数据。 |

## 七、安全注意事项

- 远程服务只应通过反向代理的 HTTPS 地址暴露，不要把 `127.0.0.1` 端口直接映射到公网。
- 建议在反向代理或防火墙再加一层访问控制、限流和日志；应用层的登录限流不能完全替代对大量流量攻击的防护。
- 保管好 TOTP 验证器；手机丢失时在 PC 上重新绑定 TOTP 并注销旧设备，或删除 TOTP 绑定后重新绑定。
- 通配符地址只允许以完整标签 `*` 表示通配，例如 `https://*.cpolar.*`、`https://*.cpolar.cn`；至少保留一个普通标签，不会匹配无关根域名、拼接域名或多余的域名后缀。
- 桌面程序退出期间远程服务不可访问，重新启动后会按设置自动恢复监听。
- 鉴权数据保存在数据目录的 `remote-auth.json`（权限 0600），不写入 `tasks.json`。

## 八、安卓端验证步骤与结果

### 手动验证步骤

1. 在电脑上启动远程访问服务并配置全局中可解析的 HTTPS 域名（本地验证可用自签 CA 并在调试版信任该 CA）。
2. 执行 `./scripts/build-android.sh` 生成调试 APK并安装到模拟器或真机。
3. 首次打开 App，输入 `https://<对外域名>`，在登录页输入管理员密码和验证器 6 位验证码。
4. 进入原生任务列表后确认：任务创建/状态变化能在另一端触发后实时显示；点击任务进入任务详情页，详情页可查看生命周期执行状态、额外信息、模板字段和 Git 仓库操作。
5. 在另一台已登录客户端创建终端，在手机列表看到“归属 <设备名>”的条目；点击后出现应用内“转移会话所有权”确认框，确认后进入原生终端页，终端显示历史输出并提供快捷按键栏（Esc/Tab/Ctrl+C/方向键）。
6. 在终端或 Agent 页面按安卓返回键回到上一级页面；在任务列表页按返回键退到后台。
7. 把 App 切到后台后再切回前台，确认自动重连、刷新任务与会话目录并重新拉取终端快照与 Agent 统一时间线；重新打开 App，确认会话仍在有效期内直接进入任务列表并接回自己拥有的会话。
8. 在 PC 设置页注销该设备后，App 再次操作应回到登录页；在 App 中点击“退出登录”应回到登录页且 PC 设备列表减少一台设备。
9. 桌面端远程访问设置页可看到登录与退出的审计记录。

### 本次实现验证记录

- 桌面端：`go test -race ./internal/remote/... ./internal/desktopapi/...` 通过；覆盖密码/TOTP 绑定与校验、登录限流、Host/Origin 校验、目录浏览、附件大小路由限制、WebSocket 推送、任务事件同步、所有权转移与并发冲突、断线保留、设备注销清理和恢复冲突。
- 前端：`npm test` 与 `npm run build` 通过；组件测试覆盖远程访问设置页、所有权转移确认框、聊天回放去重、终端快捷键栏等桌面交互。
- 网页远程端和旧版 WebView 外壳已移除，当前只支持安卓原生 App；服务端不再提供网页前端页面和远程聊天背景媒体。
- 原生安卓客户端实现验证记录：`./scripts/build-android.sh --offline` 离线构建 APK 成功；`:app:testDebugUnitTest` 全部 85 个 JVM 单元测试通过，覆盖数据模型序列化、RPC 请求头/Origin/Cookie/错误映射与中文网络错误提示、会话加密存储、WebSocket 帧解析与退避重连/401 停止重连、终端与 Agent 事件归约、任务与设置调用参数、设置与终端配色归一化、通知与引用文本格式、终端快捷键序列、附件校验、Markdown 解析、任务模板回退和终端本地资源检查。
- 原生安卓客户端在模拟器（Medium_Phone_API_36.1）连接真实已登录远程服务实测通过：应用重启保持登录会话与深色主题；任务列表三个状态标签、任务详情、额外信息/模板字段展示；新建/编辑/开始/结束/删除测试任务（无模板任务编辑时不会回退到默认模板，测试任务和临时工作目录已清理）；服务器目录选择器；终端新建、xterm 本地页面渲染与快照恢复、键盘输入、快捷按键、快捷输入、别名和终端关闭；Agent 聊天启动、权限模式切换、发送消息与流式回复、思考内容展开、历史会话与旁问对话框、编辑消息对话框、系统文件选择器上传/移除附件和关闭会话；对方会话转移确认对话框；设置页各区块渲染和保存；信息管理页与模板编辑对话框；GitLab 默认连接读取及上游 502 错误提示；切后台再回前台自动重连。
- 安卓端本机背景：设置页“本机背景”支持从系统文件选择器选择图片或视频，图片压缩、视频复制到应用私有目录，可预览和清除，应用页面与聊天区域使用该背景且重启保留；视频静音循环播放并在系统减少动态效果时暂停。原生客户端不读取、展示或修改服务端聊天背景设置，保存设置时保持服务端 `agentChatBackground` 不变（单元测试覆盖）。
- 安卓端界面调整：应用整体进入沉浸式全屏（隐藏系统状态栏和导航栏，所有页面使用紧凑半透明顶部栏）；精简聊天输入区改为附件按钮、输入框和发送按钮同一行，输入框最多展开两行；任务列表按 PC 样式重构（分段状态标签、任务组卡片与任务色连接线、代理头像、状态色/动画、选中标识、PC 顺序菜单），任务详情页改为 PC 风格分区卡片与项目信息/Git 标签页，终端页按 PC 样式重构（顶部快捷输入/备注/更多图标、悬浮回到底部与状态提示、底部紧凑按键条），新增任务页的额外信息列表改为懒加载以消除点击新建任务卡顿。PC 端“菜单管理”新增“在 App 中展示”开关（默认开启），取消后 PC 菜单仍显示但手机 App 任务菜单不显示该项；Wails 前端类型与后端设置模型已同步，重新编译 PC 端后生效。
- 原生安卓客户端功能补齐后的模拟器检查：开始任务后自动切到执行中标签并定位目标条目，任务详情展示模板字段键/环境变量提示、系统环境变量区域，工作目录仅在执行中显示，Git 区块提供刷新与仓库级操作；任务列表提供全部展开/全部收起；设置页渲染样式静态预览卡片、完整终端配色编辑与预览、快捷键步骤与生效程序编辑器，以及任务菜单、生命周期预设/命令/命令链和任务模板编辑对话框（含内置额外信息模板保护与在用模板删除限制）；信息管理页分为额外信息管理/快捷输入管理页签，支持搜索、模板分组、快捷输入上移/下移与删除确认；设置保存成功；关闭并重启应用后恢复到上次停留的任务详情页面，系统返回键正常返回任务列表。
- 测试中发现并修复的问题：终端本地页面容器高度在 WebView 中计算为 0 导致 xterm 只有 1 行；终端输入并发发送导致字符顺序错乱；编辑未选择模板的任务会错误回退到默认模板并要求填写分支；应用未按颜色方案设置切换深色主题。
- 尚未在模拟器执行的部分：确认转移 PC 会话所有权（避免占用 PC 正在使用的会话）、退出登录与 PC 注销设备（避免使当前已登录会话失效）、Agent 审批/提问完整回合、模板与额外信息写入保存、任务搁置/多选删除/排序。
- Agent 审批、Agent 会话所有权转移与断线重连补齐由后端集成测试和前端 reducer 测试覆盖，未在模拟器上接入真实 Claude/Codex 进程。


## 九、安卓端通过 cpolar 读取穿透隧道

安卓 App 支持直接使用 cpolar 账号读取公网穿透隧道：

1. 在电脑上打开 cpolar 管理界面（默认 `http://127.0.0.1:9200`）或使用命令行，为 TaskAI 远程访问端口创建 HTTP 隧道，例如：
   ```sh
   cpolar http 18766
   ```
2. 在 cpolar Dashboard 的“状态”页面确认该 HTTP 隧道在线，并复制它的公网 HTTPS 地址（通常形如 `https://xxxx.cpolar.cn`）。
3. 在 TaskAI PC 设置 -> “远程访问”中把“对外访问地址”填写为刚才的 cpolar 公网 HTTPS 地址，或填写通配符地址如 `https://*.cpolar.*`、`https://*.cpolar.cn` 以自动适配 cpolar 动态分配的子域名和不同顶级域名，设置登录密码和 TOTP 后开启远程访问。若填写具体地址，必须与隧道公网地址一致，否则访问会返回 403 `host_not_allowed`。
4. 打开安卓 App，在首页输入 cpolar 账号邮箱和密码，点击“登录并读取隧道”。App 会登录 cpolar Dashboard 并读取账号下的穿透隧道列表，显示隧道名称、协议、公网地址、本地地址和状态；勾选“保持 cpolar 登录状态”会把 cpolar 会话 Cookie 保存在应用私有存储中。
5. 在隧道列表中点击 TaskAI 对应隧道的“连接”按钮，App 会直接连接该隧道的公网 HTTPS 地址并显示原生 TaskAI 登录页，输入管理员密码和 TOTP 验证码即可使用。TCP 协议的隧道不能用于打开 TaskAI 界面。
6. 在隧道列表点击“退出”会清除 cpolar 会话并回到 cpolar 登录页；也可以继续使用“手动输入服务器地址”入口直接填写 `https://` 地址。

实现说明：

- cpolar 登录流程：`GET https://dashboard.cpolar.com/login` 读取 `csrf_token`，`POST /login` 提交邮箱、密码和 CSRF Token，再 `GET /status` 读取并解析穿透渠道页面。
- 解析器优先识别中英文表头（名称/协议/公网/本地/状态），没有表格时按页面中的链接与 `cpolar.cn`/`cpolar.top` 等地址模式兜底提取；同一个地址同时有 HTTP 和 HTTPS 时保留 HTTPS。
- 已验证：Android 单元测试覆盖登录表单提交与会话 Cookie 保存、状态页解析、HTTP/HTTPS 去重、会话过期检测和登录失败提示；模拟器上验证了 cpolar 入口页、手动地址入口与校验提示、APK 安装运行和离线构建。
- 已知限制：如果 cpolar Dashboard 页面改版、增加图形验证码或两步验证，原生登录可能失效，此时可以使用“手动输入服务器地址”入口连接已配置好的 cpolar 公网地址。

## 十、远程读取代理消息中的任务本地文件

远程接口为已登录的安卓客户端提供当前任务工作目录内的文件读取能力，用于在聊天消息中显示本地图片、预览隔离 HTML 页面以及下载其他文件：

- `ResolveAgentFileLink` RPC 接收任务 ID 和消息中的原始目标（绝对路径、`file://` 地址或相对任务工作目录的路径），按任务工作目录、符号链接和普通文件规则校验后返回文件类型、名称、相对路径和远程读取地址。
- `GET` 或 `HEAD` `/api/v1/agent-files/<taskId>/<relative-path>` 需要远程登录 Cookie；图片和 HTML 校验 5MB、2MB 上限后返回内容，其他普通文件流式返回并带下载文件名。未登录、任务不存在、路径越界、符号链接越界、目录、文件不存在或超出大小上限均返回明确的中文错误，不返回文件内容。
- 安卓端 HTML 预览通过带 Cookie 的请求读取页面与相对资源；以 `/` 开头的站点根路径资源会携带预览 HTML 文件路径请求 PC 端，由 PC 端从预览 HTML 所在目录向上逐级查找任务工作目录内的站点根目录（兼容无扩展名 `.html` 路由和目录默认 `index.html`），并阻断其他 TaskAI 接口与目录外文件；外部 CDN 和第三方接口由 WebView 正常联网且不携带 TaskAI 登录信息；图片按路径缓存并在可见时加载，点击复用图片放大弹层；其他文件下载到手机“下载”目录，重名自动追加序号。
- PC 端桌面资源路由 `/agent-task-files/<taskId>/<relative-path>` 负责消息中的图片和 HTML 预览，其他文件通过桌面另存为窗口保存副本，重名自动生成带序号的名称而不覆盖已有文件。

## 十一、统一代理会话时间线与能力接口

远程代理聊天已从“服务端推送原始增量事件、客户端各自归约和分组”改为“服务端统一生成时间线，客户端只渲染”：

- RPC 方法：`GetAgentCatalog` 返回可用代理、显示名/颜色、权限模式、支持操作、应用命令和启动入口；`GetAgentTimeline` 按对话轮次分页返回精简（`compact`）或详细（`detailed`）视图；`GetAgentTurnSteps`、`GetAgentStepDetail` 按需返回轮次步骤列表与单步详情（大内容带截断标记和 `nextCursor`）；`GetAgentTurnFileChanges` 返回按文件路径累加后的增删行数；`SetAgentDetailWatch` 登记当前展开查看的轮次、步骤和文件更改列表。
- WebSocket 仍通过登录后的 `/api/remote/v1/events` 推送 `task-agent:event`，负载改为统一视图事件：`timeline.turn`、`timeline.message.delta`、`timeline.message.completed`、`timeline.summary`、`timeline.entry`、`timeline.entries`、`timeline.fileChanges`、`timeline.detail`，以及会话级状态事件（`session.*`、`usage.updated`、`plan.updated`、`task.updated`、`mcp.updated`、`goal.updated`、`commands.updated`、`request.error`、`compaction.state`、`exited`）。旧版原始代理事件协议、`GetAgentSessionSnapshot` 和 `ReadAgentSessionHistory` 已移除，不兼容旧版安卓客户端。
- 精简样式按轮次展示用户消息、中间回复、结论，之后依次显示总步骤汇总行（`共 N 步 · 耗时`，执行中带最新步骤）和文件更改汇总行（`N 个文件 · +x -y`），默认收起，展开时按需获取步骤或文件详情；审批、提问、错误和通知按发生顺序直接显示。详细样式由服务端返回已分组的条目，展开步骤时再获取思考正文、工具输出、diff 和图片。
- 实时增量只对客户端登记的展开项推送 `timeline.detail`；断线重连后客户端重新拉取时间线快照并重新登记展开项，按序号丢弃重复事件，`nextCursor` 无效或详情失效时返回明确中文错误并刷新时间线。
- 代理能力、权限模式、命令和菜单检测由后端 `internal/agent/capabilities.go` 统一提供，启动时同步给设置层；新增代理只需实现后端协议/历史适配并注册能力描述，桌面端和安卓端按能力动态渲染。
