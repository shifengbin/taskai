package com.taskai.remote.state

import com.taskai.remote.model.AgentApprovalData
import com.taskai.remote.model.AgentChatItem
import com.taskai.remote.model.AgentChatState
import com.taskai.remote.model.AgentCommandsUpdatedData
import com.taskai.remote.model.AgentEffortLevel
import com.taskai.remote.model.AgentErrorData
import com.taskai.remote.model.AgentEvent
import com.taskai.remote.model.AgentMessageData
import com.taskai.remote.model.AgentModel
import com.taskai.remote.model.AgentQuestion
import com.taskai.remote.model.AgentQuestionData
import com.taskai.remote.model.AgentRequestErrorData
import com.taskai.remote.model.AgentResolutionData
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentSessionReadyData
import com.taskai.remote.model.AgentSessionStateData
import com.taskai.remote.model.AgentToolData
import com.taskai.remote.model.AgentTurnData
import com.taskai.remote.model.AgentUserMessageData
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.RealtimeStatusEvent
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.TerminalEvent
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.encodeToJsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReducersTest {
    private fun agentEvent(type: String, data: JsonElement? = null, sessionId: String = "s1", agent: String = "claude") =
        AgentEvent(taskId = "t1", sessionId = sessionId, agent = agent, type = type, data = data)

    private fun sessionRecord(state: String = "idle", status: String = "idle") = AgentSessionRecord(
        info = AgentSessionInfo(id = "s1", taskId = "t1", agent = "claude", state = state, mode = "approval"),
        status = status,
    )

    @Test
    fun terminalTitleParserHandlesSplitChunks() {
        val parser = TerminalTitleParser()
        assertEquals(null, parser.feed("\u001b]0;构建"))
        assertEquals("构建中", parser.feed("中\u0007"))
        assertEquals("新标题", parser.feed("输出\u001b]2;新标题\u001b\\"))
        assertEquals(null, parser.feed("普通输出"))
    }

    @Test
    fun terminalEventsUpdateAndRemoveRecords() {
        val terminal = TerminalRecord(id = "term1", taskId = "t1", title = "旧标题", alias = "别名")
        val afterOutput = applyTerminalEvent(listOf(terminal), TerminalEvent("t1", "term1", "output", "data"), "新标题")
        assertEquals("新标题", afterOutput.single().title)
        assertEquals("别名", afterOutput.single().alias)

        val afterUnexpected = applyTerminalEvent(afterOutput, TerminalEvent("t1", "term1", "exited", exitReason = "unexpected"))
        assertEquals("exited", afterUnexpected.single().state)
        assertEquals(null, afterUnexpected.single().alias)

        val afterNormal = applyTerminalEvent(afterOutput, TerminalEvent("t1", "term1", "exited", exitReason = "normal"))
        assertTrue(afterNormal.isEmpty())
        val afterClosed = applyTerminalEvent(afterOutput, TerminalEvent("t1", "term1", "exited", exitReason = "closed"))
        assertTrue(afterClosed.isEmpty())
    }

    @Test
    fun realtimeStatusUpdatesTasksAndTerminals() {
        val tasks = listOf(TaskRecord(id = "t1", title = "任务"))
        val updatedTasks = applyRealtimeStatusToTasks(tasks, RealtimeStatusEvent(taskId = "t1", taskStatus = "working"))
        assertEquals("working", updatedTasks.single().realtimeStatus)

        val terminals = listOf(TerminalRecord(id = "term1", taskId = "t1"))
        val updatedTerminals = applyRealtimeStatusToTerminals(
            terminals,
            RealtimeStatusEvent(taskId = "t1", taskStatus = "working", terminalId = "term1", terminalStatus = "unread"),
        )
        assertEquals("unread", updatedTerminals.single().realtimeStatus)
        val removed = applyRealtimeStatusToTerminals(
            updatedTerminals,
            RealtimeStatusEvent(taskId = "t1", taskStatus = "working", terminalId = "term1", terminalRemoved = true),
        )
        assertTrue(removed.isEmpty())
    }

    @Test
    fun agentMessageStreamAndRequestError() {
        var state = AgentChatState()
        state = applyAgentEvent(state, agentEvent("request.error", AppJson.encodeToJsonElement(AgentRequestErrorData(message = "网络错误", attempt = 2, maxRetries = 3, retrying = true))))
        assertEquals("网络错误", state.requestError?.message)
        assertEquals(2, state.requestError?.attempt)

        state = applyAgentEvent(state, agentEvent("message.delta", AppJson.encodeToJsonElement(AgentMessageData(itemId = "m1", text = "你"))))
        assertEquals(null, state.requestError)
        state = applyAgentEvent(state, agentEvent("message.delta", AppJson.encodeToJsonElement(AgentMessageData(itemId = "m1", text = "好"))))
        assertEquals("你好", state.items.single().text)
        assertTrue(state.items.single().streaming)

        state = applyAgentEvent(state, agentEvent("message.completed", AppJson.encodeToJsonElement(AgentMessageData(itemId = "m1", text = "你好！"))))
        assertEquals("你好！", state.items.single().text)
        assertFalse(state.items.single().streaming)
    }

    @Test
    fun agentReasoningAndToolLifecycle() {
        var state = AgentChatState()
        state = applyAgentEvent(state, agentEvent("reasoning.delta", AppJson.encodeToJsonElement(AgentMessageData(itemId = "r1", text = "思考"))))
        state = applyAgentEvent(state, agentEvent("reasoning.completed", AppJson.encodeToJsonElement(AgentMessageData(itemId = "r1", text = "思考完成"))))
        assertEquals("reasoning", state.items.single().kind)
        assertEquals("思考完成", state.items.single().text)

        state = applyAgentEvent(state, agentEvent("tool.started", AppJson.encodeToJsonElement(AgentToolData(itemId = "tool1", name = "bash", title = "执行命令"))))
        assertEquals("tool", state.items.last().kind)
        assertEquals("running", state.items.last().status)
        state = applyAgentEvent(state, agentEvent("tool.updated", AppJson.encodeToJsonElement(AgentToolData(itemId = "tool1", outputDelta = "第一行\n"))))
        state = applyAgentEvent(state, agentEvent("tool.updated", AppJson.encodeToJsonElement(AgentToolData(itemId = "tool1", outputDelta = "第二行"))))
        assertEquals("第一行\n第二行", state.items.last().output)
        state = applyAgentEvent(state, agentEvent("tool.completed", AppJson.encodeToJsonElement(AgentToolData(itemId = "tool1", status = "completed", output = "最终输出", exitCode = 0))))
        assertEquals("success", state.items.last().status)
        assertEquals("最终输出", state.items.last().output)
        assertEquals(0, state.items.last().exitCode)
    }

    @Test
    fun approvalAndQuestionLifecycle() {
        var state = AgentChatState()
        state = applyAgentEvent(
            state,
            agentEvent("approval.requested", AppJson.encodeToJsonElement(AgentApprovalData(requestId = "req1", kind = "command", title = "执行命令", options = listOf("allow-once", "deny")))),
        )
        assertEquals("approval", state.items.single().kind)
        assertEquals(listOf("req1"), state.pendingApprovals)

        state = applyAgentEvent(state, agentEvent("approval.resolved", AppJson.encodeToJsonElement(AgentResolutionData(requestId = "req1", decision = "allow-once"))))
        assertEquals("allow-once", state.items.single().decision)
        assertTrue(state.pendingApprovals.isEmpty())

        state = applyAgentEvent(
            state,
            agentEvent("question.requested", AppJson.encodeToJsonElement(AgentQuestionData(requestId = "q1", questions = listOf(AgentQuestion(id = "question-1", question = "继续吗？", options = listOf("是", "否")))))),
        )
        assertEquals("question", state.items.last().kind)
        assertEquals(listOf("q1"), state.pendingApprovals)
        state = applyAgentEvent(state, agentEvent("question.answered", AppJson.encodeToJsonElement(AgentResolutionData(requestId = "q1"))))
        assertTrue(state.items.last().submitted)
        assertTrue(state.pendingApprovals.isEmpty())
    }

    @Test
    fun userMessageEventDeduplicatesByMessageId() {
        var state = appendUserMessage(AgentChatState(), "user-1", "旧文本")
        state = applyAgentEvent(
            state,
            agentEvent("user.message", AppJson.encodeToJsonElement(AgentUserMessageData(messageId = "user-1", text = "新文本", nativeRef = "ref-1"))),
        )
        assertEquals(1, state.items.size)
        assertEquals("新文本", state.items.single().text)
        assertEquals("ref-1", state.items.single().nativeRef)
        state = applyAgentEvent(
            state,
            agentEvent("user.message", AppJson.encodeToJsonElement(AgentUserMessageData(messageId = "user-2", text = "第二条"))),
        )
        assertEquals(2, state.items.size)
    }

    @Test
    fun replayMergesHistoryItemsAndToolState() {
        val history = listOf(
            AgentChatItem(id = "h1", kind = "assistant", text = "历史消息"),
            AgentChatItem(id = "h2", kind = "tool", name = "bash", status = "running", output = "旧输出"),
        )
        val events = listOf(
            agentEvent("message.completed", AppJson.encodeToJsonElement(AgentMessageData(itemId = "m-history", text = "历史消息"))),
            agentEvent("tool.completed", AppJson.encodeToJsonElement(AgentToolData(itemId = "h2", status = "completed", output = "新输出", exitCode = 0))),
        )
        val state = applyAgentReplay(history, events)
        assertEquals(2, state.items.size)
        assertEquals("新输出", state.items[1].output)
        assertEquals("success", state.items[1].status)
    }

    @Test
    fun sessionEventsUpdateStateStatusAndMetadata() {
        var session = sessionRecord()
        session = applyAgentSessionEvent(
            session,
            agentEvent("session.ready", AppJson.encodeToJsonElement(AgentSessionReadyData(model = "claude-sonnet", effort = "high", mode = "approval"))),
        )
        assertEquals("idle", session.state)
        assertEquals("claude-sonnet", session.info.model)
        assertEquals("high", session.info.effort)

        session = applyAgentSessionEvent(session, agentEvent("turn.started"))
        assertEquals("working", session.state)
        assertEquals("working", session.status)

        session = applyAgentSessionEvent(session, agentEvent("approval.requested", AppJson.encodeToJsonElement(AgentApprovalData(requestId = "r1", title = "审批"))))
        assertEquals("question", session.status)

        session = applyAgentSessionEvent(session, agentEvent("turn.completed", AppJson.encodeToJsonElement(AgentTurnData(queued = true))))
        assertEquals("working", session.status)

        val sessions = listOf(session.copy(status = "working", info = session.info.copy(state = "working")))
        val afterUnselected = applyAgentSessionEventToSessions(
            sessions,
            agentEvent("turn.completed", AppJson.encodeToJsonElement(AgentTurnData())),
            selectedSessionId = null,
        )
        assertEquals("unread", afterUnselected.single().status)
        val afterSelected = applyAgentSessionEventToSessions(
            sessions,
            agentEvent("turn.completed", AppJson.encodeToJsonElement(AgentTurnData())),
            selectedSessionId = "s1",
        )
        assertEquals("idle", afterSelected.single().status)

        session = session.copy(info = session.info.copy(state = "idle"), status = "idle")
        session = applyAgentSessionEvent(
            session,
            agentEvent(
                "commands.updated",
                AppJson.encodeToJsonElement(
                    AgentCommandsUpdatedData(
                        models = listOf(AgentModel(value = "m2", displayName = "模型 2", supportsEffort = true, effortLevels = listOf(AgentEffortLevel("low")))),
                        model = "m2",
                        effort = "low",
                    ),
                ),
            ),
        )
        assertEquals("m2", session.info.model)
        assertEquals("low", session.info.effort)
        assertEquals(1, session.info.models?.size)

        session = applyAgentSessionEvent(session, agentEvent("error", AppJson.encodeToJsonElement(AgentErrorData(message = "出错了"))))
        assertEquals("error", session.status)
        session = applyAgentSessionEvent(session, agentEvent("exited"))
        assertEquals("exited", session.state)
        assertEquals("error", session.status)
    }

    @Test
    fun codexGatewayErrorAddsHint() {
        val plain = agentErrorMessage("codex", "Upstream gateway error: 502")
        assertTrue(plain.contains("Codex 上游模型网关"))
        assertEquals("普通错误", agentErrorMessage("claude", "普通错误"))
    }

    @Test
    fun sessionStateExitedMarksError() {
        val session = applyAgentSessionEvent(
            sessionRecord(),
            agentEvent("session.state", AppJson.encodeToJsonElement(AgentSessionStateData(state = "exited"))),
        )
        assertEquals("exited", session.state)
        assertEquals("error", session.status)
    }
    @Test
    fun parsesTaskAndSystemNotifications() {
        val task = parseAgentSystemNotification(
            """
            <task-notification>
              <task-id>task-9</task-id>
              <status>completed</status>
              <summary>后台任务已完成</summary>
            </task-notification>
            """.trimIndent(),
        )
        assertEquals("task-notification", task?.kind)
        assertEquals("task-9", task?.taskId)
        assertEquals("completed", task?.status)
        assertEquals("后台任务已完成", task?.summary)
        assertEquals("后台任务通知", task?.let { agentSystemNotificationTitle(it) })

        val system = parseAgentSystemNotification("[SYSTEM NOTIFICATION - NOT USER INPUT] 提醒")
        assertEquals("system-notification", system?.kind)
        assertEquals("系统通知", system?.let { agentSystemNotificationTitle(it) })
        assertEquals(null, parseAgentSystemNotification("用户消息里提到 <task-notification>"))
    }

    @Test
    fun composesQuotedMessageAndFormatsNotes() {
        assertEquals("> 第一行\n>\n> 第二行", formatQuoteBlock("第一行\r\n\r\n第二行"))
        assertEquals("> 引用\n\n请修改", composeQuotedMessage("引用", "请修改"))
        assertEquals("> 原文", composeQuotedMessage("原文", ""))
        val text = formatTerminalNotes(
            listOf(TerminalNoteEntry(original = "原文一", note = "备注一"), TerminalNoteEntry(original = "原文二", note = "备注二")),
            "原文：",
            "备注：",
            "请统一处理",
        )
        assertEquals("原文：原文一\n备注：备注一\n原文：原文二\n备注：备注二\n请统一处理\n", text)
    }
}
