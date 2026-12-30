# Tasks

## 1. TOTP 计算与 otpauth 解析

- [x] 1.1 新增 `totp/Totp.kt`：实现 Base32 解码（忽略空白、去除 `=`、转大写）、RFC 6238 的 HMAC-SHA1 6 位/30 秒验证码计算与指定时间步计算；新增 `TotpTest` 覆盖 RFC 6238 标准测试向量、带填充/不带填充/含空白的密钥和 6 位补零。验证：在 `android` 目录运行 `:app:testDebugUnitTest --tests 'com.taskai.remote.totp.TotpTest'` 通过。
- [x] 1.2 实现 TOTP 绑定输入解析：支持标准 `otpauth://totp/...` URI（缺省 `algorithm`/`digits`/`period` 按 SHA1/6/30 处理）和纯 Base32 手动密钥，拒绝非 `otpauth`、非 `totp`、非 SHA1、非 6 位、非 30 秒及非法密钥；在 `TotpTest` 或新增测试中覆盖合法 URI、缺省参数和各种非法输入。验证：对应单测通过。

## 2. 本机 TOTP 绑定存储

- [x] 2.1 扩展 `CredentialStore`：使用现有 `SecretCipher` 加密保存 TOTP 密钥、服务器 origin（复用 `normalizeWebOrigin`）和确认时间步；提供读取、保存、清除和移除方法，读取时校验密钥对应 origin 与当前服务器一致且解密失败时清除记录；不保存验证码、不写日志。在 `CredentialStoreTest` 覆盖保存/读取/origin 不匹配按未绑定处理/清除/加密失败不写入。验证：运行 `:app:testDebugUnitTest --tests 'com.taskai.remote.CredentialStoreTest'` 通过。
- [x] 2.2 抽出纯函数辅助并添加单测：自动登录条件（已保存密码 + 当前服务器已绑定 TOTP + 本轮未尝试）、绑定确认时间步冲突时选择登录时间步（当前步等于确认步时用下一步）、退出登录保留密钥与抑制自动登录的判定。验证：运行对应单元测试通过。

## 3. 绑定界面与扫码入口

- [x] 3.1 在 `android/app/build.gradle` 引入 ZXing 本地扫码依赖，在 `AndroidManifest.xml` 声明 `CAMERA` 权限；确认 APK 可离线构建。验证：在 `android` 目录运行 `./build-android.sh` 等价的离线构建（`./scripts/build-android.sh --offline` 从仓库根目录执行）成功生成 APK。
- [x] 3.2 新增本机 TOTP 绑定界面 `ui/TotpBindScreen.kt`（或对话框）：未绑定状态可扫码或粘贴 `otpauth://` 文本/手动密钥；校验通过后展示当前 6 位验证码和倒计时供 PC 确认；用户点击“我已确认，完成绑定”前不落盘，点击后加密保存密钥、服务器 origin 和确认时间步；已绑定状态显示当前绑定信息并提供“重新绑定”和“移除本机 TOTP 绑定”。验证：单元测试通过，并在模拟器/真机走通扫码、粘贴、取消不保存、完成保存和移除。
- [x] 3.3 在登录页和设置页接入“绑定本机 TOTP / 本机 TOTP 绑定”入口，两处复用同一绑定界面，正确显示未绑定/已绑定状态并支持切换服务器后不沿用旧密钥。验证：模拟器/真机确认两个入口均能打开同一界面且状态一致，更换服务器后登录页不自动算码。

## 4. 登录算码与静默自动登录

- [x] 4.1 改造 `LoginScreen.kt`：已绑定本机 TOTP 时显示“已绑定本机 TOTP，自动生成验证码”并隐藏必填验证码输入，同时提供“改用验证码手输”兜底切换；未绑定或移除绑定后恢复密码 + 手输验证码布局；展示旧密钥/时间偏差相关的 401 提示与重新绑定入口。验证：模拟器/真机检查已绑定、切换手输、未绑定三种界面状态。
- [x] 4.2 改造 `TaskAIViewModel` 登录逻辑：提交时按当前时间步现算验证码（不沿用页面停留期间的旧码），记录并在需要时避开 PC 确认使用的时间步；未绑定或用户选择手输时使用输入值。验证：时间步选择单测通过，模拟器/真机确认绑定后立即登录成功。
- [x] 4.3 实现静默自动登录：`checkSession()` 或运行中 401 进入未登录状态后，满足“已保存密码 + 已绑定本机 TOTP”时自动提交一次登录，成功进入任务页，失败停在登录页显示错误且不循环重试；主动退出登录先清除已保存密码并抑制自动登录，保留本机 TOTP 密钥。验证：自动登录判定单测通过，模拟器/真机验证会话失效后自动进入任务页、失败只尝试一次、退出登录后不自动登回且密钥仍在。
- [x] 4.4 更新 `docs/remote-access.md` 的安卓 App 说明与常见问题：补充本机 TOTP 绑定的扫描/粘贴方式、自动算码与静默自动登录、退出登录保留绑定、移除绑定、旧密钥/时间偏差处理；确认文档描述与实现一致。

## 5. 集成验证

- [x] 5.1 运行 Android 全部单元测试并确认全部通过。验证：在 `android` 目录执行 `:app:testDebugUnitTest` 全量测试通过。
- [x] 5.2 离线构建 Android APK 成功。验证：在仓库根目录执行 `./scripts/build-android.sh --offline` 成功并生成 APK。
- [x] 5.3 在安卓模拟器按完整流程验证：PC 设置页生成二维码 → 安卓扫码/粘贴绑定 → 显示验证码 → PC 确认绑定 → 安卓自动算码登录 → 勾选记住密码后会话失效仅自动登录一次 → 退出登录后密钥保留 → 移除绑定恢复手输 → PC 重新绑定后旧密钥登录 401 提示引导；将验证结果补充到 `docs/remote-access.md` 的验证记录。

## Workflow follow-up

- 实现和验证完成后归档本变更，使 `android-client` 规格增量同步到 `openspec/specs/android-client/spec.md`。
