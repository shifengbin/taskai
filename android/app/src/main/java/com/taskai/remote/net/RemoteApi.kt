package com.taskai.remote.net

import com.taskai.remote.CredentialStorage
import com.taskai.remote.SecretCipher
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.LoginResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.serializer
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/** 远程接口返回的业务错误，携带 HTTP 状态码和错误码。 */
class RemoteException(
    val status: Int,
    val code: String,
    override val message: String,
) : Exception(message)

/** 会话 Cookie 存储接口，便于单元测试使用内存实现。 */
interface SessionCookieStorage {
    fun loadCookie(): String?

    fun saveCookie(cookie: String?)

    fun clear()
}

/** 用应用私有加密存储保存远程会话 Cookie。 */
class SessionStore(
    private val storage: CredentialStorage,
    private val cipher: SecretCipher,
) : SessionCookieStorage {
    override fun loadCookie(): String? {
        val encoded = storage.get(KEY_COOKIE) ?: return null
        val cookie = cipher.decrypt(encoded)
        if (cookie.isNullOrBlank()) {
            clear()
            return null
        }
        return cookie.trim()
    }

    override fun saveCookie(cookie: String?) {
        val trimmed = cookie?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            clear()
            return
        }
        val encoded = try {
            cipher.encrypt(trimmed)
        } catch (_: Exception) {
            return
        }
        storage.put(KEY_COOKIE, encoded)
    }

    override fun clear() {
        storage.put(KEY_COOKIE, null)
    }

    private companion object {
        const val KEY_COOKIE = "remote.session.cookie"
    }
}

/** 内存实现，用于单元测试。 */
class MemorySessionCookieStorage(var cookie: String? = null) : SessionCookieStorage {
    override fun loadCookie(): String? = cookie

    override fun saveCookie(cookie: String?) {
        this.cookie = cookie
    }

    override fun clear() {
        cookie = null
    }
}

/** 远程 HTTP 客户端：负责 Cookie、Origin 头、统一响应解析和错误映射。 */
class RemoteApiClient(
    private val baseUrlProvider: () -> String?,
    private val sessionStore: SessionCookieStorage,
    private val client: OkHttpClient = defaultClient(),
    private val json: Json = AppJson,
    @Volatile var onAuthFailure: (() -> Unit)? = null,
) {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    fun baseUrl(): String? = baseUrlProvider()?.trim()?.trimEnd('/')?.takeIf { it.isNotEmpty() }

    fun baseHttpUrl(): HttpUrl? = baseUrl()?.toHttpUrlOrNull()

    /** 远程服务校验写请求和 WebSocket 的 Origin 头，这里从服务器地址推导实际来源。 */
    fun originHeader(): String? {
        val url = baseHttpUrl() ?: return null
        val defaultPort = if (url.scheme == "https") 443 else 80
        val host = if (url.port == defaultPort) url.host else "${url.host}:${url.port}"
        return "${url.scheme}://$host"
    }

    fun currentCookieHeader(): String? = sessionStore.loadCookie()?.takeIf { it.isNotBlank() }

    private fun applyCommonHeaders(builder: Request.Builder): Request.Builder {
        builder.header("User-Agent", USER_AGENT)
        originHeader()?.let { builder.header("Origin", it) }
        sessionStore.loadCookie()?.takeIf { it.isNotBlank() }?.let { builder.header("Cookie", it) }
        return builder
    }

    suspend fun login(password: String, totp: String, deviceName: String): LoginResult = withContext(Dispatchers.IO) {
        val base = baseUrl() ?: throw RemoteException(0, "invalid_server", "请先配置服务器地址")
        val url = "$base$AUTH_PREFIX/login"
        val body = buildJsonObject {
            put("password", JsonPrimitive(password))
            put("totp", JsonPrimitive(totp))
            put("deviceName", JsonPrimitive(deviceName))
        }.toString()
        val request = applyCommonHeaders(Request.Builder().url(url)).post(body.toRequestBody(jsonMediaType)).build()
        val response = executeRequest(request)
        response.use {
            captureCookie(it)
            val text = readBody(it)
            val element = parseJsonOrNull(text)
            val error = element?.jsonObjectOrNull()?.get("error")?.jsonObjectOrNull()
            if (!it.isSuccessful || error != null) {
                val code = error?.get("code")?.jsonPrimitiveOrNull() ?: errorCodeForStatus(it.code)
                val message = error?.get("message")?.jsonPrimitiveOrNull()
                    ?: defaultMessageForStatus(it.code)
                throw RemoteException(it.code, code, message)
            }
            val result = element?.jsonObjectOrNull()?.get("result")
            if (result == null || result is JsonNull) LoginResult()
            else json.decodeFromJsonElement(LoginResult.serializer(), result)
        }
    }

    suspend fun authStatus(): Boolean = withContext(Dispatchers.IO) {
        val base = baseUrl() ?: return@withContext false
        val request = applyCommonHeaders(Request.Builder().url("$base$AUTH_PREFIX/me").get()).build()
        val response = executeRequest(request)
        response.use {
            captureCookie(it)
            if (it.code == 401) return@withContext false
            if (!it.isSuccessful) {
                val error = parseError(it)
                throw RemoteException(it.code, error?.first ?: errorCodeForStatus(it.code), error?.second ?: "检查登录状态失败 (${it.code})")
            }
            true
        }
    }

    suspend fun logout() = withContext(Dispatchers.IO) {
        val base = baseUrl() ?: return@withContext
        val request = applyCommonHeaders(Request.Builder().url("$base$AUTH_PREFIX/logout").post("{}".toRequestBody(jsonMediaType))).build()
        val response = executeRequest(request)
        response.use {
            if (it.code == 401 || it.isSuccessful) {
                sessionStore.clear()
                return@withContext
            }
            val error = parseError(it)
            throw RemoteException(it.code, error?.first ?: errorCodeForStatus(it.code), error?.second ?: "退出登录失败")
        }
    }

    suspend fun callRaw(method: String, args: JsonArray = JsonArray(emptyList())): JsonElement? = withContext(Dispatchers.IO) {
        val base = baseUrl() ?: throw RemoteException(0, "invalid_server", "请先配置服务器地址")
        val url = "$base$RPC_PREFIX/${encodePathSegment(method)}"
        val body = buildJsonObject { put("args", args) }.toString()
        val request = applyCommonHeaders(Request.Builder().url(url).post(body.toRequestBody(jsonMediaType))).build()
        val response = executeRequest(request)
        response.use {
            captureCookie(it)
            val text = readBody(it)
            val element = parseJsonOrNull(text)
            val error = element?.jsonObjectOrNull()?.get("error")?.jsonObjectOrNull()
            if (it.code == 401) {
                val message = error?.get("message")?.jsonPrimitiveOrNull() ?: "请先登录"
                onAuthFailure?.invoke()
                throw RemoteException(401, error?.get("code")?.jsonPrimitiveOrNull() ?: "unauthorized", message)
            }
            if (!it.isSuccessful || error != null) {
                val code = error?.get("code")?.jsonPrimitiveOrNull() ?: errorCodeForStatus(it.code)
                val message = error?.get("message")?.jsonPrimitiveOrNull() ?: defaultMessageForStatus(it.code)
                throw RemoteException(it.code, code, message)
            }
            val result = element?.jsonObjectOrNull()?.get("result") ?: JsonNull
            if (result is JsonNull) null else result
        }
    }

    suspend fun callVoid(method: String, vararg args: JsonElement) {
        callRaw(method, JsonArray(args.toList()))
    }

    suspend fun callUnit(method: String, vararg args: JsonElement) {
        callRaw(method, JsonArray(args.toList()))
    }

    suspend fun <T> callWith(method: String, deserializer: DeserializationStrategy<T>, vararg args: JsonElement): T {
        val element = callRaw(method, JsonArray(args.toList()))
            ?: throw RemoteException(0, "empty_result", "服务器返回为空")
        return json.decodeFromJsonElement(deserializer, element)
    }

    private suspend fun executeRequest(request: Request): okhttp3.Response {
        return try {
            client.newCall(request).execute()
        } catch (error: IOException) {
            throw RemoteException(0, "network_error", "网络请求失败：${networkErrorMessage(error)}")
        }
    }

    private fun readBody(response: okhttp3.Response): String {
        return try {
            response.body?.string().orEmpty()
        } catch (error: IOException) {
            throw RemoteException(0, "network_error", "读取响应失败：连接中断，请重试")
        }
    }

    /** 把底层网络异常转换为中文提示，避免直接暴露英文系统文案。 */
    private fun networkErrorMessage(error: IOException): String = when (error) {
        is java.net.UnknownHostException -> "无法解析服务器地址，请检查网络或服务器地址"
        is java.net.SocketTimeoutException -> "连接超时，请检查网络后重试"
        is javax.net.ssl.SSLException -> "安全连接失败，请检查服务器证书或网络环境"
        is java.net.ConnectException -> "无法连接服务器，请检查地址和网络"
        is java.net.NoRouteToHostException -> "网络不可达，请检查网络连接"
        else -> "连接异常，请稍后重试"
    }

    private fun captureCookie(response: okhttp3.Response) {
        for (header in response.headers("Set-Cookie")) {
            val parts = header.split(';')
            val nameValue = parts.firstOrNull()?.trim().orEmpty()
            if (!nameValue.startsWith("$SESSION_COOKIE_NAME=", ignoreCase = true)) continue
            val value = nameValue.substringAfter('=').trim()
            val cleared = parts.any { part ->
                val trimmed = part.trim()
                trimmed.equals("Max-Age=0", ignoreCase = true) ||
                    (trimmed.startsWith("Max-Age=-", ignoreCase = true))
            }
            if (value.isBlank() || cleared) {
                sessionStore.clear()
            } else {
                sessionStore.saveCookie("$SESSION_COOKIE_NAME=$value")
            }
            return
        }
    }

    private fun parseJsonOrNull(text: String): JsonElement? = try {
        if (text.isBlank()) null else json.parseToJsonElement(text)
    } catch (_: Exception) {
        null
    }

    private fun parseError(response: okhttp3.Response): Pair<String, String>? {
        val element = parseJsonOrNull(response.body?.let { runCatching { it.string() }.getOrNull().orEmpty() }.orEmpty())
        val error = element?.jsonObjectOrNull()?.get("error")?.jsonObjectOrNull() ?: return null
        val code = error["code"]?.jsonPrimitiveOrNull() ?: "error"
        val message = error["message"]?.jsonPrimitiveOrNull() ?: "请求失败 (${response.code})"
        return code to message
    }

    companion object {
        const val AUTH_PREFIX = "/api/remote/v1/auth"
        const val RPC_PREFIX = "/api/remote/v1/rpc"
        const val EVENT_PATH = "/api/remote/v1/events"
        const val SESSION_COOKIE_NAME = "taskai_remote_session"
        const val USER_AGENT = "TaskAIAndroid/1.0 (Android; Kotlin)"

        fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(35, TimeUnit.SECONDS)
            .writeTimeout(35, TimeUnit.SECONDS)
            .pingInterval(25, TimeUnit.SECONDS)
            .build()

        private fun encodePathSegment(segment: String): String =
            java.net.URLEncoder.encode(segment, Charsets.UTF_8.name()).replace("+", "%20")

        private fun errorCodeForStatus(status: Int): String = when (status) {
            400 -> "bad_request"
            401 -> "unauthorized"
            403 -> "forbidden"
            404 -> "not_found"
            409 -> "conflict"
            413 -> "payload_too_large"
            429 -> "too_many_attempts"
            else -> "error"
        }

        private fun defaultMessageForStatus(status: Int): String = when (status) {
            401 -> "请先登录"
            403 -> "没有权限执行该操作"
            404 -> "请求的资源不存在"
            409 -> "操作冲突，请刷新后重试"
            413 -> "请求内容过大"
            429 -> "登录失败次数过多，请稍后再试"
            else -> if (status >= 500) "服务器处理失败 (HTTP $status)" else "请求失败 (HTTP $status)"
        }
    }
}

private fun JsonElement.jsonObjectOrNull(): JsonObject? = this as? JsonObject

private fun JsonElement.jsonPrimitiveOrNull(): String? {
    if (this is JsonNull) return null
    return (this as? JsonPrimitive)?.content
}

/** 按目标类型反序列化远程调用结果。 */
suspend inline fun <reified T> RemoteApiClient.call(method: String, vararg args: JsonElement): T {
    val element = callRaw(method, JsonArray(args.toList()))
        ?: throw RemoteException(0, "empty_result", "服务器返回为空")
    return AppJson.decodeFromJsonElement<T>(element)
}
