package com.taskai.remote.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SettingsUtilsTest {
    @Test
    fun normalizesAgentChatDisplayStyle() {
        assertEquals("detailed", normalizeAgentChatDisplayStyle("detailed"))
        assertEquals("compact", normalizeAgentChatDisplayStyle("compact"))
        assertEquals("", normalizeAgentChatDisplayStyle(""))
        assertEquals("", normalizeAgentChatDisplayStyle("unknown"))
        assertEquals("detailed", resolvedAgentChatDisplayStyle(null))
        assertEquals("compact", resolvedAgentChatDisplayStyle("compact"))
    }

    @Test
    fun normalizesTerminalFontSize() {
        assertEquals(13, normalizeTerminalFontSize(0))
        assertEquals(13, normalizeTerminalFontSize(null))
        assertEquals(10, normalizeTerminalFontSize(8))
        assertEquals(24, normalizeTerminalFontSize(30))
        assertEquals(16, normalizeTerminalFontSize(16))
    }

    @Test
    fun normalizesTerminalThemeColorsAndSelectionAlpha() {
        val theme = normalizeTerminalTheme(
            TerminalTheme(
                background = "#abcdef",
                foreground = "bad",
                selectionBackground = "#11223380",
                brightWhite = "#aabbcc",
            ),
        )
        assertEquals("#ABCDEF", theme.background)
        assertEquals(TerminalTheme().foreground, theme.foreground)
        assertEquals("#11223380", theme.selectionBackground)
        assertEquals("#AABBCC", theme.brightWhite)
        assertEquals(50, terminalThemeSelectionOpacity(theme))

        val updated = terminalThemeWithSelectionOpacity(theme, 100)
        assertEquals("#112233FF", updated.selectionBackground)
        val half = terminalThemeWithSelectionOpacity(updated, 50)
        assertEquals("#11223380", half.selectionBackground)
        val recolored = terminalThemeWithSelectionBaseColor(half, "#445566")
        assertEquals("#44556680", recolored.selectionBackground)
        assertTrue(parseTerminalColor("#11223380").alpha < 1f)
    }

    @Test
    fun updatesIndividualThemeColor() {
        val theme = TerminalTheme()
        assertEquals("#123456", updateTerminalThemeColor(theme, "cursor", "#123456").cursor)
        assertEquals("#654321", updateTerminalThemeColor(theme, "brightCyan", "#654321").brightCyan)
    }
}
