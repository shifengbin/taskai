package com.taskai.remote.cpolar

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class CpolarClientTest {
    private lateinit var server: MockWebServer
    private lateinit var storage: MemorySessionStorage
    private lateinit var client: CpolarClient

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        storage = MemorySessionStorage()
        client = CpolarClient(
            baseUrl = server.url("/").toString().trimEnd('/'),
            sessionStore = storage,
        )
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun loginSubmitsCsrfFormAndPersistsCookiesThenFetchesChannels() {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""
            <form action="/login" method="POST">
              <input name="login" type="email">
              <input name="password" type="password">
              <input type="hidden" name="csrf_token" value="csrf-token-1">
            </form>
        """.trimIndent()))
        server.enqueue(MockResponse().setResponseCode(302)
            .addHeader("Set-Cookie", "cpolar_session=session-1; Path=/; HttpOnly")
            .addHeader("Location", server.url("/dashboard").toString()))
        server.enqueue(MockResponse().setResponseCode(200).setBody("<html><body>dashboard</body></html>"))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""
            <table>
              <tr><th>名称</th><th>协议</th><th>公网地址</th><th>本地地址</th><th>状态</th></tr>
              <tr><td>taskai</td><td>https</td><td>https://taskai.cpolar.cn</td><td>http://127.0.0.1:18766</td><td>在线</td></tr>
            </table>
        """.trimIndent()))

        client.login("user@example.com", "secret", persistSession = true)
        val loginGet = server.takeRequest()
        assertEquals("/login", loginGet.path)
        val loginPost = server.takeRequest()
        assertEquals("/login", loginPost.path)
        assertTrue(loginPost.body.readUtf8().contains("csrf_token=csrf-token-1"))
        val redirectRequest = server.takeRequest()
        assertEquals("/dashboard", redirectRequest.path)
        assertTrue(storage.savedEmail == "user@example.com")
        assertNotNull(storage.savedCookies)

        val restored = client.restoreSession()
        assertNotNull(restored)
        assertEquals("user@example.com", restored?.email)

        val channels = client.fetchChannels()
        assertEquals(1, channels.size)
        assertEquals("https://taskai.cpolar.cn", channels[0].publicUrl)
        val statusRequest = server.takeRequest()
        assertEquals("/status", statusRequest.path)
        assertTrue(statusRequest.getHeader("Cookie")?.contains("cpolar_session=session-1") == true)
    }

    @Test
    fun loginFailureShowsServerError() {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""
            <form action="/login" method="POST">
              <input name="password" type="password">
              <input type="hidden" name="csrf_token" value="csrf-token-2">
            </form>
        """.trimIndent()))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""
            <div class="alert alert-danger">Invalid credentials</div>
            <form action="/login" method="POST">
              <input name="password" type="password">
              <input type="hidden" name="csrf_token" value="csrf-token-2">
            </form>
        """.trimIndent()))

        try {
            client.login("user@example.com", "wrong", persistSession = true)
            throw AssertionError("expected CpolarLoginException")
        } catch (error: CpolarLoginException) {
            assertTrue(error.message?.contains("Invalid credentials") == true)
        }
        assertTrue(storage.savedCookies == null)
    }

    @Test
    fun expiredSessionDetectedFromLoginForm() {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""
            <form action="/login" method="POST">
              <input name="password" type="password">
              <input type="hidden" name="csrf_token" value="csrf-token-3">
            </form>
        """.trimIndent()))

        try {
            client.fetchChannels()
            throw AssertionError("expected CpolarSessionExpiredException")
        } catch (_: CpolarSessionExpiredException) {
        }
    }

    @Test
    fun clearSessionRemovesPersistedCookies() {
        storage.save("user@example.com", listOf(PersistedCookie("https://dashboard.cpolar.com/login", "a=b; Path=/")))
        client.clearSession()
        assertEquals(null, storage.load())
    }

    private class MemorySessionStorage : CpolarSessionStorage {
        var savedEmail: String? = null
        var savedCookies: List<PersistedCookie>? = null
        override fun save(email: String, cookies: List<PersistedCookie>) {
            savedEmail = email
            savedCookies = cookies
        }
        override fun load(): SavedCpolarSession? {
            val email = savedEmail ?: return null
            val cookies = savedCookies ?: return null
            return SavedCpolarSession(email, cookies)
        }
        override fun clear() {
            savedEmail = null
            savedCookies = null
        }
    }
}
