package com.taskai.remote.state

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import com.taskai.remote.model.SessionCatalogEntry
import org.junit.Test

class AgentOpenSessionsTest {
    @Test
    fun sameOpenAgentMatchesRuntimeIdOrNativeRef() {
        val base = OpenAgentState("t1", "s1", "claude", "ref-1")
        assertTrue(sameOpenAgent(base, base.copy(sessionRef = "ref-2")))
        assertTrue(sameOpenAgent(base, base.copy(sessionId = "s2", alias = "新别名")))
        assertFalse(sameOpenAgent(base, OpenAgentState("t1", "s2", "claude", "ref-2")))
        assertFalse(sameOpenAgent(base, OpenAgentState("t2", "s1", "claude", "ref-1")))
    }

    @Test
    fun matchesOpenAgentUsesTaskAgentAndEitherSessionId() {
        val open = OpenAgentState("t1", "s1", "codex", "ref-1")
        assertTrue(matchesOpenAgent(open, "t1", "s1", "ref-1", "codex"))
        assertTrue(matchesOpenAgent(open, "t1", "s2", "ref-1"))
        assertTrue(matchesOpenAgent(open, "t1", "s1", null, "codex"))
        assertFalse(matchesOpenAgent(open, "t1", "s1", "ref-1", "claude"))
        assertFalse(matchesOpenAgent(open, "t2", "s1", "ref-1"))
        assertFalse(matchesOpenAgent(open, "t1", "s2", "ref-2"))
    }

    @Test
    fun normalizeOpenAgentsKeepsLatestDuplicateAndDropsCompletedTasks() {
        val old = OpenAgentState("t1", "s1", "claude", "ref-1", command = "claude")
        val latest = OpenAgentState("t1", "s2", "claude", "ref-1", alias = "最新", command = "claude")
        val other = OpenAgentState("t2", "s3", "codex", "ref-3")
        val completed = OpenAgentState("t3", "s4", "claude", "ref-4")
        val normalized = normalizeOpenAgents(listOf(old, latest, other, completed), setOf("t3"))
        assertEquals(listOf(latest, other), normalized)
    }

    @Test
    fun matchesOpenAgentPageMatchesClosedSessionByRef() {
        val page = LastPageState(
            kind = "agent",
            taskId = "t1",
            agentSessionId = "old-id",
            agent = "claude",
            sessionRef = "ref-1",
            listAware = true,
        )
        assertTrue(matchesOpenAgentPage(page, "t1", "new-id", "ref-1", "claude"))
        assertTrue(matchesOpenAgentPage(page, "t1", "old-id", null, "claude"))
        assertFalse(matchesOpenAgentPage(page, "t1", "new-id", "ref-2", "claude"))
        assertFalse(matchesOpenAgentPage(page, "t2", "old-id", "ref-1", "claude"))
    }

    @Test
    fun lostOwnershipIdsOnlyContainSessionsPresentInCatalogAsNotOwned() {
        val catalog = listOf(
            SessionCatalogEntry(kind = "agent", taskId = "t1", sessionId = "s1", owned = false),
            SessionCatalogEntry(kind = "agent", taskId = "t1", sessionId = "s2", owned = true),
            SessionCatalogEntry(kind = "terminal", taskId = "t1", sessionId = "s3", owned = false),
        )
        assertEquals(setOf("s1"), lostOwnershipAgentSessionIds(setOf("s1", "s2", "s3", "s4"), catalog))
    }
}
