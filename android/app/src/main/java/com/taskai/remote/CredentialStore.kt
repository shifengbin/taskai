package com.taskai.remote

/** 已保存的 cpolar 账号密码。 */
data class CpolarCredentials(val email: String, val password: String)

/** 已保存的本机 TOTP 绑定；confirmStep 记录最近一次已消耗的时间步（PC 确认绑定或登录成功），避免复用同一步验证码。 */
data class StoredTOTPBinding(
    val secret: String,
    val serverOrigin: String,
    val confirmStep: Long?,
)

/** 凭据存储的最小读写接口，便于单元测试替换。 */
interface CredentialStorage {
    fun get(key: String): String?

    fun put(key: String, value: String?)
}

/** 敏感文本加解密接口。 */
interface SecretCipher {
    fun encrypt(plainText: String): String

    fun decrypt(encoded: String): String?
}

/** 管理 cpolar 账号密码、TaskAI 管理员密码和本机 TOTP 绑定的加密保存；不保存 TOTP 验证码。 */
class CredentialStore(
    private val storage: CredentialStorage,
    private val cipher: SecretCipher,
) {
    /** 读取 cpolar 账号与密码；数据不完整或解密失败时清除记录。 */
    fun loadCpolarCredentials(): CpolarCredentials? {
        val email = storage.get(KEY_CPOLAR_EMAIL)?.trim().orEmpty()
        val encoded = storage.get(KEY_CPOLAR_PASSWORD)
        if (email.isEmpty() || encoded.isNullOrEmpty()) {
            if (email.isNotEmpty() || !encoded.isNullOrEmpty()) {
                clearCpolarCredentials()
            }
            return null
        }
        val password = cipher.decrypt(encoded)
        if (password.isNullOrEmpty()) {
            clearCpolarCredentials()
            return null
        }
        return CpolarCredentials(email, password)
    }

    /** 加密保存 cpolar 账号与密码；加密失败或参数为空时不写入。 */
    fun saveCpolarCredentials(email: String, password: String): Boolean {
        val trimmedEmail = email.trim()
        if (trimmedEmail.isEmpty() || password.isEmpty()) {
            return false
        }
        val encoded = encryptOrNull(password) ?: return false
        storage.put(KEY_CPOLAR_EMAIL, trimmedEmail)
        storage.put(KEY_CPOLAR_PASSWORD, encoded)
        return true
    }

    /** 清除 cpolar 账号与密码。 */
    fun clearCpolarCredentials() {
        storage.put(KEY_CPOLAR_EMAIL, null)
        storage.put(KEY_CPOLAR_PASSWORD, null)
    }

    /** 读取 TaskAI 管理员密码；解密失败时清除记录。 */
    fun loadAdminPassword(): String? {
        val encoded = storage.get(KEY_ADMIN_PASSWORD) ?: return null
        val password = cipher.decrypt(encoded)
        if (password.isNullOrEmpty()) {
            clearAdminPassword()
            return null
        }
        return password
    }

    /** 加密保存 TaskAI 管理员密码；空密码或加密失败时不写入。 */
    fun saveAdminPassword(password: String): Boolean {
        if (password.isEmpty()) {
            return false
        }
        val encoded = encryptOrNull(password) ?: return false
        storage.put(KEY_ADMIN_PASSWORD, encoded)
        return true
    }

    /** 清除 TaskAI 管理员密码。 */
    fun clearAdminPassword() {
        storage.put(KEY_ADMIN_PASSWORD, null)
    }

    /** 读取当前服务器对应的本机 TOTP 绑定；数据不完整、解密失败或服务器不匹配时返回 null。 */
    fun loadTOTPBinding(serverOrigin: String): StoredTOTPBinding? {
        val origin = normalizeOriginText(serverOrigin)
        val encodedSecret = storage.get(KEY_TOTP_SECRET)
        val encodedOrigin = storage.get(KEY_TOTP_SERVER_ORIGIN)
        if (encodedSecret.isNullOrEmpty() || encodedOrigin.isNullOrEmpty()) {
            if (!encodedSecret.isNullOrEmpty() || !encodedOrigin.isNullOrEmpty()) {
                clearTOTPBinding()
            }
            return null
        }
        val secret = cipher.decrypt(encodedSecret)
        val storedOrigin = cipher.decrypt(encodedOrigin)
        if (secret.isNullOrEmpty() || storedOrigin.isNullOrEmpty()) {
            clearTOTPBinding()
            return null
        }
        if (origin.isEmpty() || storedOrigin != origin) {
            return null
        }
        val confirmStep = storage.get(KEY_TOTP_CONFIRM_STEP)?.let { cipher.decrypt(it) }?.toLongOrNull()
        return StoredTOTPBinding(secret = secret, serverOrigin = storedOrigin, confirmStep = confirmStep)
    }

    /** 加密保存本机 TOTP 密钥、对应服务器 origin 和确认时间步；参数为空或加密失败时不写入。 */
    fun saveTOTPBinding(serverOrigin: String, secret: String, confirmStep: Long): Boolean {
        val origin = normalizeOriginText(serverOrigin)
        val trimmedSecret = secret.trim()
        if (origin.isEmpty() || trimmedSecret.isEmpty()) {
            return false
        }
        val encodedSecret = encryptOrNull(trimmedSecret) ?: return false
        val encodedOrigin = encryptOrNull(origin) ?: return false
        val encodedStep = encryptOrNull(confirmStep.toString()) ?: return false
        storage.put(KEY_TOTP_SECRET, encodedSecret)
        storage.put(KEY_TOTP_SERVER_ORIGIN, encodedOrigin)
        storage.put(KEY_TOTP_CONFIRM_STEP, encodedStep)
        return true
    }

    /** 记录最近一次成功登录使用的 TOTP 时间步；服务器不匹配或数据不完整时返回 false。 */
    fun updateTOTPBindingUsedStep(serverOrigin: String, step: Long): Boolean {
        val origin = normalizeOriginText(serverOrigin)
        val encodedOrigin = storage.get(KEY_TOTP_SERVER_ORIGIN)
        if (origin.isEmpty() || encodedOrigin.isNullOrEmpty()) {
            return false
        }
        if (cipher.decrypt(encodedOrigin) != origin) {
            return false
        }
        val encodedStep = encryptOrNull(step.toString()) ?: return false
        storage.put(KEY_TOTP_CONFIRM_STEP, encodedStep)
        return true
    }

    /** 清除本机 TOTP 绑定。 */
    fun clearTOTPBinding() {
        storage.put(KEY_TOTP_SECRET, null)
        storage.put(KEY_TOTP_SERVER_ORIGIN, null)
        storage.put(KEY_TOTP_CONFIRM_STEP, null)
    }

    private fun encryptOrNull(plainText: String): String? =
        try {
            cipher.encrypt(plainText)
        } catch (_: Exception) {
            null
        }

    private companion object {
        const val KEY_CPOLAR_EMAIL = "remembered_cpolar_email"
        const val KEY_CPOLAR_PASSWORD = "remembered_cpolar_password"
        const val KEY_ADMIN_PASSWORD = "remembered_admin_password"
        const val KEY_TOTP_SECRET = "totp_secret"
        const val KEY_TOTP_SERVER_ORIGIN = "totp_server_origin"
        const val KEY_TOTP_CONFIRM_STEP = "totp_confirm_step"
    }
}

/** 规范化 Web 来源，省略协议默认端口，例如 https 的 443 和 http 的 80。 */
fun normalizeWebOrigin(scheme: String?, host: String?, port: Int): String {
    val normalizedScheme = scheme?.trim()?.lowercase().orEmpty()
    val normalizedHost = host?.trim()?.lowercase().orEmpty()
    if (normalizedScheme.isEmpty() || normalizedHost.isEmpty()) {
        return ""
    }
    val defaultPort = when (normalizedScheme) {
        "https" -> 443
        "http" -> 80
        else -> -1
    }
    return if (port <= 0 || port == defaultPort) {
        "$normalizedScheme://$normalizedHost"
    } else {
        "$normalizedScheme://$normalizedHost:$port"
    }
}

private fun normalizeOriginText(origin: String): String {
    val trimmed = origin.trim()
    val separator = trimmed.indexOf("://")
    if (separator <= 0) {
        return ""
    }
    val scheme = trimmed.substring(0, separator)
    val authority = trimmed.substring(separator + 3)
    if (authority.isEmpty() || authority.contains('/') || authority.contains('?') || authority.contains('#')) {
        return ""
    }
    val colon = authority.lastIndexOf(':')
    val host: String
    val port: Int
    if (colon > 0 && authority.indexOf(':') == colon) {
        host = authority.substring(0, colon)
        port = authority.substring(colon + 1).toIntOrNull() ?: return ""
    } else {
        host = authority
        port = -1
    }
    return normalizeWebOrigin(scheme, host, port)
}

/** 仅当页面来源与已配置的服务器地址同源（忽略默认端口差异）时才信任密码接口。 */
fun isTrustedCredentialOrigin(serverOrigin: String, pageOrigin: String): Boolean {
    val normalizedServer = normalizeOriginText(serverOrigin)
    return normalizedServer.isNotEmpty() && normalizeOriginText(pageOrigin) == normalizedServer
}

/** 只有没有可恢复会话、存在已保存凭据且本轮尚未自动尝试时才自动登录 cpolar。 */
fun shouldAutoLoginCpolar(hasRestoredSession: Boolean, hasCredentials: Boolean, attempted: Boolean): Boolean =
    !hasRestoredSession && hasCredentials && !attempted

/** 只有已保存管理员密码、当前服务器已绑定本机 TOTP、本轮尚未尝试且未被退出登录抑制时才自动登录 TaskAI。 */
fun shouldAutoLoginTaskAI(
    hasSavedPassword: Boolean,
    hasBoundTOTP: Boolean,
    attempted: Boolean,
    suppressed: Boolean = false,
): Boolean = hasSavedPassword && hasBoundTOTP && !attempted && !suppressed
