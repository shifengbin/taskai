package com.taskai.remote.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PrivilegeDataTest {
    @Test
    fun decodesPrivilegeRequestAndResolvedEvents() {
        val request = AppJson.decodeFromString(
            PrivilegeRequestData.serializer(),
            """{"requestId":"req-1","command":"whoami","message":"请输入系统登录密码","error":"密码错误，请重试","taskId":"task-1","sessionId":"session-1","agent":"claude"}""",
        )
        assertEquals("req-1", request.requestId)
        assertEquals("whoami", request.command)
        assertEquals("密码错误，请重试", request.error)
        assertEquals("session-1", request.sessionId)

        val resolved = AppJson.decodeFromString(
            PrivilegeResolvedData.serializer(),
            """{"requestId":"req-1","cancelled":true,"error":"授权已取消"}""",
        )
        assertEquals("req-1", resolved.requestId)
        assertTrue(resolved.cancelled)
        assertFalse(resolved.error.isBlank())
    }
}
