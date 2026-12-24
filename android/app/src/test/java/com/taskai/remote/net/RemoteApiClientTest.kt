package com.taskai.remote.net

import com.taskai.remote.model.AppJson
import com.taskai.remote.model.LoginResult
import com.taskai.remote.model.TaskRecord
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.UnknownHostException

class RemoteApiClientTest {
    private fun withServer(block: (MockWebServer, String) -> Unit) {
        val server = MockWebServer()
        server.start()
        try {
            val baseUrl = server.url("/").toString().trimEnd('/')
            block(server, baseUrl)
        } finally {
            server.shutdown()
        }
    }

    private fun loginResponse(token: String = "abc123"): MockResponse =
        MockResponse()
            .setResponseCode(200)
            .setHeader("Content-Type", "application/json")
            .setHeader(
                "Set-Cookie",
                "taskai_remote_session=$token; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000",
            )
            .setBody("""{"result":{"device":{"id":"device-1","name":"Pixel 8"}}}""")

    @Test
    fun loginSendsCredentialsAndStoresSessionCookie() = withServer { server, baseUrl ->
        server.enqueue(loginResponse())
        val storage = MemorySessionCookieStorage()
        val api = RemoteApiClient({ baseUrl }, storage, RemoteApiClient.defaultClient())
        val result: LoginResult = runBlocking { api.login("secret", "123456", "Pixel 8") }
        assertEquals("device-1", result.device.id)

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/remote/v1/auth/login", request.path)
        assertEquals(api.originHeader(), request.getHeader("Origin"))
        assertTrue(request.getHeader("User-Agent")!!.contains("TaskAIAndroid"))
        val body = AppJson.parseToJsonElement(request.body.readUtf8()) as JsonObject
        assertEquals("secret", body["password"]!!.jsonPrimitive.content)
        assertEquals("123456", body["totp"]!!.jsonPrimitive.content)
        assertEquals("Pixel 8", body["deviceName"]!!.jsonPrimitive.content)
        assertEquals("taskai_remote_session=abc123", storage.loadCookie())
    }

    @Test
    fun loginErrorReturnsServerMessage() = withServer { server, baseUrl ->
        server.enqueue(
            MockResponse().setResponseCode(401)
                .setBody("""{"error":{"code":"invalid_credentials","message":"账号或验证码错误"}}"""),
        )
        val storage = MemorySessionCookieStorage()
        val api = RemoteApiClient({ baseUrl }, storage)
        try {
            runBlocking { api.login("wrong", "000000", "Pixel") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals(401, error.status)
            assertEquals("invalid_credentials", error.code)
            assertEquals("账号或验证码错误", error.message)
        }
        assertEquals(null, storage.loadCookie())
    }

    @Test
    fun rpcSendsOriginCookieAndDecodesResult() = withServer { server, baseUrl ->
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"result":[{"id":"t1","title":"任务","description":"","color":"#4f46e5","status":"pending"}]}""",
            ),
        )
        val storage = MemorySessionCookieStorage("taskai_remote_session=token-1")
        val api = RemoteApiClient({ baseUrl }, storage)
        val tasks = runBlocking {
            api.callWith("ListTasks", ListSerializer(TaskRecord.serializer()))
        }
        assertEquals(1, tasks.size)
        assertEquals("t1", tasks[0].id)

        val request = server.takeRequest()
        assertEquals("/api/remote/v1/rpc/ListTasks", request.path)
        assertEquals("taskai_remote_session=token-1", request.getHeader("Cookie"))
        assertEquals(api.originHeader(), request.getHeader("Origin"))
        assertEquals("""{"args":[]}""", request.body.readUtf8())
    }

    @Test
    fun rpcErrorMapsStatusAndMessage() = withServer { server, baseUrl ->
        server.enqueue(
            MockResponse().setResponseCode(400)
                .setBody("""{"error":{"code":"invalid_arguments","message":"请求参数数量不正确"}}"""),
        )
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage())
        try {
            runBlocking { api.callVoid("UpdateTask") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals(400, error.status)
            assertEquals("invalid_arguments", error.code)
            assertEquals("请求参数数量不正确", error.message)
        }
    }

    @Test
    fun rpc401TriggersAuthFailureAndClearsNothingAutomatically() = withServer { server, baseUrl ->
        server.enqueue(
            MockResponse().setResponseCode(401)
                .setBody("""{"error":{"code":"unauthorized","message":"请先登录"}}"""),
        )
        val storage = MemorySessionCookieStorage("taskai_remote_session=token-1")
        var authFailed = false
        val api = RemoteApiClient({ baseUrl }, storage)
        api.onAuthFailure = { authFailed = true }
        try {
            runBlocking { api.callVoid("ClearSelectedTerminal") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals(401, error.status)
            assertEquals("请先登录", error.message)
        }
        assertTrue(authFailed)
    }

    @Test
    fun rpcFallbackErrorsUseStatusDefaults() = withServer { server, baseUrl ->
        server.enqueue(MockResponse().setResponseCode(413).setBody(""))
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage())
        try {
            runBlocking { api.callVoid("AddAgentAttachmentData") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals(413, error.status)
            assertEquals("payload_too_large", error.code)
            assertEquals("请求内容过大", error.message)
        }
    }

    @Test
    fun authStatusReturnsFalseOn401AndTrueOn200() = withServer { server, baseUrl ->
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"code":"unauthorized","message":"请先登录"}}"""))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"result":{"device":{"id":"d1"}}}"""))
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=t"))
        assertFalse(runBlocking { api.authStatus() })
        assertTrue(runBlocking { api.authStatus() })
    }

    @Test
    fun logoutClearsStoredCookieOnSuccessOr401() = withServer { server, baseUrl ->
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"result":true}"""))
        val storage = MemorySessionCookieStorage("taskai_remote_session=t")
        val api = RemoteApiClient({ baseUrl }, storage)
        runBlocking { api.logout() }
        assertEquals(null, storage.loadCookie())
        val request = server.takeRequest()
        assertEquals("/api/remote/v1/auth/logout", request.path)
        assertEquals("POST", request.method)

        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"code":"unauthorized","message":"请先登录"}}"""))
        storage.saveCookie("taskai_remote_session=t2")
        runBlocking { api.logout() }
        assertEquals(null, storage.loadCookie())
    }

    @Test
    fun originHeaderNormalizesDefaultPort() {
        val noPort = RemoteApiClient({ "https://taskai.example.com/" }, MemorySessionCookieStorage())
        assertEquals("https://taskai.example.com", noPort.originHeader())
        val withPort = RemoteApiClient({ "https://taskai.example.com:8443" }, MemorySessionCookieStorage())
        assertEquals("https://taskai.example.com:8443", withPort.originHeader())
        val defaultHttpsPort = RemoteApiClient({ "https://taskai.example.com:443" }, MemorySessionCookieStorage())
        assertEquals("https://taskai.example.com", defaultHttpsPort.originHeader())
    }

    @Test
    fun networkErrorConvertsToRemoteException() {
        val api = RemoteApiClient({ "http://127.0.0.1:1" }, MemorySessionCookieStorage())
        try {
            runBlocking { api.callVoid("ListTasks") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals(0, error.status)
            assertEquals("network_error", error.code)
            assertTrue(error.message.startsWith("网络请求失败"))
        }
    }
    @Test
    fun serverErrorWithoutMessageUsesChineseDefault() = withServer { server, baseUrl ->
        server.enqueue(MockResponse().setResponseCode(503))
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage())
        try {
            runBlocking { api.callVoid("ListTasks") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals(503, error.status)
            assertEquals("服务器处理失败 (HTTP 503)", error.message)
        }
    }

    @Test
    fun unknownHostErrorMessageIsChinese() {
        val client = OkHttpClient.Builder()
            .addInterceptor { throw UnknownHostException("nomatch.invalid") }
            .build()
        val api = RemoteApiClient({ "https://nomatch.invalid" }, MemorySessionCookieStorage(), client)
        try {
            runBlocking { api.callVoid("ListTasks") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals("network_error", error.code)
            assertTrue(error.message.startsWith("网络请求失败："))
            assertTrue(error.message.contains("无法解析服务器地址"))
            assertFalse(error.message.contains("nomatch.invalid"))
        }
    }
}
