package com.taskai.remote.ui

import com.taskai.remote.model.AgentChatItem
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.state.AgentSessionRecord
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CompactChatTest {
    private fun item(id: String, kind: String, text: String? = null, status: String? = null, diff: String? = null, input: JsonObject? = null) =
        AgentChatItem(id = id, kind = kind, text = text, status = status, diff = diff, input = input)

    @Test
    fun groupCompactActivityAggregatesConsecutiveReasoningAndTools() {
        val items = listOf(
            item("a1", "assistant", "回答"),
            item("r0", "reasoning", "   "),
            item("r1", "reasoning", "思考一"),
            item("t1", "tool", status = "completed"),
            item("t2", "tool", status = "running", diff = "@@\n+new"),
            item("a2", "assistant", "第二个回答"),
            item("u1", "user", "消息"),
            item("t3", "tool", status = "error"),
        )
        val entries = groupCompactAgentActivity(items)
        assertEquals(5, entries.size)
        assertTrue(entries[0] is CompactChatEntry.Item)
        val firstActivity = entries[1] as CompactChatEntry.Activity
        assertEquals(listOf("r1", "t1", "t2"), firstActivity.steps.map { it.id })
        assertEquals("compact-activity-r1", firstActivity.key)
        assertEquals("a2", (entries[2] as CompactChatEntry.Item).item.id)
        assertEquals("u1", (entries[3] as CompactChatEntry.Item).item.id)
        val trailing = entries[4] as CompactChatEntry.Activity
        assertEquals(listOf("t3"), trailing.steps.map { it.id })
    }

    @Test
    fun groupCompactActivityTrailingToolBecomesOwnActivity() {
        val entries = groupCompactAgentActivity(
            listOf(item("a1", "assistant", "回答"), item("t1", "tool", status = "running")),
        )
        assertEquals(2, entries.size)
        val activity = entries[1] as CompactChatEntry.Activity
        assertEquals(listOf("t1"), activity.steps.map { it.id })
    }

    @Test
    fun toolExecutionSummaryPrefersDescriptionThenCommandThenTitle() {
        val described = item(
            "t1", "tool",
            input = buildJsonObject { put("description", JsonPrimitive("运行测试")) },
        )
        assertEquals("运行测试", compactToolExecutionSummary(described))

        val command = item(
            "t2", "tool",
            input = buildJsonObject { put("command", JsonPrimitive("go test ./...")) },
        )
        assertEquals("go test ./...", compactToolExecutionSummary(command))

        val title = item("t3", "tool", text = null).copy(title = "bash")
        assertEquals("bash", compactToolExecutionSummary(title))
        assertEquals("工具", compactToolExecutionSummary(item("t4", "tool")))
    }

    @Test
    fun diffParsingAndCountsMatchWebRules() {
        val diff = """
            diff --git a/a.txt b/a.txt
            --- a/a.txt
            +++ b/a.txt
            @@ -1,2 +1,2 @@
             context
            -old line
            +new line
            +second new
        """.trimIndent()
        val lines = compactDiffLines(diff)
        assertEquals("header", lines[1].kind)
        assertEquals("hunk", lines[3].kind)
        assertEquals("context", lines[4].kind)
        assertEquals("del", lines[5].kind)
        assertEquals("add", lines[6].kind)
        assertEquals(2 to 1, compactDiffCounts(lines))
    }

    @Test
    fun compactDurationFormattingMatchesWeb() {
        assertEquals("0 秒", formatCompactDuration(0))
        assertEquals("59 秒", formatCompactDuration(59_400))
        assertEquals("1 分 00 秒", formatCompactDuration(60_000))
        assertEquals("2 分 05 秒", formatCompactDuration(125_000))
    }

    @Test
    fun sessionStatusAndAvatarMoodFollowSessionState() {
        val idle = AgentSessionRecord(AgentSessionInfo(id = "s1", taskId = "t1", state = "idle", effort = ""))
        assertEquals("空闲", agentSessionStatusLabel(idle))
        assertEquals("idle", compactAvatarMood(idle))

        val working = idle.copy(info = idle.info.copy(state = "working"), status = "working")
        assertEquals("正在执行", agentSessionStatusLabel(working))
        assertEquals("working", compactAvatarMood(working))

        val waiting = working.copy(status = "question")
        assertEquals("waiting", compactAvatarMood(waiting))

        val exited = idle.copy(info = idle.info.copy(state = "exited"))
        assertEquals("已退出", agentSessionStatusLabel(exited))
        assertEquals("failed", compactAvatarMood(exited))

        val withRef = idle.copy(info = idle.info.copy(sessionRef = "abcdef1234567890"))
        assertEquals("会话 abcdef12…", agentSessionStatusLabel(withRef))
    }

    @Test
    fun compactPaletteHasLightAndDarkTokens() {
        assertTrue(!CompactPalette.Light.isDark)
        assertTrue(CompactPalette.Dark.isDark)
        assertEquals(CompactPalette.Light.bgCanvas, CompactPalette.of(false).bgCanvas)
        assertEquals(CompactPalette.Dark.bgCanvas, CompactPalette.of(true).bgCanvas)
        assertEquals(CompactPalette.Dark.accent, CompactPalette.Light.accent)
    }
}
