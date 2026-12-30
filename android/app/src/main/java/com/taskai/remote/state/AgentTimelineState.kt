package com.taskai.remote.state

import com.taskai.remote.net.RemoteException
import kotlinx.coroutines.delay

import com.taskai.remote.model.AgentAttachment
import com.taskai.remote.model.AgentCommandsUpdatedData
import com.taskai.remote.model.AgentCompactionData
import com.taskai.remote.model.AgentDetailPage
import com.taskai.remote.model.AgentEvent
import com.taskai.remote.model.AgentGoalEventData
import com.taskai.remote.model.AgentMCPData
import com.taskai.remote.model.AgentPlanState
import com.taskai.remote.model.AgentRequestError
import com.taskai.remote.model.AgentRequestErrorData
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentSessionReadyData
import com.taskai.remote.model.AgentSessionStateData
import com.taskai.remote.model.AgentSessionTitleData
import com.taskai.remote.model.AgentStepListPage
import com.taskai.remote.model.AgentTaskData
import com.taskai.remote.model.AgentTimelineEntriesEventData
import com.taskai.remote.model.AgentTimelineEntry
import com.taskai.remote.model.AgentTimelineEntryEventData
import com.taskai.remote.model.AgentTimelineFileChangesEventData
import com.taskai.remote.model.AgentTimelineMessageEventData
import com.taskai.remote.model.AgentTimelinePage
import com.taskai.remote.model.AgentTimelineSessionState
import com.taskai.remote.model.AgentTimelineStep
import com.taskai.remote.model.AgentTimelineStepDetail
import com.taskai.remote.model.AgentTimelineSummaryEventData
import com.taskai.remote.model.AgentTimelineTarget
import com.taskai.remote.model.AgentTimelineTurn
import com.taskai.remote.model.AgentTimelineTurnEventData
import com.taskai.remote.model.AgentTimelineWatch
import com.taskai.remote.model.AgentToolEventData
import com.taskai.remote.model.AgentUsageResetData
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.PrivilegeRequestData
import com.taskai.remote.model.normalizeAgentPermissionMode
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.decodeFromJsonElement

const val AGENT_TIMELINE_VIEW_COMPACT = "compact"
const val AGENT_TIMELINE_VIEW_DETAILED = "detailed"

/** 某个轮次的步骤列表加载状态。 */
data class AgentTurnStepsState(
    val steps: List<AgentTimelineStep> = emptyList(),
    val nextCursor: String = "",
    val hasMore: Boolean = false,
    val loading: Boolean = false,
    val error: String? = null,
)

/** 单个步骤的详情缓存与加载状态，支持截断后继续加载。 */
data class AgentStepDetailState(
    val detail: AgentTimelineStepDetail? = null,
    val nextCursor: String = "",
    val hasMore: Boolean = false,
    val truncated: Boolean = false,
    val loading: Boolean = false,
    val loadingMore: Boolean = false,
    val error: String? = null,
)

/** 某个轮次文件更改列表的加载状态。 */
data class AgentFileChangesState(
    val files: List<com.taskai.remote.model.AgentFileChange> = emptyList(),
    val loading: Boolean = false,
    val error: String? = null,
)

/**
 * 安卓端统一时间线状态：轮次、展开集合、详情缓存和本地交互状态。
 * 只保存服务端返回的数据与界面展开状态，不再在客户端归约原始事件或分组步骤。
 */
data class AgentTimelineState(
    val view: String = AGENT_TIMELINE_VIEW_DETAILED,
    val info: AgentSessionInfo? = null,
    val sessionState: AgentTimelineSessionState = AgentTimelineSessionState(),
    val turns: List<AgentTimelineTurn> = emptyList(),
    val nextCursor: String = "",
    val hasMore: Boolean = false,
    val seq: Long = 0,
    val plan: AgentPlanState? = null,
    val compacting: Boolean = false,
    val loaded: Boolean = false,
    val loading: Boolean = false,
    val loadingOlder: Boolean = false,
    val error: String? = null,
    val requestError: AgentRequestError? = null,
    val lastError: String? = null,
    val expandedTurnSteps: Set<String> = emptySet(),
    val expandedSteps: Set<String> = emptySet(),
    val expandedGroups: Set<String> = emptySet(),
    val expandedFileTurns: Set<String> = emptySet(),
    val turnSteps: Map<String, AgentTurnStepsState> = emptyMap(),
    val stepDetails: Map<String, AgentStepDetailState> = emptyMap(),
    val fileChanges: Map<String, AgentFileChangesState> = emptyMap(),
)

fun createEmptyTimelineState(view: String = AGENT_TIMELINE_VIEW_DETAILED): AgentTimelineState =
    AgentTimelineState(view = view.ifBlank { AGENT_TIMELINE_VIEW_DETAILED })

/** 时间线读取目标：实时会话使用 taskId + sessionId，只读历史使用 taskId + agent + sessionRef。 */
fun agentTimelineTarget(session: AgentSessionRecord): AgentTimelineTarget =
    if (session.readOnly) {
        AgentTimelineTarget(
            taskId = session.taskId,
            agent = session.info.agent,
            sessionRef = session.info.sessionRef.orEmpty(),
        )
    } else {
        AgentTimelineTarget(taskId = session.taskId, sessionId = session.id)
    }

/** 用后端时间线页替换本地时间线；保留本端展开状态和详情缓存。 */
fun applyTimelinePage(
    state: AgentTimelineState,
    page: AgentTimelinePage,
    fallbackView: String,
    prepend: Boolean = false,
): AgentTimelineState {
    val view = page.view.takeIf { it.isNotBlank() } ?: fallbackView.ifBlank { state.view }
    if (prepend) {
        val existingIds = state.turns.map { it.id }.toSet()
        val older = page.turns.filterNot { it.id in existingIds }
        return state.copy(
            view = view,
            turns = older + state.turns,
            nextCursor = page.nextCursor,
            hasMore = page.hasMore,
            seq = maxOf(state.seq, page.seq),
            loadingOlder = false,
            error = null,
        )
    }
    val turnIds = page.turns.map { it.id }.toSet()
    return state.copy(
        view = view,
        info = page.info ?: state.info,
        sessionState = page.state,
        turns = page.turns,
        nextCursor = page.nextCursor,
        hasMore = page.hasMore,
        seq = maxOf(state.seq, page.seq),
        plan = page.state.plan ?: page.plan,
        compacting = page.state.compacting,
        loaded = true,
        loading = false,
        loadingOlder = false,
        error = null,
        expandedTurnSteps = state.expandedTurnSteps.filterTo(linkedSetOf()) { it in turnIds },
        expandedFileTurns = state.expandedFileTurns.filterTo(linkedSetOf()) { it in turnIds },
    )
}

/** 用时间线页中的会话信息与状态刷新会话记录。 */
fun applyTimelinePageToSessionRecord(record: AgentSessionRecord, page: AgentTimelinePage): AgentSessionRecord {
    val info = page.info
    val state = page.state
    val nextAgent = info?.agent?.takeIf { it.isNotBlank() } ?: record.info.agent
    val nextMode = state.mode.takeIf { it.isNotBlank() }
        ?: info?.mode?.takeIf { it.isNotBlank() }
        ?: record.info.mode
    val nextInfo = record.info.copy(
        id = info?.id?.takeIf { it.isNotBlank() } ?: record.info.id,
        taskId = info?.taskId?.takeIf { it.isNotBlank() } ?: record.info.taskId,
        agent = nextAgent,
        command = info?.command ?: record.info.command,
        state = state.state.takeIf { it.isNotBlank() } ?: info?.state?.takeIf { it.isNotBlank() } ?: record.info.state,
        mode = normalizeAgentPermissionMode(nextAgent, nextMode),
        sessionRef = state.sessionRef.takeIf { it.isNotBlank() } ?: info?.sessionRef ?: record.info.sessionRef,
        title = state.title.takeIf { it.isNotBlank() } ?: info?.title ?: record.info.title,
        model = state.model.takeIf { it.isNotBlank() } ?: info?.model ?: record.info.model,
        effort = state.effort.takeIf { it.isNotBlank() } ?: info?.effort ?: record.info.effort,
        models = state.models.takeIf { it.isNotEmpty() } ?: info?.models ?: record.info.models,
        commands = state.commands.takeIf { it.isNotEmpty() } ?: info?.commands ?: record.info.commands,
        skills = state.skills.takeIf { it.isNotEmpty() } ?: info?.skills ?: record.info.skills,
    )
    val status = when {
        nextInfo.state == "exited" -> "error"
        nextInfo.state == "working" -> "working"
        record.status == "question" -> "question"
        record.status == "unread" -> "unread"
        else -> "idle"
    }
    return record.copy(
        info = nextInfo,
        status = status,
        readOnly = state.readOnly || record.readOnly,
        error = if (state.readOnlyError.isNotBlank()) state.readOnlyError else record.error,
        tasks = state.tasks,
        mcpServers = state.mcpServers,
        goal = state.goal,
    )
}

/** 合并服务端推送的展开详情增量或完整详情工具字段。 */
fun mergeToolDetail(existing: AgentTimelineStepDetail?, tool: AgentToolEventData?, turnId: String, stepId: String): AgentTimelineStepDetail {
    val detail = existing?.copy() ?: AgentTimelineStepDetail(stepId = stepId, turnId = turnId, kind = "tool")
    if (tool == null) return detail
    return detail.copy(
        name = tool.name?.takeIf { it.isNotBlank() } ?: detail.name,
        title = tool.title?.takeIf { it.isNotBlank() } ?: detail.title,
        status = tool.status?.takeIf { it.isNotBlank() } ?: detail.status,
        input = tool.input ?: detail.input,
        output = when {
            !tool.outputDelta.isNullOrEmpty() -> detail.output.orEmpty() + tool.outputDelta
            !tool.output.isNullOrEmpty() -> tool.output
            else -> detail.output
        },
        diff = tool.diff?.takeIf { it.isNotEmpty() } ?: detail.diff,
        error = tool.error?.takeIf { it.isNotEmpty() } ?: detail.error,
        exitCode = tool.exitCode ?: detail.exitCode,
        durationMs = tool.durationMs ?: detail.durationMs,
        filePath = tool.filePath?.takeIf { it.isNotBlank() } ?: detail.filePath,
        additions = tool.additions ?: detail.additions,
        deletions = tool.deletions ?: detail.deletions,
        images = tool.images.takeIf { it.isNotEmpty() } ?: detail.images,
        imagesOmitted = if (tool.imagesOmitted > 0) tool.imagesOmitted else detail.imagesOmitted,
    )
}

/** 存储触发，保证调用方依赖状态变化。 */
private fun upsertTurn(turns: List<AgentTimelineTurn>, turn: AgentTimelineTurn): List<AgentTimelineTurn> {
    val index = turns.indexOfFirst { it.id == turn.id }
    if (index < 0) return turns + turn
    val next = turns.toMutableList()
    next[index] = turn
    return next
}

private fun findOrCreateTurn(turns: List<AgentTimelineTurn>, turnId: String): Pair<List<AgentTimelineTurn>, AgentTimelineTurn> {
    val existing = turns.firstOrNull { it.id == turnId }
    if (existing != null) return turns to existing
    val created = AgentTimelineTurn(id = turnId, status = "running", startedAt = System.currentTimeMillis())
    return (turns + created) to created
}

/** 应用带用户条目的 timeline.turn 时按用户消息 ID 合并乐观轮次与临时轮次，避免重复用户消息和残留空轮次。 */
private fun reconcileUserTurn(
    turns: List<AgentTimelineTurn>,
    turnId: String,
    entry: AgentTimelineEntry?,
): Pair<List<AgentTimelineTurn>, AgentTimelineTurn> {
    if (entry == null || entry.kind != "user" || entry.id.isBlank()) return findOrCreateTurn(turns, turnId)
    val targetIndex = turns.indexOfFirst { it.id == turnId }
    val duplicateIndex = turns.indexOfFirst { turn -> turn.entries.any { it.kind == "user" && it.id == entry.id } }
    if (targetIndex < 0) {
        if (duplicateIndex >= 0) {
            val adopted = turns[duplicateIndex].copy(id = turnId)
            val updated = turns.toMutableList().also { it[duplicateIndex] = adopted }
            return updated to adopted
        }
        return findOrCreateTurn(turns, turnId)
    }
    if (duplicateIndex >= 0 && duplicateIndex != targetIndex) {
        val target = turns[targetIndex]
        val duplicate = turns[duplicateIndex]
        val targetKeys = target.entries.map { "${it.kind}:${it.id}" }.toSet()
        val remaining = duplicate.entries.filterNot { it.kind == "user" && it.id == entry.id }
        val merged = remaining.filterNot { "${it.kind}:${it.id}" in targetKeys } + target.entries
        val updated = turns.toMutableList()
        updated[targetIndex] = target.copy(entries = merged)
        updated.removeAt(duplicateIndex)
        val newIndex = updated.indexOfFirst { it.id == turnId }
        return updated to updated[newIndex]
    }
    return turns to turns[targetIndex]
}

private fun upsertTimelineEntry(entries: List<AgentTimelineEntry>, entry: AgentTimelineEntry): List<AgentTimelineEntry> {
    val index = entries.indexOfFirst { it.id == entry.id && it.kind == entry.kind }
    if (index < 0) return entries + entry
    val next = entries.toMutableList()
    val existing = next[index]
    next[index] = existing.copy(
        text = entry.text ?: existing.text,
        preview = entry.preview ?: existing.preview,
        previewTruncated = entry.previewTruncated || existing.previewTruncated,
        streaming = entry.streaming,
        final = entry.final || existing.final,
        name = entry.name ?: existing.name,
        title = entry.title ?: existing.title,
        summary = entry.summary ?: existing.summary,
        status = entry.status ?: existing.status,
        fileChange = entry.fileChange || existing.fileChange,
        filePath = entry.filePath ?: existing.filePath,
        additions = entry.additions ?: existing.additions,
        deletions = entry.deletions ?: existing.deletions,
        exitCode = entry.exitCode ?: existing.exitCode,
        durationMs = entry.durationMs ?: existing.durationMs,
        parentToolUseId = entry.parentToolUseId ?: existing.parentToolUseId,
        children = entry.children.takeIf { it.isNotEmpty() } ?: existing.children,
        stepIds = entry.stepIds.takeIf { it.isNotEmpty() } ?: existing.stepIds,
        attachments = entry.attachments.takeIf { it.isNotEmpty() } ?: existing.attachments,
        nativeRef = entry.nativeRef ?: existing.nativeRef,
        resolved = entry.resolved || existing.resolved,
        decision = entry.decision ?: existing.decision,
        submitted = entry.submitted || existing.submitted,
        elicitationAction = entry.elicitationAction ?: existing.elicitationAction,
        approval = entry.approval ?: existing.approval,
        questions = entry.questions.takeIf { it.isNotEmpty() } ?: existing.questions,
        elicitation = entry.elicitation ?: existing.elicitation,
        notice = entry.notice ?: existing.notice,
        compaction = entry.compaction ?: existing.compaction,
        privilege = entry.privilege ?: existing.privilege,
    )
    return next
}

private inline fun <reified T> decodeEventData(data: JsonElement?): T? {
    if (data == null || data is JsonNull) return null
    return try {
        AppJson.decodeFromJsonElement<T>(data)
    } catch (_: Exception) {
        null
    }
}

/**
 * 应用服务端推送的统一时间线事件和会话辅助事件。
 * 只合并视图状态与流式文本，不重新分组或计算步骤/文件统计。
 */
fun applyTimelineEvent(
    state: AgentTimelineState,
    event: AgentEvent,
    view: String = state.view,
): AgentTimelineState {
    if (event.seq > 0 && state.seq > 0 && event.seq <= state.seq) return state
    val nextSeq = maxOf(state.seq, event.seq)
    fun base() = state.copy(seq = nextSeq)
    when (event.type) {
        "timeline.turn" -> {
            val data = decodeEventData<AgentTimelineTurnEventData>(event.data) ?: return base()
            val turnId = data.turnId.trim()
            if (turnId.isEmpty()) return base()
            val (turns, existingTurn) = reconcileUserTurn(state.turns, turnId, data.entry)
            var turn = existingTurn
            if (data.entry != null) {
                turn = turn.copy(entries = upsertTimelineEntry(turn.entries, data.entry))
            }
            if (!data.status.isNullOrBlank()) turn = turn.copy(status = data.status)
            if (data.startedAt > 0) turn = turn.copy(startedAt = data.startedAt)
            if (data.durationMs != null) turn = turn.copy(durationMs = data.durationMs)
            if (data.stepsSummary != null) turn = turn.copy(stepsSummary = data.stepsSummary)
            if (data.fileChanges != null) turn = turn.copy(fileChanges = data.fileChanges)
            val finalId = data.finalAssistantId?.trim().orEmpty()
            if (finalId.isNotEmpty()) {
                turn = turn.copy(entries = turn.entries.map { entry ->
                    if (entry.kind == "assistant") entry.copy(final = entry.id == finalId) else entry
                })
            }
            return base().copy(turns = upsertTurn(turns, turn))
        }
        "timeline.message.delta" -> {
            val data = decodeEventData<AgentTimelineMessageEventData>(event.data) ?: return base()
            if (data.turnId.isBlank() || data.messageId.isBlank()) return base()
            val (turns, existingTurn) = findOrCreateTurn(state.turns, data.turnId)
            val existing = existingTurn.entries.firstOrNull { it.id == data.messageId && it.kind == "assistant" }
            val entry = if (existing != null) {
                existing.copy(text = existing.text.orEmpty() + data.text, streaming = true)
            } else {
                AgentTimelineEntry(id = data.messageId, kind = "assistant", text = data.text, streaming = true)
            }
            val turn = existingTurn.copy(entries = upsertTimelineEntry(existingTurn.entries, entry))
            return base().copy(turns = upsertTurn(turns, turn), requestError = null)
        }
        "timeline.message.completed" -> {
            val data = decodeEventData<AgentTimelineMessageEventData>(event.data) ?: return base()
            if (data.turnId.isBlank() || data.messageId.isBlank()) return base()
            val (turns, existingTurn) = findOrCreateTurn(state.turns, data.turnId)
            val existing = existingTurn.entries.firstOrNull { it.id == data.messageId && it.kind == "assistant" }
            val text = when {
                data.text.isNotEmpty() -> data.text
                existing?.text != null -> existing.text
                else -> ""
            }
            val entry = AgentTimelineEntry(
                id = data.messageId,
                kind = "assistant",
                text = text,
                streaming = false,
                final = data.final || existing?.final == true,
            )
            val turn = existingTurn.copy(entries = upsertTimelineEntry(existingTurn.entries, entry))
            return base().copy(turns = upsertTurn(turns, turn), requestError = null)
        }
        "timeline.summary" -> {
            val data = decodeEventData<AgentTimelineSummaryEventData>(event.data) ?: return base()
            if (data.turnId.isBlank()) return base()
            val (turns, existingTurn) = findOrCreateTurn(state.turns, data.turnId)
            val turn = existingTurn.copy(
                stepsSummary = data.stepsSummary,
                fileChanges = data.fileChanges,
                status = data.status?.takeIf { it.isNotBlank() } ?: existingTurn.status,
            )
            return base().copy(turns = upsertTurn(turns, turn))
        }
        "timeline.entry" -> {
            val data = decodeEventData<AgentTimelineEntryEventData>(event.data) ?: return base()
            if (data.turnId.isBlank() || data.entry.id.isBlank()) return base()
            val (turns, existingTurn) = findOrCreateTurn(state.turns, data.turnId)
            val turn = existingTurn.copy(entries = upsertTimelineEntry(existingTurn.entries, data.entry))
            return base().copy(turns = upsertTurn(turns, turn))
        }
        "timeline.entries" -> {
            val data = decodeEventData<AgentTimelineEntriesEventData>(event.data) ?: return base()
            if (view != AGENT_TIMELINE_VIEW_DETAILED || data.turnId.isBlank()) return base()
            val (turns, existingTurn) = findOrCreateTurn(state.turns, data.turnId)
            val turn = existingTurn.copy(entries = data.entries)
            return base().copy(turns = upsertTurn(turns, turn))
        }
        "timeline.fileChanges" -> {
            val data = decodeEventData<AgentTimelineFileChangesEventData>(event.data) ?: return base()
            if (data.turnId.isBlank()) return base()
            val (turns, existingTurn) = findOrCreateTurn(state.turns, data.turnId)
            val turn = existingTurn.copy(fileChanges = data.summary)
            val fileState = AgentFileChangesState(files = data.files, loading = false, error = null)
            return base().copy(
                turns = upsertTurn(turns, turn),
                fileChanges = state.fileChanges + (data.turnId to fileState),
            )
        }
        "timeline.detail" -> {
            val data = decodeEventData<com.taskai.remote.model.AgentTimelineDetailEventData>(event.data) ?: return base()
            if (data.stepId.isBlank()) return base()
            val existing = state.stepDetails[data.stepId]
            val previousDetail = existing?.detail
            val detail = if (data.kind == "reasoning") {
                val baseDetail = previousDetail?.copy() ?: AgentTimelineStepDetail(
                    stepId = data.stepId,
                    turnId = data.turnId,
                    kind = "reasoning",
                )
                baseDetail.copy(
                    text = baseDetail.text.orEmpty() + data.textDelta.orEmpty(),
                    status = if (data.done) "success" else baseDetail.status,
                )
            } else {
                mergeToolDetail(previousDetail, data.tool, data.turnId, data.stepId).let { merged ->
                    if (data.done && merged.status.isNullOrBlank()) merged.copy(status = "success") else merged
                }
            }.let { merged ->
                if (data.subEntries.isNotEmpty()) merged.copy(subEntries = data.subEntries) else merged
            }.let { merged ->
                if (merged.turnId.isBlank()) merged.copy(turnId = data.turnId) else merged
            }
            val nextDetailState = (existing ?: AgentStepDetailState()).copy(
                detail = detail,
                loading = false,
                error = null,
            )
            return base().copy(stepDetails = state.stepDetails + (data.stepId to nextDetailState))
        }
        "plan.updated" -> {
            val plan = decodeEventData<AgentPlanState>(event.data)
            return base().copy(plan = plan)
        }
        "request.error" -> {
            val data = decodeEventData<AgentRequestErrorData>(event.data) ?: return base()
            return base().copy(
                requestError = AgentRequestError(
                    message = data.message.ifBlank { "模型请求失败" },
                    attempt = data.attempt,
                    maxRetries = data.maxRetries,
                    retrying = data.retrying,
                ),
            )
        }
        "compaction.state" -> {
            val data = decodeEventData<AgentCompactionData>(event.data) ?: return base()
            val compacting = when (data.state) {
                "started" -> true
                "idle", "completed", "failed" -> false
                else -> state.compacting
            }
            return base().copy(compacting = compacting)
        }
        else -> return base()
    }
}

/** 本地立即标记审批已处理，服务端随后会再次推送解析后的条目。 */
fun resolveTimelineApproval(state: AgentTimelineState, requestId: String, decision: String): AgentTimelineState =
    state.copy(turns = state.turns.map { turn ->
        turn.copy(entries = turn.entries.map { entry ->
            if (entry.kind == "approval" && entry.id == requestId) entry.copy(resolved = true, decision = decision) else entry
        })
    })

/** 本地立即标记提问已提交。 */
fun resolveTimelineQuestion(state: AgentTimelineState, requestId: String): AgentTimelineState =
    state.copy(turns = state.turns.map { turn ->
        turn.copy(entries = turn.entries.map { entry ->
            if (entry.kind == "question" && entry.id == requestId) entry.copy(submitted = true, resolved = true) else entry
        })
    })

/** 本地立即标记 MCP 授权请求已提交。 */
fun resolveTimelineElicitation(state: AgentTimelineState, requestId: String, action: String): AgentTimelineState =
    state.copy(turns = state.turns.map { turn ->
        turn.copy(entries = turn.entries.map { entry ->
            if (entry.kind == "elicitation" && entry.id == requestId) {
                entry.copy(resolved = true, elicitationAction = action)
            } else {
                entry
            }
        })
    })

/** 把服务端下发的管理员授权请求以本地条目形式加入时间线。 */
fun appendPrivilegeEntry(state: AgentTimelineState, request: PrivilegeRequestData): AgentTimelineState {
    val entry = AgentTimelineEntry(
        id = "privilege-${request.requestId}",
        kind = "privilege",
        privilege = request,
    )
    val turns = state.turns.toMutableList()
    if (turns.isEmpty()) {
        turns.add(AgentTimelineTurn(
            id = "privilege-turn-${request.requestId}",
            status = "completed",
            entries = listOf(entry),
        ))
    } else {
        val last = turns.last()
        turns[turns.lastIndex] = last.copy(entries = last.entries.filterNot { it.id == entry.id } + entry)
    }
    return state.copy(turns = turns)
}

/** 移除已处理的管理员授权本地条目。 */
fun resolvePrivilegeEntry(state: AgentTimelineState, requestId: String): AgentTimelineState {
    val entryId = "privilege-$requestId"
    return state.copy(turns = state.turns
        .map { turn -> turn.copy(entries = turn.entries.filterNot { it.id == entryId }) }
        .filterNot { it.id == "privilege-turn-$requestId" && it.entries.isEmpty() })
}

/** 把用户刚发送的消息作为乐观条目合并进当前运行轮次，消息 ID 与服务端一致以便去重。 */
fun appendOptimisticUserMessage(
    state: AgentTimelineState,
    messageId: String,
    text: String,
    attachments: List<AgentAttachment> = emptyList(),
): AgentTimelineState {
    val entry = AgentTimelineEntry(id = messageId, kind = "user", text = text, attachments = attachments)
    val turns = state.turns.toMutableList()
    val runningIndex = turns.indexOfLast { it.status == "running" }
    if (runningIndex >= 0) {
        val turn = turns[runningIndex]
        val exists = turn.entries.any { it.id == messageId }
        val entries = if (exists) {
            turn.entries.map { if (it.id == messageId) entry else it }
        } else {
            turn.entries + entry
        }
        turns[runningIndex] = turn.copy(entries = entries)
    } else {
        turns.add(AgentTimelineTurn(
            id = messageId,
            status = "running",
            startedAt = System.currentTimeMillis(),
            entries = listOf(entry),
            stepsSummary = com.taskai.remote.model.AgentStepsSummary(stepCount = 0, status = "running"),
        ))
    }
    return state.copy(turns = turns)
}

/** 从时间线中查找最后一条用户消息，用于重试和消息操作。 */
fun lastUserEntry(state: AgentTimelineState): AgentTimelineEntry? {
    for (turn in state.turns.asReversed()) {
        for (entry in turn.entries.asReversed()) {
            if (entry.kind == "user") return entry
        }
    }
    return null
}

/** 收集分组条目展开时需要订阅和加载详情的步骤 ID。 */
fun timelineGroupStepIds(entry: AgentTimelineEntry): List<String> {
    val result = linkedSetOf<String>()
    result.addAll(entry.stepIds)
    fun visit(item: AgentTimelineEntry) {
        if (item.kind == "tool" || item.kind == "reasoning") {
            if (item.id.isNotBlank()) result.add(item.id)
        }
        item.children.forEach { visit(it) }
    }
    entry.children.forEach { visit(it) }
    if (result.isEmpty() && entry.id.isNotBlank() && (entry.kind == "tool" || entry.kind == "reasoning")) {
        result.add(entry.id)
    }
    return result.toList()
}

/** 计算当前展开状态需要向服务端登记的订阅集合。 */
fun collectTimelineWatch(state: AgentTimelineState): AgentTimelineWatch {
    val stepIds = linkedSetOf<String>()
    stepIds.addAll(state.expandedSteps)
    if (state.expandedGroups.isNotEmpty()) {
        for (turn in state.turns) {
            for (entry in turn.entries) {
                if (entry.id in state.expandedGroups) {
                    stepIds.addAll(timelineGroupStepIds(entry))
                }
            }
        }
    }
    return AgentTimelineWatch(
        turnIds = state.expandedTurnSteps.toList(),
        stepIds = stepIds.toList(),
        fileChangeTurnIds = state.expandedFileTurns.toList(),
    )
}

/** 合并继续加载的步骤详情页，按游标前缀拼接被截断的文本字段。 */
fun appendStepDetailPage(previous: AgentTimelineStepDetail?, page: AgentDetailPage, cursor: String): AgentTimelineStepDetail {
    val detail = page.detail
    if (previous == null || cursor.isBlank()) return detail
    return when {
        cursor.startsWith("text:") -> detail.copy(
            text = previous.text.orEmpty() + detail.text.orEmpty(),
            output = detail.output ?: previous.output,
            diff = detail.diff ?: previous.diff,
        )
        cursor.startsWith("output:") -> detail.copy(
            text = detail.text ?: previous.text,
            output = previous.output.orEmpty() + detail.output.orEmpty(),
            diff = detail.diff ?: previous.diff,
        )
        cursor.startsWith("diff:") -> detail.copy(
            text = detail.text ?: previous.text,
            output = detail.output ?: previous.output,
            diff = previous.diff.orEmpty() + detail.diff.orEmpty(),
        )
        else -> detail
    }
}

/** 应用步骤列表页，支持分页追加。 */
fun applyStepListPage(previous: AgentTurnStepsState, page: AgentStepListPage, cursor: String): AgentTurnStepsState {
    // 第一页直接替换；加载更多时把更早的步骤插到前面，保持发生顺序。
    val steps = if (cursor.isBlank()) page.steps else page.steps + previous.steps
    return previous.copy(
        steps = steps,
        nextCursor = page.nextCursor,
        hasMore = page.hasMore,
        loading = false,
        error = null,
    )
}

/** 应用步骤详情页并更新对应步骤的加载状态。 */
fun applyStepDetailPage(
    state: AgentTimelineState,
    stepId: String,
    page: AgentDetailPage,
    cursor: String,
): AgentTimelineState {
    val previous = state.stepDetails[stepId]
    val detail = appendStepDetailPage(previous?.detail, page, cursor).let { merged ->
        if (merged.stepId.isBlank()) merged.copy(stepId = stepId) else merged
    }
    val nextDetailState = (previous ?: AgentStepDetailState()).copy(
        detail = detail,
        nextCursor = page.nextCursor,
        hasMore = page.hasMore,
        truncated = page.truncated,
        loading = false,
        loadingMore = false,
        error = null,
    )
    return state.copy(stepDetails = state.stepDetails + (stepId to nextDetailState))
}

// ------------------------- 会话记录事件归约 -------------------------

/** 仅应用服务端会话级透传事件和时间线状态对会话列表的影响，不改写聊天内容。 */
fun applyAgentSessionEvent(
    session: AgentSessionRecord,
    event: AgentEvent,
    selectedSessionId: String? = null,
): AgentSessionRecord {
    val info = session.info
    return when (event.type) {
        "session.ready" -> {
            val data = decodeEventData<AgentSessionReadyData>(event.data)
            session.copy(
                info = info.copy(
                    state = "idle",
                    mode = normalizeAgentPermissionMode(info.agent, data?.mode ?: info.mode),
                    sessionRef = data?.sessionRef?.takeIf { it.isNotBlank() } ?: info.sessionRef,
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
            val nextState = data?.state?.takeIf { it.isNotBlank() } ?: info.state
            val nextStatus = when {
                nextState == "exited" -> "error"
                session.status == "question" -> "question"
                nextState == "working" -> "working"
                session.status == "unread" -> "unread"
                else -> "idle"
            }
            session.copy(
                info = info.copy(
                    state = nextState,
                    mode = normalizeAgentPermissionMode(info.agent, data?.mode ?: info.mode),
                ),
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
            if (title.isEmpty() && info.title == null) session else session.copy(info = info.copy(title = title))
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
            } else session
        }
        "exited" -> session.copy(info = info.copy(state = "exited"), status = "error")
        "timeline.turn" -> {
            val data = decodeEventData<AgentTimelineTurnEventData>(event.data) ?: return session
            when (data.status) {
                "running" -> session.copy(info = info.copy(state = "working"), status = "working")
                "completed", "failed", "interrupted" -> {
                    val status = when {
                        data.status == "failed" -> "error"
                        selectedSessionId == session.id -> "idle"
                        else -> "unread"
                    }
                    session.copy(
                        info = info.copy(state = if (info.state == "exited") "exited" else "idle"),
                        status = if (status == "unread" && session.status == "error") "unread" else status,
                    )
                }
                else -> session
            }
        }
        "timeline.entry" -> {
            val entry = decodeEventData<AgentTimelineEntryEventData>(event.data)?.entry ?: return session
            val isCard = entry.kind == "approval" || entry.kind == "question" || entry.kind == "elicitation"
            if (!isCard) return session
            val resolved = entry.resolved || entry.submitted
            if (!resolved) {
                session.copy(status = "question")
            } else if (session.status != "question") {
                session
            } else {
                session.copy(status = if (info.state == "working") "working" else "idle")
            }
        }
        else -> session
    }
}

/** 更新对应会话记录；未选中会话完成回合时保留未读提示。 */
fun applyAgentSessionEventToSessions(
    sessions: List<AgentSessionRecord>,
    event: AgentEvent,
    selectedSessionId: String?,
): List<AgentSessionRecord> {
    var changed = false
    val next = sessions.map { session ->
        if (session.id != event.sessionId) return@map session
        val updated = applyAgentSessionEvent(session, event, selectedSessionId)
        if (event.type == "timeline.turn" && updated.status != "question") {
            val data = decodeEventData<AgentTimelineTurnEventData>(event.data)
            if (data?.status in setOf("completed", "failed", "interrupted") && selectedSessionId != session.id) {
                val unread = updated.copy(status = if (updated.status == "error") "error" else "unread")
                if (unread != session) changed = true
                return@map unread
            }
        }
        if (updated != session) changed = true
        updated
    }
    return if (changed) next else sessions
}

/** 每次读取只对临时网络或服务端故障自动重试一次。 */
internal suspend fun <Result> readTimelinePage(fetch: suspend () -> Result): Result {
    try {
        return fetch()
    } catch (error: RemoteException) {
        if (error.code != "network_error" && error.status !in 500..599 && error.status != 408) throw error
        delay(350)
        return fetch()
    }
}

/** 读取失败保留现有内容，手动重试前结束加载提示。 */
internal fun AgentTimelineState.loadFailed(reason: String): AgentTimelineState =
    copy(loading = false, error = reason.ifBlank { "聊天记录加载失败" })

/** 一次读取独立保存到达的事件，旧请求不能消费新请求的数据。 */
internal class TimelineLoad(val view: String) {
    val events = mutableListOf<AgentEvent>()

    /** 快照过期或事件断号时重新拉取。 */
    fun after(seq: Long, previous: Long): List<AgentEvent> {
        var last = seq
        if (seq < previous) throw RemoteException(503, "timeline_stale", "聊天记录已更新，请重新加载")
        return events.filter { event ->
            if (event.seq == 0L) return@filter true
            if (event.seq <= last) return@filter false
            if (event.seq > last + 1) throw RemoteException(503, "timeline_gap", "消息不连续，请重新加载")
            last = event.seq
            true
        }
    }
}

/** 同一次接管只允许一个同视图请求，切换视图时失效旧请求。 */
internal fun MutableMap<String, TimelineLoad>.beginTimelineLoad(id: String, view: String): TimelineLoad? {
    if (this[id]?.view == view) return null
    return TimelineLoad(view).also { this[id] = it }
}
