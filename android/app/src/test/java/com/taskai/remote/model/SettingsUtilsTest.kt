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

    @Test
    fun extractsAndAppliesLocalAppearanceWithoutServerFields() {
        val server = SettingsRecord(
            workspaceRoot = "/srv/workspaces",
            colorScheme = "dark",
            agentChatDisplayStyle = "compact",
            terminalFontFamily = " Fira Code ",
            terminalFontSize = 18,
            terminalTheme = TerminalTheme(background = "#123456"),
        )
        val appearance = localAppearanceFromSettings(server)

        assertEquals("dark", appearance.colorScheme)
        assertEquals("compact", appearance.agentChatDisplayStyle)
        assertEquals("Fira Code", appearance.terminalFontFamily)
        assertEquals(18, appearance.terminalFontSize)
        assertEquals("#123456", appearance.terminalTheme.background)

        val shared = SettingsRecord(
            workspaceRoot = "/srv/workspaces",
            colorScheme = "light",
            agentChatDisplayStyle = "",
            terminalFontSize = 13,
        )
        val merged = applyLocalAppearance(shared, appearance)

        assertEquals("/srv/workspaces", merged.workspaceRoot)
        assertEquals("dark", merged.colorScheme)
        assertEquals("compact", merged.agentChatDisplayStyle)
        assertEquals("Fira Code", merged.terminalFontFamily)
        assertEquals(18, merged.terminalFontSize)
        assertEquals("#123456", merged.terminalTheme.background)
    }

    @Test
    fun normalizesInvalidLocalAppearance() {
        val appearance = normalizeLocalAppearance(
            LocalAppearance(
                colorScheme = "system",
                agentChatDisplayStyle = "weird",
                terminalFontFamily = "  ",
                terminalFontSize = 99,
                terminalTheme = TerminalTheme(background = "bad"),
            ),
        )

        assertEquals("light", appearance.colorScheme)
        assertEquals("", appearance.agentChatDisplayStyle)
        assertEquals("", appearance.terminalFontFamily)
        assertEquals(24, appearance.terminalFontSize)
        assertEquals(TerminalTheme().background, appearance.terminalTheme.background)
    }
}
