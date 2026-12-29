package com.taskai.remote.net

import com.taskai.remote.model.AgentReviewTarget
import com.taskai.remote.model.AgentTimelineTarget
import com.taskai.remote.model.AgentTimelineWatch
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
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayOutputStream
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
    fun agentPermissionAndApprovalWrappersSendExpectedRpc() = withServer { server, baseUrl ->
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"result":null}"""))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"result":null}"""))
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=token-1"))
        runBlocking {
            api.setAgentPermissionMode("t1", "s1", "acceptEdits")
            api.respondAgentApproval("t1", "s1", "req-1", "plan-approve-manual")
        }
        val permissionRequest = server.takeRequest()
        assertEquals("/api/remote/v1/rpc/SetAgentPermissionMode", permissionRequest.path)
        val permissionBody = AppJson.parseToJsonElement(permissionRequest.body.readUtf8()) as JsonObject
        assertEquals(listOf("t1", "s1", "acceptEdits"), (permissionBody["args"] as JsonArray).map { it.jsonPrimitive.content })
        val approvalRequest = server.takeRequest()
        assertEquals("/api/remote/v1/rpc/RespondAgentApproval", approvalRequest.path)
        val approvalBody = AppJson.parseToJsonElement(approvalRequest.body.readUtf8()) as JsonObject
        assertEquals(listOf("t1", "s1", "req-1", "plan-approve-manual"), (approvalBody["args"] as JsonArray).map { it.jsonPrimitive.content })
    }

    @Test
    fun agentRewindMcpReviewGoalAndCompactWrappers() = withServer { server, baseUrl ->
        fun ok(result: String = "null") = MockResponse().setResponseCode(200).setBody("""{"result":$result}""")
        server.enqueue(ok("""{"canRewind":true,"filesChanged":["/work/a.go"],"insertions":2,"deletions":1,"skippedLinks":1}"""))
        server.enqueue(ok("""[{"name":"fs","status":"connected","authStatus":"oAuth","toolCount":2}]"""))
        repeat(9) { server.enqueue(ok()) }
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=token-1"))
        runBlocking {
            val rewind = api.rewindAgentChatFiles("t1", "s1", "u1")
            assertTrue(rewind.canRewind)
            assertEquals(listOf("/work/a.go"), rewind.filesChanged)
            assertEquals(2, rewind.insertions)
            assertEquals(1, rewind.skippedLinks)
            val servers = api.refreshAgentChatMCP("t1", "s1")
            assertEquals(1, servers.size)
            assertEquals("fs", servers.first().name)
            assertEquals(2, servers.first().toolCount)
            api.respondAgentChatElicitation(
                "t1", "s1", "el-1", "accept",
                mapOf("name" to "demo", "age" to 3, "agree" to true, "tags" to listOf("a")),
            )
            api.startAgentChatReview("t1", "s1", AgentReviewTarget(type = "baseBranch", branch = "main"))
            api.renameAgentChat("t1", "s1", "新名称")
            api.archiveAgentChat("t1", "s1")
            api.deleteAgentChat("t1", "s1")
            api.setAgentChatGoal("t1", "s1", "完成重构")
            api.clearAgentChatGoal("t1", "s1")
            api.refreshAgentChatSkills("t1", "s1")
            api.compactAgentChat("t1", "s1", "保留接口设计")
        }
        fun nextRequest(): Pair<String, JsonObject> {
            val request = server.takeRequest()
            val method = request.path.orEmpty().substringAfterLast('/')
            val body = AppJson.parseToJsonElement(request.body.readUtf8()) as JsonObject
            return method to body
        }
        fun args(body: JsonObject): JsonArray = body["args"] as JsonArray

        var request = nextRequest()
        assertEquals("RewindAgentChatFiles", request.first)
        assertEquals(listOf("t1", "s1", "u1"), args(request.second).map { it.jsonPrimitive.content })
        request = nextRequest()
        assertEquals("RefreshAgentChatMCP", request.first)
        assertEquals(listOf("t1", "s1"), args(request.second).map { it.jsonPrimitive.content })
        request = nextRequest()
        assertEquals("RespondAgentChatElicitation", request.first)
        val elicitArgs = args(request.second)
        assertEquals(listOf("t1", "s1", "el-1", "accept"), elicitArgs.take(4).map { it.jsonPrimitive.content })
        val content = elicitArgs[4] as JsonObject
        assertEquals("demo", content["name"]!!.jsonPrimitive.content)
        assertEquals("3", content["age"]!!.jsonPrimitive.content)
        assertEquals("true", content["agree"]!!.jsonPrimitive.content)
        assertEquals("a", (content["tags"] as JsonArray).single().jsonPrimitive.content)
        request = nextRequest()
        assertEquals("StartAgentChatReview", request.first)
        val target = args(request.second)[2] as JsonObject
        assertEquals("baseBranch", target["type"]!!.jsonPrimitive.content)
        assertEquals("main", target["branch"]!!.jsonPrimitive.content)
        request = nextRequest()
        assertEquals("RenameAgentChat", request.first)
        assertEquals(listOf("t1", "s1", "新名称"), args(request.second).map { it.jsonPrimitive.content })
        request = nextRequest()
        assertEquals("ArchiveAgentChat", request.first)
        request = nextRequest()
        assertEquals("DeleteAgentChat", request.first)
        request = nextRequest()
        assertEquals("SetAgentChatGoal", request.first)
        assertEquals(listOf("t1", "s1", "完成重构"), args(request.second).map { it.jsonPrimitive.content })
        request = nextRequest()
        assertEquals("ClearAgentChatGoal", request.first)
        request = nextRequest()
        assertEquals("RefreshAgentChatSkills", request.first)
        request = nextRequest()
        assertEquals("CompactAgentChat", request.first)
        assertEquals(listOf("t1", "s1", "保留接口设计"), args(request.second).map { it.jsonPrimitive.content })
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
    fun agentTimelineAndCapabilityRpcWrappersSendExpectedArgs() = withServer { server, baseUrl ->
        fun ok(result: String) = MockResponse().setResponseCode(200).setBody("""{"result":$result}""")
        server.enqueue(ok("""{"agents":[{"id":"claude","displayName":"Claude","color":"cobalt","permissionModes":[{"value":"bypass","label":"跳过权限","default":true}],"capabilities":{"rewindFiles":true,"messageEdit":true}}]}"""))
        server.enqueue(ok("""{"view":"compact","turns":[{"id":"t1","status":"completed","entries":[{"id":"u1","kind":"user","text":"你好"}]}],"nextCursor":"c1","hasMore":true,"seq":12}"""))
        server.enqueue(ok("""{"turnId":"t1","steps":[{"id":"s1","kind":"reasoning"}],"nextCursor":"10","hasMore":true}"""))
        server.enqueue(ok("""{"detail":{"stepId":"s1","turnId":"t1","kind":"tool","output":"part"},"nextCursor":"output:10","hasMore":true,"truncated":true,"seq":13}"""))
        server.enqueue(ok("""{"turnId":"t1","files":[{"path":"/a","additions":2,"deletions":1}],"summary":{"fileCount":1,"additions":2,"deletions":1},"seq":13}"""))
        server.enqueue(ok("null"))
        server.enqueue(ok("""{"view":"detailed","turns":[],"seq":14}"""))
        server.enqueue(
            MockResponse().setResponseCode(404)
                .setBody("""{"error":{"code":"detail_expired","message":"详情已失效，请刷新时间线"}}"""),
        )

        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=token-1"))
        val target = AgentTimelineTarget(taskId = "t1", sessionId = "s1")
        runBlocking {
            val catalog = api.getAgentCatalog()
            assertEquals("Claude", catalog.agents.single().displayName)
            assertTrue(catalog.agents.single().capabilities.rewindFiles)
            assertTrue(catalog.agents.single().permissionModes.single().default)

            val timeline = api.getAgentTimeline(target, "compact", "cursor-1")
            assertEquals("compact", timeline.view)
            assertEquals("你好", timeline.turns.single().entries.single().text)
            assertEquals("c1", timeline.nextCursor)
            assertEquals(12L, timeline.seq)

            val steps = api.getAgentTurnSteps(target, "t1", "10")
            assertEquals("s1", steps.steps.single().id)
            assertTrue(steps.hasMore)

            val detail = api.getAgentStepDetail(target, "s1", "output:10")
            assertEquals("part", detail.detail.output)
            assertEquals("output:10", detail.nextCursor)
            assertTrue(detail.truncated)

            val files = api.getAgentTurnFileChanges(target, "t1")
            assertEquals("/a", files.files.single().path)
            assertEquals(2, files.summary.additions)

            api.setAgentDetailWatch("t1", "s1", AgentTimelineWatch(turnIds = listOf("t1"), stepIds = listOf("s1"), fileChangeTurnIds = listOf("t1")))
            val truncated = api.truncateAgentChat("t1", "s1", "u1")
            assertEquals("detailed", truncated.view)
            assertEquals(14L, truncated.seq)

            try {
                api.getAgentStepDetail(target, "gone")
                fail("expected RemoteException")
            } catch (error: RemoteException) {
                assertEquals(404, error.status)
                assertEquals("detail_expired", error.code)
                assertEquals("详情已失效，请刷新时间线", error.message)
            }
        }

        fun nextArgs(): Pair<String, JsonArray> {
            val request = server.takeRequest()
            val body = AppJson.parseToJsonElement(request.body.readUtf8()) as JsonObject
            return request.path.orEmpty().substringAfterLast('/') to (body["args"] as JsonArray)
        }
        var request = nextArgs()
        assertEquals("GetAgentCatalog", request.first)
        assertTrue(request.second.isEmpty())
        request = nextArgs()
        assertEquals("GetAgentTimeline", request.first)
        val targetArg = request.second[0] as JsonObject
        assertEquals("t1", targetArg["taskId"]!!.jsonPrimitive.content)
        assertEquals("s1", targetArg["sessionId"]!!.jsonPrimitive.content)
        assertEquals("compact", request.second[1].jsonPrimitive.content)
        assertEquals("cursor-1", request.second[2].jsonPrimitive.content)
        assertEquals("0", request.second[3].jsonPrimitive.content)
        request = nextArgs()
        assertEquals("GetAgentTurnSteps", request.first)
        assertEquals("t1", request.second[1].jsonPrimitive.content)
        assertEquals("10", request.second[2].jsonPrimitive.content)
        request = nextArgs()
        assertEquals("GetAgentStepDetail", request.first)
        assertEquals("s1", request.second[1].jsonPrimitive.content)
        assertEquals("output:10", request.second[2].jsonPrimitive.content)
        request = nextArgs()
        assertEquals("GetAgentTurnFileChanges", request.first)
        assertEquals("t1", request.second[1].jsonPrimitive.content)
        request = nextArgs()
        assertEquals("SetAgentDetailWatch", request.first)
        assertEquals("t1", request.second[0].jsonPrimitive.content)
        assertEquals("s1", request.second[1].jsonPrimitive.content)
        val watch = request.second[2] as JsonObject
        assertEquals("t1", (watch["turnIds"] as JsonArray).single().jsonPrimitive.content)
        assertEquals("s1", (watch["stepIds"] as JsonArray).single().jsonPrimitive.content)
        assertEquals("t1", (watch["fileChangeTurnIds"] as JsonArray).single().jsonPrimitive.content)
        request = nextArgs()
        assertEquals("TruncateAgentChat", request.first)
        assertEquals(listOf("t1", "s1", "u1"), request.second.map { it.jsonPrimitive.content })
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


class RemoteApiStopTaskTest {
    @Test
    fun stopBackgroundTaskRpcSendsExpectedMethodAndArgs() {
        val server = MockWebServer()
        server.start()
        try {
            server.enqueue(MockResponse().setResponseCode(200).setBody("""{"result":null}"""))
            val baseUrl = server.url("/").toString().trimEnd('/')
            val storage = MemorySessionCookieStorage("taskai_remote_session=token-1")
            val api = RemoteApiClient({ baseUrl }, storage)
            runBlocking {
                api.callVoid(
                    "StopAgentChatBackgroundTask",
                    JsonPrimitive("task-1"),
                    JsonPrimitive("session-1"),
                    JsonPrimitive("bg-1"),
                )
            }
            val request = server.takeRequest()
            assertEquals("/api/remote/v1/rpc/StopAgentChatBackgroundTask", request.path)
            val body = AppJson.parseToJsonElement(request.body.readUtf8()) as JsonObject
            val args = body["args"] as JsonArray
            assertEquals("task-1", args[0].jsonPrimitive.content)
            assertEquals("session-1", args[1].jsonPrimitive.content)
            assertEquals("bg-1", args[2].jsonPrimitive.content)
        } finally {
            server.shutdown()
        }
    }
}


class RemoteApiAgentFileTest {
    private fun withServer(block: (MockWebServer, String) -> Unit) {
        val server = MockWebServer()
        server.start()
        try {
            block(server, server.url("/").toString().trimEnd('/'))
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun resolveReadAndDownloadTaskFilesUseCookieAndExpectedPaths() = withServer { server, baseUrl ->
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"result":{"kind":"image","name":"截图.png","path":"截图.png","url":"/api/v1/agent-files/t1/%E6%88%AA%E5%9B%BE.png","size":3}}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(200)
                .setHeader("Content-Type", "image/png; charset=binary")
                .setBody("png"),
        )
        server.enqueue(
            MockResponse().setResponseCode(200)
                .setHeader("Content-Type", "application/pdf")
                .setBody("pdfdata"),
        )
        val storage = MemorySessionCookieStorage("taskai_remote_session=token-1")
        val api = RemoteApiClient({ baseUrl }, storage)
        runBlocking {
            val link = api.resolveAgentFileLink("t1", "截图.png")
            assertEquals("image", link.kind)
            assertEquals("截图.png", link.name)
            assertEquals("/api/v1/agent-files/t1/%E6%88%AA%E5%9B%BE.png", link.url)
            val resolveRequest = server.takeRequest()
            assertEquals("/api/remote/v1/rpc/ResolveAgentFileLink", resolveRequest.path)
            val resolveBody = AppJson.parseToJsonElement(resolveRequest.body.readUtf8()) as JsonObject
            assertEquals(listOf("t1", "截图.png"), (resolveBody["args"] as JsonArray).map { it.jsonPrimitive.content })

            val image = api.readAgentFile(link.url)
            assertEquals(200, image.status)
            assertEquals("image/png", image.contentType)
            assertEquals("png", String(image.bytes))
            val imageRequest = server.takeRequest()
            assertEquals("/api/v1/agent-files/t1/%E6%88%AA%E5%9B%BE.png", imageRequest.path)
            assertEquals("taskai_remote_session=token-1", imageRequest.getHeader("Cookie"))

            val output = ByteArrayOutputStream()
            api.downloadAgentFile("/api/v1/agent-files/t1/report.pdf", output)
            assertEquals("pdfdata", output.toString(Charsets.UTF_8.name()))
            val downloadRequest = server.takeRequest()
            assertEquals("/api/v1/agent-files/t1/report.pdf", downloadRequest.path)
            assertEquals("taskai_remote_session=token-1", downloadRequest.getHeader("Cookie"))
        }
    }

    @Test
    fun fetchSyncReturnsErrorStatusAndTriggersAuthFailure() = withServer { server, baseUrl ->
        server.enqueue(
            MockResponse().setResponseCode(401)
                .setBody("""{"error":{"code":"unauthorized","message":"请先登录"}}"""),
        )
        var authFailures = 0
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=token-1"))
        api.onAuthFailure = { authFailures += 1 }
        val response = api.fetchAgentFileSync("/api/v1/agent-files/t1/a.png")
        assertEquals(401, response.status)
        assertEquals(1, authFailures)
        assertTrue(String(response.bytes).contains("请先登录"))
        assertEquals("taskai_remote_session=token-1", server.takeRequest().getHeader("Cookie"))
    }

    @Test
    fun readAgentFileRejectsWrongOriginOrPath() = withServer { _server, baseUrl ->
        val api = RemoteApiClient({ baseUrl }, MemorySessionCookieStorage("taskai_remote_session=token-1"))
        try {
            runBlocking { api.readAgentFile("https://evil.example/api/v1/agent-files/t1/a.png") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals(400, error.status)
            assertEquals("invalid_file_url", error.code)
        }
        try {
            runBlocking { api.readAgentFile("/api/remote/v1/auth/me") }
            fail("expected RemoteException")
        } catch (error: RemoteException) {
            assertEquals("invalid_file_url", error.code)
        }
    }
}
