package com.taskai.remote.net

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class RemoteEventSocketTest {
    @Test
    fun retryDelayMatchesExponentialBackoffCappedAtThirtySeconds() {
        assertEquals(1000L, RemoteEventSocket.defaultRetryDelay(0))
        assertEquals(2000L, RemoteEventSocket.defaultRetryDelay(1))
        assertEquals(4000L, RemoteEventSocket.defaultRetryDelay(2))
        assertEquals(16000L, RemoteEventSocket.defaultRetryDelay(4))
        assertEquals(30000L, RemoteEventSocket.defaultRetryDelay(5))
        assertEquals(30000L, RemoteEventSocket.defaultRetryDelay(10))
        assertEquals(1000L, RemoteEventSocket.defaultRetryDelay(-1))
    }

    @Test
    fun parseEventFrameHandlesValidAndInvalidFrames() {
        val parsed = RemoteEventSocket.parseEventFrame("""{"event":"task-catalog:event","data":{"x":1}}""")
        assertNotNull(parsed)
        assertEquals("task-catalog:event", parsed?.first)
        assertNotNull(parsed?.second)

        assertNull(RemoteEventSocket.parseEventFrame("not json"))
        assertNull(RemoteEventSocket.parseEventFrame("""{"data":{}}"""))
    }

    @Test
    fun websocketSendsHeadersAndDispatchesEvents() {
        val server = MockWebServer()
        val eventLatch = CountDownLatch(1)
        val serverListener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                webSocket.send("""{"event":"session-catalog:event","data":{"ok":true}}""")
            }
        }
        server.enqueue(MockResponse().withWebSocketUpgrade(serverListener))
        server.start()
        try {
            val baseUrl = server.url("/").toString().trimEnd('/')
            val storage = MemorySessionCookieStorage("taskai_remote_session=ws-token")
            val api = RemoteApiClient({ baseUrl }, storage)
            var receivedEvent: String? = null
            var receivedData: String? = null
            val socket = RemoteEventSocket(
                api = api,
                scope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
                retryDelay = { 1L },
                onEvent = { event, data ->
                    receivedEvent = event
                    receivedData = data?.toString()
                    eventLatch.countDown()
                },
            )
            socket.connect()
            assertTrue("等待 WebSocket 事件超时", eventLatch.await(5, TimeUnit.SECONDS))
            assertEquals("session-catalog:event", receivedEvent)
            assertTrue(receivedData!!.contains("ok"))
            val request = server.takeRequest(2, TimeUnit.SECONDS)
            assertNotNull(request)
            assertEquals("/api/remote/v1/events", request?.path)
            assertEquals(api.originHeader(), request?.getHeader("Origin"))
            assertEquals("taskai_remote_session=ws-token", request?.getHeader("Cookie"))
            assertTrue(request?.getHeader("User-Agent")!!.contains("TaskAIAndroid"))
            socket.disconnect()
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun reconnectsAfterWebSocketFailure() {
        val server = MockWebServer()
        val attempts = AtomicInteger()
        val eventLatch = CountDownLatch(1)
        val serverListener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                webSocket.send("""{"event":"task-catalog:event","data":{}}""")
            }
        }
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                return when (request.path) {
                    "/api/remote/v1/events" -> {
                        if (attempts.incrementAndGet() == 1) {
                            MockResponse().setResponseCode(500)
                        } else {
                            MockResponse().withWebSocketUpgrade(serverListener)
                        }
                    }
                    "/api/remote/v1/auth/me" -> MockResponse().setResponseCode(200).setBody("""{"result":{"device":{"id":"d1"}}}""")
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
        try {
            val baseUrl = server.url("/").toString().trimEnd('/')
            val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=ws-token"))
            val reconnected = CountDownLatch(1)
            val authFailed = AtomicInteger()
            val socket = RemoteEventSocket(
                api = api,
                scope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
                retryDelay = { 1L },
                onEvent = { event, _ -> if (event == "task-catalog:event") eventLatch.countDown() },
                onAuthFailure = { authFailed.incrementAndGet() },
                onReconnected = { reconnected.countDown() },
            )
            socket.connect()
            assertTrue("等待重连事件超时", eventLatch.await(5, TimeUnit.SECONDS))
            assertTrue("等待重连回调超时", reconnected.await(5, TimeUnit.SECONDS))
            assertTrue(attempts.get() >= 2)
            assertEquals(0, authFailed.get())
            socket.disconnect()
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun stopsReconnectWhenAuthCheckReturns401() {
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse =
                MockResponse().setResponseCode(401)
                    .setBody("""{"error":{"code":"unauthorized","message":"请先登录"}}""")
        }
        server.start()
        try {
            val baseUrl = server.url("/").toString().trimEnd('/')
            val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=expired"))
            val authFailed = CountDownLatch(1)
            val socket = RemoteEventSocket(
                api = api,
                scope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
                retryDelay = { 1L },
                onAuthFailure = { authFailed.countDown() },
            )
            socket.connect()
            assertTrue("等待 401 停止重连超时", authFailed.await(5, TimeUnit.SECONDS))
            Thread.sleep(150)
            assertEquals(2, server.requestCount)
            assertEquals(ConnectionState.DISCONNECTED, socket.state())
        } finally {
            server.shutdown()
        }
    }
}
