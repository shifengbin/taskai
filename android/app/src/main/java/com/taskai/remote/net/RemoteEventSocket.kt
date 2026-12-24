package com.taskai.remote.net

import com.taskai.remote.model.AppJson
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/** 连接状态值，与界面提示文案对应。 */
object ConnectionState {
    const val CONNECTING = "connecting"
    const val CONNECTED = "connected"
    const val DISCONNECTED = "disconnected"
}

/** 远程 WebSocket 事件连接：负责鉴权头、事件分发、断线退避重连。 */
class RemoteEventSocket(
    private val api: RemoteApiClient,
    private val client: OkHttpClient = RemoteApiClient.defaultClient(),
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    private val retryDelay: (Int) -> Long = ::defaultRetryDelay,
    @Volatile var onEvent: ((String, JsonElement?) -> Unit)? = null,
    @Volatile var onConnectionState: ((String) -> Unit)? = null,
    @Volatile var onAuthFailure: (() -> Unit)? = null,
    @Volatile var onReconnected: (() -> Unit)? = null,
) {
    @Volatile
    private var active = false
    @Volatile
    private var socket: WebSocket? = null
    private var reconnectJob: Job? = null
    private var reconnectAttempt = 0
    private var currentState = ConnectionState.DISCONNECTED

    fun state(): String = currentState

    @Synchronized
    fun connect() {
        if (active && (currentState == ConnectionState.CONNECTING || currentState == ConnectionState.CONNECTED)) {
            return
        }
        active = true
        reconnectAttempt = 0
        reconnectJob?.cancel()
        reconnectJob = null
        openSocket()
    }

    @Synchronized
    fun disconnect() {
        active = false
        reconnectJob?.cancel()
        reconnectJob = null
        val current = socket
        socket = null
        current?.let {
            it.cancel()
        }
        setState(ConnectionState.DISCONNECTED)
    }

    @Synchronized
    private fun openSocket() {
        if (!active) return
        val base = api.baseHttpUrl()
        if (base == null) {
            setState(ConnectionState.DISCONNECTED)
            return
        }
        val url = base.newBuilder()
            .encodedPath(RemoteApiClient.EVENT_PATH)
            .query(null)
            .fragment(null)
            .build()
        val builder = Request.Builder()
            .url(url)
            .header("User-Agent", RemoteApiClient.USER_AGENT)
        api.originHeader()?.let { builder.header("Origin", it) }
        api.currentCookieHeader()?.let { builder.header("Cookie", it) }
        setState(ConnectionState.CONNECTING)
        val newSocket = client.newWebSocket(builder.build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (!active) {
                    webSocket.cancel()
                    return
                }
                synchronized(this@RemoteEventSocket) {
                    if (socket != null && socket !== webSocket) {
                        return
                    }
                    socket = webSocket
                    reconnectAttempt = 0
                }
                setState(ConnectionState.CONNECTED)
                onReconnected?.invoke()
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (!active) return
                val frame = parseEventFrame(text) ?: return
                onEvent?.invoke(frame.first, frame.second)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                handleSocketEnded(webSocket)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                handleSocketEnded(webSocket)
            }
        })
        synchronized(this) {
            if (active) {
                socket = newSocket
            } else {
                newSocket.cancel()
            }
        }
    }

    private fun handleSocketEnded(webSocket: WebSocket) {
        synchronized(this) {
            if (socket !== webSocket) {
                return
            }
            socket = null
            if (!active) {
                setState(ConnectionState.DISCONNECTED)
                return
            }
            setState(ConnectionState.DISCONNECTED)
        }
        scheduleReconnect()
    }

    private fun scheduleReconnect() {
        if (!active) return
        val attempt = reconnectAttempt
        reconnectAttempt += 1
        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            val authenticated = try {
                api.authStatus()
            } catch (_: Exception) {
                // 网络不可用时继续按退避计划重试。
                true
            }
            if (!authenticated) {
                active = false
                onAuthFailure?.invoke()
                return@launch
            }
            if (!active) return@launch
            delay(retryDelay(attempt))
            if (!active) return@launch
            openSocket()
        }
    }

    @Synchronized
    private fun setState(next: String) {
        if (currentState == next) return
        currentState = next
        onConnectionState?.invoke(next)
    }

    companion object {
        /** 与网页端一致的退避策略：1 秒起，指数增长，最多 30 秒。 */
        fun defaultRetryDelay(attempt: Int): Long {
            val clamped = attempt.coerceIn(0, 5)
            val delay = 1000L * (1L shl clamped)
            return delay.coerceAtMost(30000L)
        }

        /** 解析 `{"event":"...","data":...}` 帧；无法解析时返回 null。 */
        fun parseEventFrame(text: String): Pair<String, JsonElement?>? {
            return try {
                val element = AppJson.parseToJsonElement(text) as? JsonObject ?: return null
                val event = (element["event"] as? JsonPrimitive)?.content ?: return null
                event to element["data"]
            } catch (_: Exception) {
                null
            }
        }
    }
}
