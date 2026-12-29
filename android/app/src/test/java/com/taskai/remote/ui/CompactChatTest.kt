package com.taskai.remote.ui

import com.taskai.remote.model.AgentFileChangesSummary
import com.taskai.remote.model.AgentLatestStep
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentStepsSummary
import com.taskai.remote.model.AgentTimelineEntry
import com.taskai.remote.model.AgentTimelineTurn
import com.taskai.remote.state.AgentSessionRecord
import com.taskai.remote.state.AgentStepDetailState
import com.taskai.remote.state.AgentTimelineState
import com.taskai.remote.state.applyStepDetailPage
import com.taskai.remote.model.AgentDetailPage
import com.taskai.remote.model.AgentTimelineStepDetail
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CompactChatTest {
    @Test
    fun diffParsingSplitsHeadersHunksAndChanges() {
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
        assertEquals(2, lines.count { it.kind == "add" })
        assertEquals(1, lines.count { it.kind == "del" })
    }

    @Test
    fun compactDurationFormattingMatchesWeb() {
        assertEquals("0 秒", formatCompactDuration(0))
        assertEquals("59 秒", formatCompactDuration(59_400))
        assertEquals("1 分 00 秒", formatCompactDuration(60_000))
        assertEquals("2 分 05 秒", formatCompactDuration(125_000))
    }

    @Test
    fun compactSummaryVisibilityMatchesRunningAndCompletedRules() {
        val user = AgentTimelineEntry(id = "u1", kind = "user", text = "你好")
        val runningEmpty = AgentTimelineTurn(id = "t1", status = "running", entries = listOf(user))
        assertTrue(compactShowRunningActivity(runningEmpty, true))
        assertFalse(compactShowRunningActivity(runningEmpty, false))
        assertFalse(compactShowRunningActivity(runningEmpty.copy(entries = emptyList()), true))
        val runningWithSteps = runningEmpty.copy(stepsSummary = AgentStepsSummary(stepCount = 2, status = "running"))
        assertTrue(compactShowRunningActivity(runningWithSteps, false))
        assertFalse(compactShowCompletedSummary(runningWithSteps))

        val completedEmpty = AgentTimelineTurn(id = "t2", status = "completed", entries = listOf(user))
        assertFalse(compactShowCompletedSummary(completedEmpty))
        assertTrue(compactShowCompletedSummary(completedEmpty.copy(stepsSummary = AgentStepsSummary(stepCount = 1))))
        assertTrue(
            compactShowCompletedSummary(
                completedEmpty.copy(fileChanges = AgentFileChangesSummary(fileCount = 1, additions = 2, deletions = 1)),
            ),
        )
    }

    @Test
    fun compactActivityTextFollowsLatestStepState() {
        assertEquals("思考中…", compactActivityText(null))
        assertEquals(
            "先检查目录结构",
            compactActivityText(AgentStepsSummary(latestStep = AgentLatestStep(kind = "reasoning", title = "先检查目录结构", status = "running"))),
        )
        assertEquals(
            "思考中…",
            compactActivityText(AgentStepsSummary(latestStep = AgentLatestStep(kind = "reasoning", title = "", status = "running"))),
        )
        assertEquals(
            "正在执行：go test ./...",
            compactActivityText(AgentStepsSummary(latestStep = AgentLatestStep(kind = "tool", title = "go test ./...", status = "running"))),
        )
        assertEquals(
            "正在分析刚才的工具结果…",
            compactActivityText(AgentStepsSummary(latestStep = AgentLatestStep(kind = "tool", title = "ls", status = "success"))),
        )
        assertEquals(
            "一个工具步骤失败；正在查看结果并决定下一步尝试什么…",
            compactActivityText(AgentStepsSummary(latestStep = AgentLatestStep(kind = "tool", title = "ls", status = "error"))),
        )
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
    fun stepDetailRetryAndContinuationStatesAreIndependentPerStep() {
        val state = AgentTimelineState()
            .copy(stepDetails = mapOf("s1" to AgentStepDetailState(loading = true), "s2" to AgentStepDetailState(error = "加载失败")))
        assertTrue(state.stepDetails["s1"]?.loading == true)
        assertEquals("加载失败", state.stepDetails["s2"]?.error)

        val withDetail = applyStepDetailPage(
            state.copy(stepDetails = state.stepDetails + ("s1" to AgentStepDetailState(detail = AgentTimelineStepDetail(stepId = "s1", kind = "tool", output = "第一段"), nextCursor = "output:5", hasMore = true))),
            "s1",
            AgentDetailPage(detail = AgentTimelineStepDetail(stepId = "s1", kind = "tool", output = "第二段"), nextCursor = "", hasMore = false),
            "output:5",
        )
        assertEquals("第一段第二段", withDetail.stepDetails["s1"]?.detail?.output)
        assertEquals(false, withDetail.stepDetails["s1"]?.hasMore)
        assertEquals(false, withDetail.stepDetails["s1"]?.loading)
        assertEquals("加载失败", withDetail.stepDetails["s2"]?.error)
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
