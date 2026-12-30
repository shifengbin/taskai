# Proposal

## Why

Android 客户端每次登录都要从外部验证器查看并手动输入 6 位 TOTP 验证码，“记住密码”只保存了密码，会话过期或被注销后仍需要手动输入一次性密码。希望安卓 App 自己作为本机验证器：扫码绑定 PC 设置页展示的 TOTP 二维码后，在手机上加密保存密钥，登录时自动计算验证码，配合记住密码实现静默自动登录。

## What Changes

- 安卓端新增“本机 TOTP 绑定”：登录页和设置页提供入口，可扫描 PC 设置页展示的 TOTP 二维码，或粘贴 `otpauth://` 文本 / 手动密钥；扫码后展示当前 6 位验证码和倒计时，供用户在 PC 完成确认绑定；确认完成后将密钥及对应服务器地址用 Android Keystore 加密保存。
- 安卓登录页：已绑定本机 TOTP 时按 RFC 6238 自动计算当前验证码，不再要求手动输入；保留手动输入验证码作为兜底。
- 静默自动登录：勾选“记住密码”且已绑定本机 TOTP 时，会话失效后自动使用保存的密码和本机密钥提交一次登录，成功直接进入任务页；失败停在登录页提示错误，不循环重试。
- 密钥生命周期：退出登录只清除会话和已保存密码，保留本机 TOTP 密钥；提供“移除本机 TOTP 绑定”入口手动清除；切换服务器后不沿用旧密钥。
- 修改 `android-client` 规格：把“禁止保存 TOTP 密钥”的要求调整为允许用户主动绑定后用 Android Keystore 加密保存，并补充本机绑定、自动登录和密钥生命周期场景。
- 不修改 PC 服务端接口、远程鉴权存储和数据库。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `android-client`: 登录流程与登录凭证安全保存要求变化，新增本机 TOTP 绑定、自动计算验证码和静默自动登录要求。

## Impact

- Android 应用：`android/app/src/main/java/com/taskai/remote/` 下的凭据存储、登录页、设置页、ViewModel，以及新增 TOTP 计算与解析模块；`AndroidManifest.xml` 增加相机权限；`android/app/build.gradle` 增加本地二维码解码依赖。
- 规格：`openspec/specs/android-client/spec.md`。
- 不影响 PC 服务端 `internal/remote`、`internal/desktopapi` 和桌面前端。
