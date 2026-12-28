package com.taskai.remote.state

import com.taskai.remote.model.AgentApproval
import com.taskai.remote.model.AgentApprovalData
import com.taskai.remote.model.AgentAttachment
import com.taskai.remote.model.AgentChatItem
import com.taskai.remote.model.AgentChatState
import com.taskai.remote.model.AgentCommandsUpdatedData
import com.taskai.remote.model.AgentErrorData
import com.taskai.remote.model.AgentElicitationData
import com.taskai.remote.model.AgentElicitationResolvedData
import com.taskai.remote.model.AgentEvent
import com.taskai.remote.model.AgentExitedData
import com.taskai.remote.model.AgentGoal
import com.taskai.remote.model.AgentGoalEventData
import com.taskai.remote.model.AgentMCPData
import com.taskai.remote.model.AgentMCPServer
import com.taskai.remote.model.AgentMessageData
import com.taskai.remote.model.AgentNoticeData
import com.taskai.remote.model.AgentQuestion
import com.taskai.remote.model.AgentQuestionData
import com.taskai.remote.model.AgentRequestError
import com.taskai.remote.model.AgentRequestErrorData
import com.taskai.remote.model.AgentResolutionData
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentSessionReadyData
import com.taskai.remote.model.AgentSessionStateData
import com.taskai.remote.model.AgentSessionTitleData
import com.taskai.remote.model.AgentTaskData
import com.taskai.remote.model.AgentTaskEntry
import com.taskai.remote.model.AgentUsageResetData
import com.taskai.remote.model.AgentToolData
import com.taskai.remote.model.AgentTurnData
import com.taskai.remote.model.AgentUserMessageData
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.PrivilegeRequestData
import com.taskai.remote.model.PrivilegeResolvedData
import com.taskai.remote.model.RealtimeStatusEvent
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.TerminalEvent
import com.taskai.remote.model.normalizeAgentPermissionMode
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.decodeFromJsonElement

/** 终端在手机端本地的展示状态。 */
data class TerminalRecord(
    val id: String,
    val taskId: String,
    val state: String = "active",
    val title: String? = null,
    val alias: String? = null,
    val command: String? = null,
    val realtimeStatus: String? = null,
)

/** Agent 会话在手机端本地的展示状态。 */
data class AgentSessionRecord(
    val info: AgentSessionInfo,
    val status: String = "idle",
    val alias: String? = null,
    val readOnly: Boolean = false,
    val error: String? = null,
    val tasks: List<AgentTaskEntry> = emptyList(),
    val mcpServers: List<AgentMCPServer> = emptyList(),
    val goal: AgentGoal? = null,
) {
    val id: String get() = info.id
    val taskId: String get() = info.taskId
    val state: String get() = info.state

    fun displayName(): String {
        val trimmedAlias = alias?.trim().orEmpty()
        if (trimmedAlias.isNotEmpty()) return trimmedAlias
        val title = info.title?.trim().orEmpty()
        if (title.isNotEmpty()) return title
        return if (info.agent == "codex") "Codex" else "Claude"
    }
}

/** 返回消息不能还原文件的原因；null 表示可以还原。 */
fun rewindUnavailableReason(session: AgentSessionRecord, messageId: String): String? {
    if (session.info.agent != "claude") return "Codex 会话不支持还原文件改动。"
    if (session.readOnly || session.state == "exited" || session.state == "starting") return "当前会话不是实时会话，无法还原文件改动。"
    if (messageId.isBlank()) return "这条消息没有可用的检查点标识。"
    return null
}

fun createAgentSessionRecord(info: AgentSessionInfo): AgentSessionRecord {
    val status = when (info.state) {
        "working" -> "working"
        "exited" -> "error"
        else -> "idle"
    }
    return AgentSessionRecord(info = info, status = status)
}

/** 执行中编辑好的待发送消息，仅保存在本端。 */
data class QueuedAgentMessage(
    val id: String,
    val text: String,
    val parts: List<com.taskai.remote.model.AgentInputPart>,
    val attachments: List<AgentAttachment> = emptyList(),
)

fun terminalEventKey(taskId: String, terminalId: String): String = "$taskId\u0000$terminalId"

fun terminalExitRemovesRecord(reason: String?): Boolean =
    reason == "normal" || reason == "closed" || reason == "task-ended" || reason == "application-shutdown"

fun applyTerminalEvent(terminals: List<TerminalRecord>, event: TerminalEvent, title: String? = null): List<TerminalRecord> {
    if (event.type == "exited" && terminalExitRemovesRecord(event.exitReason)) {
        return terminals.filterNot { it.id == event.terminalId && it.taskId == event.taskId }
    }
    return terminals.map { terminal ->
        if (terminal.id != event.terminalId || terminal.taskId != event.taskId) {
            terminal
        } else when (event.type) {
            "output" -> if (title != null) terminal.copy(title = title) else terminal
            "exited" -> terminal.copy(state = "exited", alias = null)
            else -> terminal
        }
    }
}

fun applyRealtimeStatusToTasks(tasks: List<TaskRecord>, event: RealtimeStatusEvent): List<TaskRecord> =
    tasks.map { if (it.id == event.taskId) it.copy(realtimeStatus = event.taskStatus) else it }

fun applyRealtimeStatusToTerminals(terminals: List<TerminalRecord>, event: RealtimeStatusEvent): List<TerminalRecord> {
    val terminalId = event.terminalId ?: return terminals
    if (event.terminalRemoved) {
        return terminals.filterNot { it.taskId == event.taskId && it.id == terminalId }
    }
    val status = event.terminalStatus ?: return terminals
    return terminals.map {
        if (it.taskId == event.taskId && it.id == terminalId) it.copy(realtimeStatus = status) else it
    }
}

/** 简单解析终端 OSC 0/1/2 标题序列，供终端条目显示实时标题。 */
class TerminalTitleParser {
    private val pending = StringBuilder()

    fun feed(data: String): String? {
        if (data.isEmpty()) return null
        pending.append(data)
        if (pending.length > 4096) {
            val keepFrom = pending.length - 1024
            pending.delete(0, keepFrom)
        }
        var lastTitle: String? = null
        val text = pending.toString()
        var searchFrom = 0
        while (true) {
            val start = text.indexOf("\u001b]", searchFrom)
            if (start < 0) break
            val separator = text.indexOf(';', start + 2)
            if (separator < 0 || separator != start + 3) {
                searchFrom = start + 2
                continue
            }
            val code = text.substring(start + 2, separator)
            if (code != "0" && code != "1" && code != "2") {
                searchFrom = separator + 1
                continue
            }
            val bel = text.indexOf('\u0007', separator + 1)
            val st = text.indexOf("\u001b\\", separator + 1)
            val end = when {
                bel >= 0 && st >= 0 -> minOf(bel, st)
                bel >= 0 -> bel
                else -> st
            }
            if (end < 0) break
            val title = text.substring(separator + 1, end)
            if (title.isNotBlank()) lastTitle = title
            searchFrom = if (text.startsWith("\u001b\\", end)) end + 2 else end + 1
        }
        // 保留可能未结束的 OSC 序列尾部，其余丢弃。
        val tailStart = text.lastIndexOf("\u001b]")
        if (tailStart >= 0 && searchFrom <= tailStart) {
            pending.setLength(0)
            pending.append(text.substring(tailStart))
        } else {
            pending.setLength(0)
        }
        return lastTitle
    }
}

/** 清空某个任务的终端解析状态。 */
fun clearTaskTerminalTitleParsers(parsers: MutableMap<String, TerminalTitleParser>, taskId: String) {
    parsers.keys.removeAll { it.startsWith("$taskId\u0000") }
}

// ------------------------- Agent 状态归约 -------------------------

private inline fun <reified T> decodeEventData(data: JsonElement?): T? {
    if (data == null || data is JsonNull) return null
    return try {
        AppJson.decodeFromJsonElement<T>(data)
    } catch (_: Exception) {
        null
    }
}

fun applyAgentSessionEvent(session: AgentSessionRecord, event: AgentEvent): AgentSessionRecord {
    val info = session.info
    return when (event.type) {
        "session.ready" -> {
            val data = decodeEventData<AgentSessionReadyData>(event.data)
            session.copy(
                info = info.copy(
                    state = "idle",
                    mode = normalizeAgentPermissionMode(info.agent, data?.mode ?: info.mode),
                    sessionRef = data?.sessionRef ?: info.sessionRef,
                    model = data?.model ?: info.model,
                    effort = data?.effort ?: info.effort,
                    models = data?.models ?: info.models,
                    commands = data?.commands ?: info.commands,
                    skills = data?.skills ?: info.skills,
                ),
                status = if (session.status == "question" || session.status == "unread") session.status else "idle",
            )
        }
        "session.state" -> {
            val data = decodeEventData<AgentSessionStateData>(event.data)
            val nextState = data?.state ?: info.state
            val nextStatus = when {
                nextState == "exited" -> "error"
                session.status == "question" -> "question"
                nextState == "working" -> "working"
                session.status == "unread" -> "unread"
                else -> "idle"
            }
            session.copy(
                info = info.copy(state = nextState, mode = normalizeAgentPermissionMode(info.agent, data?.mode ?: info.mode)),
                status = nextStatus,
            )
        }
        "commands.updated" -> {
            val data = decodeEventData<AgentCommandsUpdatedData>(event.data)
            session.copy(
                info = info.copy(
                    commands = data?.commands ?: info.commands,
                    skills = data?.skills ?: info.skills,
                    models = data?.models ?: info.models,
                    model = data?.model ?: info.model,
                    effort = data?.effort ?: info.effort,
                ),
            )
        }
        "session.title" -> {
            val title = decodeEventData<AgentSessionTitleData>(event.data)?.title?.trim().orEmpty()
            if (title.isEmpty() || title == info.title) session else session.copy(info = info.copy(title = title))
        }
        "turn.started" -> session.copy(info = info.copy(state = "working"), status = "working")
        "turn.completed" -> {
            val data = decodeEventData<AgentTurnData>(event.data)
            if (data?.queued == true) {
                session.copy(info = info.copy(state = "working"), status = "working")
            } else {
                session.copy(
                    info = info.copy(state = "idle"),
                    status = if (!data?.error.isNullOrEmpty()) "error" else "idle",
                    tasks = session.tasks.filter { it.status == "pending" || it.status == "running" || it.status == "stopping" },
                )
            }
        }
        "approval.requested", "question.requested", "elicitation.requested" -> session.copy(status = "question")
        "approval.resolved", "question.answered", "elicitation.resolved" -> {
            if (session.status != "question") session
            else session.copy(status = if (info.state == "working") "working" else "idle")
        }
        "task.updated" -> {
            val data = decodeEventData<AgentTaskData>(event.data)
            session.copy(tasks = data?.tasks ?: emptyList())
        }
        "mcp.updated" -> {
            val data = decodeEventData<AgentMCPData>(event.data)
            session.copy(mcpServers = data?.servers ?: emptyList())
        }
        "goal.updated" -> {
            val data = decodeEventData<AgentGoalEventData>(event.data)
            session.copy(goal = data?.goal)
        }
        "usage.updated" -> {
            val data = decodeEventData<AgentUsageResetData>(event.data)
            if (data?.reset == true) {
                session.copy(tasks = session.tasks.filter { it.status == "pending" || it.status == "running" || it.status == "stopping" })
            } else {
                session
            }
        }
        "error" -> session.copy(status = "error")
        "exited" -> session.copy(info = info.copy(state = "exited"), status = "error")
        else -> session
    }
}

fun applyAgentSessionEventToSessions(
    sessions: List<AgentSessionRecord>,
    event: AgentEvent,
    selectedSessionId: String?,
): List<AgentSessionRecord> {
    var changed = false
    val next = sessions.map { session ->
        if (session.id != event.sessionId) return@map session
        val updated = applyAgentSessionEvent(session, event)
        if (event.type == "turn.completed") {
            val data = decodeEventData<AgentTurnData>(event.data)
            if (data?.queued != true && selectedSessionId != session.id) {
                changed = true
                return@map updated.copy(status = if (updated.status == "error") "error" else "unread")
            }
        }
        if (updated != session) changed = true
        updated
    }
    return if (changed) next else sessions
}

fun resolveAgentApproval(state: AgentChatState?, requestId: String, decision: String): AgentChatState {
    val current = state ?: AgentChatState()
    return current.copy(
        pendingApprovals = current.pendingApprovals.filterNot { it == requestId },
        items = current.items.map { item ->
            if (item.id == requestId && item.kind == "approval") item.copy(decision = decision, submitted = true) else item
        },
    )
}

fun resolveAgentQuestion(state: AgentChatState?, requestId: String): AgentChatState {
    val current = state ?: AgentChatState()
    return current.copy(
        pendingApprovals = current.pendingApprovals.filterNot { it == requestId },
        items = current.items.map { item ->
            if (item.id == requestId && item.kind == "question") item.copy(submitted = true) else item
        },
    )
}

/** 标记 MCP 授权请求已处理并移除待处理状态。 */
fun resolveAgentElicitation(state: AgentChatState?, requestId: String, action: String): AgentChatState {
    val current = state ?: AgentChatState()
    return current.copy(
        pendingApprovals = current.pendingApprovals.filterNot { it == requestId },
        items = current.items.map { item ->
            if (item.id == requestId && item.kind == "elicitation") item.copy(decision = action, submitted = true) else item
        },
    )
}

fun appendUserMessage(state: AgentChatState, id: String, text: String, attachments: List<AgentAttachment> = emptyList()): AgentChatState =
    state.copy(items = state.items + AgentChatItem(id = id, kind = "user", text = text, attachments = attachments))

fun agentErrorMessage(agent: String, message: String): String {
    if (agent == "codex" && (Regex("Upstream gateway error", RegexOption.IGNORE_CASE).containsMatchIn(message) ||
            Regex("stream disconnected before completion", RegexOption.IGNORE_CASE).containsMatchIn(message))) {
        return "$message\n\n提示：这是 Codex 上游模型网关返回的错误，不是聊天记录加载失败。可以重新发送，或在会话标题栏切换模型后再试。"
    }
    return message
}

fun applyAgentEvent(state: AgentChatState, event: AgentEvent): AgentChatState {
    return when (event.type) {
        "request.error" -> {
            val data = decodeEventData<AgentRequestErrorData>(event.data)
            state.copy(
                requestError = AgentRequestError(
                    message = data?.message?.takeIf { it.isNotEmpty() } ?: "模型请求失败",
                    attempt = data?.attempt,
                    maxRetries = data?.maxRetries,
                    retrying = data?.retrying == true,
                ),
            )
        }
        "message.delta" -> {
            val data = decodeEventData<AgentMessageData>(event.data) ?: return state
            if (!data.parentToolUseId.isNullOrBlank()) return state
            if (data.text.isEmpty()) state else clearRequestError(appendToItem(state, data.itemId, "assistant", data.text, streaming = true))
        }
        "message.completed" -> {
            val data = decodeEventData<AgentMessageData>(event.data) ?: return state
            if (!data.parentToolUseId.isNullOrBlank()) return state
            clearRequestError(completeItem(state, data.itemId, "assistant", data.text))
        }
        "reasoning.delta" -> {
            val data = decodeEventData<AgentMessageData>(event.data) ?: return state
            if (!data.parentToolUseId.isNullOrBlank()) return state
            if (data.text.isEmpty()) state else clearRequestError(appendToItem(state, data.itemId, "reasoning", data.text, streaming = true))
        }
        "reasoning.completed" -> {
            val data = decodeEventData<AgentMessageData>(event.data) ?: return state
            if (!data.parentToolUseId.isNullOrBlank()) return state
            clearRequestError(completeItem(state, data.itemId, "reasoning", data.text))
        }
        "tool.started" -> {
            val data = decodeEventData<AgentToolData>(event.data) ?: return state
            if (!data.parentToolUseId.isNullOrBlank()) return state
            clearRequestError(upsertItem(state, AgentChatItem(
                id = data.itemId,
                kind = "tool",
                name = data.name,
                title = data.title,
                status = data.status ?: "running",
                input = data.input,
                output = "",
                filePath = data.filePath,
                additions = data.additions,
                deletions = data.deletions,
                diff = data.diff,
            )))
        }
        "tool.updated" -> {
            val data = decodeEventData<AgentToolData>(event.data) ?: return state
            if (!data.parentToolUseId.isNullOrBlank()) return state
            clearRequestError(updateTool(state, data))
        }
        "tool.completed" -> {
            val data = decodeEventData<AgentToolData>(event.data) ?: return state
            if (!data.parentToolUseId.isNullOrBlank()) return state
            clearRequestError(completeTool(state, data))
        }
        "turn.started", "turn.completed" -> clearRequestError(state)
        "approval.requested" -> {
            val data = decodeEventData<AgentApprovalData>(event.data) ?: return state
            val approval = AgentApproval(
                requestId = data.requestId,
                kind = data.kind,
                title = data.title,
                description = data.description,
                toolName = data.toolName,
                input = data.input,
                options = data.options,
                allowSession = data.allowSession,
                cwd = data.cwd,
                commandActions = data.commandActions,
                approvalKind = data.approvalKind,
                grantRoot = data.grantRoot,
                permissions = data.permissions,
                blockedPath = data.blockedPath,
                decisionReason = data.decisionReason,
                agentId = data.agentId,
                toolUseId = data.toolUseId,
                execPolicyAmendment = data.execPolicyAmendment,
                networkPolicyAmendments = data.networkPolicyAmendments,
                plan = data.plan,
            )
            val next = upsertItem(state, AgentChatItem(id = data.requestId, kind = "approval", request = approval))
            next.copy(pendingApprovals = (next.pendingApprovals + data.requestId).distinct())
        }
        "question.requested" -> {
            val data = decodeEventData<AgentQuestionData>(event.data) ?: return state
            val next = upsertItem(state, AgentChatItem(id = data.requestId, kind = "question", questions = data.questions))
            next.copy(pendingApprovals = (next.pendingApprovals + data.requestId).distinct())
        }
        "elicitation.requested" -> {
            val data = decodeEventData<AgentElicitationData>(event.data) ?: return state
            if (data.requestId.isBlank()) return state
            val normalized = data.copy(
                mode = if (data.mode == "form" || data.mode == "url") data.mode else "unsupported",
            )
            val next = upsertItem(state, AgentChatItem(id = data.requestId, kind = "elicitation", elicitation = normalized))
            next.copy(pendingApprovals = (next.pendingApprovals + data.requestId).distinct())
        }
        "elicitation.resolved" -> {
            val data = decodeEventData<AgentElicitationResolvedData>(event.data) ?: return state
            if (data.requestId.isBlank()) state else resolveAgentElicitation(state, data.requestId, data.action)
        }
        "notice" -> {
            val data = decodeEventData<AgentNoticeData>(event.data) ?: return state
            if (data.text.isBlank() || data.kind == "task-notification") return state
            appendItem(state, AgentChatItem(id = "notice-${state.items.size}", kind = "notice", notice = data))
        }
        "privilege.requested" -> {
            val data = decodeEventData<PrivilegeRequestData>(event.data) ?: return state
            if (data.requestId.isEmpty()) return state
            upsertItem(state, AgentChatItem(id = "privilege-${data.requestId}", kind = "privilege", privilege = data))
        }
        "privilege.resolved" -> {
            val data = decodeEventData<PrivilegeResolvedData>(event.data) ?: return state
            if (data.requestId.isEmpty()) return state
            state.copy(items = state.items.filterNot { item -> item.kind == "privilege" && item.privilege?.requestId == data.requestId })
        }
        "user.message" -> {
            val data = decodeEventData<AgentUserMessageData>(event.data) ?: return state
            if (parseAgentSystemNotification(data.text) != null) return state
            val messageId = data.messageId.ifBlank { "user-${state.items.size}" }
            val index = state.items.indexOfFirst { it.id == messageId && it.kind == "user" }
            val existing = if (index >= 0) state.items[index] else null
            val attachments = data.attachments.mapIndexed { entryIndex, entry ->
                val old = existing?.attachments?.firstOrNull { it.id == entry.id }
                    ?: existing?.attachments?.getOrNull(entryIndex)
                AgentAttachment(
                    id = entry.id,
                    name = entry.name,
                    path = old?.path ?: "",
                    kind = entry.kind ?: "",
                    size = entry.size,
                    previewDataUrl = entry.previewDataUrl?.takeIf { it.isNotEmpty() } ?: old?.previewDataUrl,
                    copied = old?.copied ?: true,
                )
            }
            val nativeRef = data.nativeRef?.takeIf { it.isNotEmpty() } ?: existing?.nativeRef
            if (index >= 0) {
                val items = state.items.toMutableList()
                items[index] = existing!!.copy(text = data.text, attachments = attachments, nativeRef = nativeRef)
                state.copy(items = items)
            } else {
                appendItem(state, AgentChatItem(id = messageId, kind = "user", text = data.text, attachments = attachments, nativeRef = nativeRef))
            }
        }
        "approval.resolved" -> {
            val data = decodeEventData<AgentResolutionData>(event.data) ?: return state
            if (data.requestId.isEmpty()) state else resolveAgentApproval(state, data.requestId, data.decision.orEmpty())
        }
        "question.answered" -> {
            val data = decodeEventData<AgentResolutionData>(event.data) ?: return state
            if (data.requestId.isEmpty()) state else resolveAgentQuestion(state, data.requestId)
        }
        "error" -> {
            val data = decodeEventData<AgentErrorData>(event.data)
            val message = agentErrorMessage(event.agent, data?.message?.takeIf { it.isNotEmpty() } ?: "代理发生错误")
            val next = appendItem(state, AgentChatItem(id = "error-${state.items.size}", kind = "error", text = message))
            clearRequestError(next).copy(lastError = message)
        }
        "exited" -> {
            val data = decodeEventData<AgentExitedData>(event.data)
            if (data?.reason == "closed") state else clearRequestError(state)
        }
        else -> state
    }
}

/** 组合历史条目与服务端事件回放，避免历史中已存在的条目重复显示。 */
fun applyAgentReplay(items: List<AgentChatItem>, events: List<AgentEvent>): AgentChatState {
    var replay = AgentChatState()
    for (event in events) {
        replay = applyAgentEvent(replay, event)
    }
    if (items.isEmpty()) return replay
    val merged = items.toMutableList()
    val matchedHistory = mutableSetOf<Int>()
    for (replayItem in replay.items) {
        val index = findMatchingHistoryItem(merged, replayItem, matchedHistory)
        if (index < 0) {
            merged.add(replayItem)
            continue
        }
        matchedHistory.add(index)
        if (replayItem.kind == "tool") {
            val history = merged[index]
            merged[index] = replayItem.copy(
                output = replayItem.output?.takeIf { it.isNotEmpty() } ?: history.output,
                error = replayItem.error?.takeIf { it.isNotEmpty() } ?: history.error,
            )
        }
    }
    return replay.copy(items = merged)
}

private fun findMatchingHistoryItem(items: List<AgentChatItem>, replayItem: AgentChatItem, matched: Set<Int>): Int {
    fun sameKind(index: Int) = index !in matched && items[index].kind == replayItem.kind
    val byId = items.indices.firstOrNull { sameKind(it) && items[it].id == replayItem.id }
    if (byId != null) return byId
    if (replayItem.kind in listOf("user", "assistant", "reasoning", "error")) {
        val text = replayItem.text?.trim().orEmpty()
        if (text.isEmpty()) return -1
        return items.indices.firstOrNull { sameKind(it) && items[it].text?.trim().orEmpty() == text } ?: -1
    }
    return -1
}

private fun clearRequestError(state: AgentChatState): AgentChatState =
    if (state.requestError == null) state else state.copy(requestError = null)

private fun appendToItem(
    state: AgentChatState,
    id: String,
    kind: String,
    text: String,
    streaming: Boolean = false,
): AgentChatState {
    val index = state.items.indexOfFirst { it.id == id && it.kind == kind }
    if (index < 0) {
        return appendItem(state, AgentChatItem(id = id, kind = kind, text = text, streaming = streaming))
    }
    val items = state.items.toMutableList()
    val item = items[index]
    items[index] = item.copy(text = (item.text ?: "") + text, streaming = streaming)
    return state.copy(items = items)
}

private fun completeItem(state: AgentChatState, id: String, kind: String, text: String): AgentChatState {
    var index = state.items.indexOfFirst { it.id == id && it.kind == kind }
    if (index < 0 && text.isNotEmpty()) {
        for (current in state.items.indices.reversed()) {
            val item = state.items[current]
            if (item.kind != kind || !item.streaming) continue
            val streamed = item.text ?: ""
            if (streamed.isEmpty() || text.startsWith(streamed) || streamed.startsWith(text)) {
                index = current
                break
            }
        }
    }
    if (index < 0) {
        return appendItem(state, AgentChatItem(id = id, kind = kind, text = text, streaming = false))
    }
    val items = state.items.toMutableList()
    items[index] = items[index].copy(text = text, streaming = false)
    return state.copy(items = items)
}

private fun updateTool(state: AgentChatState, data: AgentToolData): AgentChatState {
    val index = state.items.indexOfFirst { it.id == data.itemId && it.kind == "tool" }
    if (index < 0) {
        return appendItem(state, AgentChatItem(
            id = data.itemId,
            kind = "tool",
            name = data.name,
            title = data.title,
            status = data.status ?: "running",
            input = data.input,
            output = data.outputDelta ?: "",
            filePath = data.filePath,
            additions = data.additions,
            deletions = data.deletions,
            diff = data.diff,
        ))
    }
    val items = state.items.toMutableList()
    val item = items[index]
    items[index] = item.copy(
        name = data.name ?: item.name,
        title = data.title ?: item.title,
        status = data.status ?: item.status,
        input = data.input ?: item.input,
        output = (item.output ?: "") + (data.outputDelta ?: ""),
        filePath = data.filePath ?: item.filePath,
        additions = data.additions ?: item.additions,
        deletions = data.deletions ?: item.deletions,
        diff = data.diff ?: item.diff,
    )
    return state.copy(items = items)
}

private fun completeTool(state: AgentChatState, data: AgentToolData): AgentChatState {
    val status = when (data.status) {
        "failed", "declined" -> "error"
        "inProgress" -> "running"
        else -> "success"
    }
    val index = state.items.indexOfFirst { it.id == data.itemId && it.kind == "tool" }
    if (index < 0) {
        return appendItem(state, AgentChatItem(
            id = data.itemId,
            kind = "tool",
            name = data.name,
            title = data.title,
            status = status,
            input = data.input,
            output = data.output,
            error = data.error,
            exitCode = data.exitCode,
            durationMs = data.durationMs,
            filePath = data.filePath,
            additions = data.additions,
            deletions = data.deletions,
            diff = data.diff,
        ))
    }
    val items = state.items.toMutableList()
    val item = items[index]
    items[index] = item.copy(
        name = data.name ?: item.name,
        title = data.title ?: item.title,
        status = status,
        input = data.input ?: item.input,
        output = data.output ?: item.output,
        error = data.error,
        exitCode = data.exitCode,
        durationMs = data.durationMs,
        filePath = data.filePath ?: item.filePath,
        additions = data.additions ?: item.additions,
        deletions = data.deletions ?: item.deletions,
        diff = data.diff ?: item.diff,
    )
    return state.copy(items = items)
}

private fun upsertItem(state: AgentChatState, item: AgentChatItem): AgentChatState {
    val index = state.items.indexOfFirst { it.id == item.id }
    if (index < 0) return appendItem(state, item)
    val items = state.items.toMutableList()
    items[index] = items[index].copy(
        kind = item.kind.ifEmpty { items[index].kind },
        text = item.text ?: items[index].text,
        streaming = item.streaming,
        name = item.name ?: items[index].name,
        title = item.title ?: items[index].title,
        status = item.status ?: items[index].status,
        input = item.input ?: items[index].input,
        output = item.output ?: items[index].output,
        error = item.error ?: items[index].error,
        exitCode = item.exitCode ?: items[index].exitCode,
        durationMs = item.durationMs ?: items[index].durationMs,
        filePath = item.filePath ?: items[index].filePath,
        additions = item.additions ?: items[index].additions,
        deletions = item.deletions ?: items[index].deletions,
        diff = item.diff ?: items[index].diff,
        request = item.request ?: items[index].request,
        questions = if (item.questions.isNotEmpty()) item.questions else items[index].questions,
        decision = item.decision ?: items[index].decision,
        submitted = items[index].submitted || item.submitted,
        attachments = if (item.attachments.isNotEmpty()) item.attachments else items[index].attachments,
        nativeRef = item.nativeRef ?: items[index].nativeRef,
    )
    return state.copy(items = items)
}

private fun appendItem(state: AgentChatState, item: AgentChatItem): AgentChatState =
    state.copy(items = state.items + item)

/** 识别整条用户消息开头的后台任务通知/系统通知。 */
data class AgentSystemNotification(
    val kind: String,
    val taskId: String? = null,
    val toolUseId: String? = null,
    val outputFile: String? = null,
    val status: String? = null,
    val summary: String? = null,
    val raw: String = "",
)

fun parseAgentSystemNotification(text: String?): AgentSystemNotification? {
    val raw = text?.trim().orEmpty()
    if (raw.isEmpty()) return null
    val isTask = raw.startsWith("<task-notification>")
    val isSystem = raw.startsWith("[SYSTEM NOTIFICATION - NOT USER INPUT]")
    if (!isTask && !isSystem) return null
    fun tag(name: String): String? {
        val match = Regex("<$name>\\s*([\\s\\S]*?)\\s*</$name>").find(raw) ?: return null
        return match.groupValues[1].trim().ifEmpty { null }
    }
    return AgentSystemNotification(
        kind = if (isTask) "task-notification" else "system-notification",
        taskId = tag("task-id"),
        toolUseId = tag("tool-use-id"),
        outputFile = tag("output-file"),
        status = tag("status"),
        summary = tag("summary"),
        raw = raw,
    )
}

fun agentSystemNotificationTitle(notification: AgentSystemNotification): String =
    if (notification.kind == "task-notification") "后台任务通知" else "系统通知"

fun composeQuotedMessage(quote: String, text: String): String {
    val quoteBlock = quote.replace("\r\n", "\n").trim().split('\n').joinToString("\n") { line -> if (line.isEmpty()) ">" else "> $line" }
    val draft = text.trim()
    return if (draft.isEmpty()) quoteBlock else "$quoteBlock\n\n$draft"
}

fun formatQuoteBlock(quote: String): String =
    quote.replace("\r\n", "\n").trim().split('\n').joinToString("\n") { line -> if (line.isEmpty()) ">" else "> $line" }

/** 用模板格式化多条备注（原文 + 备注，多行以换行分隔并追加统一后缀）。 */
fun formatTerminalNotes(
    notes: List<com.taskai.remote.state.TerminalNoteEntry>,
    originalPrefix: String,
    notePrefix: String,
    listSuffix: String,
): String {
    val body = notes.joinToString("\n") { "${originalPrefix}${it.original}\n${notePrefix}${it.note}" }
    return "$body\n$listSuffix\n"
}

data class TaskStartFeedback(val taskId: String, val sequence: Long)


