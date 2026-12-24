package com.taskai.remote.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.taskai.remote.model.LifecycleCommand
import com.taskai.remote.model.LifecycleCommandChain
import com.taskai.remote.model.LifecycleCommandReference
import com.taskai.remote.model.LifecyclePreset
import com.taskai.remote.model.TaskMenuItem
import com.taskai.remote.model.TaskScript
import com.taskai.remote.model.TaskTemplate
import com.taskai.remote.model.TaskTemplateField
import com.taskai.remote.model.TerminalShortcut
import com.taskai.remote.model.TerminalShortcutStep
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

// ------------------------- 通用辅助 -------------------------

val LIFECYCLE_HOOK_IDS = listOf("beforeStart", "postStart", "beforeEnd", "postEnd", "updateTask")

fun lifecycleHooksCover(availableHooks: List<String>, requiredHooks: List<String>): Boolean =
    requiredHooks.all { it in availableHooks }

fun lifecycleHooksLabelText(hooks: List<String>): String {
    val labels = hooks.mapNotNull { hook ->
        LIFECYCLE_HOOK_IDS.firstOrNull { it == hook }?.let { lifecycleHookLabel(it) }
    }
    return labels.joinToString("、").ifBlank { "未设置" }
}

fun lifecycleChainAppliesTo(chain: LifecycleCommandChain, hook: String): Boolean =
    hook in chain.applicableHooks

fun lifecycleCommandAllowsChainArguments(command: LifecycleCommand?): Boolean =
    command?.chainArgumentMode != "disabled"

fun agentKindForCommand(command: String?): String? {
    val value = command?.trim()?.lowercase().orEmpty()
    if (value.isEmpty()) return null
    val basename = value.split('/', '\\').last().replace(Regex("\\.(exe|cmd|bat)$"), "")
    return if (basename == "claude" || basename == "codex") basename else null
}

fun isDetectedAgentMenuItemId(id: String): Boolean =
    id == "auto.agent.codex" || id == "auto.agent.claude"

fun cloneTaskMenuItem(item: TaskMenuItem): TaskMenuItem = item.copy(
    arguments = item.arguments?.toList(),
    beforeScript = item.beforeScript?.let { it.copy(arguments = it.arguments?.toList()) },
    afterScript = item.afterScript?.let { it.copy(arguments = it.arguments?.toList()) },
)

private fun splitLinesFiltered(text: String): List<String> =
    text.split('\n').map { it.trim() }.filter { it.isNotEmpty() }

private fun normalizeScript(script: String, arguments: String): TaskScript? {
    val path = script.trim()
    if (path.isEmpty()) return null
    val args = splitLinesFiltered(arguments)
    return if (args.isEmpty()) TaskScript(script = path) else TaskScript(script = path, arguments = args)
}

fun normalizeProgramName(value: String): String {
    val trimmed = value.trim()
    if (trimmed.isEmpty()) return ""
    val basename = trimmed.split('/', '\\').last()
    return basename.replace(Regex("\\.(exe|com)$", RegexOption.IGNORE_CASE), "").lowercase()
}

fun candidateProgramsForShortcuts(shellPath: String, menuItems: List<TaskMenuItem>): List<String> {
    val commands = listOf(shellPath) + menuItems
        .filter { it.kind == "command" && it.showTerminal }
        .mapNotNull { it.command }
    return commands.map { normalizeProgramName(it) }.filter { it.isNotEmpty() }.distinct()
}

// ------------------------- 终端快捷键编辑 -------------------------

private fun normalizeShortcutSteps(steps: List<TerminalShortcutStep>): List<TerminalShortcutStep> =
    steps.map { step ->
        if (step.kind == "enter") {
            TerminalShortcutStep(kind = "key", key = "Enter", modifiers = emptyList())
        } else if (step.kind == "key") {
            TerminalShortcutStep(kind = "key", key = step.key ?: "Enter", modifiers = step.modifiers.orEmpty())
        } else {
            TerminalShortcutStep(kind = "text", text = step.text.orEmpty())
        }
    }

@Composable
fun ShortcutEditorDialog(
    shortcut: TerminalShortcut,
    candidatePrograms: List<String>,
    onDismiss: () -> Unit,
    onSave: (TerminalShortcut) -> Unit,
) {
    var combo by remember(shortcut) { mutableStateOf(shortcut.shortcut) }
    val steps = remember(shortcut) {
        mutableStateListOf<TerminalShortcutStep>().apply { addAll(normalizeShortcutSteps(shortcut.steps)) }
    }
    val programs = remember(shortcut) {
        mutableStateListOf<String>().apply { addAll(shortcut.includePrograms.orEmpty()) }
    }
    var error by remember { mutableStateOf("") }
    val modifierOptions = listOf("Ctrl", "Alt", "Shift", "Command")

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (shortcut.id.isBlank()) "新增快捷键" else "编辑快捷键") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(460.dp).verticalScroll(rememberScrollState())) {
                if (error.isNotBlank()) ErrorBanner(error, modifier = Modifier.padding(bottom = 6.dp))
                OutlinedTextField(
                    value = combo,
                    onValueChange = { combo = it },
                    label = { Text("按键组合") },
                    placeholder = { Text("例如 Shift+Enter") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "点击输入框后接入硬件键盘可按组合键；也可手动输入，如 Ctrl+C、Shift+Enter。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                Text("输入动作（按从上到下顺序执行）", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                steps.forEachIndexed { index, step ->
                    Column(modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                        val kind = if (step.kind == "key") "key" else "text"
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("动作 ${index + 1}", fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                            TextButton(
                                onClick = {
                                    if (index > 0) {
                                        val item = steps.removeAt(index)
                                        steps.add(index - 1, item)
                                    }
                                },
                                enabled = index > 0,
                            ) { Text("上移") }
                            TextButton(
                                onClick = {
                                    if (index < steps.size - 1) {
                                        val item = steps.removeAt(index)
                                        steps.add(index + 1, item)
                                    }
                                },
                                enabled = index < steps.size - 1,
                            ) { Text("下移") }
                            TextButton(
                                onClick = { steps.removeAt(index) },
                                enabled = steps.size > 1,
                            ) { Text("删除") }
                        }
                        SelectField(
                            label = "动作类型",
                            value = kind,
                            options = listOf("text" to "文本", "key" to "按键"),
                            onSelect = { selected ->
                                steps[index] = if (selected == "key") {
                                    TerminalShortcutStep(kind = "key", key = if (step.kind == "key") step.key ?: "Enter" else "Enter", modifiers = if (step.kind == "key") step.modifiers.orEmpty() else emptyList())
                                } else {
                                    TerminalShortcutStep(kind = "text", text = if (step.kind == "text") step.text.orEmpty() else "")
                                }
                            },
                        )
                        if (kind == "text") {
                            OutlinedTextField(
                                value = step.text.orEmpty(),
                                onValueChange = { steps[index] = step.copy(kind = "text", text = it) },
                                label = { Text("发送文本（按原样写入）") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        } else {
                            OutlinedTextField(
                                value = step.key.orEmpty(),
                                onValueChange = { steps[index] = step.copy(kind = "key", key = it) },
                                label = { Text("按键名称（如 Enter、A、ArrowUp）") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                modifierOptions.forEach { modifier ->
                                    val checked = modifier in step.modifiers.orEmpty()
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Checkbox(
                                            checked = checked,
                                            onCheckedChange = { value ->
                                                val current = step.modifiers.orEmpty()
                                                val next = if (value) {
                                                    modifierOptions.filter { it == modifier || it in current }
                                                } else {
                                                    modifierOptions.filter { it in current && it != modifier }
                                                }
                                                steps[index] = step.copy(kind = "key", modifiers = next)
                                            },
                                        )
                                        Text(modifier, style = MaterialTheme.typography.labelSmall)
                                    }
                                }
                            }
                        }
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { steps.add(TerminalShortcutStep(kind = "text", text = "")) },
                        modifier = Modifier.weight(1f),
                    ) { Text("添加文本动作") }
                    OutlinedButton(
                        onClick = { steps.add(TerminalShortcutStep(kind = "key", key = "Enter", modifiers = emptyList())) },
                        modifier = Modifier.weight(1f),
                    ) { Text("添加按键动作") }
                }

                Text("生效程序", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                Text(
                    "留空表示在所有终端生效。选择后仅在这些程序创建的终端里拦截，其余终端透传原始按键。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                programs.forEachIndexed { index, program ->
                    val otherSelected = programs.filterIndexed { i, _ -> i != index }.filter { it.isNotBlank() }
                    val optionValues = candidatePrograms.filter { it !in otherSelected }.toMutableList()
                    if (program.isNotBlank() && program !in optionValues) optionValues.add(0, program)
                    val options = listOf("" to "选择生效程序") + optionValues.map { it to it }
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.weight(1f)) {
                            SelectField(
                                label = "生效程序 ${index + 1}",
                                value = program,
                                options = options,
                                onSelect = { programs[index] = it },
                            )
                        }
                        TextButton(onClick = { programs.removeAt(index) }) { Text("删除") }
                    }
                }
                OutlinedButton(
                    onClick = { programs.add("") },
                    enabled = candidatePrograms.any { it !in programs },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("添加生效程序") }
                if (candidatePrograms.isEmpty()) {
                    Text(
                        "暂无候选程序：请先配置 Shell 路径或带终端的自定义命令。",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val normalizedCombo = combo.trim()
                    if (normalizedCombo.isEmpty()) {
                        error = "按键组合不能为空"
                        return@Button
                    }
                    val normalizedSteps = steps.map { step ->
                        if (step.kind == "key") {
                            TerminalShortcutStep(
                                kind = "key",
                                key = step.key?.trim()?.ifEmpty { "Enter" } ?: "Enter",
                                modifiers = modifierOptions.filter { it in step.modifiers.orEmpty() },
                            )
                        } else {
                            TerminalShortcutStep(kind = "text", text = step.text.orEmpty())
                        }
                    }
                    onSave(
                        shortcut.copy(
                            shortcut = normalizedCombo,
                            steps = normalizedSteps,
                            includePrograms = programs.map { it.trim() }.filter { it.isNotEmpty() }.distinct().ifEmpty { null },
                        ),
                    )
                },
            ) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

// ------------------------- 任务菜单编辑 -------------------------

@Composable
fun MenuItemEditorDialog(
    item: TaskMenuItem,
    isCreate: Boolean,
    onDismiss: () -> Unit,
    onSave: (TaskMenuItem) -> Unit,
    onDelete: (() -> Unit)? = null,
) {
    var draft by remember(item) { mutableStateOf(cloneTaskMenuItem(item)) }
    var argumentsText by remember(item) { mutableStateOf(item.arguments.orEmpty().joinToString("\n")) }
    var beforeScript by remember(item) { mutableStateOf(item.beforeScript?.script.orEmpty()) }
    var beforeArgs by remember(item) { mutableStateOf(item.beforeScript?.arguments.orEmpty().joinToString("\n")) }
    var afterScript by remember(item) { mutableStateOf(item.afterScript?.script.orEmpty()) }
    var afterArgs by remember(item) { mutableStateOf(item.afterScript?.arguments.orEmpty().joinToString("\n")) }
    var editorTab by remember { mutableStateOf("basic") }
    var error by remember { mutableStateOf("") }
    var showScriptHelp by remember { mutableStateOf(false) }

    val isCommand = draft.kind == "command"
    val isAgentChat = draft.kind == "agent-chat"
    val isToggleShelved = draft.kind == "toggle-shelved"
    val detectedAgentChat = isAgentChat && isDetectedAgentMenuItemId(draft.id)
    val commandAgentKind = if (isCommand) agentKindForCommand(draft.command) else null
    val canDelete = !isCreate && (item.kind == "command" || item.kind == "agent-chat")

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (isCreate) "新增菜单项" else "编辑菜单项") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(440.dp).verticalScroll(rememberScrollState())) {
                if (isCommand) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (editorTab == "basic") {
                            Button(onClick = { editorTab = "basic" }, modifier = Modifier.weight(1f)) { Text("基本配置") }
                        } else {
                            OutlinedButton(onClick = { editorTab = "basic" }, modifier = Modifier.weight(1f)) { Text("基本配置") }
                        }
                        if (editorTab == "scripts") {
                            Button(onClick = { editorTab = "scripts" }, modifier = Modifier.weight(1f)) { Text("前后置脚本") }
                        } else {
                            OutlinedButton(onClick = { editorTab = "scripts" }, modifier = Modifier.weight(1f)) { Text("前后置脚本") }
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                }
                if (error.isNotBlank()) ErrorBanner(error, modifier = Modifier.padding(bottom = 6.dp))

                if (isCommand && editorTab == "basic") {
                    OutlinedTextField(
                        value = draft.name,
                        onValueChange = { draft = draft.copy(name = it); error = "" },
                        label = { Text("菜单名称") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = draft.command.orEmpty(),
                        onValueChange = { draft = draft.copy(command = it); error = "" },
                        label = { Text("启动命令") },
                        supportingText = { Text("claude、codex 或它们的可执行文件路径可以设为代理聊天。") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (commandAgentKind != null) {
                        OutlinedButton(
                            onClick = { draft = draft.copy(kind = "agent-chat", agent = commandAgentKind) },
                            modifier = Modifier.padding(vertical = 4.dp),
                        ) { Text("设为代理聊天（$commandAgentKind）") }
                    }
                    OutlinedTextField(
                        value = argumentsText,
                        onValueChange = { argumentsText = it },
                        label = { Text("启动参数（每行一个）") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = draft.showTerminal,
                            onCheckedChange = { draft = draft.copy(showTerminal = it) },
                        )
                        Text("显示终端")
                    }
                } else if (isAgentChat) {
                    if (detectedAgentChat) {
                        Text(
                            "此菜单项由启动时检测自动添加，可改名、排序或删除。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        Text(
                            "自建代理聊天项，点击菜单会直接打开聊天窗口。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        OutlinedTextField(
                            value = draft.agent.orEmpty(),
                            onValueChange = {},
                            label = { Text("代理类型") },
                            readOnly = true,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = draft.command.orEmpty(),
                            onValueChange = {},
                            label = { Text("启动命令") },
                            readOnly = true,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedButton(
                            onClick = { draft = draft.copy(kind = "command", agent = null) },
                            modifier = Modifier.padding(bottom = 4.dp),
                        ) { Text("改回普通命令") }
                    }
                    OutlinedTextField(
                        value = draft.name,
                        onValueChange = { draft = draft.copy(name = it); error = "" },
                        label = { Text("菜单名称") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                } else if (!isCommand) {
                    Text(
                        "系统固定操作不可修改。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (isToggleShelved) {
                        OutlinedTextField(
                            value = draft.name,
                            onValueChange = { draft = draft.copy(name = it); error = "" },
                            label = { Text("搁置任务名称") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = draft.unshelveName.orEmpty(),
                            onValueChange = { draft = draft.copy(unshelveName = it); error = "" },
                            label = { Text("取消搁置名称") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        OutlinedTextField(
                            value = draft.name,
                            onValueChange = { draft = draft.copy(name = it); error = "" },
                            label = { Text("菜单名称") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }

                if (isCommand && editorTab == "scripts") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("前置与后置脚本", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        TextButton(onClick = { showScriptHelp = !showScriptHelp }) {
                            Text(if (showScriptHelp) "收起说明" else "使用说明")
                        }
                    }
                    if (showScriptHelp) {
                        Text(
                            "脚本通过 UTF-8 JSON 标准输入接收主命令上下文：\n" +
                                "{\n  \"taskId\": \"任务 ID\",\n  \"directory\": \"任务工作目录\",\n  \"command\": \"主命令\",\n  \"arguments\": [\"主命令参数\"]\n}\n" +
                                "脚本填写路径或 Shell PATH 中的可执行脚本；参数每行传递为一个独立参数，空白行会忽略。\n" +
                                "不支持占位符替换；JSON 不会追加到命令行，也不会与参数拼接。",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(vertical = 4.dp),
                        )
                    }
                    OutlinedTextField(
                        value = beforeScript,
                        onValueChange = { beforeScript = it },
                        label = { Text("前置脚本（命令或路径）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = beforeArgs,
                        onValueChange = { beforeArgs = it },
                        label = { Text("前置脚本参数（每行一个）") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = afterScript,
                        onValueChange = { afterScript = it },
                        label = { Text("后置脚本（命令或路径）") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = afterArgs,
                        onValueChange = { afterArgs = it },
                        label = { Text("后置脚本参数（每行一个）") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val name = draft.name.trim()
                    val normalized: TaskMenuItem = when {
                        draft.kind == "command" -> {
                            val command = draft.command.orEmpty().trim()
                            if (name.isEmpty() || command.isEmpty()) {
                                error = "菜单名称和启动命令不能为空"
                                return@Button
                            }
                            draft.copy(
                                name = name,
                                command = command,
                                arguments = splitLinesFiltered(argumentsText),
                                beforeScript = normalizeScript(beforeScript, beforeArgs),
                                afterScript = normalizeScript(afterScript, afterArgs),
                                agent = null,
                            )
                        }
                        draft.kind == "agent-chat" -> {
                            val agent = draft.agent.orEmpty().trim()
                            val command = draft.command.orEmpty().trim()
                            if (agent != "claude" && agent != "codex") {
                                error = "代理聊天菜单项必须指定 claude 或 codex"
                                return@Button
                            }
                            if (!detectedAgentChat && command.isEmpty()) {
                                error = "代理聊天菜单项的启动命令不能为空"
                                return@Button
                            }
                            if (name.isEmpty()) {
                                error = "菜单名称不能为空"
                                return@Button
                            }
                            draft.copy(
                                name = name,
                                agent = agent,
                                command = if (detectedAgentChat) "" else command,
                                arguments = null,
                                showTerminal = false,
                                beforeScript = null,
                                afterScript = null,
                                unshelveName = null,
                            )
                        }
                        draft.kind == "toggle-shelved" -> {
                            val unshelve = draft.unshelveName.orEmpty().trim()
                            if (name.isEmpty() || unshelve.isEmpty()) {
                                error = "菜单名称不能为空"
                                return@Button
                            }
                            draft.copy(
                                name = name,
                                unshelveName = unshelve,
                                arguments = null,
                                showTerminal = false,
                                beforeScript = null,
                                afterScript = null,
                            )
                        }
                        else -> {
                            if (name.isEmpty()) {
                                error = "菜单名称不能为空"
                                return@Button
                            }
                            draft.copy(
                                name = name,
                                arguments = null,
                                showTerminal = false,
                                beforeScript = null,
                                afterScript = null,
                            )
                        }
                    }
                    onSave(normalized)
                },
            ) { Text(if (isCreate) "添加菜单项" else "保存菜单项") }
        },
        dismissButton = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (canDelete && onDelete != null) {
                    TextButton(onClick = onDelete) { Text("删除菜单项", color = MaterialTheme.colorScheme.error) }
                }
                TextButton(onClick = onDismiss) { Text("取消") }
            }
        },
    )
}

// ------------------------- 生命周期命令、命令链、预设 -------------------------

@Composable
fun LifecycleCommandEditorDialog(
    command: LifecycleCommand,
    isCreate: Boolean,
    onDismiss: () -> Unit,
    onSave: (LifecycleCommand) -> Unit,
) {
    var name by remember(command) { mutableStateOf(command.name) }
    var executable by remember(command) { mutableStateOf(command.command.orEmpty()) }
    var argumentsText by remember(command) { mutableStateOf(command.arguments.joinToString("\n")) }
    var chainArgsEnabled by remember(command) { mutableStateOf(command.chainArgumentMode != "disabled") }
    val hooks = remember(command) { mutableStateListOf<String>().apply { addAll(command.applicableHooks) } }
    var error by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (isCreate) "新增命令" else "编辑命令") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(420.dp).verticalScroll(rememberScrollState())) {
                if (error.isNotBlank()) ErrorBanner(error, modifier = Modifier.padding(bottom = 6.dp))
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it; error = "" },
                    label = { Text("命令名称") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = executable,
                    onValueChange = { executable = it; error = "" },
                    label = { Text("可执行命令") },
                    supportingText = { Text("由任务设置中选定的 Shell 启动。") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = argumentsText,
                    onValueChange = { argumentsText = it },
                    label = { Text("固定参数（每行一个）") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = chainArgsEnabled,
                        onCheckedChange = { chainArgsEnabled = it },
                    )
                    Text("允许在命令链中追加参数")
                }
                Text("适用范围", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                LIFECYCLE_HOOK_IDS.forEach { hook ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = hook in hooks,
                            onCheckedChange = { checked ->
                                if (checked) {
                                    if (hook !in hooks) hooks.add(hook)
                                } else {
                                    hooks.remove(hook)
                                }
                                error = ""
                            },
                        )
                        Text(lifecycleHookLabel(hook))
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val trimmedName = name.trim()
                    val trimmedCommand = executable.trim()
                    if (trimmedName.isEmpty() || trimmedCommand.isEmpty()) {
                        error = "命令名称和可执行命令不能为空"
                        return@Button
                    }
                    if (hooks.isEmpty()) {
                        error = "生命周期命令至少选择一个适用范围"
                        return@Button
                    }
                    onSave(
                        command.copy(
                            id = if (isCreate) "" else command.id,
                            kind = "custom",
                            name = trimmedName,
                            command = trimmedCommand,
                            arguments = splitLinesFiltered(argumentsText),
                            chainArgumentMode = if (chainArgsEnabled) "enabled" else "disabled",
                            applicableHooks = LIFECYCLE_HOOK_IDS.filter { it in hooks },
                        ),
                    )
                },
                enabled = hooks.isNotEmpty(),
            ) { Text("保存命令") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
fun LifecycleChainEditorDialog(
    chain: LifecycleCommandChain,
    isCreate: Boolean,
    commands: List<LifecycleCommand>,
    onDismiss: () -> Unit,
    onSave: (LifecycleCommandChain) -> Unit,
) {
    var name by remember(chain) { mutableStateOf(chain.name) }
    val hooks = remember(chain) { mutableStateListOf<String>().apply { addAll(chain.applicableHooks) } }
    val references = remember(chain) {
        mutableStateListOf<LifecycleCommandReference>().apply {
            addAll(chain.commands.map { it.copy(arguments = it.arguments.toList()) })
        }
    }
    val argsTexts = remember(chain) {
        mutableStateMapOf<String, String>().apply {
            chain.commands.forEach { ref -> put(ref.commandId, ref.arguments.joinToString("\n")) }
        }
    }
    var error by remember { mutableStateOf("") }
    val commandsById = commands.associateBy { it.id }
    val incompatible = references.filter { reference ->
        val command = commandsById[reference.commandId]
        command == null || !lifecycleHooksCover(command.applicableHooks, hooks)
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (isCreate) "新增命令链" else "编辑命令链") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(460.dp).verticalScroll(rememberScrollState())) {
                if (error.isNotBlank()) ErrorBanner(error, modifier = Modifier.padding(bottom = 6.dp))
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it; error = "" },
                    label = { Text("命令链名称") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text("适用范围", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
                LIFECYCLE_HOOK_IDS.forEach { hook ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = hook in hooks,
                            onCheckedChange = { checked ->
                                if (checked) {
                                    if (hook !in hooks) hooks.add(hook)
                                } else {
                                    hooks.remove(hook)
                                }
                            },
                        )
                        Text(lifecycleHookLabel(hook))
                    }
                }
                Text("可用命令", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
                if (hooks.isEmpty()) {
                    Text("请先选择命令链适用范围。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    val availableCommands = commands.filter { command ->
                        lifecycleHooksCover(command.applicableHooks, hooks) || references.any { it.commandId == command.id }
                    }
                    availableCommands.forEach { command ->
                        val checked = references.any { it.commandId == command.id }
                        val covers = lifecycleHooksCover(command.applicableHooks, hooks)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = checked,
                                onCheckedChange = { value ->
                                    if (value) {
                                        references.add(LifecycleCommandReference(commandId = command.id, arguments = emptyList()))
                                        argsTexts[command.id] = ""
                                    } else {
                                        references.removeAll { it.commandId == command.id }
                                        argsTexts.remove(command.id)
                                    }
                                },
                            )
                            Text(command.name + if (covers) "" else "（与当前范围不匹配）")
                        }
                    }
                }
                if (incompatible.isNotEmpty()) {
                    ErrorBanner("请移除与当前范围不匹配的命令后再保存。", modifier = Modifier.padding(top = 4.dp))
                }
                Text("执行顺序", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
                if (references.isEmpty()) {
                    Text("至少选择一个命令。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                references.forEachIndexed { index, reference ->
                    val command = commandsById[reference.commandId]
                    Column(modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "${index + 1}. ${command?.name ?: "已删除命令"}",
                                fontWeight = FontWeight.Medium,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(
                                onClick = {
                                    if (index > 0) {
                                        val item = references.removeAt(index)
                                        references.add(index - 1, item)
                                    }
                                },
                                enabled = index > 0,
                            ) { Text("上移") }
                            TextButton(
                                onClick = {
                                    if (index < references.size - 1) {
                                        val item = references.removeAt(index)
                                        references.add(index + 1, item)
                                    }
                                },
                                enabled = index < references.size - 1,
                            ) { Text("下移") }
                            TextButton(onClick = {
                                references.removeAt(index)
                                argsTexts.remove(reference.commandId)
                            }) { Text("移除") }
                        }
                        if (lifecycleCommandAllowsChainArguments(command)) {
                            OutlinedTextField(
                                value = argsTexts[reference.commandId].orEmpty(),
                                onValueChange = { argsTexts[reference.commandId] = it },
                                label = { Text("${command?.name ?: "命令"} 追加参数（每行一个）") },
                                minLines = 2,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        val documentation = command?.documentation.orEmpty()
                        if (documentation.isNotBlank()) {
                            Text(
                                documentation,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val trimmedName = name.trim()
                    if (trimmedName.isEmpty()) {
                        error = "命令链名称不能为空"
                        return@Button
                    }
                    if (hooks.isEmpty() || references.isEmpty()) {
                        error = "请选择适用范围和至少一个命令"
                        return@Button
                    }
                    if (incompatible.isNotEmpty()) {
                        error = "请移除与当前范围不匹配的命令后再保存。"
                        return@Button
                    }
                    onSave(
                        chain.copy(
                            id = if (isCreate) "" else chain.id,
                            name = trimmedName,
                            commands = references.map { reference ->
                                LifecycleCommandReference(
                                    commandId = reference.commandId,
                                    arguments = splitLinesFiltered(argsTexts[reference.commandId].orEmpty()),
                                )
                            },
                            applicableHooks = LIFECYCLE_HOOK_IDS.filter { it in hooks },
                        ),
                    )
                },
                enabled = hooks.isNotEmpty() && references.isNotEmpty() && incompatible.isEmpty(),
            ) { Text("保存命令链") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
fun LifecyclePresetEditorDialog(
    preset: LifecyclePreset,
    isCreate: Boolean,
    chains: List<LifecycleCommandChain>,
    onDismiss: () -> Unit,
    onSave: (LifecyclePreset) -> Unit,
) {
    var name by remember(preset) { mutableStateOf(preset.name) }
    val selections = remember(preset) {
        mutableStateMapOf<String, String>().apply { putAll(preset.chains) }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (isCreate) "新增命令链预设" else "编辑命令链预设") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(420.dp).verticalScroll(rememberScrollState())) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("预设名称") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                LIFECYCLE_HOOK_IDS.forEach { hook ->
                    val selectedChainId = selections[hook].orEmpty()
                    val applicableChains = chains.filter { lifecycleChainAppliesTo(it, hook) }
                    val selectedChain = chains.firstOrNull { it.id == selectedChainId }
                    val displayChains = if (selectedChain != null && applicableChains.none { it.id == selectedChain.id }) {
                        applicableChains + selectedChain
                    } else applicableChains
                    val options = listOf("" to "不执行命令链") + displayChains.map { chain ->
                        chain.id to (chain.name + if (!lifecycleChainAppliesTo(chain, hook)) "（当前范围不适用）" else "")
                    }
                    Spacer(Modifier.height(4.dp))
                    SelectField(
                        label = lifecycleHookLabel(hook),
                        value = selectedChainId,
                        options = options,
                        onSelect = { selected ->
                            if (selected.isEmpty()) selections.remove(hook) else selections[hook] = selected
                        },
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSave(
                        preset.copy(
                            id = if (isCreate) "" else preset.id,
                            name = name.trim(),
                            chains = selections.filterValues { it.isNotBlank() },
                        ),
                    )
                },
                enabled = name.isNotBlank(),
            ) { Text("保存预设") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

// ------------------------- 任务模板编辑 -------------------------

private fun createTaskTemplateField(): TaskTemplateField = TaskTemplateField(
    key = "",
    displayName = "",
    inputType = "string",
    required = false,
    defaultValue = JsonPrimitive(""),
    injectEnvironment = false,
    multiple = false,
    updatable = true,
)

@Composable
fun TaskTemplateEditorDialog(
    template: TaskTemplate,
    existingTemplates: List<TaskTemplate>,
    onDismiss: () -> Unit,
    onSave: (TaskTemplate) -> Unit,
) {
    var name by remember(template) { mutableStateOf(template.name) }
    val fields = remember(template) {
        mutableStateListOf<TaskTemplateField>().apply {
            addAll(template.fields.map { field ->
                field.copy(defaultValue = field.defaultValue?.let { value ->
                    if (field.inputType == "directories") null else value
                })
            })
        }
    }
    var error by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (existingTemplates.any { it.id == template.id }) "编辑任务模板" else "新增任务模板") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(480.dp).verticalScroll(rememberScrollState())) {
                if (error.isNotBlank()) ErrorBanner(error, modifier = Modifier.padding(bottom = 6.dp))
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it; error = "" },
                    label = { Text("模板名称") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("字段", fontWeight = FontWeight.Bold)
                        Text(
                            "字段顺序决定任务表单、HTTP 字段和命令环境变量的显示顺序。",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    TextButton(onClick = { fields.add(createTaskTemplateField()) }) { Text("新增字段") }
                }
                fields.forEachIndexed { index, field ->
                    Column(modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
                        OutlinedTextField(
                            value = field.key,
                            onValueChange = { fields[index] = field.copy(key = it); error = "" },
                            label = { Text("字段 ${index + 1} 键") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = field.displayName,
                            onValueChange = { fields[index] = field.copy(displayName = it); error = "" },
                            label = { Text("字段 ${index + 1} 显示名称") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        SelectField(
                            label = "字段 ${index + 1} 类型",
                            value = field.inputType,
                            options = listOf("string" to "字符串", "bool" to "布尔值", "directories" to "目录"),
                            onSelect = { selected ->
                                val inputType = when (selected) {
                                    "bool", "directories" -> selected
                                    else -> "string"
                                }
                                fields[index] = field.copy(
                                    inputType = inputType,
                                    defaultValue = when (inputType) {
                                        "directories" -> null
                                        "bool" -> JsonPrimitive(false)
                                        else -> JsonPrimitive("")
                                    },
                                    injectEnvironment = if (inputType == "directories") false else field.injectEnvironment,
                                    multiple = inputType == "directories" && field.multiple,
                                )
                            },
                        )
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(
                                onClick = {
                                    if (index > 0) {
                                        val item = fields.removeAt(index)
                                        fields.add(index - 1, item)
                                    }
                                },
                                enabled = index > 0,
                            ) { Text("上移") }
                            TextButton(
                                onClick = {
                                    if (index < fields.size - 1) {
                                        val item = fields.removeAt(index)
                                        fields.add(index + 1, item)
                                    }
                                },
                                enabled = index < fields.size - 1,
                            ) { Text("下移") }
                            TextButton(
                                onClick = { fields.removeAt(index) },
                                enabled = fields.size > 1,
                            ) { Text("删除字段") }
                        }
                        when (field.inputType) {
                            "directories" -> Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(
                                    checked = field.multiple,
                                    onCheckedChange = { fields[index] = field.copy(multiple = it) },
                                )
                                Text("支持多个目录")
                            }
                            "bool" -> Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(
                                    checked = (field.defaultValue as? JsonPrimitive)?.booleanOrNull == true,
                                    onCheckedChange = { fields[index] = field.copy(defaultValue = JsonPrimitive(it)) },
                                )
                                Text("默认选中")
                            }
                            else -> OutlinedTextField(
                                value = (field.defaultValue as? JsonPrimitive)?.content.orEmpty(),
                                onValueChange = { fields[index] = field.copy(defaultValue = JsonPrimitive(it)) },
                                label = { Text("字段 ${index + 1} 默认值") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = field.required,
                                onCheckedChange = { fields[index] = field.copy(required = it) },
                            )
                            Text(if (field.inputType == "bool") "必填（必须勾选）" else "必填")
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = field.updatable != false,
                                onCheckedChange = { fields[index] = field.copy(updatable = it) },
                            )
                            Text("创建后允许更新")
                        }
                        if (field.inputType != "directories") {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(
                                    checked = field.injectEnvironment,
                                    onCheckedChange = { fields[index] = field.copy(injectEnvironment = it) },
                                )
                                Text("注入生命周期环境变量")
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val trimmedName = name.trim()
                    if (trimmedName.isEmpty()) {
                        error = "模板名称不能为空"
                        return@Button
                    }
                    if (existingTemplates.any { it.id != template.id && it.name.trim().lowercase() == trimmedName.lowercase() }) {
                        error = "模板名称不能重复"
                        return@Button
                    }
                    if (fields.isEmpty() || fields.any { it.key.trim().isEmpty() || it.displayName.trim().isEmpty() }) {
                        error = "每个字段都需要键和显示名称"
                        return@Button
                    }
                    val keyPattern = Regex("^[A-Za-z][A-Za-z0-9_]*$")
                    if (fields.any { !keyPattern.matches(it.key.trim()) }) {
                        error = "字段键必须以 ASCII 字母开头，且只能包含字母、数字和下划线"
                        return@Button
                    }
                    val keys = fields.map { it.key.trim().lowercase() }
                    if (keys.size != keys.distinct().size) {
                        error = "字段键不能重复"
                        return@Button
                    }
                    val normalized = template.copy(
                        name = trimmedName,
                        fields = fields.map { field ->
                            val inputType = when (field.inputType) {
                                "bool", "directories" -> field.inputType
                                else -> "string"
                            }
                            val defaultValue = when (inputType) {
                                "directories" -> null
                                "bool" -> JsonPrimitive((field.defaultValue as? JsonPrimitive)?.booleanOrNull == true)
                                else -> JsonPrimitive((field.defaultValue as? JsonPrimitive)?.content.orEmpty())
                            }
                            field.copy(
                                key = field.key.trim(),
                                displayName = field.displayName.trim(),
                                inputType = inputType,
                                defaultValue = defaultValue,
                                injectEnvironment = if (inputType == "directories") false else field.injectEnvironment,
                                multiple = inputType == "directories" && field.multiple,
                                updatable = field.updatable != false,
                            )
                        },
                    )
                    onSave(normalized)
                },
            ) { Text("保存模板") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

// ------------------------- HTTP 状态接口说明 -------------------------

@Composable
private fun HelpSection(title: String, content: @Composable () -> Unit) {
    Column(modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp)) {
        Text(
            title,
            fontWeight = FontWeight.Bold,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(bottom = 4.dp),
        )
        content()
    }
}

@Composable
private fun HelpText(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(vertical = 2.dp),
    )
}

@Composable
private fun HelpCode(text: String) {
    Text(
        text,
        fontFamily = FontFamily.Monospace,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
            .background(MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.shapes.small)
            .padding(8.dp),
    )
}

@Composable
fun StatusHelpDialog(onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("HTTP 状态接口使用说明", fontWeight = FontWeight.Bold) },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(500.dp).verticalScroll(rememberScrollState())) {
                HelpSection("服务与设置") {
                    HelpText("服务仅监听 127.0.0.1:<端口>，无需鉴权，也不会暴露到局域网。")
                    HelpText("1. 独立启用服务：在“实时状态”中开启“启用本机 HTTP 服务”并设置端口，可单独查询任务和状态；本机 HTTP 服务正在监听时，之后新建的终端会获得 API 地址。")
                    HelpText("2. 使用 HTTP 管理状态：选择“通过 HTTP 接口”会自动启用服务，因此之后新建的终端也会获得 API 地址。")
                }
                HelpSection("终端环境变量") {
                    HelpText("新建的普通终端和显示终端的自定义命令始终获得任务与终端 ID；本机 HTTP 服务正在监听时额外获得 API 地址：")
                    HelpCode("TASKAI_TASK_ID=<任务 ID>\nTASKAI_TERMINAL_ID=<终端 ID>\n\n# 仅本机 HTTP 服务正在监听时注入\nTASKAI_STATUS_API=http://127.0.0.1:<端口>/api/v1")
                    HelpText("无终端后台命令以及前置、后置脚本仅注入 TASKAI_TASK_ID。")
                }
                HelpSection("查询接口") {
                    HelpText("GET /api/v1/status?status=pending|running|completed\n查询任务和终端的实时状态；可按任务生命周期筛选，条目包含任务名称与生命周期状态。")
                    HelpText("GET /api/v1/tasks?status=pending|running|completed\n按任务生命周期筛选列表；省略 status 时返回全部任务。")
                    HelpText("GET /api/v1/tasks/:taskId\n查询单个任务详情，包含标题、描述、生命周期、时间、工作目录和附加信息。")
                    HelpCode("curl \"\$TASKAI_STATUS_API/status\"\n\ncurl \"\$TASKAI_STATUS_API/tasks?status=running\"\n\ncurl \"\$TASKAI_STATUS_API/tasks/\$TASKAI_TASK_ID\"")
                }
                HelpSection("任务附加信息") {
                    HelpText("先通过顶部“额外信息管理”定义模板并保存信息。任务详情的 extraInfo 按目录聚合，将固定字段和动态参数平铺；信息名称以固定字段 name 返回。")
                    HelpCode("{\"extraInfo\":{\"git\":[{\"name\":\"API 服务\",\"repository\":\"git@example.com:team/api.git\",\"branch\":\"main\"}]}}")
                }
                HelpSection("状态更新") {
                    HelpText("PUT /api/v1/tasks/:taskId/status\n直接设置任务状态；下一次终端状态更新会重新按终端状态汇总。")
                    HelpText("PUT /api/v1/tasks/:taskId/terminals/:terminalId/status\n更新指定终端，并自动汇总对应任务的状态。")
                    HelpText("两个更新接口都使用以下 JSON 请求体：")
                    HelpCode("{\"status\":\"idle|working|unread|error\"}")
                    HelpText("状态更新请求体的 status：必填；合法值为 idle、working、unread、error。")
                    HelpCode("curl -X PUT \"\$TASKAI_STATUS_API/tasks/\$TASKAI_TASK_ID/terminals/\$TASKAI_TERMINAL_ID/status\" \\\n  -H \"Content-Type: application/json\" \\\n  --data '{\"status\":\"working\"}'")
                }
                HelpSection("状态与错误规则") {
                    HelpText("状态值：idle 空闲、working 工作中、unread 未读、error 异常。")
                    HelpText("汇总优先级：异常 → 未读 → 工作中 → 空闲。")
                    HelpText("错误响应：{\"error\":\"...\"}；无效请求为 400，不存在的任务或终端为 404，已结束任务或已关闭终端为 409，错误方法为 405。")
                    HelpText("修改端口、服务开关或切换状态管理方式不会更新已运行终端的环境变量；请新建终端后再使用新配置。")
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
    )
}
