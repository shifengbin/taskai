package com.taskai.remote.model

import androidx.compose.ui.graphics.Color

/** 空值或未知值表示用户尚未选择会话界面样式。 */
fun normalizeAgentChatDisplayStyle(value: String?): String =
    if (value == "detailed" || value == "compact") value else ""

/** 颜色方案只接受浅色和深色，其他值回退为浅色。 */
fun normalizeColorScheme(value: String?): String =
    if (value == "dark") "dark" else "light"

/** 归一化仅属于安卓本机的显示外观。 */
fun normalizeLocalAppearance(appearance: LocalAppearance): LocalAppearance = LocalAppearance(
    colorScheme = normalizeColorScheme(appearance.colorScheme),
    agentChatDisplayStyle = normalizeAgentChatDisplayStyle(appearance.agentChatDisplayStyle),
    terminalFontFamily = appearance.terminalFontFamily.trim(),
    terminalFontSize = normalizeTerminalFontSize(appearance.terminalFontSize),
    terminalTheme = normalizeTerminalTheme(appearance.terminalTheme),
)

/** 从包含设置中提取安卓本机显示外观。 */
fun localAppearanceFromSettings(settings: SettingsRecord): LocalAppearance = normalizeLocalAppearance(
    LocalAppearance(
        colorScheme = settings.colorScheme,
        agentChatDisplayStyle = settings.agentChatDisplayStyle,
        terminalFontFamily = settings.terminalFontFamily,
        terminalFontSize = settings.terminalFontSize,
        terminalTheme = settings.terminalTheme,
    ),
)

/** 把安卓本机显示外观合并到服务端共享设置上。 */
fun applyLocalAppearance(settings: SettingsRecord, appearance: LocalAppearance): SettingsRecord {
    val normalized = normalizeLocalAppearance(appearance)
    return settings.copy(
        colorScheme = normalized.colorScheme,
        agentChatDisplayStyle = normalized.agentChatDisplayStyle,
        terminalFontFamily = normalized.terminalFontFamily,
        terminalFontSize = normalized.terminalFontSize,
        terminalTheme = normalized.terminalTheme,
    )
}

/** 聊天窗口实际渲染使用的样式，未选择或未知值按详细处理。 */
fun resolvedAgentChatDisplayStyle(value: String?): String =
    normalizeAgentChatDisplayStyle(value).ifEmpty { "detailed" }

fun normalizeTerminalFontSize(value: Int?): Int = when {
    value == null || value == 0 -> 13
    else -> value.coerceIn(10, 24)
}

private fun normalizeThemeColor(value: String?, fallback: String, allowAlpha: Boolean = false): String {
    val normalized = value?.trim()?.uppercase().orEmpty()
    val pattern = if (allowAlpha) Regex("^#([0-9A-F]{6}|[0-9A-F]{8})$") else Regex("^#[0-9A-F]{6}$")
    return if (pattern.matches(normalized)) normalized else fallback
}

fun normalizeTerminalTheme(theme: TerminalTheme?): TerminalTheme {
    val fallback = TerminalTheme()
    if (theme == null) return fallback
    return TerminalTheme(
        background = normalizeThemeColor(theme.background, fallback.background),
        foreground = normalizeThemeColor(theme.foreground, fallback.foreground),
        cursor = normalizeThemeColor(theme.cursor, fallback.cursor),
        cursorAccent = normalizeThemeColor(theme.cursorAccent, fallback.cursorAccent),
        selectionBackground = normalizeThemeColor(theme.selectionBackground, fallback.selectionBackground, allowAlpha = true),
        selectionForeground = normalizeThemeColor(theme.selectionForeground, fallback.selectionForeground),
        black = normalizeThemeColor(theme.black, fallback.black),
        red = normalizeThemeColor(theme.red, fallback.red),
        green = normalizeThemeColor(theme.green, fallback.green),
        yellow = normalizeThemeColor(theme.yellow, fallback.yellow),
        blue = normalizeThemeColor(theme.blue, fallback.blue),
        magenta = normalizeThemeColor(theme.magenta, fallback.magenta),
        cyan = normalizeThemeColor(theme.cyan, fallback.cyan),
        white = normalizeThemeColor(theme.white, fallback.white),
        brightBlack = normalizeThemeColor(theme.brightBlack, fallback.brightBlack),
        brightRed = normalizeThemeColor(theme.brightRed, fallback.brightRed),
        brightGreen = normalizeThemeColor(theme.brightGreen, fallback.brightGreen),
        brightYellow = normalizeThemeColor(theme.brightYellow, fallback.brightYellow),
        brightBlue = normalizeThemeColor(theme.brightBlue, fallback.brightBlue),
        brightMagenta = normalizeThemeColor(theme.brightMagenta, fallback.brightMagenta),
        brightCyan = normalizeThemeColor(theme.brightCyan, fallback.brightCyan),
        brightWhite = normalizeThemeColor(theme.brightWhite, fallback.brightWhite),
    )
}

fun normalizeSettingsRecord(settings: SettingsRecord): SettingsRecord = settings.copy(
    agentChatDisplayStyle = normalizeAgentChatDisplayStyle(settings.agentChatDisplayStyle),
    terminalTheme = normalizeTerminalTheme(settings.terminalTheme),
    terminalFontSize = normalizeTerminalFontSize(settings.terminalFontSize),
    shellPath = settings.shellPath.trim(),
)

fun terminalThemeSelectionOpacity(theme: TerminalTheme): Int {
    val normalized = normalizeTerminalTheme(theme)
    val alpha = if (normalized.selectionBackground.length == 9) {
        normalized.selectionBackground.substring(7, 9).toInt(16)
    } else 255
    return Math.round(alpha / 255f * 100f)
}

fun terminalThemeWithSelectionOpacity(theme: TerminalTheme, opacity: Int): TerminalTheme {
    val normalizedTheme = normalizeTerminalTheme(theme)
    val normalizedOpacity = opacity.coerceIn(0, 100)
    val alpha = Math.round(normalizedOpacity / 100f * 255f).toString(16).uppercase().padStart(2, '0')
    return normalizedTheme.copy(selectionBackground = normalizedTheme.selectionBackground.take(7) + alpha)
}

fun terminalThemeSelectionBaseColor(theme: TerminalTheme): String =
    normalizeTerminalTheme(theme).selectionBackground.take(7)

fun terminalThemeWithSelectionBaseColor(theme: TerminalTheme, color: String): TerminalTheme {
    val normalizedTheme = normalizeTerminalTheme(theme)
    val suffix = normalizedTheme.selectionBackground.takeIf { it.length == 9 }?.substring(7, 9) ?: "FF"
    val base = normalizeThemeColor(color, normalizedTheme.selectionBackground.take(7))
    return normalizedTheme.copy(selectionBackground = base + suffix)
}

fun updateTerminalThemeColor(theme: TerminalTheme, key: String, value: String): TerminalTheme = when (key) {
    "background" -> theme.copy(background = value)
    "foreground" -> theme.copy(foreground = value)
    "cursor" -> theme.copy(cursor = value)
    "cursorAccent" -> theme.copy(cursorAccent = value)
    "selectionForeground" -> theme.copy(selectionForeground = value)
    "black" -> theme.copy(black = value)
    "red" -> theme.copy(red = value)
    "green" -> theme.copy(green = value)
    "yellow" -> theme.copy(yellow = value)
    "blue" -> theme.copy(blue = value)
    "magenta" -> theme.copy(magenta = value)
    "cyan" -> theme.copy(cyan = value)
    "white" -> theme.copy(white = value)
    "brightBlack" -> theme.copy(brightBlack = value)
    "brightRed" -> theme.copy(brightRed = value)
    "brightGreen" -> theme.copy(brightGreen = value)
    "brightYellow" -> theme.copy(brightYellow = value)
    "brightBlue" -> theme.copy(brightBlue = value)
    "brightMagenta" -> theme.copy(brightMagenta = value)
    "brightCyan" -> theme.copy(brightCyan = value)
    "brightWhite" -> theme.copy(brightWhite = value)
    else -> theme
}

/** 解析终端配色，支持 #RRGGBB 与 #RRGGBBAA。 */
fun parseTerminalColor(hex: String?, fallback: Color = Color(0xFF070A16)): Color {
    val value = hex?.trim()?.removePrefix("#").orEmpty()
    if (value.length != 6 && value.length != 8) return fallback
    return try {
        val parsed = value.toLong(16)
        if (value.length == 6) Color(0xFF000000 or parsed) else Color(parsed)
    } catch (_: Exception) {
        fallback
    }
}
