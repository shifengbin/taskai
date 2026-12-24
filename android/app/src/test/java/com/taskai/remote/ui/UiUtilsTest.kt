package com.taskai.remote.ui

import androidx.compose.ui.graphics.Color
import com.taskai.remote.model.LifecycleExecution
import com.taskai.remote.model.SettingsRecord
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.TaskTemplate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UiUtilsTest {
    @Test
    fun parseHexColorHandlesValidAndInvalidValues() {
        assertEquals(Color(0xFF4F46E5), parseHexColor("#4f46e5"))
        assertEquals(Color(0xFF000000), parseHexColor("#000000"))
        assertEquals(Color(0xFF4F46E5), parseHexColor("invalid"))
        assertEquals(Color(0xFF4F46E5), parseHexColor(null))
        assertEquals(Color(0xFF4F46E5), parseHexColor("#fff"))
    }

    @Test
    fun canDeleteTaskRecordMatchesLifecycleRules() {
        assertTrue(canDeleteTaskRecord(TaskRecord(id = "t1", status = "pending")))
        assertTrue(canDeleteTaskRecord(TaskRecord(id = "t1", status = "completed")))
        assertFalse(canDeleteTaskRecord(TaskRecord(id = "t1", status = "running")))

        val failedBeforeStart = LifecycleExecution(
            hook = "beforeStart",
            state = "failed",
            workspaceOwnership = "created",
            workspaceRoot = "/root",
            workspacePath = "/root/path",
        )
        assertTrue(canDeleteTaskRecord(TaskRecord(id = "t1", status = "pending", lifecycleExecution = failedBeforeStart)))
        assertFalse(canDeleteTaskRecord(TaskRecord(id = "t1", status = "completed", lifecycleExecution = failedBeforeStart)))
        assertFalse(
            canDeleteTaskRecord(
                TaskRecord(
                    id = "t1",
                    status = "pending",
                    lifecycleExecution = failedBeforeStart.copy(hook = "beforeEnd"),
                ),
            ),
        )
        assertFalse(
            canDeleteTaskRecord(
                TaskRecord(
                    id = "t1",
                    status = "pending",
                    lifecycleExecution = failedBeforeStart.copy(workspacePath = null),
                ),
            ),
        )
    }

    @Test
    fun resolveTaskTemplateIdKeepsNoTemplateForExistingTask() {
        val settings = SettingsRecord(activeTaskTemplateId = "template-default")
        val templates = listOf(TaskTemplate(id = "template-default", name = "默认"))
        assertEquals(
            "",
            resolveTaskTemplateId(TaskRecord(id = "t1", taskTemplateId = ""), settings, templates),
        )
        assertEquals(
            "",
            resolveTaskTemplateId(TaskRecord(id = "t1", taskTemplateId = null), settings, templates),
        )
        assertEquals(
            "template-saved",
            resolveTaskTemplateId(TaskRecord(id = "t1", taskTemplateId = "template-saved"), settings, templates),
        )
        assertEquals(
            "template-default",
            resolveTaskTemplateId(null, settings, templates),
        )
        assertEquals(
            "template-first",
            resolveTaskTemplateId(null, SettingsRecord(activeTaskTemplateId = ""), listOf(TaskTemplate(id = "template-first"))),
        )
        assertEquals("", resolveTaskTemplateId(null, null, emptyList()))
    }

    @Test
    fun labelsAndExecutionTextFormatting() {
        assertEquals("未执行", taskStatusLabel("pending"))
        assertEquals("执行中", taskStatusLabel("running"))
        assertEquals("已完成", taskStatusLabel("completed"))
        assertEquals("工作中", realtimeStatusLabel("working"))
        assertEquals("空闲", realtimeStatusLabel(null))
        assertEquals("开始前", lifecycleHookLabel("beforeStart"))
        assertEquals("更新任务后", lifecycleHookLabel("updateTask"))

        val task = TaskRecord(
            id = "t1",
            title = "任务",
            lifecycleExecution = LifecycleExecution(
                hook = "postStart",
                currentCommandName = "初始化",
                currentIndex = 2,
                commandCount = 4,
            ),
        )
        assertEquals("开始后 · 初始化 2/4", formatLifecycleExecution(task))
        assertNull(formatLifecycleExecution(TaskRecord(id = "t2")))
    }
}
