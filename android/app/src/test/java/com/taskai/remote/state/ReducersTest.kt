package com.taskai.remote.state

import com.taskai.remote.model.AgentApproval
import com.taskai.remote.model.AgentCapabilityFlags
import com.taskai.remote.model.AgentCatalog
import com.taskai.remote.model.AgentCommand
import com.taskai.remote.model.AgentCommandsUpdatedData
import com.taskai.remote.model.AgentDescriptor
import com.taskai.remote.model.AgentDetailPage
import com.taskai.remote.model.AgentElicitationData
import com.taskai.remote.model.AgentElicitationField
import com.taskai.remote.model.AgentElicitationOption
import com.taskai.remote.model.AgentElicitationSchema
import com.taskai.remote.model.AgentEvent
import com.taskai.remote.model.AgentFileChange
import com.taskai.remote.model.AgentFileChangesSummary
import com.taskai.remote.model.AgentGoal
import com.taskai.remote.model.AgentGoalEventData
import com.taskai.remote.model.AgentMCPData
import com.taskai.remote.model.AgentMCPServer
import com.taskai.remote.model.AgentNoticeData
import com.taskai.remote.model.AgentPermissionModeOption
import com.taskai.remote.model.AgentQuestion
import com.taskai.remote.model.AgentRequestErrorData
import com.taskai.remote.model.AgentReviewTarget
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentSessionReadyData
import com.taskai.remote.model.AgentSessionStateData
import com.taskai.remote.model.AgentStepListPage
import com.taskai.remote.model.AgentStepsSummary
import com.taskai.remote.model.AgentTaskData
import com.taskai.remote.model.AgentTaskEntry
import com.taskai.remote.model.AgentTimelineDetailEventData
import com.taskai.remote.model.AgentTimelineEntriesEventData
import com.taskai.remote.model.AgentTimelineEntry
import com.taskai.remote.model.AgentTimelineEntryEventData
import com.taskai.remote.model.AgentTimelineFileChangesEventData
import com.taskai.remote.model.AgentTimelineMessageEventData
import com.taskai.remote.model.AgentTimelinePage
import com.taskai.remote.model.AgentTimelineStep
import com.taskai.remote.model.AgentTimelineStepDetail
import com.taskai.remote.model.AgentTimelineSummaryEventData
import com.taskai.remote.model.AgentTimelineTurn
import com.taskai.remote.model.AgentTimelineTurnEventData
import com.taskai.remote.model.AgentToolEventData
import com.taskai.remote.model.AgentUsageResetData
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.RealtimeStatusEvent
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.TerminalEvent
import com.taskai.remote.model.agentAppCommands
import com.taskai.remote.model.agentApprovalActions
import com.taskai.remote.model.agentApprovalDetails
import com.taskai.remote.model.agentColorToken
import com.taskai.remote.model.agentDecisionLabel
import com.taskai.remote.model.agentDescriptor
import com.taskai.remote.model.agentDisplayName
import com.taskai.remote.model.agentHandlesAppCommand
import com.taskai.remote.model.agentKindForCommand
import com.taskai.remote.model.agentLimitKindLabel
import com.taskai.remote.model.agentPermissionModeLabel
import com.taskai.remote.model.agentPermissionModeOptions
import com.taskai.remote.model.agentSupports
import com.taskai.remote.model.buildElicitationContent
import com.taskai.remote.model.buildReviewTarget
import com.taskai.remote.model.formatApprovalCommandActions
import com.taskai.remote.model.goalStatusLabel
import com.taskai.remote.model.isDetectedAgentMenuItemId
import com.taskai.remote.model.mcpStatusLabel
import com.taskai.remote.model.normalizeAgentPermissionMode
import com.taskai.remote.model.setAgentCatalogCache
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class ReducersTest {
    private val claudeDescriptor = AgentDescriptor(
        id = "claude",
        displayName = "Claude",
        color = "cobalt",
        commandNames = listOf("claude"),
        autoMenuId = "auto.agent.claude",
        permissionModes = listOf(
            AgentPermissionModeOption("bypass", "跳过权限", "不询问，直接使用完整权限", true),
            AgentPermissionModeOption("approval", "需要审批", "执行敏感操作前逐项确认"),
            AgentPermissionModeOption("acceptEdits", "自动接受编辑", "自动允许文件修改，命令仍需审批"),
            AgentPermissionModeOption("plan", "仅规划", "只分析和制定计划，不修改文件"),
            AgentPermissionModeOption("dontAsk", "不询问直接拒绝", "需要审批的操作直接拒绝"),
            AgentPermissionModeOption("auto", "自动审查", "由分类器审查后自动执行"),
        ),
        capabilities = AgentCapabilityFlags(
            rewindFiles = true, fork = true, compact = true, sideQuestion = true, mcp = true,
            messageEdit = true, messageDelete = true, backgroundTaskStop = true,
            clearInPlace = true, compactInstruction = true,
        ),
        appCommands = listOf(AgentCommand(name = "resume", description = "恢复历史会话")),
        handledCommands = listOf("resume", "clear", "fork", "btw", "compact", "context"),
        limitKindLabels = mapOf("claude" to "Claude 用量"),
    )

    private val codexDescriptor = AgentDescriptor(
        id = "codex",
        displayName = "Codex",
        color = "violet",
        commandNames = listOf("codex"),
        autoMenuId = "auto.agent.codex",
        permissionModes = listOf(
            AgentPermissionModeOption("bypass", "跳过权限", "不询问，直接使用完整权限", true),
            AgentPermissionModeOption("approval", "需要审批", "执行敏感操作前逐项确认"),
            AgentPermissionModeOption("readOnly", "只读分析", "只读沙箱，修改文件需审批"),
        ),
        capabilities = AgentCapabilityFlags(
            fork = true, compact = true, sideQuestion = true, goal = true, review = true,
            mcp = true, skills = true, messageEdit = true, messageDelete = true,
            sessionManage = true, modeNextTurn = true,
        ),
        appCommands = listOf(
            AgentCommand(name = "review", description = "选择目标并启动代码审查"),
            AgentCommand(name = "goal", description = "设置、查看或清除会话目标"),
        ),
        handledCommands = listOf("resume", "clear", "fork", "btw", "compact", "review", "goal", "new", "stop"),
        limitKindLabels = mapOf("codex" to "Codex 限额"),
    )

    private val demoDescriptor = AgentDescriptor(
        id = "demo",
        displayName = "演示代理",
        color = "amber",
        commandNames = listOf("demo-agent"),
        autoMenuId = "auto.agent.demo",
        permissionModes = listOf(
            AgentPermissionModeOption("fast", "快速", "直接执行", true),
            AgentPermissionModeOption("safe", "安全", "逐项确认"),
        ),
        capabilities = AgentCapabilityFlags(fork = true, compact = true, review = true, messageEdit = true),
        appCommands = listOf(AgentCommand(name = "fork", description = "复制会话")),
        handledCommands = listOf("resume", "clear", "fork"),
        limitKindLabels = mapOf("demo" to "演示限额"),
    )

    @Before
    fun setUp() {
        setAgentCatalogCache(AgentCatalog(listOf(claudeDescriptor, codexDescriptor, demoDescriptor)))
    }

    @After
    fun tearDown() {
        setAgentCatalogCache(null)
    }

    private inline fun <reified T> agentEvent(
        type: String,
        payload: T,
        seq: Long = 0,
        sessionId: String = "s1",
        agent: String = "claude",
    ): AgentEvent = AgentEvent(
        taskId = "t1",
        sessionId = sessionId,
        agent = agent,
        type = type,
        data = AppJson.encodeToJsonElement(payload),
        seq = seq,
    )

    private fun rawAgentEvent(
        type: String,
        data: JsonElement? = null,
        seq: Long = 0,
        sessionId: String = "s1",
        agent: String = "claude",
    ): AgentEvent = AgentEvent(taskId = "t1", sessionId = sessionId, agent = agent, type = type, data = data, seq = seq)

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
    fun timelineMessageStreamClearsRequestErrorAndDeduplicatesBySeq() {
        var state = createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT).copy(seq = 10)
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.turn",
                AgentTimelineTurnEventData(
                    turnId = "user-1",
                    status = "running",
                    startedAt = 1000,
                    entry = AgentTimelineEntry(id = "user-1", kind = "user", text = "你好"),
                ),
                seq = 11,
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals(11L, state.seq)
        assertEquals(1, state.turns.size)
        assertEquals("user-1", state.turns.single().entries.single().id)

        val ignored = applyTimelineEvent(
            state,
            agentEvent("timeline.message.delta", AgentTimelineMessageEventData(turnId = "user-1", messageId = "m1", text = "旧"), seq = 11),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals(state, ignored)

        state = applyTimelineEvent(
            state,
            agentEvent("request.error", AgentRequestErrorData(message = "网络错误", attempt = 2, maxRetries = 3, retrying = true), seq = 12),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals("网络错误", state.requestError?.message)
        assertEquals(2, state.requestError?.attempt)

        state = applyTimelineEvent(
            state,
            agentEvent("timeline.message.delta", AgentTimelineMessageEventData(turnId = "user-1", messageId = "m1", text = "你", streaming = true), seq = 13),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals(null, state.requestError)
        state = applyTimelineEvent(
            state,
            agentEvent("timeline.message.delta", AgentTimelineMessageEventData(turnId = "user-1", messageId = "m1", text = "好", streaming = true), seq = 14),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        state = applyTimelineEvent(
            state,
            agentEvent("timeline.message.completed", AgentTimelineMessageEventData(turnId = "user-1", messageId = "m1", text = "你好！", final = true), seq = 15),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        val assistant = state.turns.single().entries.single { it.kind == "assistant" }
        assertEquals("你好！", assistant.text)
        assertFalse(assistant.streaming)
        assertTrue(assistant.final)
    }

    @Test
    fun timelineSummaryAndFileChangesUpdate() {
        var state = createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT)
        state = applyTimelineEvent(
            state,
            agentEvent("timeline.turn", AgentTimelineTurnEventData(turnId = "t1", status = "running", startedAt = 1000), seq = 1),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.summary",
                AgentTimelineSummaryEventData(
                    turnId = "t1",
                    stepsSummary = AgentStepsSummary(
                        stepCount = 3,
                        durationMs = 1200,
                        status = "completed",
                        latestStep = com.taskai.remote.model.AgentLatestStep("s3", "tool", "bash", "success"),
                        failedCount = 1,
                    ),
                    fileChanges = AgentFileChangesSummary(fileCount = 2, additions = 10, deletions = 3),
                    status = "completed",
                ),
                seq = 2,
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        val turn = state.turns.single()
        assertEquals(3, turn.stepsSummary?.stepCount)
        assertEquals("bash", turn.stepsSummary?.latestStep?.title)
        assertEquals(1, turn.stepsSummary?.failedCount)
        assertEquals("completed", turn.status)
        assertEquals(2, turn.fileChanges?.fileCount)

        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.fileChanges",
                AgentTimelineFileChangesEventData(
                    turnId = "t1",
                    files = listOf(AgentFileChange("/a.txt", 7, 1), AgentFileChange("/b.txt", 3, 2)),
                    summary = AgentFileChangesSummary(2, 10, 3),
                ),
                seq = 3,
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals(listOf("/a.txt", "/b.txt"), state.fileChanges["t1"]?.files?.map { it.path })
        assertEquals(2, state.fileChanges["t1"]?.files?.size)
    }

    @Test
    fun detailedEntriesReplaceOnlyInDetailedView() {
        val entry = AgentTimelineEntry(id = "g1", kind = "thinking-tools", preview = "思考")
        val event = agentEvent(
            "timeline.entries",
            AgentTimelineEntriesEventData(turnId = "t1", entries = listOf(entry)),
            seq = 5,
        )
        val compact = applyTimelineEvent(
            createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT).copy(turns = listOf(AgentTimelineTurn(id = "t1", entries = listOf(AgentTimelineEntry(id = "old"))))),
            event,
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals("old", compact.turns.single().entries.single().id)
        assertEquals(5L, compact.seq)

        val detailed = applyTimelineEvent(
            createEmptyTimelineState(AGENT_TIMELINE_VIEW_DETAILED).copy(turns = listOf(AgentTimelineTurn(id = "t1", entries = listOf(AgentTimelineEntry(id = "old"))))),
            event,
            AGENT_TIMELINE_VIEW_DETAILED,
        )
        assertEquals("g1", detailed.turns.single().entries.single().id)
        assertEquals("thinking-tools", detailed.turns.single().entries.single().kind)
    }

    @Test
    fun timelineDetailStreamsReasoningAndToolIncrements() {
        var state = createEmptyTimelineState(AGENT_TIMELINE_VIEW_DETAILED)
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.detail",
                AgentTimelineDetailEventData(turnId = "t1", stepId = "r1", kind = "reasoning", textDelta = "思考"),
                seq = 1,
            ),
            AGENT_TIMELINE_VIEW_DETAILED,
        )
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.detail",
                AgentTimelineDetailEventData(turnId = "t1", stepId = "r1", kind = "reasoning", done = true),
                seq = 2,
            ),
            AGENT_TIMELINE_VIEW_DETAILED,
        )
        assertEquals("思考", state.stepDetails["r1"]?.detail?.text)
        assertEquals("success", state.stepDetails["r1"]?.detail?.status)

        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.detail",
                AgentTimelineDetailEventData(
                    turnId = "t1", stepId = "tool1", kind = "tool",
                    tool = AgentToolEventData(itemId = "tool1", name = "bash", outputDelta = "第一行\n"),
                ),
                seq = 3,
            ),
            AGENT_TIMELINE_VIEW_DETAILED,
        )
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.detail",
                AgentTimelineDetailEventData(
                    turnId = "t1", stepId = "tool1", kind = "tool",
                    tool = AgentToolEventData(itemId = "tool1", outputDelta = "第二行"),
                ),
                seq = 4,
            ),
            AGENT_TIMELINE_VIEW_DETAILED,
        )
        assertEquals("第一行\n第二行", state.stepDetails["tool1"]?.detail?.output)
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.detail",
                AgentTimelineDetailEventData(
                    turnId = "t1", stepId = "tool1", kind = "tool", done = true,
                    tool = AgentToolEventData(itemId = "tool1", status = "completed", output = "最终输出", exitCode = 0),
                ),
                seq = 5,
            ),
            AGENT_TIMELINE_VIEW_DETAILED,
        )
        assertEquals("最终输出", state.stepDetails["tool1"]?.detail?.output)
        assertEquals(0, state.stepDetails["tool1"]?.detail?.exitCode)
        assertEquals("completed", state.stepDetails["tool1"]?.detail?.status)
    }

    @Test
    fun timelineSnapshotReplacesTurnsAndPreservesExpansion() {
        val existing = createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT).copy(
            turns = listOf(AgentTimelineTurn(id = "t1", entries = listOf(AgentTimelineEntry(id = "u1", kind = "user", text = "旧")))),
            expandedTurnSteps = linkedSetOf("t1", "gone"),
            expandedFileTurns = linkedSetOf("t1", "gone"),
            expandedSteps = linkedSetOf("s1"),
            expandedGroups = linkedSetOf("g1"),
            stepDetails = mapOf("s1" to AgentStepDetailState(detail = AgentTimelineStepDetail(stepId = "s1", text = "缓存"))),
            seq = 5,
        )
        val page = AgentTimelinePage(
            view = "compact",
            turns = listOf(
                AgentTimelineTurn(id = "t1", status = "completed", entries = listOf(AgentTimelineEntry(id = "u1", kind = "user", text = "新"))),
                AgentTimelineTurn(id = "t2", status = "completed"),
            ),
            nextCursor = "cursor-2",
            hasMore = true,
            seq = 9,
        )
        val replaced = applyTimelinePage(existing, page, "compact")
        assertEquals(listOf("t1", "t2"), replaced.turns.map { it.id })
        assertEquals("新", replaced.turns.first().entries.single().text)
        assertEquals(9L, replaced.seq)
        assertEquals("cursor-2", replaced.nextCursor)
        assertTrue(replaced.hasMore)
        assertEquals(setOf("t1"), replaced.expandedTurnSteps)
        assertEquals(setOf("t1"), replaced.expandedFileTurns)
        assertEquals(setOf("s1"), replaced.expandedSteps)
        assertEquals(setOf("g1"), replaced.expandedGroups)
        assertEquals("缓存", replaced.stepDetails["s1"]?.detail?.text)

        val olderPage = AgentTimelinePage(
            view = "compact",
            turns = listOf(AgentTimelineTurn(id = "t0"), AgentTimelineTurn(id = "t1")),
            nextCursor = "cursor-0",
            hasMore = false,
            seq = 9,
        )
        val prepended = applyTimelinePage(replaced, olderPage, "compact", prepend = true)
        assertEquals(listOf("t0", "t1", "t2"), prepended.turns.map { it.id })
        assertEquals("cursor-0", prepended.nextCursor)
        assertFalse(prepended.hasMore)
    }

    @Test
    fun timelineWatchIncludesExpandedTurnsGroupsStepsAndFileChanges() {
        val state = createEmptyTimelineState(AGENT_TIMELINE_VIEW_DETAILED).copy(
            turns = listOf(
                AgentTimelineTurn(
                    id = "turn-1",
                    entries = listOf(
                        AgentTimelineEntry(
                            id = "thinking-1",
                            kind = "thinking-tools",
                            stepIds = listOf("r1"),
                            children = listOf(AgentTimelineEntry(id = "tool-1", kind = "tool")),
                        ),
                    ),
                ),
            ),
            expandedTurnSteps = setOf("turn-1"),
            expandedSteps = setOf("s1"),
            expandedGroups = setOf("thinking-1"),
            expandedFileTurns = setOf("turn-1"),
        )
        val watch = collectTimelineWatch(state)
        assertEquals(listOf("turn-1"), watch.turnIds)
        assertEquals(listOf("turn-1"), watch.fileChangeTurnIds)
        assertTrue(watch.stepIds.containsAll(listOf("s1", "r1", "tool-1")))

        val collapsed = state.copy(
            expandedTurnSteps = emptySet(),
            expandedSteps = emptySet(),
            expandedGroups = emptySet(),
            expandedFileTurns = emptySet(),
        )
        val emptyWatch = collectTimelineWatch(collapsed)
        assertTrue(emptyWatch.turnIds.isEmpty())
        assertTrue(emptyWatch.stepIds.isEmpty())
        assertTrue(emptyWatch.fileChangeTurnIds.isEmpty())
    }

    @Test
    fun stepListAndDetailPaginationMergeByCursor() {
        val first = applyStepListPage(
            AgentTurnStepsState(steps = listOf(AgentTimelineStep(id = "stale", kind = "reasoning"))),
            AgentStepListPage(turnId = "t1", steps = listOf(AgentTimelineStep(id = "s1", kind = "reasoning")), nextCursor = "100", hasMore = true),
            "",
        )
        assertEquals(listOf("s1"), first.steps.map { it.id })
        assertTrue(first.hasMore)
        val second = applyStepListPage(
            first,
            AgentStepListPage(turnId = "t1", steps = listOf(AgentTimelineStep(id = "s2", kind = "tool")), nextCursor = "", hasMore = false),
            "100",
        )
        assertEquals(listOf("s2", "s1"), second.steps.map { it.id })
        assertFalse(second.hasMore)

        val previous = AgentTimelineStepDetail(stepId = "s1", kind = "tool", text = "说明", output = "第一段", diff = "旧 diff")
        val continued = appendStepDetailPage(
            previous,
            AgentDetailPage(
                detail = AgentTimelineStepDetail(stepId = "s1", kind = "tool", output = "第二段"),
                nextCursor = "",
                hasMore = false,
                truncated = false,
            ),
            "output:5",
        )
        assertEquals("说明", continued.text)
        assertEquals("第一段第二段", continued.output)
        assertEquals("旧 diff", continued.diff)
    }

    @Test
    fun optimisticUserMessageAndTimelineResolutions() {
        var state = appendOptimisticUserMessage(createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT), "user-1", "旧文本")
        assertEquals("user-1", state.turns.single().id)
        assertEquals("running", state.turns.single().status)
        assertEquals("旧文本", lastUserEntry(state)?.text)

        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.turn",
                AgentTimelineTurnEventData(
                    turnId = "user-1",
                    status = "running",
                    startedAt = 1000,
                    entry = AgentTimelineEntry(id = "user-1", kind = "user", text = "新文本", nativeRef = "ref-1"),
                ),
                seq = 1,
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals(1, state.turns.size)
        assertEquals(1, state.turns.single().entries.size)
        assertEquals("新文本", state.turns.single().entries.single().text)
        assertEquals("ref-1", state.turns.single().entries.single().nativeRef)

        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.entry",
                AgentTimelineEntryEventData(
                    turnId = "user-1",
                    entry = AgentTimelineEntry(
                        id = "req-1", kind = "approval", title = "审批",
                        approval = AgentApproval(requestId = "req-1", kind = "command", title = "审批", options = listOf("allow-once", "deny")),
                    ),
                ),
                seq = 2,
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        state = resolveTimelineApproval(state, "req-1", "allow-once")
        val approvalEntry = state.turns.single().entries.single { it.id == "req-1" }
        assertTrue(approvalEntry.resolved)
        assertEquals("allow-once", approvalEntry.decision)

        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.entry",
                AgentTimelineEntryEventData(
                    turnId = "user-1",
                    entry = AgentTimelineEntry(id = "q-1", kind = "question", questions = listOf(AgentQuestion(id = "q1", question = "继续吗？"))),
                ),
                seq = 3,
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        state = resolveTimelineQuestion(state, "q-1")
        assertTrue(state.turns.single().entries.single { it.id == "q-1" }.submitted)

        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.entry",
                AgentTimelineEntryEventData(
                    turnId = "user-1",
                    entry = AgentTimelineEntry(
                        id = "el-1", kind = "elicitation",
                        elicitation = AgentElicitationData(requestId = "el-1", mode = "form"),
                    ),
                ),
                seq = 4,
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        state = resolveTimelineElicitation(state, "el-1", "accept")
        val elicitationEntry = state.turns.single().entries.single { it.id == "el-1" }
        assertTrue(elicitationEntry.resolved)
        assertEquals("accept", elicitationEntry.elicitationAction)
    }

    @Test
    fun privilegeEntriesAreLocalAndRemovedWhenResolved() {
        val state = appendPrivilegeEntry(
            createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT),
            com.taskai.remote.model.PrivilegeRequestData(requestId = "priv-1", command = "rm -rf /tmp/x", sessionId = "s1"),
        )
        assertEquals("privilege", state.turns.single().entries.single().kind)
        assertEquals("priv-1", state.turns.single().entries.single().privilege?.requestId)
        val resolved = resolvePrivilegeEntry(state, "priv-1")
        assertTrue(resolved.turns.isEmpty())
    }

    @Test
    fun timelineSessionEventsUpdateListState() {
        var session = sessionRecord()
        session = applyAgentSessionEvent(
            session,
            agentEvent("session.ready", AgentSessionReadyData(model = "claude-sonnet", effort = "high", mode = "acceptEdits")),
        )
        assertEquals("idle", session.state)
        assertEquals("claude-sonnet", session.info.model)
        assertEquals("high", session.info.effort)
        assertEquals("acceptEdits", session.info.mode)

        session = applyAgentSessionEvent(
            session,
            agentEvent("session.state", AgentSessionStateData(state = "working", mode = "plan")),
        )
        assertEquals("working", session.state)
        assertEquals("working", session.status)
        assertEquals("plan", session.info.mode)

        session = applyAgentSessionEvent(
            session,
            agentEvent(
                "timeline.entry",
                AgentTimelineEntryEventData(
                    turnId = "t1",
                    entry = AgentTimelineEntry(id = "q1", kind = "question", questions = listOf(AgentQuestion(id = "q", question = "继续吗？"))),
                ),
            ),
        )
        assertEquals("question", session.status)
        session = applyAgentSessionEvent(
            session,
            agentEvent(
                "timeline.entry",
                AgentTimelineEntryEventData(
                    turnId = "t1",
                    entry = AgentTimelineEntry(id = "q1", kind = "question", submitted = true, resolved = true),
                ),
            ),
        )
        assertEquals("working", session.status)

        session = applyAgentSessionEvent(
            session,
            agentEvent("timeline.turn", AgentTimelineTurnEventData(turnId = "t1", status = "completed")),
            selectedSessionId = "s1",
        )
        assertEquals("idle", session.state)
        assertEquals("idle", session.status)

        val workingSession = session.copy(status = "working", info = session.info.copy(state = "working"))
        val unselected = applyAgentSessionEventToSessions(
            listOf(workingSession),
            agentEvent("timeline.turn", AgentTimelineTurnEventData(turnId = "t1", status = "completed")),
            selectedSessionId = null,
        )
        assertEquals("unread", unselected.single().status)
        val selected = applyAgentSessionEventToSessions(
            listOf(workingSession),
            agentEvent("timeline.turn", AgentTimelineTurnEventData(turnId = "t1", status = "completed")),
            selectedSessionId = "s1",
        )
        assertEquals("idle", selected.single().status)
    }

    @Test
    fun sessionMetadataEventsUpdateRecord() {
        var session = sessionRecord()
        session = applyAgentSessionEvent(
            session,
            agentEvent(
                "commands.updated",
                AgentCommandsUpdatedData(
                    models = listOf(com.taskai.remote.model.AgentModel(value = "m2", displayName = "模型 2", supportsEffort = true)),
                    model = "m2",
                    effort = "low",
                ),
            ),
        )
        assertEquals("m2", session.info.model)
        assertEquals("low", session.info.effort)
        assertEquals(1, session.info.models?.size)

        session = applyAgentSessionEvent(
            session,
            agentEvent(
                "task.updated",
                AgentTaskData(tasks = listOf(
                    AgentTaskEntry(id = "t1", description = "构建", status = "running", stoppable = true),
                    AgentTaskEntry(id = "t2", description = "已完成", status = "completed"),
                    AgentTaskEntry(id = "t3", description = "已停止", status = "stopped"),
                )),
            ),
        )
        assertEquals(3, session.tasks.size)
        session = applyAgentSessionEvent(session, agentEvent("usage.updated", AgentUsageResetData(reset = true)))
        assertEquals(listOf("t1"), session.tasks.map { it.id })

        session = applyAgentSessionEvent(
            session,
            agentEvent("mcp.updated", AgentMCPData(servers = listOf(AgentMCPServer(name = "fs", status = "connected", toolCount = 2)))),
        )
        assertEquals("fs", session.mcpServers.single().name)
        assertEquals(2, session.mcpServers.single().toolCount)

        session = applyAgentSessionEvent(
            session,
            agentEvent("goal.updated", AgentGoalEventData(goal = AgentGoal(objective = "完成重构", status = "active", tokenBudget = 5000))),
        )
        assertEquals("完成重构", session.goal?.objective)
        session = applyAgentSessionEvent(session, agentEvent("goal.updated", AgentGoalEventData(goal = null)))
        assertEquals(null, session.goal)

        session = applyAgentSessionEvent(session, rawAgentEvent("exited"))
        assertEquals("exited", session.state)
        assertEquals("error", session.status)
    }

    @Test
    fun sessionStateExitedMarksError() {
        val session = applyAgentSessionEvent(
            sessionRecord(),
            agentEvent("session.state", AgentSessionStateData(state = "exited")),
        )
        assertEquals("exited", session.state)
        assertEquals("error", session.status)
    }

    @Test
    fun permissionModesFollowCapabilityCatalog() {
        assertEquals(
            listOf("bypass", "approval", "acceptEdits", "plan", "dontAsk", "auto"),
            agentPermissionModeOptions("claude").map { it.value },
        )
        assertEquals(listOf("bypass", "approval", "readOnly"), agentPermissionModeOptions("codex").map { it.value })
        assertEquals(listOf("fast", "safe"), agentPermissionModeOptions("demo").map { it.value })
        assertTrue(agentPermissionModeOptions("unknown").isEmpty())
        assertEquals("自动接受编辑", agentPermissionModeLabel("claude", "acceptEdits"))
        assertEquals("只读分析", agentPermissionModeLabel("codex", "readOnly"))
        assertEquals("bypass", normalizeAgentPermissionMode("claude", "readOnly"))
        assertEquals("bypass", normalizeAgentPermissionMode("codex", "acceptEdits"))
        assertEquals("acceptEdits", normalizeAgentPermissionMode("claude", "acceptEdits"))
        assertEquals("fast", normalizeAgentPermissionMode("demo", "unknown"))

        var session = sessionRecord()
        session = applyAgentSessionEvent(session, agentEvent("session.ready", AgentSessionReadyData(mode = "acceptEdits")))
        assertEquals("acceptEdits", session.info.mode)
        session = applyAgentSessionEvent(session, agentEvent("session.state", AgentSessionStateData(state = "idle", mode = "plan")))
        assertEquals("plan", session.info.mode)
        session = applyAgentSessionEvent(session, agentEvent("session.state", AgentSessionStateData(state = "idle", mode = "invalid")))
        assertEquals("bypass", session.info.mode)
    }

    @Test
    fun capabilitiesRenderNewAgentWithoutClientBranches() {
        val descriptor = agentDescriptor("demo")!!
        assertEquals("演示代理", descriptor.displayName)
        assertEquals("演示代理", agentDisplayName("demo"))
        assertEquals("amber", agentColorToken("demo"))
        assertTrue(agentSupports("demo") { it.fork })
        assertFalse(agentSupports("demo") { it.rewindFiles })
        assertFalse(agentSupports("unknown") { it.fork })
        assertEquals("unknown", agentDisplayName("unknown"))
        assertEquals("演示代理", AgentSessionRecord(AgentSessionInfo(id = "s2", taskId = "t1", agent = "demo"), status = "idle").displayName())
        assertEquals(listOf("fork"), agentAppCommands("demo").map { it.name })
        assertTrue(agentHandlesAppCommand("demo", "fork"))
        assertFalse(agentHandlesAppCommand("unknown", "fork"))
        assertEquals("演示限额", agentLimitKindLabel("demo", "demo"))
        assertEquals("demo", agentKindForCommand("/usr/local/bin/demo-agent.exe"))
        assertEquals("claude", agentKindForCommand("claude"))
        assertTrue(isDetectedAgentMenuItemId("auto.agent.demo"))
        assertFalse(isDetectedAgentMenuItemId("auto.agent.unknown"))

        val demoSession = AgentSessionRecord(
            info = AgentSessionInfo(id = "s2", taskId = "t1", agent = "demo", state = "idle"),
            status = "idle",
        )
        assertEquals("演示代理 会话不支持还原文件改动。", rewindUnavailableReason(demoSession, "u1"))
        val unknownSession = demoSession.copy(info = demoSession.info.copy(agent = "unknown"))
        assertEquals("unknown 会话不支持还原文件改动。", rewindUnavailableReason(unknownSession, "u1"))
        assertEquals(null, rewindUnavailableReason(sessionRecord(), "u1"))
        assertEquals("Codex 会话不支持还原文件改动。", rewindUnavailableReason(
            AgentSessionRecord(info = AgentSessionInfo(id = "c", taskId = "t", agent = "codex"), status = "idle"),
            "u1",
        ))
    }

    @Test
    fun rewindsAndHelpersStillFollowBehavior() {
        val claude = sessionRecord()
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
    fun approvalActionsAndDetailsStayNormalized() {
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
        assertEquals(4, agentApprovalActions(AgentApproval(kind = "tool", title = "旧审批")).size)

        val extendedApproval = AgentApproval(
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
        val actionLabels = agentApprovalActions(extendedApproval).associate { it.value to it.label }
        assertEquals("以后允许同类命令", actionLabels["allow-execpolicy"])
        assertEquals("允许该主机", actionLabels["allow-network"])
        val extendedDetails = agentApprovalDetails(extendedApproval).toMap()
        assertEquals("/work", extendedDetails["工作目录"])
        assertEquals("curl · curl https://example.com · /work", extendedDetails["命令动作"])
        assertEquals("curl · curl https://example.com · /work", formatApprovalCommandActions(extendedApproval.commandActions))
        assertEquals("批准并逐项审批", agentDecisionLabel("plan-approve-manual"))
        assertEquals("允许该主机", agentDecisionLabel("allow-network"))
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

    @Test
    fun timelineTurnMergesOptimisticMessageWithDifferentServerTurnId() {
        var state = createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT)
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.entry",
                AgentTimelineEntryEventData(
                    turnId = "turn-123",
                    entry = AgentTimelineEntry(id = "notice-1", kind = "notice", notice = AgentNoticeData(kind = "config-warning", text = "配置警告")),
                ),
                seq = 1,
                agent = "codex",
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        state = appendOptimisticUserMessage(state, "client-1", "你好")
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.turn",
                AgentTimelineTurnEventData(
                    turnId = "client-1",
                    status = "running",
                    startedAt = 1000,
                    entry = AgentTimelineEntry(id = "client-1", kind = "user", text = "你好"),
                ),
                seq = 2,
                agent = "codex",
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals(1, state.turns.size)
        assertEquals("client-1", state.turns.single().id)
        assertEquals(1, state.turns.single().entries.count { it.kind == "user" && it.id == "client-1" })
        assertTrue(state.turns.single().entries.any { it.id == "notice-1" })
    }

    @Test
    fun timelineTurnDropsOptimisticTurnWhenServerTurnIdAppearsFirst() {
        var state = createEmptyTimelineState(AGENT_TIMELINE_VIEW_COMPACT)
        state = appendOptimisticUserMessage(state, "client-2", "继续")
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.turn",
                AgentTimelineTurnEventData(turnId = "codex-turn-1", status = "running", startedAt = 1000),
                seq = 1,
                agent = "codex",
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        state = applyTimelineEvent(
            state,
            agentEvent(
                "timeline.turn",
                AgentTimelineTurnEventData(
                    turnId = "codex-turn-1",
                    status = "running",
                    startedAt = 1000,
                    entry = AgentTimelineEntry(id = "client-2", kind = "user", text = "继续"),
                ),
                seq = 2,
                agent = "codex",
            ),
            AGENT_TIMELINE_VIEW_COMPACT,
        )
        assertEquals(1, state.turns.size)
        assertEquals("codex-turn-1", state.turns.single().id)
        assertEquals(1, state.turns.single().entries.count { it.kind == "user" })
    }
}
