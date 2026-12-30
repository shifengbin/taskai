# Design

## Context

见 proposal.md。当前实现的关键约束：

- PC 服务端 `internal/remote` 的 TOTP 固定为 RFC 6238、HMAC-SHA1、6 位、30 秒，允许前后 1 个时间步偏差；`VerifyTOTP` 用 `TOTPRecord.LastStep` 防重放，`ConfirmTOTPBinding` 也会把 `LastStep` 设为确认时使用的时间步。登录失败统一返回 401 `invalid_credentials`（“账号或验证码错误”），并按 IP 限制连续失败 5 次锁定 5 分钟。
- PC 设置页“生成 TOTP 二维码”返回 `otpauth://totp/TaskAI:admin?secret=...&issuer=TaskAI&algorithm=SHA1&digits=6&period=30`，同时展示手动密钥；确认绑定只能在 PC 本地完成。
- 安卓端是原生 Compose 应用（minSdk 26，targetSdk 34），没有相机权限和二维码依赖。`CredentialStore` 通过 `SharedPreferencesCredentialStorage` + `AndroidKeystoreCipher` 加密保存 cpolar 与管理员密码；`SessionStore` 加密保存会话 Cookie；`TaskAIViewModel.checkSession()` 调 `/api/auth/me` 判断登录态，`login()` 提交密码和 TOTP，`logout()` 清除会话和保存的密码；`LoginScreen` 显示密码、记住密码和 TOTP 输入框；任务列表菜单进入 `SettingsScreen`。
- 不涉及数据库、SQL 查询或索引；PC 服务端和 `remote-auth.json` 格式不变。

## Goals / Non-Goals

**Goals:**
- 安卓端可在登录页和设置页完成本机 TOTP 绑定（扫码为主、粘贴为辅），加密保存密钥并绑定当前服务器地址。
- 登录时本地按 RFC 6238 自动计算验证码；勾选“记住密码”且已绑定 TOTP 时，会话失效后静默自动登录一次。
- 退出登录保留 TOTP 绑定；提供手动“移除本机 TOTP 绑定”；换服务器不沿用旧密钥；保留手动输入验证码兜底。

**Non-Goals:**
- 不修改 PC 服务端接口、远程调用白名单、远程鉴权存储和远程访问安全规格。
- 不在安卓端发起或确认服务端 TOTP 绑定（仍由用户在 PC 确认）。
- 不支持多服务器并行保存多份 TOTP 密钥（只保存当前服务器的一份）。
- 不引入依赖 Google Play 服务的扫码方案。

## Decisions

### 1. 绑定密钥来源：扫 PC 二维码 + 粘贴兜底

解析 PC 生成的 `otpauth://totp/...` URI，提取 `secret`，校验 `algorithm=SHA1`、`digits=6`、`period=30`（缺省按标准值处理），不满足即拒绝。同时支持粘贴整段 `otpauth://` 文本或纯 Base32 手动密钥，适配不在 PC 旁无法扫码的场景。

替代方案“手机调服务端接口生成并确认绑定”需要改服务端白名单和安全规范，且会话被盗后可重置 TOTP，放弃。

### 2. 扫码实现：ZXing 本地解码

使用 `com.journeyapps:zxing-android-embedded`（底层 ZXing，纯本地解码，不依赖 Google 服务），通过 `ActivityResultLauncher` 调起扫码页，代码量最少；App 清单声明 `CAMERA` 权限。替代方案 CameraX + ZXing 自绘预览代码更多；ML Kit 依赖 Google 服务，国内机型不可靠。

### 3. TOTP 计算与时间步防重放

新增纯 Kotlin 模块（如 `totp/Totp.kt`）：Base32 解码（忽略空白、去掉 `=`、转大写）、HMAC-SHA1、动态截断、6 位补零，时间步 `epochSeconds / 30`。与 `internal/remote/totp.go` 算法一致，用标准测试向量和同一密钥交叉验证。

PC 确认绑定会消耗当前时间步的验证码。绑定界面展示验证码时按本机时钟计算时间步；用户点击“我已确认，完成绑定”时记录该时间步为 `confirmStep`。登录算码时若当前本机时间步等于 `confirmStep`，改用下一时间步的验证码（服务端允许 +1 步偏差），避免刚绑定完登录被判为重复使用。

边界：本机时间比服务器快 1 个时间步时，下一时间步码会落到服务端窗口外，登录返回 401。此时引导用户稍后重试、检查手机时间或改用手动输入，不自动重试。

### 4. 加密存储结构

在现有 `CredentialStore` 基础上增加 TOTP 相关读写（复用 `AndroidKeystoreCipher` 与现有私有 SharedPreferences）：

- 密钥：`totp_secret`（加密后的 Base32 密钥）
- 服务器：`totp_server_origin`（规范化后的服务器 origin，复用 `normalizeWebOrigin`）
- 确认时间步：`totp_confirm_step`（用于避免刚绑定后复用验证码）

保存条件：仅当用户在绑定界面点击“我已确认，完成绑定”后写入；扫码或粘贴后只保存在内存状态中，取消不落盘。读取时校验服务器 origin 与当前服务器地址一致，不一致视为未绑定（不沿用旧服务器密钥）。不保存验证码，不写日志。

### 5. 登录与静默自动登录

- 带 `Totp` 密钥时，`login()` 忽略页面输入，提交时现算验证码（避免页面停留超过 30 秒导致码过期）；未绑定或用户切换“手动输入验证码”时走原有手输逻辑。
- `checkSession()` 发现无有效会话，或运行中接口/WebSocket 返回 401 触发 `onAuthFailure()` 进入未登录状态后：若已保存管理员密码且当前服务器有绑定密钥，自动调用一次登录；成功进入任务页，失败停在登录页显示错误并把“已自动尝试”置位，需用户手动点击后才会再次提交，保证不循环重试、不触发服务端 5 次限流。
- 主动退出登录：先清除已保存密码并标记抑制自动登录，再切到未登录状态，避免退出后又被自动登回去；本机 TOTP 密钥保留。
- 401 统一提示“账号或验证码错误”，App 无法区分密码错、码错、旧密钥或重放：不自动清除密钥，在登录页保留“重新绑定 / 移除本机 TOTP 绑定 / 改用手输验证码”入口和旧密钥引导文案。

### 6. 界面入口与状态

- 新增共用绑定界面（`TotpBindScreen` 或对话框），登录页与设置页都能进入；状态：未绑定 → 扫码/粘贴 → 校验并展示当前 6 位码与倒计时 → 用户点“我已确认，完成绑定”保存 → 已绑定（可重新绑定或移除）。
- `LoginScreen`：已绑定时显示“已绑定本机 TOTP，自动生成验证码”和当前码（可选），隐藏或默认不要求手输；提供“改用验证码手输”切换；未绑定时保持现有密码 + 手输验证码布局。
- `SettingsScreen`（或任务列表菜单）增加“本机 TOTP 绑定”入口，用于已登录状态下绑定、重绑和移除。

## Risks / Trade-offs

- [手机同时持有记住的密码和 TOTP 密钥，手机成为单点凭证] → 密钥用 Android Keystore 加密、不写日志、不明文落盘；退出登录清密码；提供手动移除绑定；PC 端删除 TOTP 绑定仍会关闭远程访问并注销所有设备。
- [手机时钟偏差导致验证码持续失败] → 服务端允许 ±1 时间步；App 对持续 401 提示检查手机时间，并提供手输验证码兜底；绑定后“下一时间步”方案在快 1 步时可能失败，文案引导稍后重试或手输。
- [同一时间步内重复登录被防重放拒绝] → 自动登录只尝试一次；失败后需用户手动点击（重新现算验证码）。
- [服务端统一 401 无法区分错误原因] → 不自动清密钥、不自动重试，展示覆盖多种原因的提示和重新绑定/手输入口。
- [PC 重绑/删除 TOTP 后手机密钥失效] → 登录失败时引导重新绑定本机 TOTP 或改用外部验证器；PC 删除绑定会导致远程访问关闭。
- [扫码需靠近 PC 屏幕] → 提供粘贴 `otpauth://` 文本或手动密钥兜底。
- [新增扫码依赖带来体积与 appcompat 传递依赖] → 仅在扫码库体积可接受的前提下引入；保留纯粘贴路径可独立工作。

## Migration Plan

- 服务端无迁移、无数据格式变化。老版本安卓应用保持现状；升级后未绑定 TOTP 的用户行为与原来一致（手动输入验证码）。
- 升级后用户在登录页或设置页扫码（或粘贴）完成本机绑定即可启用自动算码与静默自动登录。
- 回滚：降级安卓应用即可回到原有登录方式；PC 端 TOTP 绑定不受影响，仍可用外部验证器。
- 规格变更通过 OpenSpec 流程在归档时同步到 `openspec/specs/android-client/spec.md`。
