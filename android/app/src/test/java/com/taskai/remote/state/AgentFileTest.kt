package com.taskai.remote.state

import com.taskai.remote.model.AgentFileLink
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

class AgentFileTest {
    @Test
    fun localTargetClassificationAndNormalization() {
        assertTrue(isLocalAgentFileTarget("report.pdf"))
        assertTrue(isLocalAgentFileTarget("/tmp/demo.png"))
        assertTrue(isLocalAgentFileTarget("file:///tmp/demo.html"))
        assertTrue(isLocalAgentFileTarget("<C:\\tmp\\demo.png>"))
        assertTrue(isLocalAgentFileTarget("<my file.png>"))
        assertFalse(isLocalAgentFileTarget("https://example.com/demo.png"))
        assertFalse(isLocalAgentFileTarget("mailto:a@example.com"))
        assertFalse(isLocalAgentFileTarget("javascript:alert(1)"))
        assertFalse(isLocalAgentFileTarget("data:image/png;base64,AA=="))
        assertFalse(isLocalAgentFileTarget("#section"))
        assertEquals("my file.png", normalizeAgentFileTarget("<my file.png>"))
        assertEquals("截图.png", normalizeAgentFileTarget("%E6%88%AA%E5%9B%BE.png"))
    }

    @Test
    fun cacheReusesResolvedLinksAndImageBytes() = runBlocking {
        val cache = AgentFileCache()
        val resolveCalls = AtomicInteger(0)
        val loader: suspend (String) -> AgentFileLink = { target ->
            resolveCalls.incrementAndGet()
            AgentFileLink(kind = "image", name = target, path = target, url = "/api/v1/agent-files/t1/$target", size = 3)
        }
        val first = cache.resolve("t1", "a.png", loader)
        val second = cache.resolve("t1", "<a.png>", loader)
        assertEquals(first, second)
        assertEquals(1, resolveCalls.get())
        assertNotNull(cache.cachedLink("t1", "a.png"))
        assertEquals(first, cache.cachedLink("t1", "a.png"))

        val imageCalls = AtomicInteger(0)
        val bytesLoader: suspend () -> ByteArray = {
            imageCalls.incrementAndGet()
            byteArrayOf(1, 2, 3)
        }
        val bytes1 = cache.image(first.url, bytesLoader)
        val bytes2 = cache.image(first.url, bytesLoader)
        assertTrue(bytes1.contentEquals(byteArrayOf(1, 2, 3)))
        assertTrue(bytes2.contentEquals(byteArrayOf(1, 2, 3)))
        assertEquals(1, imageCalls.get())
        assertNotNull(cache.cachedImage(first.url))

        cache.clear()
        assertNull(cache.cachedLink("t1", "a.png"))
        assertNull(cache.cachedImage(first.url))
    }

    @Test
    fun downloadFileNameDeduplicatesAndSanitizes() {
        assertEquals("report.pdf", uniqueDownloadFileName("report.pdf", emptySet()))
        assertEquals("report (1).pdf", uniqueDownloadFileName("report.pdf", setOf("report.pdf")))
        assertEquals("report (2).pdf", uniqueDownloadFileName("report.pdf", setOf("report.pdf", "report (1).pdf")))
        assertEquals("noext (1)", uniqueDownloadFileName("noext", setOf("noext")))
        assertEquals("download", sanitizeDownloadFileName("   "))
        assertEquals("file.txt", sanitizeDownloadFileName("dir/file.txt"))
        assertEquals("a_b.txt", sanitizeDownloadFileName("a:b.txt"))
        assertEquals("image/png", agentFileMimeType("a.PNG"))
        assertEquals("text/html", agentFileMimeType("page.html"))
        assertEquals("application/pdf", agentFileMimeType("report.pdf"))
    }
}
