package com.taskai.remote.state

import com.taskai.remote.model.AgentApproval
import com.taskai.remote.model.AgentApprovalData
import com.taskai.remote.model.AgentChatItem
import com.taskai.remote.model.AgentChatState
import com.taskai.remote.model.AgentCommandsUpdatedData
import com.taskai.remote.model.AgentElicitationField
import com.taskai.remote.model.AgentElicitationOption
import com.taskai.remote.model.AgentElicitationResolvedData
import com.taskai.remote.model.AgentGoal
import com.taskai.remote.model.AgentGoalEventData
import com.taskai.remote.model.AgentMCPData
import com.taskai.remote.model.AgentMCPServer
import com.taskai.remote.model.AgentNoticeData
import com.taskai.remote.model.AgentReviewTarget
import com.taskai.remote.model.agentApprovalActions
import com.taskai.remote.model.agentApprovalDetails
import com.taskai.remote.model.agentDecisionLabel
import com.taskai.remote.model.agentPermissionModeLabel
import com.taskai.remote.model.agentPermissionModeOptions
import com.taskai.remote.model.buildElicitationContent
import com.taskai.remote.model.buildReviewTarget
import com.taskai.remote.model.formatApprovalCommandActions
import com.taskai.remote.model.goalStatusLabel
import com.taskai.remote.model.mcpStatusLabel
import com.taskai.remote.model.normalizeAgentPermissionMode
import kotlinx.serialization.json.JsonPrimitive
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
import com.taskai.remote.model.AgentTaskData
import com.taskai.remote.model.AgentTaskEntry
import com.taskai.remote.model.AgentUsageResetData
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
    fun taskEventsUpdateTasksAndResetClearsFinished() {
        var session = sessionRecord()
        session = applyAgentSessionEvent(
            session,
            agentEvent(
                "task.updated",
                AppJson.encodeToJsonElement(AgentTaskData(tasks = listOf(
                    AgentTaskEntry(id = "t1", description = "构建", status = "running", stoppable = true),
                    AgentTaskEntry(id = "t2", description = "已完成", status = "completed"),
                    AgentTaskEntry(id = "t3", description = "已停止", status = "stopped"),
                ))),
            ),
        )
        assertEquals(3, session.tasks.size)
        assertEquals("构建", session.tasks.first().description)
        assertEquals(true, session.tasks.first().stoppable)
        session = applyAgentSessionEvent(
            session,
            agentEvent("usage.updated", AppJson.encodeToJsonElement(AgentUsageResetData(reset = true))),
        )
        assertEquals(listOf("t1"), session.tasks.map { it.id })
    }

    @Test
    fun subagentEventsDoNotPolluteMainChat() {
        var state = AgentChatState()
        state = applyAgentEvent(state, agentEvent("message.delta", AppJson.encodeToJsonElement(AgentMessageData(itemId = "sub-1", text = "子代理", parentToolUseId = "agent-1"))))
        state = applyAgentEvent(state, agentEvent("message.completed", AppJson.encodeToJsonElement(AgentMessageData(itemId = "sub-1", text = "子代理回复", parentToolUseId = "agent-1"))))
        state = applyAgentEvent(state, agentEvent("tool.started", AppJson.encodeToJsonElement(AgentToolData(itemId = "sub-tool", name = "Bash", title = "ls", parentToolUseId = "agent-1"))))
        assertTrue(state.items.isEmpty())
        state = applyAgentEvent(state, agentEvent("message.delta", AppJson.encodeToJsonElement(AgentMessageData(itemId = "main-1", text = "主消息"))))
        assertEquals(1, state.items.size)
    }

    @Test
    fun taskNotificationsDoNotEnterChatTimeline() {
        var state = applyAgentEvent(
            AgentChatState(),
            agentEvent("user.message", AppJson.encodeToJsonElement(AgentUserMessageData(messageId = "u1", text = "<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>\n</task-notification>"))),
        )
        assertEquals(0, state.items.size)
        state = applyAgentEvent(
            state,
            agentEvent("notice", AppJson.encodeToJsonElement(AgentNoticeData(kind = "task-notification", text = "构建完成"))),
        )
        assertEquals(0, state.items.size)
        state = applyAgentEvent(
            state,
            agentEvent("user.message", AppJson.encodeToJsonElement(AgentUserMessageData(messageId = "u2", text = "[SYSTEM NOTIFICATION - NOT USER INPUT]\n<status>stopped</status>"))),
        )
        assertEquals(0, state.items.size)
    }

    @Test
    fun turnCompletedClearsFinishedTasks() {
        var session = sessionRecord()
        session = applyAgentSessionEvent(
            session,
            agentEvent(
                "task.updated",
                AppJson.encodeToJsonElement(AgentTaskData(tasks = listOf(
                    AgentTaskEntry(id = "t1", description = "运行中", status = "running", stoppable = true),
                    AgentTaskEntry(id = "t2", description = "已完成", status = "completed"),
                    AgentTaskEntry(id = "t3", description = "失败", status = "failed"),
                ))),
            ),
        )
        session = applyAgentSessionEvent(session, agentEvent("turn.completed", AppJson.encodeToJsonElement(AgentTurnData(status = "completed"))))
        assertEquals(listOf("t1"), session.tasks.map { it.id })
    }

    @Test
    fun permissionModesFollowAgentTableAndFailureRollback() {
        // Claude 支持新增模式，Codex 只支持模式表中的三个值。
        assertEquals(
            listOf("bypass", "approval", "acceptEdits", "plan", "dontAsk", "auto"),
            agentPermissionModeOptions("claude").map { it.value },
        )
        assertEquals(
            listOf("bypass", "approval", "readOnly"),
            agentPermissionModeOptions("codex").map { it.value },
        )
        assertEquals("自动接受编辑", agentPermissionModeLabel("claude", "acceptEdits"))
        assertEquals("只读分析", agentPermissionModeLabel("codex", "readOnly"))
        assertEquals("bypass", normalizeAgentPermissionMode("claude", "readOnly"))
        assertEquals("bypass", normalizeAgentPermissionMode("codex", "acceptEdits"))
        assertEquals("acceptEdits", normalizeAgentPermissionMode("claude", "acceptEdits"))

        var session = sessionRecord()
        session = applyAgentSessionEvent(session, agentEvent("session.ready", AppJson.encodeToJsonElement(AgentSessionReadyData(mode = "acceptEdits"))))
        assertEquals("acceptEdits", session.info.mode)
        session = applyAgentSessionEvent(session, agentEvent("session.state", AppJson.encodeToJsonElement(AgentSessionStateData(state = "idle", mode = "plan"))))
        assertEquals("plan", session.info.mode)
        session = applyAgentSessionEvent(session, agentEvent("session.state", AppJson.encodeToJsonElement(AgentSessionStateData(state = "idle", mode = "invalid"))))
        assertEquals("bypass", session.info.mode)

        // 乐观切换后收到失败回滚事件时恢复原模式。
        val optimistic = session.copy(info = session.info.copy(mode = "acceptEdits"))
        val rolledBack = applyAgentSessionEvent(
            optimistic,
            agentEvent("session.state", AppJson.encodeToJsonElement(AgentSessionStateData(state = "idle", mode = "approval"))),
        )
        assertEquals("approval", rolledBack.info.mode)

        val codex = AgentSessionRecord(info = AgentSessionInfo(id = "s2", taskId = "t1", agent = "codex", mode = "bypass"), status = "idle")
        val readOnly = applyAgentSessionEvent(codex, agentEvent("session.state", AppJson.encodeToJsonElement(AgentSessionStateData(state = "idle", mode = "readOnly")), sessionId = "s2", agent = "codex"))
        assertEquals("readOnly", readOnly.info.mode)
    }

    @Test
    fun planAndExtendedApprovalActionsAndDetails() {
        val plan = AgentApproval(
            requestId = "plan-1",
            kind = "plan",
            title = "计划审批",
            plan = "# 实施计划\n- 第一步",
            options = listOf("plan-approve-auto", "plan-approve-manual", "plan-continue"),
            allowSession = false,
        )
        val planActions = agentApprovalActions(plan)
        assertEquals(listOf("plan-approve-auto", "plan-approve-manual", "plan-continue"), planActions.map { it.value })
        assertEquals(listOf("批准并自动接受编辑", "批准并逐项审批", "继续规划"), planActions.map { it.label })
        assertTrue(planActions.first().primary)

        // Claude 无建议规则时隐藏始终允许。
        val claudeApproval = AgentApproval(
            requestId = "a1",
            kind = "tool",
            title = "执行命令",
            options = listOf("allow-once", "deny", "deny-interrupt"),
            allowSession = false,
            blockedPath = "/work/a.go",
            decisionReason = "需要审批",
            agentId = "agent-1",
            toolUseId = "tool-1",
        )
        assertEquals(listOf("allow-once", "deny", "deny-interrupt"), agentApprovalActions(claudeApproval).map { it.value })
        val claudeDetails = agentApprovalDetails(claudeApproval).toMap()
        assertEquals("/work/a.go", claudeDetails["阻塞路径"])
        assertEquals("需要审批", claudeDetails["决定原因"])
        assertEquals("agent-1", claudeDetails["子代理"])
        assertEquals("tool-1", claudeDetails["工具调用"])

        // 旧请求 options 为空时仍回退四个常规操作。
        assertEquals(4, agentApprovalActions(AgentApproval(kind = "tool", title = "旧审批")).size)

        // Codex 扩展操作与详情。
        val codexApproval = AgentApproval(
            requestId = "a2",
            kind = "command",
            title = "执行命令",
            approvalKind = "command",
            options = listOf("allow-once", "allow-session", "allow-execpolicy", "allow-network", "deny", "deny-interrupt"),
            cwd = "/work",
            commandActions = kotlinx.serialization.json.JsonArray(listOf(kotlinx.serialization.json.JsonObject(mapOf(
                "type" to JsonPrimitive("unknown"),
                "name" to JsonPrimitive("curl"),
                "command" to JsonPrimitive("curl https://example.com"),
                "path" to JsonPrimitive("/work"),
            )))),
            execPolicyAmendment = listOf("curl https://example.com"),
            networkPolicyAmendments = kotlinx.serialization.json.JsonArray(listOf(kotlinx.serialization.json.JsonObject(mapOf(
                "action" to JsonPrimitive("allow"),
                "host" to JsonPrimitive("example.com"),
            )))),
        )
        val actionLabels = agentApprovalActions(codexApproval).associate { it.value to it.label }
        assertEquals("以后允许同类命令", actionLabels["allow-execpolicy"])
        assertEquals("允许该主机", actionLabels["allow-network"])
        val codexDetails = agentApprovalDetails(codexApproval).toMap()
        assertEquals("/work", codexDetails["工作目录"])
        assertEquals("命令", codexDetails["审批类型"])
        assertEquals("curl · curl https://example.com · /work", codexDetails["命令动作"])
        assertEquals("curl https://example.com", codexDetails["同类命令放行规则"])
        assertTrue(codexDetails["网络主机规则"].orEmpty().contains("example.com"))
        assertEquals("curl · curl https://example.com · /work", formatApprovalCommandActions(codexApproval.commandActions))

        // 受管人工命令只提供允许、拒绝并继续、拒绝并中断。
        val human = AgentApproval(
            requestId = "a3",
            kind = "command",
            title = "受管人工命令",
            approvalKind = "humanCommand",
            options = listOf("allow-once", "deny", "deny-interrupt"),
        )
        val humanActions = agentApprovalActions(human)
        assertEquals(listOf("允许", "拒绝并继续", "拒绝并中断"), humanActions.map { it.label })
        assertEquals(listOf("allow-once", "deny", "deny-interrupt"), humanActions.map { it.value })
        assertEquals("批准并逐项审批", agentDecisionLabel("plan-approve-manual"))
        assertEquals("以后允许同类命令", agentDecisionLabel("allow-execpolicy"))
        assertEquals("允许该主机", agentDecisionLabel("allow-network"))
    }

    @Test
    fun approvalRequestedAndNoticeEventsPreserveDetails() {
        var state = AgentChatState()
        state = applyAgentEvent(
            state,
            agentEvent("approval.requested", AppJson.encodeToJsonElement(AgentApprovalData(
                requestId = "plan-1", kind = "plan", title = "计划审批", options = listOf("plan-approve-auto", "plan-approve-manual", "plan-continue"),
                allowSession = false, plan = "# 计划", blockedPath = "/work/a.go", decisionReason = "越界",
                agentId = "agent-1", toolUseId = "tool-1", cwd = "/work", approvalKind = "command",
                execPolicyAmendment = listOf("ls"), permissions = JsonPrimitive("{}"),
            ))),
        )
        val approval = state.items.single().request!!
        assertEquals("# 计划", approval.plan)
        assertEquals(false, approval.allowSession)
        assertEquals("/work/a.go", approval.blockedPath)
        assertEquals("越界", approval.decisionReason)
        assertEquals("agent-1", approval.agentId)
        assertEquals("tool-1", approval.toolUseId)
        assertEquals("/work", approval.cwd)
        assertEquals("command", approval.approvalKind)
        assertEquals(listOf("ls"), approval.execPolicyAmendment)

        state = applyAgentEvent(
            state,
            agentEvent("notice", AppJson.encodeToJsonElement(AgentNoticeData(
                kind = "permission-mode", level = "error", text = "切换权限模式失败：不可用", details = "不可用",
            ))),
        )
        assertEquals("notice", state.items.last().kind)
        assertEquals("切换权限模式失败：不可用", state.items.last().notice?.text)
        state = applyAgentEvent(
            state,
            agentEvent("notice", AppJson.encodeToJsonElement(AgentNoticeData(
                kind = "permission-denied", level = "warning", text = "权限被拒绝：Bash", details = "原因：deny 规则", toolUseId = "tool-1",
            ))),
        )
        assertEquals("permission-denied", state.items.last().notice?.kind)
        assertEquals("原因：deny 规则", state.items.last().notice?.details)
    }

    @Test
    fun mcpAndGoalSessionEventsUpdateSessionState() {
        var session = sessionRecord()
        session = applyAgentSessionEvent(
            session,
            agentEvent("mcp.updated", AppJson.encodeToJsonElement(AgentMCPData(servers = listOf(
                AgentMCPServer(name = "fs", status = "connected", authStatus = "oAuth", toolCount = 2),
                AgentMCPServer(name = "bad", status = "failed", error = "连接失败"),
            )))),
        )
        assertEquals(2, session.mcpServers.size)
        assertEquals("fs", session.mcpServers.first().name)
        assertEquals(2, session.mcpServers.first().toolCount)

        session = applyAgentSessionEvent(
            session,
            agentEvent("goal.updated", AppJson.encodeToJsonElement(AgentGoalEventData(goal = AgentGoal(
                objective = "完成重构", status = "active", tokensUsed = 120, tokenBudget = 5000, timeUsedSeconds = 65,
            )))),
        )
        assertEquals("完成重构", session.goal?.objective)
        assertEquals(5000L, session.goal?.tokenBudget)
        session = applyAgentSessionEvent(
            session,
            agentEvent("goal.updated", AppJson.encodeToJsonElement(AgentGoalEventData(goal = null))),
        )
        assertEquals(null, session.goal)
    }

    @Test
    fun elicitationEventsUpdateChatAndSessionStatus() {
        var session = sessionRecord()
        var state = AgentChatState()
        val request = com.taskai.remote.model.AgentElicitationData(
            requestId = "el-1", serverName = "demo", message = "请填写", mode = "form",
            schema = com.taskai.remote.model.AgentElicitationSchema(fields = listOf(
                AgentElicitationField(name = "name", title = "名称", type = "string", required = true),
                AgentElicitationField(name = "env", type = "enum", options = listOf(AgentElicitationOption("dev", "开发"))),
            )),
        )
        state = applyAgentEvent(state, agentEvent("elicitation.requested", AppJson.encodeToJsonElement(request)))
        session = applyAgentSessionEvent(session, agentEvent("elicitation.requested", AppJson.encodeToJsonElement(request)))
        assertEquals("elicitation", state.items.single().kind)
        assertEquals("请填写", state.items.single().elicitation?.message)
        assertEquals(listOf("el-1"), state.pendingApprovals)
        assertEquals("question", session.status)

        state = applyAgentEvent(
            state,
            agentEvent("elicitation.resolved", AppJson.encodeToJsonElement(AgentElicitationResolvedData("el-1", "accept"))),
        )
        session = applyAgentSessionEvent(
            session,
            agentEvent("elicitation.resolved", AppJson.encodeToJsonElement(AgentElicitationResolvedData("el-1", "accept"))),
        )
        assertEquals(emptyList<String>(), state.pendingApprovals)
        assertEquals("accept", state.items.single().decision)
        assertEquals(true, state.items.single().submitted)
        assertEquals("idle", session.status)

        val unsupported = applyAgentEvent(
            AgentChatState(),
            agentEvent("elicitation.requested", AppJson.encodeToJsonElement(request.copy(requestId = "el-2", mode = "future"))),
        )
        assertEquals("unsupported", unsupported.items.single().elicitation?.mode)
    }

    @Test
    fun rewindElicitationAndReviewHelpers() {
        val claude = sessionRecord()
        assertEquals(null, rewindUnavailableReason(claude, "123e4567-e89b-12d3-a456-426614174000"))
        assertEquals("Codex 会话不支持还原文件改动。", rewindUnavailableReason(
            AgentSessionRecord(info = AgentSessionInfo(id = "c", taskId = "t", agent = "codex"), status = "idle"),
            "u1",
        ))
        assertEquals("当前会话不是实时会话，无法还原文件改动。", rewindUnavailableReason(claude.copy(readOnly = true), "u1"))
        assertEquals("当前会话不是实时会话，无法还原文件改动。", rewindUnavailableReason(claude.copy(info = claude.info.copy(state = "exited")), "u1"))
        assertEquals("这条消息没有可用的检查点标识。", rewindUnavailableReason(claude, " "))

        val fields = listOf(
            AgentElicitationField(name = "name", title = "名称", type = "string", required = true),
            AgentElicitationField(name = "age", title = "年龄", type = "integer"),
            AgentElicitationField(name = "env", type = "enum", required = true, options = listOf(AgentElicitationOption("dev", "开发"), AgentElicitationOption("prod", "生产"))),
            AgentElicitationField(name = "tags", type = "multiSelect", options = listOf(AgentElicitationOption("a", "A"))),
            AgentElicitationField(name = "agree", type = "boolean"),
        )
        assertEquals("请填写名称", buildElicitationContent(fields, emptyMap()).second)
        assertEquals("年龄必须是整数", buildElicitationContent(fields, mapOf("name" to "demo", "age" to "1.5")).second)
        assertEquals("请选择env", buildElicitationContent(fields, mapOf("name" to "demo", "env" to "")).second)
        val (content, error) = buildElicitationContent(
            fields,
            mapOf("name" to "demo", "age" to "3", "env" to "prod", "tags" to listOf("a"), "agree" to true),
        )
        assertEquals(null, error)
        assertEquals("demo", content?.get("name"))
        assertEquals(3L, content?.get("age"))
        assertEquals("prod", content?.get("env"))
        assertEquals(listOf("a"), content?.get("tags"))
        assertEquals(true, content?.get("agree"))

        assertEquals(Pair(AgentReviewTarget(type = "uncommittedChanges"), null), buildReviewTarget("uncommittedChanges", null, null, null))
        assertEquals("请填写基准分支", buildReviewTarget("baseBranch", " ", null, null).second)
        assertEquals(AgentReviewTarget(type = "baseBranch", branch = "main"), buildReviewTarget("baseBranch", " main ", null, null).first)
        assertEquals("请填写提交 SHA", buildReviewTarget("commit", null, "", null).second)
        assertEquals(AgentReviewTarget(type = "commit", sha = "abc123"), buildReviewTarget("commit", null, "abc123", null).first)
        assertEquals("请填写自定义审查说明", buildReviewTarget("custom", null, null, " ").second)
        assertEquals(AgentReviewTarget(type = "custom", instructions = "检查错误处理"), buildReviewTarget("custom", null, null, " 检查错误处理 ").first)
        assertEquals("不支持的审查目标", buildReviewTarget("unknown", null, null, null).second)

        assertEquals("已连接", mcpStatusLabel("connected"))
        assertEquals("连接失败", mcpStatusLabel("failed"))
        assertEquals("进行中", goalStatusLabel("active"))
        assertEquals("已完成", goalStatusLabel("complete"))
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
