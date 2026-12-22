# TaskAI 远程访问与安卓 App 使用说明

## 架构说明

TaskAI 桌面程序内置远程访问服务：

- 默认关闭，开启后只监听 `127.0.0.1:<端口>`（默认 `18766`），不会直接监听公网或局域网地址。
- 公网访问由反向代理或隧道终结 HTTPS 并转发到本机端口；代理需要支持 WebSocket 升级。
- 登录必须同时输入管理员密码和 TOTP 6 位验证码；登录成功后通过 `HttpOnly`、`Secure`、`SameSite=Strict` 的 Cookie 保持会话。
- 任务、设置等共享数据由桌面程序保存；同一任务下的终端和 Agent 会话归属于创建它的客户端，双方列表可见、点击对方会话需确认后转移所有权。

```text
[安卓 App / 手机浏览器]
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

先在反向代理中把 `https://taskai.example.com` 转发到 `http://127.0.0.1:18766`，并确保代理保留原始 `Host: taskai.example.com` 和浏览器发送的 `Origin: https://taskai.example.com`。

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

- 安卓 App 首次打开时输入服务器地址（例如 `https://taskai.example.com`），进入登录页后输入管理员密码和 TOTP 验证码。
- 安卓 App 的 cpolar 登录页和 TaskAI 登录页都支持勾选“记住密码”：勾选后 cpolar 账号密码用于没有可恢复会话时自动登录，TaskAI 管理员密码用于自动填入登录页（仍需手动输入 TOTP 验证码）。密码以 Android Keystore 加密保存在应用私有存储，TOTP 验证码不保存，退出登录或取消勾选后清除已保存密码。
- 登录会话默认 30 天滑动有效；在 PC 注销设备或修改密码/TOTP 后需要重新登录。
- 同一来源 IP 连续 5 次密码或 TOTP 错误会被暂停登录 5 分钟；提示统一为“账号或验证码错误”。
- 手机端不能打开任务文件夹、更新桌面程序、退出桌面应用或更换聊天背景；模板里的目录字段只通过服务器目录列表选择，不提供手动输入路径。
- 手机端添加 Agent 附件时会调用系统文件选择器读取本地文件并上传，单个文件上限 20MB。

## 五、构建与安装安卓 App

```sh
./scripts/build-android.sh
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
| 访问或 WebSocket 返回 403 `origin_not_allowed` | 代理改写了 `Origin`，或浏览器/App 使用了不同域名；确保对外访问地址与实际访问的 `https://域名` 一致，动态域名可配置通配符。 |
| 接口返回 401 | 未登录、会话过期或被注销；重新登录。 |
| 登录返回 429 | 连续失败触发限流，等待 `Retry-After` 指定时间后再试。 |
| 输入正确验证码仍提示错误 | 检查手机与电脑时间是否一致；TOTP 允许前后 1 个 30 秒时间窗。 |
| 页面能打开但实时输出不更新 | 反向代理未开启 WebSocket 升级（Nginx 需要 `Upgrade`/`Connection` 头，示例见上）。 |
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
4. 进入任务列表后确认：任务创建/状态变化能在另一端触发后实时显示；点击任务可进入详情；点击“查看内容”可在任务列表与内容页之间切换。
5. 在另一台已登录客户端创建终端，在手机列表看到“归属 <设备名>”的条目；点击后出现应用内“转移会话所有权”确认框，确认后终端继续运行并显示历史输出，手机出现终端快捷按键栏（Esc/Tab/Ctrl+C/方向键）。
6. 在终端内容页按安卓返回键回到任务列表；在列表页再次按返回键退到后台。
7. 把 App 切到后台后再切回前台，确认自动重连并继续显示当前内容；强制结束 App 后重新打开，确认会话仍在有效期内直接进入应用，并接回自己拥有的终端输出。
8. 在 PC 设置页注销该设备后，App 再次操作应回到登录页；在 App 中点击“退出登录”应回到登录页且 PC 设备列表减少一台设备。
9. 桌面端远程访问设置页可看到登录与退出的审计记录。

### 本次实现验证记录

- 桌面端：`go test -race ./internal/remote/... ./internal/desktopapi/...` 通过；覆盖密码/TOTP 绑定与校验、登录限流、Host/Origin 校验、目录浏览、附件大小路由限制、WebSocket 推送、任务事件同步、所有权转移与并发冲突、断线保留、设备注销清理和恢复冲突。
- 前端：`npm test` 与 `npm run build` 通过；组件测试覆盖远程访问设置页、服务器目录选择、所有权转移确认框、聊天回放去重、手机文件上传、终端快捷键栏、断线提示与登录门禁。
- 安卓模拟器（Android 16 / WebView 134）实测通过：通过 nginx HTTPS 反向代理访问远程页面、密码 + TOTP 登录、移动端布局与任务列表实时更新、会话样式设置保存、跨端终端条目展示、所有权转移确认框与确认后终端输出恢复、终端快捷按键栏显示、返回键返回任务列表、App 重启后 Cookie 会话保持、已拥有终端快照恢复、退出登录与设备注销审计；nginx 日志确认 WebSocket `/api/remote/v1/events` 升级返回 101。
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
5. 在隧道列表中点击 TaskAI 对应隧道的“连接”按钮，App 会用 WebView 打开该隧道的公网 HTTPS 地址，随后进入 TaskAI 的登录页，输入管理员密码和 TOTP 验证码即可使用。TCP 协议的隧道不能用于打开 TaskAI 网页。
6. 在隧道列表点击“退出”会清除 cpolar 会话并回到 cpolar 登录页；也可以继续使用“手动输入服务器地址”入口直接填写 `https://` 地址。

实现说明：

- cpolar 登录流程：`GET https://dashboard.cpolar.com/login` 读取 `csrf_token`，`POST /login` 提交邮箱、密码和 CSRF Token，再 `GET /status` 读取并解析穿透渠道页面。
- 解析器优先识别中英文表头（名称/协议/公网/本地/状态），没有表格时按页面中的链接与 `cpolar.cn`/`cpolar.top` 等地址模式兜底提取；同一个地址同时有 HTTP 和 HTTPS 时保留 HTTPS。
- 已验证：Android 单元测试覆盖登录表单提交与会话 Cookie 保存、状态页解析、HTTP/HTTPS 去重、会话过期检测和登录失败提示；模拟器上实际请求 cpolar Dashboard 验证了错误账号提示、手动地址入口和 APK 安装运行；APK 可离线构建。
- 已知限制：如果 cpolar Dashboard 页面改版、增加图形验证码或两步验证，原生登录可能失效，此时可以使用“手动输入服务器地址”入口连接已配置好的 cpolar 公网地址。
