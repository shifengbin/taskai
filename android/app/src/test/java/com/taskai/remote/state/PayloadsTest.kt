package com.taskai.remote.state

import com.taskai.remote.model.AgentInputPart
import com.taskai.remote.model.ExtraInfoField
import com.taskai.remote.model.LifecycleCommand
import com.taskai.remote.model.SettingsRecord
import com.taskai.remote.model.TaskExtraInfo
import com.taskai.remote.model.TaskTemplate
import com.taskai.remote.model.TerminalShortcutStep
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PayloadsTest {
    private val extraInfo = listOf(
        TaskExtraInfo(
            id = "info-1",
            informationId = "information-1",
            catalogue = "git",
            fields = listOf(ExtraInfoField(key = "repository", displayName = "仓库", value = "demo")),
        ),
    )
    private val templateFields = mapOf("branch" to JsonPrimitive("main"))
    private val chains = mapOf("beforeStart" to "chain-1")

    @Test
    fun createTaskSelectsVariantByProvidedFields() {
        val basic = TaskRpcPayloads.createTask("标题", "描述", "#4f46e5", emptyList(), emptyMap(), emptyMap())
        assertEquals("CreateTask", basic.method)
        assertEquals(listOf("标题", "描述", "#4f46e5"), basic.args.map { (it as JsonPrimitive).content })

        val withExtra = TaskRpcPayloads.createTask("标题", "描述", "#4f46e5", extraInfo, emptyMap(), emptyMap())
        assertEquals("CreateTaskWithExtraInfo", withExtra.method)
        assertEquals(4, withExtra.args.size)
        assertTrue(withExtra.args[3] is JsonArray)

        val withChain = TaskRpcPayloads.createTask("标题", "描述", "#4f46e5", emptyList(), emptyMap(), chains)
        assertEquals("CreateTaskWithExtraInfoAndLifecycleChains", withChain.method)
        assertEquals(5, withChain.args.size)
        assertTrue(withChain.args[3] is JsonArray)
        assertTrue(withChain.args[4] is JsonObject)

        val withTemplate = TaskRpcPayloads.createTask("标题", "描述", "#4f46e5", emptyList(), templateFields, emptyMap())
        assertEquals("CreateTaskWithExtraInfoAndTemplateFields", withTemplate.method)
        assertEquals(5, withTemplate.args.size)
        assertTrue(withTemplate.args[4] is JsonObject)

        val full = TaskRpcPayloads.createTask("标题", "描述", "#4f46e5", extraInfo, templateFields, chains)
        assertEquals("CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains", full.method)
        assertEquals(6, full.args.size)
        assertEquals("标题", (full.args[0] as JsonPrimitive).content)
    }

    @Test
    fun updateTaskSelectsVariantAndPrependsTaskId() {
        val basic = TaskRpcPayloads.updateTask("task-1", "标题", "描述", "#4f46e5", emptyList(), emptyMap(), emptyMap())
        assertEquals("UpdateTask", basic.method)
        assertEquals(listOf("task-1", "标题", "描述", "#4f46e5"), basic.args.map { (it as JsonPrimitive).content })

        val withExtra = TaskRpcPayloads.updateTask("task-1", "标题", "描述", "#4f46e5", extraInfo, emptyMap(), emptyMap())
        assertEquals("UpdateTaskWithExtraInfo", withExtra.method)
        assertEquals(5, withExtra.args.size)

        val withChain = TaskRpcPayloads.updateTask("task-1", "标题", "描述", "#4f46e5", emptyList(), emptyMap(), chains)
        assertEquals("UpdateTaskWithExtraInfoAndLifecycleChains", withChain.method)
        assertEquals(6, withChain.args.size)

        val withTemplate = TaskRpcPayloads.updateTask("task-1", "标题", "描述", "#4f46e5", emptyList(), templateFields, emptyMap())
        assertEquals("UpdateTaskWithExtraInfoAndTemplateFields", withTemplate.method)
        assertEquals(6, withTemplate.args.size)

        val full = TaskRpcPayloads.updateTask("task-1", "标题", "描述", "#4f46e5", extraInfo, templateFields, chains)
        assertEquals("UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains", full.method)
        assertEquals(7, full.args.size)
        assertEquals("task-1", (full.args[0] as JsonPrimitive).content)
    }

    @Test
    fun settingsPayloadDropsLifecycleFieldsAndKeepsProtectedRemoteFields() {
        val current = SettingsRecord(
            workspaceRoot = "/workspace",
            remoteAccessEnabled = true,
            remoteAccessPort = 18766,
            remoteAccessPublicOrigin = "https://taskai.example.com",
            agentChatBackground = "server-background.png",
        )
        val next = current.copy(
            workspaceRoot = "/new-workspace",
            remoteAccessEnabled = false,
            remoteAccessPort = 9999,
            remoteAccessPublicOrigin = "https://evil.example.com",
            lifecycleCommands = listOf(LifecycleCommand(id = "c1", name = "命令", command = "echo")),
            taskTemplates = listOf(TaskTemplate(id = "tpl", name = "模板")),
            activeTaskTemplateId = "tpl",
            terminalFontSize = 18,
            agentChatBackground = "local-only-background.png",
        )
        val payload = TaskRpcPayloads.settingsPayload(next, current)
        assertFalse(payload.containsKey("lifecycleCommands"))
        assertFalse(payload.containsKey("lifecycleChains"))
        assertFalse(payload.containsKey("lifecyclePresets"))
        assertFalse(payload.containsKey("defaultLifecyclePresetId"))
        assertEquals("/new-workspace", (payload["workspaceRoot"] as JsonPrimitive).content)
        assertEquals(18, (payload["terminalFontSize"] as JsonPrimitive).content.toInt())
        assertTrue(payload["remoteAccessEnabled"] as JsonPrimitive == JsonPrimitive(true))
        assertTrue(payload["remoteAccessPort"] as JsonPrimitive == JsonPrimitive(18766))
        assertEquals("https://taskai.example.com", (payload["remoteAccessPublicOrigin"] as JsonPrimitive).content)
        assertEquals("server-background.png", (payload["agentChatBackground"] as JsonPrimitive).content)
        assertNotNull(payload["taskTemplates"])
        assertTrue((payload["taskTemplates"] as JsonArray).isNotEmpty())
        assertEquals("tpl", (payload["activeTaskTemplateId"] as JsonPrimitive).content)
    }

    @Test
    fun terminalShortcutEncodingProducesControlSequences() {
        assertEquals("abc", terminalShortcutData(TerminalShortcutStep(kind = "text", text = "abc")))
        assertEquals("\r", terminalShortcutData(TerminalShortcutStep(kind = "enter")))
        assertEquals("\u0003", terminalShortcutData(TerminalShortcutStep(kind = "key", key = "c", modifiers = listOf("ctrl"))))
        assertEquals("\u001b[A", terminalKeySequence("up", emptyList()))
        assertEquals("\u001b[A", terminalKeySequence("ArrowUp", emptyList()))
        assertEquals("\u001b[B", terminalKeySequence("arrowdown", emptyList()))
        assertEquals("\u001b[D", terminalKeySequence("arrowleft", emptyList()))
        assertEquals("\u001b[C", terminalKeySequence("arrowright", emptyList()))
        assertEquals("\t", terminalKeySequence("Tab", emptyList()))
        assertEquals("\u001b", terminalKeySequence("esc", emptyList()))
        assertEquals("\u001ba", terminalKeySequence("a", listOf("alt")))
        assertEquals("", terminalKeySequence("unknown", emptyList()))
    }

    @Test
    fun attachmentValidatorEnforcesLimitAndFallbackMediaType() {
        assertNull(AttachmentValidator.errorForSize("photo.png", AttachmentValidator.MAX_ATTACHMENT_SIZE))
        assertTrue(AttachmentValidator.errorForSize("big.bin", AttachmentValidator.MAX_ATTACHMENT_SIZE + 1)!!.contains("20MB"))
        assertEquals("application/octet-stream", AttachmentValidator.mediaTypeOrFallback(null))
        assertEquals("application/octet-stream", AttachmentValidator.mediaTypeOrFallback(" "))
        assertEquals("image/png", AttachmentValidator.mediaTypeOrFallback("image/png"))
    }

    @Test
    fun withAgentMessageIdAttachesToFirstTextPartOnly() {
        val parts = listOf(
            AgentInputPart(type = "text", text = "hello"),
            AgentInputPart(type = "attachment", attachmentId = "a1"),
        )
        val withId = TaskRpcPayloads.withAgentMessageId(parts, "user-1")
        assertEquals("user-1", withId[0].messageId)
        assertNull(withId[1].messageId)

        val existing = listOf(AgentInputPart(type = "text", text = "hello", messageId = "keep-me"))
        assertEquals("keep-me", TaskRpcPayloads.withAgentMessageId(existing, "user-1")[0].messageId)

        val empty = TaskRpcPayloads.withAgentMessageId(emptyList(), "user-2")
        assertEquals(1, empty.size)
        assertEquals("user-2", empty.single().messageId)
    }
}
