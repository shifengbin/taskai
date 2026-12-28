package com.taskai.remote.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import okhttp3.HttpUrl.Companion.toHttpUrl

class AgentFileWebPolicyTest {
    private val baseUrl = "https://example.com"
    private val previewUrl = "/api/v1/agent-files/task-1/sub/demo.html"

    @Test
    fun mapsRootAndRelativeResourcesToPreviewDirectory() {
        val rootMapped = AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://example.com/communication/live.js?v=1", baseUrl)
        val rootUrl = rootMapped?.toHttpUrl()
        assertNotNull(rootUrl)
        assertEquals("/api/v1/agent-files/task-1/sub/demo.html", rootUrl!!.encodedPath)
        assertEquals("/communication/live.js", rootUrl.queryParameter("root"))
        assertEquals("1", rootUrl.queryParameter("v"))
        assertEquals(
            "https://example.com/api/v1/agent-files/task-1/sub/app.js?v=1",
            AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://example.com/api/v1/agent-files/task-1/sub/app.js?v=1", baseUrl),
        )
    }

    @Test
    fun blocksOtherTaskFilesApiAndExternalHosts() {
        assertNull(AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://example.com/api/remote/v1/rpc/ListTasks", baseUrl))
        assertNull(AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://example.com/api/v1/agent-files/task-2/secret.txt", baseUrl))
        assertNull(AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://example.com/api/v1/agent-files/task-1/other/secret.txt", baseUrl))
        assertNull(AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://evil.example/preview.css", baseUrl))
        assertNull(AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://example.com/api/v1/agent-files/task-1/sub/../secret.txt", baseUrl))
    }

    @Test
    fun allowsExternalHttpResourcesWithoutTreatingThemAsLocalPreviewFiles() {
        assertTrue(AgentFileWebPolicy.isExternalResourceRequest("https://cdn.example.com/app.js", baseUrl))
        assertTrue(AgentFileWebPolicy.isExternalResourceRequest("http://crmapi.example.com/data", baseUrl))
        assertFalse(AgentFileWebPolicy.isExternalResourceRequest("https://example.com/api/v1/agent-files/task-1/sub/demo.html", baseUrl))
        assertFalse(AgentFileWebPolicy.isExternalResourceRequest("file:///tmp/demo.html", baseUrl))
        assertFalse(AgentFileWebPolicy.isExternalResourceRequest("javascript:alert(1)", baseUrl))
    }

    @Test
    fun navigationOnlyAllowedOnPreviewUrl() {
        assertTrue(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://example.com/api/v1/agent-files/task-1/sub/demo.html", baseUrl))
        assertFalse(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://example.com/api/v1/agent-files/task-1/sub/other.html", baseUrl))
        assertFalse(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://example.com/api/remote/v1/auth/me", baseUrl))
        assertFalse(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://evil.example/demo.html", baseUrl))
        assertNotNull(AgentFileWebPolicy.resolvePreviewUrl(previewUrl, baseUrl))
    }
}
