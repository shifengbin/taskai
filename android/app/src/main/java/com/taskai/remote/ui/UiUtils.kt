package com.taskai.remote.ui

import androidx.compose.ui.graphics.Color
import com.taskai.remote.model.TaskRecord

fun parseHexColor(hex: String?, fallback: Color = Color(0xFF4F46E5)): Color {
    val value = hex?.trim().orEmpty()
    if (!value.startsWith("#") || value.length != 7) return fallback
    return try {
        val parsed = value.substring(1).toLong(16)
        Color(0xFF000000 or parsed)
    } catch (_: Exception) {
        fallback
    }
}

fun taskStatusLabel(status: String): String = when (status) {
    "pending" -> "未执行"
    "running" -> "执行中"
    "completed" -> "已完成"
    else -> status
}

fun realtimeStatusLabel(status: String?): String = when (status) {
    "idle" -> "空闲"
    "working" -> "工作中"
    "unread" -> "未读"
    "error" -> "异常"
    else -> "空闲"
}

fun agentStateLabel(state: String): String = when (state) {
    "starting" -> "启动中"
    "idle" -> "空闲"
    "working" -> "工作中"
    "exited" -> "已退出"
    else -> state
}

/** 与网页端一致：未执行或已完成任务可删除，生命周期失败且未占用工作目录的未执行任务也可删除。 */
fun canDeleteTaskRecord(task: TaskRecord): Boolean {
    if (task.status != "pending" && task.status != "completed") return false
    val execution = task.lifecycleExecution ?: return true
    return task.status == "pending" &&
        execution.hook == "beforeStart" &&
        execution.state == "failed" &&
        (execution.workspaceOwnership == "created" || execution.workspaceOwnership == "not-created") &&
        !execution.workspaceRoot.isNullOrBlank() &&
        !execution.workspacePath.isNullOrBlank()
}

fun lifecycleHookLabel(hook: String): String = when (hook) {
    "beforeStart" -> "开始前"
    "postStart" -> "开始后"
    "beforeEnd" -> "结束前"
    "postEnd" -> "结束后"
    "updateTask" -> "更新任务后"
    else -> hook
}

fun formatLifecycleExecution(task: TaskRecord): String? {
    val execution = task.lifecycleExecution ?: return null
    val commandName = execution.currentCommandName?.takeIf { it.isNotBlank() } ?: "命令"
    return "${lifecycleHookLabel(execution.hook)} · $commandName ${execution.currentIndex}/${execution.commandCount}"
}
