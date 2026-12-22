# 安卓 App 记住密码 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 安卓 App 加密记住 cpolar 账号密码和 TaskAI 管理员密码，实现 cpolar 自动登录与 TaskAI 登录页自动填充，同时不保存 TOTP。

**Architecture:** 原生 `CredentialStore` 用 Android Keystore AES-GCM 加密，密文存入应用私有 SharedPreferences；`MainActivity` 在 cpolar 登录页提供记住密码和自动登录，并通过 `TaskAIAndroid` JS 接口（校验页面来源）给远程登录页存取管理员密码；前端 `RemoteGate` 增加记住密码勾选、自动填充，退出登录时清除。

**Tech Stack:** Kotlin/Android（minSdk 26，不新增依赖）、React/TypeScript/Vitest。

**Spec:** `docs/superpowers/specs/2026-12-22-app-remember-password-design.md`

## Global Constraints

- TOTP 验证码、TOTP 密钥、会话 Cookie 不保存到密码存储。
- 密码必须使用 Android Keystore 加密，不得明文写入 SharedPreferences 或日志。
- 不新增 Android 依赖，保持离线构建。
- 不改 PC 本地行为和远程会话有效期。
- 用户未要求提交代码，本计划不执行 git commit。

## Review Focus

- 密文损坏或 Keystore 密钥失效时：应清除记录并回退到手动登录，不能崩溃或阻塞登录。
- 非配置服务器页面调用原生密码接口时：必须拒绝返回、保存或清除管理员密码。
- cpolar 自动登录失败时：停在登录页显示错误，不循环重试；用户退出 cpolar 后不得再次被自动登录。
- TaskAI 会话失效回到登录页时：自动重新填入已保存密码，TOTP 仍为空且需要手动输入。
- 取消勾选、退出登录、清除应用数据后：已保存密码必须被清除，不残留明文。

---

### Task 1: 原生 CredentialStore 与加密实现

**Files:**
- Create: `android/app/src/main/java/com/taskai/remote/CredentialStore.kt`
- Create: `android/app/src/main/java/com/taskai/remote/AndroidKeystoreCipher.kt`
- Create: `android/app/src/test/java/com/taskai/remote/CredentialStoreTest.kt`

**Interfaces:**
- Produces:
  - `data class CpolarCredentials(val email: String, val password: String)`
  - `interface CredentialStorage { fun get(key: String): String?; fun put(key: String, value: String?) }`
  - `interface SecretCipher { fun encrypt(plainText: String): String; fun decrypt(encoded: String): String? }`
  - `class CredentialStore(storage: CredentialStorage, cipher: SecretCipher)`，方法：`loadCpolarCredentials(): CpolarCredentials?`、`saveCpolarCredentials(email: String, password: String): Boolean`、`clearCpolarCredentials()`、`loadAdminPassword(): String?`、`saveAdminPassword(password: String): Boolean`、`clearAdminPassword()`
  - `class SharedPreferencesCredentialStorage(prefs: SharedPreferences) : CredentialStorage`
  - `class AndroidKeystoreCipher(alias: String = "taskai.credentials.v1") : SecretCipher`
  - `fun isTrustedCredentialOrigin(serverOrigin: String, pageOrigin: String): Boolean`
  - `fun shouldAutoLoginCpolar(hasRestoredSession: Boolean, hasCredentials: Boolean, attempted: Boolean): Boolean`

- [ ] **Step 1: 写失败测试**

在 `CredentialStoreTest.kt` 使用内存存储和假加解密实现，覆盖：
- `savesAndLoadsCpolarCredentialsEncrypted`：保存邮箱和密码后能读回；存储中不包含明文密码。
- `invalidCpolarCiphertextClearsStoredRecord`：损坏密文时返回 `null` 并清除记录。
- `savesLoadsAndClearsAdminPassword`：管理员密码保存/读取/清除。
- `encryptFailureDoesNotStorePlaintext`：加密抛异常时返回 `false`，不写入明文。
- 空白邮箱或空密码保存 cpolar 凭据返回 `false`。
- `isTrustedCredentialOrigin`：相同来源返回 `true`；空配置、不同来源、空页面来源返回 `false`。
- `shouldAutoLoginCpolar`：无会话 + 有凭据 + 未尝试时返回 `true`；已有会话、无凭据或已尝试时返回 `false`。

假实现示例：

```kotlin
private class FakeCipher : SecretCipher {
    override fun encrypt(plainText: String) = "enc:" + plainText.reversed()
    override fun decrypt(encoded: String) = if (encoded.startsWith("enc:")) encoded.removePrefix("enc:").reversed() else null
}
private class MemoryStorage : CredentialStorage {
    val values = mutableMapOf<String, String>()
    override fun get(key: String) = values[key]
    override fun put(key: String, value: String?) {
        if (value == null) values.remove(key) else values[key] = value
    }
}
```

- [ ] **Step 2: 运行测试确认失败**

在 `taskai/android` 执行：

```sh
ANDROID_HOME="$HOME/Android/Sdk" \
JAVA_HOME="$(dirname "$(dirname "$(ls "$HOME/.version-fox/cache/java"/v-17.*/java-17.*/bin/java | head -1)")")" \
"$(find "$HOME/.gradle/wrapper/dists" -path '*/gradle-*/bin/gradle' -type f | head -1)" \
--offline :app:testDebugUnitTest --tests 'com.taskai.remote.CredentialStoreTest'
```

预期：编译失败（`CredentialStore` 等未定义）。

- [ ] **Step 3: 实现 CredentialStore 与 AndroidKeystoreCipher**

- `CredentialStore.kt` 只放纯 Kotlin 代码，键名固定为 `remembered_cpolar_email`、`remembered_cpolar_password`、`remembered_admin_password`；解密失败或字段不完整时清除记录并返回 `null`；加密抛异常时返回 `false` 且不写任何值。
- `AndroidKeystoreCipher.kt`：`SharedPreferencesCredentialStorage` 包装 `SharedPreferences`；`AndroidKeystoreCipher` 使用 `AES/GCM/NoPadding`、256 位密钥、12 字节随机 IV，密文格式 `Base64(iv):Base64(ciphertext)`，解密任何异常返回 `null`，密钥不存在时创建 `PURPOSE_ENCRYPT | PURPOSE_DECRYPT` 的 AES 密钥。
- `isTrustedCredentialOrigin(serverOrigin, pageOrigin)` 返回 `serverOrigin.isNotEmpty() && pageOrigin == serverOrigin`。
- `shouldAutoLoginCpolar(hasRestoredSession, hasCredentials, attempted)` 返回 `!hasRestoredSession && hasCredentials && !attempted`。

- [ ] **Step 4: 运行测试确认通过**

运行 Step 2 命令，预期 `BUILD SUCCESSFUL`，`CredentialStoreTest` 全部通过。

---

### Task 2: cpolar 记住密码与自动登录

**Files:**
- Modify: `android/app/src/main/java/com/taskai/remote/MainActivity.kt`

**Interfaces:**
- Consumes: Task 1 的 `CredentialStore`、`SharedPreferencesCredentialStorage`、`AndroidKeystoreCipher`、`shouldAutoLoginCpolar`。

- [ ] **Step 1: 增加字段并初始化**

- 新增字段：`private lateinit var rememberPasswordCheck: CheckBox`、`private lateinit var credentialStore: CredentialStore`、`private var autoLoginAttempted = false`。
- `onCreate` 在 `buildLoginView()` 之前初始化 `credentialStore = CredentialStore(SharedPreferencesCredentialStorage(prefs()), AndroidKeystoreCipher())`。

- [ ] **Step 2: 登录页增加“记住密码”勾选**

- 在 `buildLoginView` 中新增 `CheckBox`，文案 `记住密码（下次自动登录 cpolar）`，默认不勾选，放在现有“保持 cpolar 登录状态”之后、登录按钮之前。
- `setLoginLoading` 同步禁用/启用该勾选框。

- [ ] **Step 3: 预填、自动登录与退出清理**

- `showCpolarLogin`：存在 `credentialStore.loadCpolarCredentials()` 时填入邮箱和密码并勾选；否则沿用现有邮箱预填、密码清空、不勾选。
- `restoreCpolarOrShowLogin`：没有可恢复 cpolar 会话时，读取已保存凭据并调用 `shouldAutoLoginCpolar(false, credentials != null, autoLoginAttempted)`；满足时设 `autoLoginAttempted = true`，先 `showCpolarLogin()` 再调用 `submitCpolarLogin()`，失败后停留在登录页，不重试。
- `submitCpolarLogin`：在执行后台登录前于 UI 线程读取 `rememberPasswordCheck.isChecked`；登录成功后勾选则 `saveCpolarCredentials(email, password)`，否则 `clearCpolarCredentials()`。
- `logoutCpolar`：清除 cpolar 会话后调用 `clearCpolarCredentials()`，再显示登录页（保持未勾选、无自动登录）。

- [ ] **Step 4: 编译验证**

运行 Task 1 Step 2 的 Gradle 命令（不带 `--tests`），预期 `BUILD SUCCESSFUL`。

---

### Task 3: 安卓原生接口支持 TaskAI 管理员密码

**Files:**
- Modify: `android/app/src/main/java/com/taskai/remote/MainActivity.kt`

**Interfaces:**
- Consumes: Task 1 的 `CredentialStore`、`isTrustedCredentialOrigin`。
- Produces: JS 接口 `window.TaskAIAndroid` 上新增：
  - `getSavedAdminPassword(): string`
  - `saveAdminPassword(password: string): boolean`
  - `clearAdminPassword(): boolean`

- [ ] **Step 1: 记录当前页面来源**

- 将 `serverOrigin` 和新增的 `currentPageOrigin` 标记为 `@Volatile`，`currentPageOrigin` 初始为空。
- 在 `connectTo` 开始加载时清空 `currentPageOrigin`；在 `WebViewClient.onPageStarted` 中用 `originOf(Uri.parse(url))` 更新 `currentPageOrigin`（需要 import `android.graphics.Bitmap`）。

- [ ] **Step 2: 扩展 JS 接口并校验来源**

- 把现有 `ClipboardBridge` 改为持有 `MainActivity` 的 `AndroidBridge`（JS 名称仍为 `TaskAIAndroid`），保留 `copyText`、`pasteText`。
- 新增方法均先校验 `isTrustedCredentialOrigin(serverOrigin, currentPageOrigin)`：不匹配时 `getSavedAdminPassword()` 返回空字符串，`saveAdminPassword`/`clearAdminPassword` 返回 `false`。
- 信任页面时：`getSavedAdminPassword` 返回 `credentialStore.loadAdminPassword().orEmpty()`；`saveAdminPassword` 对空密码返回 `false`，否则返回 `credentialStore.saveAdminPassword(password)`；`clearAdminPassword` 清除后返回 `true`。

- [ ] **Step 3: 编译验证**

运行 Task 1 Step 2 的 Gradle 命令（不带 `--tests`），预期 `BUILD SUCCESSFUL`。

---

### Task 4: 前端记住密码勾选、自动填充与退出清除

**Files:**
- Modify: `frontend/src/platform.ts`
- Modify: `frontend/src/RemoteGate.tsx`
- Modify: `frontend/src/App.tsx:167`、`frontend/src/App.tsx:2624-2631`
- Modify: `frontend/src/RemoteGate.test.tsx`
- Modify: `frontend/src/platform.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `TaskAIAndroid` 接口。
- Produces（`platform.ts` 导出）：
  - `hasRememberedAdminPasswordBridge(): boolean`
  - `readRememberedAdminPassword(): string`
  - `saveRememberedAdminPassword(password: string): boolean`
  - `clearRememberedAdminPassword(): boolean`

- [ ] **Step 1: 写失败测试**

- `platform.test.ts` 增加：桥接存在时读写/清除管理员密码调用对应方法；桥接不存在时返回空值/`false`。
- `RemoteGate.test.tsx` 增加（每个用例结束删除 `window.TaskAIAndroid`）：
  - 有桥接且保存过密码：登录页自动填入密码、显示并勾选“记住密码”；登录成功后调用 `saveAdminPassword('saved-pass')`，TOTP 仍需输入。
  - 取消勾选“记住密码”后登录成功：调用 `clearAdminPassword`，不调用 `saveAdminPassword`。
  - 无桥接：不显示“记住密码”勾选。
  - 会话失效回到登录页：重新自动填入已保存密码。

- [ ] **Step 2: 运行测试确认失败**

执行：

```sh
cd frontend && npx vitest run src/RemoteGate.test.tsx src/platform.test.ts
```

预期：失败（缺少导出函数和勾选元素）。

- [ ] **Step 3: 实现前端逻辑**

- `platform.ts`：定义 `AndroidAdminPasswordBridge` 接口；通过 `window.TaskAIAndroid` 检查三个方法都存在才视为可用；读写异常时分别返回 `''`/`false`，不抛出。
- `RemoteGate.tsx`：
  - `const canRememberPassword = hasRememberedAdminPasswordBridge()`；
  - 新增 `rememberPassword` 状态；当 `remote && status === 'unauthenticated' && canRememberPassword` 时读取已保存密码，非空则填入密码并勾选。
  - 登录页在密码输入框后渲染勾选框（`aria-label="记住密码"`），仅在 `canRememberPassword` 时显示。
  - 登录成功后：勾选则 `saveRememberedAdminPassword(password)`，否则 `clearRememberedAdminPassword()`；然后按原逻辑清空密码/TOTP 并进入应用；保存失败忽略，不阻塞登录。
- `App.tsx`：在 `handleRemoteLogout` 中 `await api.logoutRemote()` 成功后调用 `clearRememberedAdminPassword()`，再刷新页面；在现有 `./platform` 导入中加入该函数。

- [ ] **Step 4: 运行测试确认通过**

执行 Step 2 命令，预期全部通过。

---

### Task 5: 更新规格、文档与完整验证

**Files:**
- Modify: `openspec/changes/add-remote-access-android-app/specs/android-client/spec.md`
- Modify: `docs/remote-access.md`

- [ ] **Step 1: 更新规格**

修改“登录凭证安全保存”要求：保留 Cookie 私有存储、禁止保存 TOTP 验证码/密钥；改为允许用户主动勾选后使用 Android Keystore 加密保存 cpolar 账号密码和 TaskAI 管理员密码，禁止明文和日志；取消勾选或退出对应登录时清除；清除应用数据后回到未登录。相应调整“不保存密码和验证码”场景，并增加“勾选后加密保存”“取消勾选/退出清除”场景。

修改“连接地址与登录流程”的“退出登录”场景为同时清除本地 Cookie 和已保存密码；增加“cpolar 自动登录（失败不循环重试）”和“TaskAI 自动填入管理员密码但仍需 TOTP”场景。

- [ ] **Step 2: 更新使用说明**

在 `docs/remote-access.md` “四、登录远程设备”增加：安卓 App 支持勾选“记住密码”，cpolar 密码用于下次自动登录，TaskAI 管理员密码自动填入但仍需 TOTP；密码以 Android Keystore 加密保存，TOTP 不保存，退出登录清除已保存密码。

- [ ] **Step 3: 完整验证**

```sh
cd frontend && npm test && npm run build
```

```sh
cd android
ANDROID_HOME="$HOME/Android/Sdk" \
JAVA_HOME="$(dirname "$(dirname "$(ls "$HOME/.version-fox/cache/java"/v-17.*/java-17.*/bin/java | head -1)")")" \
"$(find "$HOME/.gradle/wrapper/dists" -path '*/gradle-*/bin/gradle' -type f | head -1)" \
--offline :app:testDebugUnitTest
```

```sh
./scripts/build-android.sh
```

预期：前端测试和构建通过、安卓单元测试通过、APK 构建成功。

- [ ] **Step 4: 手动验证清单**

1. 勾选记住密码登录 cpolar；杀掉 App 进程后重开，无可恢复会话时自动登录成功进入隧道列表。
2. cpolar 自动登录失败（例如在电脑端改密码）时停在登录页显示错误，不反复重试；退出 cpolar 后不再自动登录。
3. 勾选记住密码登录 TaskAI；重新打开登录页时自动填入管理员密码，TOTP 为空且登录按钮不可用直到输入 6 位验证码。
4. 取消勾选“记住密码”登录成功后，再次打开登录页不再自动填充。
5. 退出登录后再次打开登录页不再自动填入管理员密码；清除应用数据后所有记住的密码消失。
