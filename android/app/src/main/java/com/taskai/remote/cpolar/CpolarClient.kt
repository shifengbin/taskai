package com.taskai.remote.cpolar

import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.FormBody
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.jsoup.Jsoup
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * cpolar Dashboard 客户端。
 * 登录流程：GET /login 取 csrf 与 Cookie，POST /login 提交表单，GET /status 拉取渠道。
 */
class CpolarClient(
    private val baseUrl: String = DEFAULT_BASE_URL,
    baseClient: OkHttpClient = defaultClient(),
    private val sessionStore: CpolarSessionStorage? = null,
) {
    private val cookieJar = SessionCookieJar()
    private val client = baseClient.newBuilder()
        .cookieJar(cookieJar)
        .build()

    /** 使用 cpolar 账号登录，成功后保存会话 Cookie，用于后续读取穿透渠道。 */
    fun login(email: String, password: String, persistSession: Boolean = true) {
        val loginUrl = "$baseUrl/login"
        val pageResponse = execute(
            Request.Builder()
                .url(loginUrl)
                .header("User-Agent", USER_AGENT)
                .get()
                .build()
        )
        val pageHtml = readBody(pageResponse)
        if (!pageResponse.isSuccessful) {
            throw CpolarLoginException("cpolar 登录页请求失败（HTTP ${pageResponse.code}）")
        }
        val document = Jsoup.parse(pageHtml)
        val csrfToken = document.selectFirst("input[name=csrf_token]")?.attr("value")
            ?: throw CpolarLoginException("cpolar 登录页缺少 csrf_token，页面可能已改版")

        val form = FormBody.Builder()
            .add("login", email)
            .add("password", password)
            .add("csrf_token", csrfToken)
            .build()
        val result = execute(
            Request.Builder()
                .url(loginUrl)
                .header("User-Agent", USER_AGENT)
                .post(form)
                .build()
        )
        val body = readBody(result)
        if (isLoginForm(body)) {
            throw CpolarLoginException(extractError(body) ?: "cpolar 邮箱或密码错误")
        }
        extractError(body)?.takeIf { looksLikeFailure(it) }?.let {
            throw CpolarLoginException(it)
        }
        if (persistSession) {
            sessionStore?.save(email.trim(), cookieJar.snapshot())
        } else {
            sessionStore?.clear()
        }
    }

    /** 读取 cpolar 状态页中的穿透渠道列表；登录过期时抛出 CpolarSessionExpiredException。 */
    fun fetchChannels(): List<Channel> {
        val response = execute(
            Request.Builder()
                .url("$baseUrl/status")
                .header("User-Agent", USER_AGENT)
                .get()
                .build()
        )
        val body = readBody(response)
        if (response.request.url.encodedPath.contains("/login") || isLoginForm(body)) {
            throw CpolarSessionExpiredException()
        }
        if (!response.isSuccessful) {
            throw CpolarNetworkException("cpolar 状态页请求失败（HTTP ${response.code}）")
        }
        return try {
            ChannelParser.parse(body)
        } catch (error: Exception) {
            throw CpolarParseException("无法解析 cpolar 状态页面", error)
        }
    }

    /** 清除内存 Cookie 与持久化会话。 */
    fun clearSession() {
        cookieJar.clear()
        sessionStore?.clear()
    }

    /** 恢复持久化的 cpolar 登录会话；无效时返回 null。 */
    fun restoreSession(): SavedCpolarSession? {
        val store = sessionStore ?: return null
        val saved = store.load() ?: return null
        cookieJar.restore(saved.cookies)
        if (cookieJar.isEmpty()) {
            store.clear()
            return null
        }
        return saved
    }

    private fun execute(request: Request): Response {
        return try {
            client.newCall(request).execute()
        } catch (error: IOException) {
            throw CpolarNetworkException("网络请求失败：${error.message ?: error.javaClass.simpleName}", error)
        }
    }

    private fun readBody(response: Response): String {
        return try {
            response.use { it.body?.string().orEmpty() }
        } catch (error: IOException) {
            throw CpolarNetworkException("网络请求失败：${error.message ?: error.javaClass.simpleName}", error)
        }
    }

    private fun isLoginForm(html: String): Boolean {
        if (html.isBlank()) return false
        val doc = Jsoup.parse(html)
        return doc.selectFirst("input[name=password]") != null &&
            doc.selectFirst("input[name=csrf_token]") != null
    }

    private fun extractError(html: String): String? {
        if (html.isBlank()) return null
        val doc = Jsoup.parse(html)
        val selectors = listOf(
            ".alert-danger", ".alert-error", ".alert", ".error", ".flash",
            ".invalid-feedback", ".help-block",
        )
        return selectors.asSequence()
            .mapNotNull { doc.selectFirst(it)?.text()?.trim() }
            .firstOrNull { it.isNotBlank() }
            ?.take(200)
    }

    private fun looksLikeFailure(text: String): Boolean {
        val lower = text.lowercase()
        return listOf(
            "invalid", "incorrect", "failed", "error", "wrong",
            "错误", "失败", "不正确", "无效",
        ).any { lower.contains(it) }
    }

    private class SessionCookieJar : CookieJar {
        private data class Entry(val url: HttpUrl, val cookie: Cookie)
        private val entries = mutableListOf<Entry>()

        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            synchronized(this) {
                entries.removeAll { old -> cookies.any { new -> sameIdentity(new, old.cookie) } }
                entries.addAll(cookies.map { Entry(url, it) })
            }
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> =
            synchronized(this) {
                entries.removeAll { isExpired(it.cookie) }
                entries.filter { it.cookie.matches(url) }.map { it.cookie }
            }

        fun snapshot(): List<PersistedCookie> = synchronized(this) {
            entries.filterNot { isExpired(it.cookie) }
                .map { PersistedCookie(it.url.toString(), it.cookie.toString()) }
        }

        fun restore(cookies: List<PersistedCookie>) {
            synchronized(this) {
                cookies.forEach { record ->
                    val url = record.url.toHttpUrlOrNull() ?: return@forEach
                    val cookie = Cookie.parse(url, record.setCookie) ?: return@forEach
                    if (isExpired(cookie)) return@forEach
                    entries.removeAll { old -> sameIdentity(old.cookie, cookie) }
                    entries.add(Entry(url, cookie))
                }
            }
        }

        fun isEmpty(): Boolean = synchronized(this) { entries.isEmpty() }

        fun clear() = synchronized(this) { entries.clear() }

        private fun sameIdentity(a: Cookie, b: Cookie): Boolean =
            a.name == b.name && a.domain == b.domain && a.path == b.path

        private fun isExpired(cookie: Cookie): Boolean =
            cookie.expiresAt != Long.MAX_VALUE && cookie.expiresAt <= System.currentTimeMillis()
    }

    companion object {
        const val DEFAULT_BASE_URL = "https://dashboard.cpolar.com"
        private const val USER_AGENT =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"

        fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }
}
