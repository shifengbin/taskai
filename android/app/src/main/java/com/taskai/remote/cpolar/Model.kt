package com.taskai.remote.cpolar

/** cpolar 渠道协议。 */
enum class ChannelProtocol(val scheme: String, val isHttp: Boolean) {
    HTTP("http", true),
    HTTPS("https", true),
    TCP("tcp", false),
    UNKNOWN("", false),
}

/** cpolar 渠道在线状态。 */
enum class ChannelStatus {
    ONLINE, OFFLINE, UNKNOWN
}

/** cpolar 状态页读取到的一条穿透渠道。 */
data class Channel(
    val name: String,
    val protocol: ChannelProtocol,
    val publicHost: String?,
    val publicPort: Int?,
    val publicUrl: String?,
    val localAddress: String?,
    val status: ChannelStatus,
    val rawStatus: String? = null,
) : java.io.Serializable {
    val endpoint: String?
        get() = publicHost?.let { host ->
            publicPort?.let { "$host:$it" } ?: host
        }

    val displayAddress: String
        get() = when {
            protocol == ChannelProtocol.TCP -> endpoint ?: publicUrl ?: "-"
            else -> publicUrl ?: endpoint ?: "-"
        }

    /** 可直接用于打开 TaskAI 页面的 HTTPS 地址；HTTP 渠道自动尝试升级为 HTTPS。 */
    val connectableUrl: String?
        get() {
            if (!protocol.isHttp) return null
            val url = publicUrl?.trim().orEmpty()
            if (url.isEmpty()) return null
            return if (url.startsWith("http://", ignoreCase = true)) {
                "https://" + url.substring("http://".length)
            } else {
                url
            }
        }
}

data class PersistedCookie(val url: String, val setCookie: String)

data class SavedCpolarSession(val email: String, val cookies: List<PersistedCookie>)

/** cpolar 登录会话持久化接口，便于在测试中使用内存实现。 */
interface CpolarSessionStorage {
    fun save(email: String, cookies: List<PersistedCookie>)
    fun load(): SavedCpolarSession?
    fun clear()
}
