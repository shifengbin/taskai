package com.taskai.remote.totp

import java.io.ByteArrayOutputStream
import java.net.URI
import java.net.URLDecoder
import java.util.Locale
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** TOTP 参数，与 PC 服务端 internal/remote/totp.go 保持一致。 */
const val TOTP_PERIOD_SECONDS = 30L
const val TOTP_DIGITS = 6

/** 解析后的本机 TOTP 绑定信息。 */
data class TotpBinding(val secret: String, val account: String = "")

/** 返回时间戳对应的 TOTP 时间步。 */
fun totpStepAt(epochSeconds: Long): Long = epochSeconds / TOTP_PERIOD_SECONDS

/** PC 确认绑定或刚完成的登录会消耗对应时间步的验证码，登录时若当前步等于已消耗步则改用下一步。 */
fun loginTOTPStep(nowStep: Long, confirmStep: Long?): Long =
    if (confirmStep != null && nowStep == confirmStep) nowStep + 1 else nowStep

/** 按 RFC 6238 计算指定时间步的 6 位验证码。 */
fun totpCodeAtStep(secret: ByteArray, step: Long): String {
    require(step >= 0) { "时间步不能为负数" }
    val counter = ByteArray(8)
    var value = step
    for (index in counter.indices.reversed()) {
        counter[index] = (value and 0xff).toByte()
        value = value ushr 8
    }
    val mac = Mac.getInstance("HmacSHA1")
    mac.init(SecretKeySpec(secret, "HmacSHA1"))
    val hash = mac.doFinal(counter)
    val offset = hash[hash.size - 1].toInt() and 0x0f
    val binary = ((hash[offset].toInt() and 0x7f) shl 24) or
        ((hash[offset + 1].toInt() and 0xff) shl 16) or
        ((hash[offset + 2].toInt() and 0xff) shl 8) or
        (hash[offset + 3].toInt() and 0xff)
    return String.format(Locale.ROOT, "%06d", binary % 1_000_000)
}

/** 计算时间戳对应时间步的 6 位验证码。 */
fun totpCodeAt(secret: ByteArray, epochSeconds: Long): String =
    totpCodeAtStep(secret, totpStepAt(epochSeconds))

/** 解码 Base32 密钥，忽略空白和填充符号并统一转大写；非法格式返回 null。 */
fun decodeTotpSecret(encoded: String): ByteArray? {
    val normalized = normalizeSecretText(encoded)
    if (normalized.isEmpty()) return null
    val output = ByteArrayOutputStream()
    var buffer = 0
    var bits = 0
    for (char in normalized) {
        val value = when (char) {
            in 'A'..'Z' -> char - 'A'
            in '2'..'7' -> char - '2' + 26
            else -> return null
        }
        buffer = (buffer shl 5) or value
        bits += 5
        if (bits >= 8) {
            bits -= 8
            output.write((buffer ushr bits) and 0xff)
        }
    }
    return output.toByteArray().takeIf { it.isNotEmpty() }
}

/** 解析 otpauth:// URI 或纯 Base32 手动密钥；失败时抛出带中文提示的 IllegalArgumentException。 */
fun parseTotpBindingInput(raw: String): TotpBinding {
    val input = raw.trim()
    if (input.isEmpty()) {
        throw IllegalArgumentException("请输入 TOTP 密钥或 otpauth 链接")
    }
    if (input.contains("://")) {
        return parseTotpUri(input)
    }
    val secret = normalizeAndValidateSecret(input)
        ?: throw IllegalArgumentException("TOTP 密钥格式不正确")
    return TotpBinding(secret = secret)
}

private fun parseTotpUri(input: String): TotpBinding {
    val uri = try {
        URI(input)
    } catch (_: Exception) {
        throw IllegalArgumentException("不是有效的 otpauth 链接")
    }
    if (!uri.scheme.equals("otpauth", ignoreCase = true) || !uri.host.equals("totp", ignoreCase = true)) {
        throw IllegalArgumentException("仅支持 otpauth://totp 类型")
    }
    val params = parseQuery(uri.rawQuery)
    val algorithm = params["algorithm"]?.trim().orEmpty()
    if (algorithm.isNotEmpty() &&
        !algorithm.equals("SHA1", ignoreCase = true) &&
        !algorithm.equals("SHA-1", ignoreCase = true)
    ) {
        throw IllegalArgumentException("仅支持 SHA1 算法")
    }
    val digits = params["digits"]?.trim().orEmpty()
    if (digits.isNotEmpty() && digits.toIntOrNull() != TOTP_DIGITS) {
        throw IllegalArgumentException("仅支持 6 位验证码")
    }
    val period = params["period"]?.trim().orEmpty()
    if (period.isNotEmpty() && period.toLongOrNull() != TOTP_PERIOD_SECONDS) {
        throw IllegalArgumentException("仅支持 30 秒周期")
    }
    val secret = normalizeAndValidateSecret(params["secret"].orEmpty())
        ?: throw IllegalArgumentException("TOTP 密钥缺失或格式不正确")
    val accountPath = uri.path.orEmpty().trimStart('/')
    val account = if (accountPath.isEmpty()) {
        ""
    } else {
        try {
            URLDecoder.decode(accountPath, "UTF-8")
        } catch (_: Exception) {
            accountPath
        }
    }
    return TotpBinding(secret = secret, account = account)
}

private fun parseQuery(rawQuery: String?): Map<String, String> {
    if (rawQuery.isNullOrEmpty()) return emptyMap()
    val result = mutableMapOf<String, String>()
    for (pair in rawQuery.split('&')) {
        if (pair.isEmpty()) continue
        val separator = pair.indexOf('=')
        val key = if (separator >= 0) pair.substring(0, separator) else pair
        val value = if (separator >= 0) pair.substring(separator + 1) else ""
        val decodedKey = decodeQueryComponent(key).lowercase(Locale.ROOT)
        if (decodedKey.isNotEmpty() && !result.containsKey(decodedKey)) {
            result[decodedKey] = decodeQueryComponent(value)
        }
    }
    return result
}

private fun decodeQueryComponent(text: String): String =
    try {
        URLDecoder.decode(text, "UTF-8")
    } catch (_: Exception) {
        text
    }

private fun normalizeSecretText(raw: String): String =
    raw.filterNot { it.isWhitespace() }.replace("=", "").uppercase(Locale.ROOT)

private fun normalizeAndValidateSecret(raw: String): String? {
    val normalized = normalizeSecretText(raw)
    if (normalized.isEmpty()) return null
    return if (decodeTotpSecret(normalized) != null) normalized else null
}
