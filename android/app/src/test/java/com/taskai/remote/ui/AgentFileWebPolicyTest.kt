package com.taskai.remote.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AgentFileWebPolicyTest {
    private val baseUrl = "https://example.com"
    private val previewUrl = "/api/v1/agent-files/task-1/sub/demo.html"

    @Test
    fun mapsRootAndRelativeResourcesToPreviewDirectory() {
        assertEquals(
            "https://example.com/api/v1/agent-files/task-1/sub/preview.css",
            AgentFileWebPolicy.mapResourceRequest(previewUrl, "https://example.com/preview.css", baseUrl),
        )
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
    fun navigationOnlyAllowedOnPreviewUrl() {
        assertTrue(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://example.com/api/v1/agent-files/task-1/sub/demo.html", baseUrl))
        assertFalse(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://example.com/api/v1/agent-files/task-1/sub/other.html", baseUrl))
        assertFalse(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://example.com/api/remote/v1/auth/me", baseUrl))
        assertFalse(AgentFileWebPolicy.isAllowedNavigation(previewUrl, "https://evil.example/demo.html", baseUrl))
        assertNotNull(AgentFileWebPolicy.resolvePreviewUrl(previewUrl, baseUrl))
    }
}
