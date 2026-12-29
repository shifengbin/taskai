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
import org.junit.Assert.assertFalse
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

        val tool = AgentTimelineEntry(
            id = "tool-1",
            kind = "tool",
            name = "bash",
            title = "执行命令",
            status = "completed",
            filePath = "/work/a.go",
            additions = 3,
            deletions = 1,
        )
        val event = AgentEvent(
            taskId = "t1",
            sessionId = "s1",
            agent = "claude",
            type = "timeline.entry",
            data = AppJson.encodeToJsonElement(AgentTimelineEntryEventData(turnId = "turn-1", entry = tool)),
            seq = 7,
        )
        val encoded = AppJson.encodeToString(AgentEvent.serializer(), event)
        val decoded = AppJson.decodeFromString(AgentEvent.serializer(), encoded)
        val decodedEvent = decoded.data?.let { AppJson.decodeFromJsonElement(AgentTimelineEntryEventData.serializer(), it) }
        assertNotNull(decodedEvent)
        assertEquals("turn-1", decodedEvent?.turnId)
        assertEquals("tool-1", decodedEvent?.entry?.id)
        assertEquals(3, decodedEvent?.entry?.additions)
    }

    @Test
    fun agentTimelinePageAndCapabilitiesDecode() {
        val page = AppJson.decodeFromString(
            AgentTimelinePage.serializer(),
            """
            {
              "view": "compact",
              "info": {"id":"s1","taskId":"t1","agent":"claude","state":"working","mode":"bypass","effort":""},
              "state": {"state":"working","mode":"bypass","effort":"","readOnly":false},
              "turns": [{
                "id":"user-1","status":"running","startedAt":1000,"durationMs":2500,
                "entries":[
                  {"id":"user-1","kind":"user","text":"你好"},
                  {"id":"m1","kind":"assistant","text":"回复","streaming":true},
                  {"id":"entry-1","kind":"approval","title":"审批","resolved":true,"decision":"allow-once"}
                ],
                "stepsSummary":{"stepCount":3,"durationMs":900,"status":"running","latestStep":{"stepId":"st1","kind":"tool","title":"bash","status":"running"},"failedCount":1},
                "fileChanges":{"fileCount":2,"additions":10,"deletions":3}
              }],
              "nextCursor":"cursor-1",
              "hasMore":true,
              "seq":15
            }
            """.trimIndent(),
        )
        assertEquals("compact", page.view)
        assertEquals("claude", page.info?.agent)
        assertEquals(1, page.turns.size)
        assertEquals(3, page.turns.single().stepsSummary?.stepCount)
        assertEquals("bash", page.turns.single().stepsSummary?.latestStep?.title)
        assertEquals(2, page.turns.single().fileChanges?.fileCount)
        assertEquals("allow-once", page.turns.single().entries.last().decision)
        assertEquals(15L, page.seq)
        assertTrue(page.hasMore)

        val detail = AppJson.decodeFromString(
            AgentDetailPage.serializer(),
            """{"detail":{"stepId":"st1","turnId":"user-1","kind":"tool","input":{"command":"ls"},"output":"part","diff":"@@","children":[{"stepId":"sub-1","kind":"tool"}],"subEntries":[{"id":"sub-m","kind":"assistant","text":"子回复"}]},"nextCursor":"output:65536","hasMore":true,"truncated":true,"seq":16}""",
        )
        assertEquals("st1", detail.detail.stepId)
        assertEquals("output:65536", detail.nextCursor)
        assertTrue(detail.truncated)
        assertEquals(1, detail.detail.children.size)
        assertEquals("子回复", detail.detail.subEntries.single().text)

        val catalog = AppJson.decodeFromString(
            AgentCatalog.serializer(),
            """
            {"agents":[{
              "id":"demo","displayName":"演示代理","color":"amber","menuName":"演示","commandNames":["demo-agent"],
              "autoMenuId":"auto.agent.demo","autoMenuOrder":2,
              "permissionModes":[{"value":"fast","label":"快速","description":"直接执行","default":true},{"value":"safe","label":"安全"}],
              "capabilities":{"refreshUsage":true,"rewindFiles":false,"fork":true,"compact":true,"sideQuestion":true,"goal":false,"review":true,"mcp":true,"skills":false,"messageEdit":true,"messageDelete":false,"backgroundTaskStop":true,"sessionManage":false,"modeNextTurn":false,"clearInPlace":true,"compactInstruction":false},
              "appCommands":[{"name":"fork","description":"复制会话","kind":"command"}],
              "handledCommands":["resume","clear","fork"],
              "limitKindLabels":{"demo":"演示限额"}
            }]}
            """.trimIndent(),
        )
        val descriptor = catalog.agents.single()
        assertEquals("演示代理", descriptor.displayName)
        assertEquals("fast", descriptor.permissionModes.firstOrNull { it.default }?.value)
        assertTrue(descriptor.capabilities.fork)
        assertFalse(descriptor.capabilities.rewindFiles)
        assertEquals("演示限额", descriptor.limitKindLabels["demo"])
        assertEquals("fork", descriptor.appCommands.single().name)
    }

    @Test
    fun timelineWatchSerializesEmptyLists() {
        val encoded = AppJson.encodeToString(
            AgentTimelineWatch.serializer(),
            AgentTimelineWatch(turnIds = listOf("t1"), stepIds = listOf("s1"), fileChangeTurnIds = listOf("t1")),
        )
        val decoded = AppJson.decodeFromString(AgentTimelineWatch.serializer(), encoded)
        assertEquals(listOf("t1"), decoded.turnIds)
        assertEquals(listOf("s1"), decoded.stepIds)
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
