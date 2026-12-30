package com.taskai.remote.state

import com.taskai.remote.model.AgentEvent
import com.taskai.remote.model.AgentTimelinePage
import com.taskai.remote.model.AgentTimelineTurn
import com.taskai.remote.net.RemoteException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class TimelineLoadTest {
    @Test fun lateResultCannotReplaceSubsequentTransfer() {
        val loads = mutableMapOf<String, TimelineLoad>()
        val initial = loads.beginTimelineLoad("s", "compact")!!
        assertNull(loads.beginTimelineLoad("s", "compact"))
        loads.remove("s")
        val current = loads.beginTimelineLoad("s", "compact")!!
        assertNotSame(initial, current)
        assertFalse(loads.remove("s", initial))
        assertSame(current, loads["s"])
    }

    @Test fun pendingEventsFollowSnapshotOnlyOnce() {
        val load = TimelineLoad("compact")
        load.events.addAll(listOf(20L, 21L, 21L).map { AgentEvent(seq = it) })
        assertEquals(listOf(21L), load.after(20, 17).map { it.seq })
        assertTrue(runCatching { load.after(20, 22) }.isFailure)
        load.events.add(AgentEvent(seq = 23L))
        assertTrue(runCatching { load.after(20, 17) }.isFailure)
        assertTrue(load.after(23, 17).isEmpty())
    }

    @Test fun failureEndsLoadingAndManualRetryRestoresConversation() = runBlocking {
        var attempts = 0
        val loading = createEmptyTimelineState().copy(loading = true)
        val failure = runCatching {
            readTimelinePage {
                attempts++
                throw RemoteException(0, "network_error", "网络中断")
            }
        }.exceptionOrNull()!!
        val failed = loading.loadFailed(failure.message.orEmpty())
        assertEquals(2, attempts)
        assertFalse(failed.loading)
        assertEquals("网络中断", failed.error)
        val page = readTimelinePage { AgentTimelinePage(turns = listOf(AgentTimelineTurn(id = "original"))) }
        val restored = applyTimelinePage(failed, page, failed.view)
        assertNull(restored.error)
        assertEquals("original", restored.loadFailed("失败").turns.single().id)
    }

    @Test fun emptySuccessAndOwnershipLossAreDistinct() = runBlocking {
        val state = createEmptyTimelineState()
        val empty = applyTimelinePage(state, readTimelinePage { AgentTimelinePage() }, state.view)
        assertTrue(empty.loaded && !empty.loading && empty.error == null && empty.turns.isEmpty())
        var attempts = 0
        val failure = runCatching {
            readTimelinePage {
                attempts++
                throw RemoteException(403, "session_not_owned", "已转移")
            }
        }.exceptionOrNull()
        assertEquals(1, attempts)
        assertEquals("已转移", failure?.message)
    }
}
