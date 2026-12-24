package com.taskai.remote.state

import com.taskai.remote.model.TerminalShortcutStep

/** 把终端快捷键配置转换为发送给 PTY 的控制序列。 */
fun terminalShortcutData(step: TerminalShortcutStep): String {
    return when (step.kind) {
        "text" -> step.text.orEmpty()
        "enter" -> "\r"
        "key" -> terminalKeySequence(step.key.orEmpty(), step.modifiers.orEmpty())
        else -> ""
    }
}

/** 把按键名和修饰键转换为终端控制序列。 */
fun terminalKeySequence(key: String, modifiers: List<String>): String {
    val normalized = key.trim().lowercase()
    val ctrl = modifiers.any { it.equals("ctrl", true) || it.equals("control", true) }
    val alt = modifiers.any { it.equals("alt", true) || it.equals("option", true) }
    val meta = modifiers.any { it.equals("meta", true) || it.equals("cmd", true) || it.equals("command", true) }
    val base = when (normalized) {
        "escape", "esc" -> "\u001b"
        "tab" -> "\t"
        "enter", "return" -> "\r"
        "backspace" -> "\u007f"
        "delete", "del" -> "\u001b[3~"
        "arrowup", "up" -> "\u001b[A"
        "arrowdown", "down" -> "\u001b[B"
        "arrowright", "right" -> "\u001b[C"
        "arrowleft", "left" -> "\u001b[D"
        "home" -> "\u001b[H"
        "end" -> "\u001b[F"
        "pageup" -> "\u001b[5~"
        "pagedown" -> "\u001b[6~"
        "space" -> " "
        else -> {
            if (normalized.length == 1) {
                val ch = normalized[0]
                when {
                    ctrl && ch in 'a'..'z' -> (ch.code - 96).toChar().toString()
                    ctrl && ch == '[' -> "\u001b"
                    ctrl && (ch == ']' || ch == '\\') -> "\u001c"
                    else -> ch.toString()
                }
            } else ""
        }
    }
    if (base.isEmpty()) return ""
    if (alt || meta) return "\u001b$base"
    return base
}
