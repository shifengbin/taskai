package com.taskai.remote.model

import com.taskai.remote.state.AgentSessionRecord
import com.taskai.remote.state.LastPageState
import com.taskai.remote.state.LocalUiState
import com.taskai.remote.state.OpenAgentState
import com.taskai.remote.state.OpenTerminalState
import com.taskai.remote.state.TerminalNoteEntry
import com.taskai.remote.state.createAgentSessionRecord
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelSerializationTest {
    @Test
    fun taskRecordRoundTripIgnoresUnknownFields() {
        val raw = """
            {
              "id": "task-1",
              "title": "示例任务",
              "description": "描述",
              "color": "#4f46e5",
              "status": "running",
              "shelved": false,
              "createdAt": "2026-12-23T10:00:00Z",
              "extraInfo": [],
              "templateFields": {"branch": "main", "enabled": true, "dirs": ["/a", "/b"]},
              "lifecycleChains": {"beforeStart": "chain-1"},
              "lifecycleExecution": {
                "runId": "run-1",
                "revision": 2,
                "hook": "beforeStart",
                "chainId": "chain-1",
                "currentCommandName": "创建目录",
                "currentIndex": 1,
                "commandCount": 2,
                "state": "running"
              },
              "unknownField": "ignored"
            }
        """.trimIndent()
        val task = AppJson.decodeFromString(TaskRecord.serializer(), raw)
        assertEquals("task-1", task.id)
        assertEquals("running", task.status)
        assertEquals("/a", (task.templateFields["dirs"] as kotlinx.serialization.json.JsonArray)[0].let { (it as JsonPrimitive).content })
        assertEquals(true, (task.templateFields["enabled"] as JsonPrimitive).content.toBoolean())
        assertEquals("run-1", task.lifecycleExecution?.runId)
        assertEquals(1, task.lifecycleExecution?.currentIndex)

        val encoded = AppJson.encodeToString(TaskRecord.serializer(), task)
        val decoded = AppJson.decodeFromString(TaskRecord.serializer(), encoded)
        assertEquals(task, decoded)
    }

    @Test
    fun settingsRoundTripKeepsRemoteFieldsAndTemplates() {
        val settings = SettingsRecord(
            workspaceRoot = "/workspace",
            taskTreeWidth = 320,
            terminalTheme = TerminalTheme(background = "#000000", foreground = "#ffffff"),
            terminalShortcuts = listOf(
                TerminalShortcut(
                    id = "s1",
                    shortcut = "Ctrl+C",
                    steps = listOf(TerminalShortcutStep(kind = "key", key = "c", modifiers = listOf("ctrl"))),
                ),
            ),
            remoteAccessEnabled = true,
            remoteAccessPort = 18766,
            remoteAccessPublicOrigin = "https://taskai.example.com",
            lifecycleCommands = listOf(LifecycleCommand(id = "c1", name = "命令", command = "echo")),
            taskTemplates = listOf(TaskTemplate(id = "tpl", name = "模板", fields = listOf(TaskTemplateField(key = "branch", displayName = "分支")))),
            activeTaskTemplateId = "tpl",
        )
        val encoded = AppJson.encodeToString(SettingsRecord.serializer(), settings)
        val decoded = AppJson.decodeFromString(SettingsRecord.serializer(), encoded)
        assertEquals(settings, decoded)
        assertTrue(encoded.contains("\"remoteAccessPublicOrigin\":\"https://taskai.example.com\""))
        assertTrue(encoded.contains("\"terminalShortcuts\""))
    }

    @Test
    fun terminalAndAgentEventsDecode() {
        val terminal = AppJson.decodeFromString(
            TerminalEvent.serializer(),
            """{"taskId":"t1","terminalId":"term1","type":"output","data":"hello","seq":42}""",
        )
        assertEquals("output", terminal.type)
        assertEquals("hello", terminal.data)
        assertEquals(42L, terminal.seq)

        val tool = AgentToolData(
            itemId = "tool-1",
            name = "bash",
            title = "执行命令",
            status = "completed",
            output = "ok",
            exitCode = 0,
            durationMs = 120,
        )
        val event = AgentEvent(
            taskId = "t1",
            sessionId = "s1",
            type = "tool.completed",
            data = AppJson.encodeToJsonElement(AgentToolData.serializer(), tool),
            seq = 7,
        )
        val encoded = AppJson.encodeToString(AgentEvent.serializer(), event)
        val decoded = AppJson.decodeFromString(AgentEvent.serializer(), encoded)
        val decodedData = decoded.data?.let { AppJson.decodeFromJsonElement(AgentToolData.serializer(), it) }
        assertNotNull(decodedData)
        assertEquals("tool-1", decodedData?.itemId)
        assertEquals(0, decodedData?.exitCode)
    }

    @Test
    fun agentSessionHistoryAndSnapshotDecode() {
        val history = AppJson.decodeFromString(
            AgentHistoryPage.serializer(),
            """{"items":[{"id":"m1","kind":"assistant","text":"你好"}],"nextCursor":"cursor-1","hasMore":true}""",
        )
        assertEquals(1, history.items.size)
        assertEquals("cursor-1", history.nextCursor)
        assertTrue(history.hasMore)

        val snapshot = AppJson.decodeFromString(
            AgentSessionSnapshot.serializer(),
            """{"info":{"id":"s1","taskId":"t1","agent":"claude","state":"idle","mode":"approval","effort":""},"events":[],"seq":15}""",
        )
        assertEquals("s1", snapshot.info.id)
        assertEquals(15L, snapshot.seq)
    }

    @Test
    fun localUiStateRoundTripKeepsLocalFields() {
        val state = LocalUiState(
            terminalAliases = mapOf("t1\u0000term1" to "构建终端"),
            agentAliases = mapOf("s1" to "后端助手"),
            terminalNotes = mapOf("t1\u0000term1" to listOf(TerminalNoteEntry(original = "原文一", note = "备注一"))),
            openTerminals = listOf(OpenTerminalState("t1", "term1", "构建终端")),
            openAgents = listOf(OpenAgentState("t1", "s1", "claude", "ref-1", "后端助手")),
            selectedTaskStatus = "completed",
            agentDrafts = mapOf("s1" to "未发送草稿"),
            collapsedTaskIds = listOf("t1"),
            lastPage = LastPageState(kind = "agent", taskId = "t1", agentSessionId = "s1", agent = "claude", sessionRef = "ref-1", listAware = true),
            localBackgroundImagePath = "/data/user/0/com.taskai.remote/files/app-background/background-1.jpg",
            localBackgroundVideoPath = "/data/user/0/com.taskai.remote/files/app-background/video-1.mp4",
        )
        val encoded = AppJson.encodeToString(LocalUiState.serializer(), state)
        val decoded = AppJson.decodeFromString(LocalUiState.serializer(), encoded)
        assertEquals(state, decoded)
    }

    @Test
    fun legacyLastPageDecodesWithoutListAware() {
        val legacy = AppJson.decodeFromString(
            LastPageState.serializer(),
            """{"kind":"task","taskId":"t1"}""",
        )
        assertEquals("task", legacy.kind)
        assertEquals(false, legacy.listAware)
    }

    @Test
    fun taskMenuItemShowInAppDefaultsToUnsetAndKeepsFalse() {
        val legacy = AppJson.decodeFromString(TaskMenuItem.serializer(), """{"id":"custom-1","kind":"command","name":"命令","command":"echo","showTerminal":true}""")
        assertEquals(null, legacy.showInApp)
        val hidden = AppJson.decodeFromString(TaskMenuItem.serializer(), """{"id":"custom-1","kind":"command","name":"命令","command":"echo","showTerminal":true,"showInApp":false}""")
        assertEquals(false, hidden.showInApp)
        val encoded = AppJson.encodeToString(TaskMenuItem.serializer(), hidden)
        assertTrue(encoded.contains("\"showInApp\":false"))
    }

    @Test
    fun gitlabProjectAndImportResultDecode() {
        val result = AppJson.decodeFromString(
            GitLabProjectListResult.serializer(),
            """{"projects":[{"id":7,"name":"demo","pathWithNamespace":"group/demo","sshUrl":"git@x:group/demo.git","httpUrl":"https://x/group/demo.git","archived":false,"visibility":"private","imported":true}],"usesPlainHttp":true}""",
        )
        assertEquals(1, result.projects.size)
        assertEquals("group/demo", result.projects[0].pathWithNamespace)
        assertTrue(result.projects[0].imported)
        assertTrue(result.usesPlainHttp)

        val imported = AppJson.decodeFromString(
            GitLabImportResult.serializer(),
            """{"imported":2,"skipped":1,"infos":[]}""",
        )
        assertEquals(2, imported.imported)
        assertEquals(1, imported.skipped)
    }

    @Test
    fun agentSessionRecordStatusDerivation() {
        val working = createAgentSessionRecord(AgentSessionInfo(id = "s1", taskId = "t1", state = "working"))
        assertEquals("working", working.status)
        val exited = createAgentSessionRecord(AgentSessionInfo(id = "s2", taskId = "t1", state = "exited"))
        assertEquals("error", exited.status)
        val idle = createAgentSessionRecord(AgentSessionInfo(id = "s3", taskId = "t1", state = "idle"))
        assertEquals("idle", idle.status)
        val record = AgentSessionRecord(info = idle.info, alias = "别名")
        assertEquals("别名", record.displayName())
    }
}
