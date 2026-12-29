package com.taskai.remote.state

import com.taskai.remote.model.AgentAttachment
import com.taskai.remote.model.AgentInputPart
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.RealtimeStatusEvent
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.TerminalEvent
import com.taskai.remote.model.agentDisplayName
import com.taskai.remote.model.agentSupports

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
    val tasks: List<com.taskai.remote.model.AgentTaskEntry> = emptyList(),
    val mcpServers: List<com.taskai.remote.model.AgentMCPServer> = emptyList(),
    val goal: com.taskai.remote.model.AgentGoal? = null,
) {
    val id: String get() = info.id
    val taskId: String get() = info.taskId
    val state: String get() = info.state

    /** 显示别名或标题；未设置时使用能力目录声明的代理显示名。 */
    fun displayName(): String {
        val trimmedAlias = alias?.trim().orEmpty()
        if (trimmedAlias.isNotEmpty()) return trimmedAlias
        val title = info.title?.trim().orEmpty()
        if (title.isNotEmpty()) return title
        return agentDisplayName(info.agent)
    }
}

/** 返回消息不能还原文件的原因；null 表示可以还原。是否支持由代理能力描述决定。 */
fun rewindUnavailableReason(session: AgentSessionRecord, messageId: String): String? {
    if (!agentSupports(session.info.agent) { it.rewindFiles }) {
        return "${agentDisplayName(session.info.agent)} 会话不支持还原文件改动。"
    }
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
    val parts: List<AgentInputPart>,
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
