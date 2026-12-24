package com.taskai.remote.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class TerminalAssetsTest {
    private fun asset(relative: String): File {
        val candidates = listOf(
            File("src/main/assets/terminal/$relative"),
            File("android/app/src/main/assets/terminal/$relative"),
        )
        return candidates.firstOrNull { it.exists() }
            ?: error("缺少终端本地资源: $relative")
    }

    @Test
    fun bundledTerminalAssetsExist() {
        assertTrue(asset("index.html").length() > 100)
        assertTrue(asset("terminal.js").length() > 100)
        assertTrue(asset("vendor/xterm.js").length() > 200_000)
        assertTrue(asset("vendor/xterm.css").length() > 1000)
        assertTrue(asset("vendor/addon-fit.js").length() > 500)
    }

    @Test
    fun terminalPageUsesLocalVendorAssetsOnly() {
        val html = asset("index.html").readText()
        assertTrue(html.contains("vendor/xterm.js"))
        assertTrue(html.contains("vendor/xterm.css"))
        assertTrue(html.contains("vendor/addon-fit.js"))
        assertFalse(html.contains("http://"))
        assertFalse(html.contains("https://"))

        val script = asset("terminal.js").readText()
        assertTrue(script.contains("window.TaskAITerminal"))
        assertTrue(script.contains("window.taskaiTerminal"))
        assertFalse(script.contains("http://"))
        assertFalse(script.contains("https://"))
        assertFalse(script.contains("XMLHttpRequest"))
        assertFalse(script.contains("fetch("))
    }
}
