package com.taskai.remote.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.taskai.remote.model.LifecycleCommand
import com.taskai.remote.model.LifecycleCommandChain
import com.taskai.remote.model.LifecyclePreset
import com.taskai.remote.model.SettingsRecord
import com.taskai.remote.model.TaskMenuItem
import com.taskai.remote.model.TaskTemplate
import com.taskai.remote.model.TaskTemplateField
import com.taskai.remote.model.TerminalShortcut
import com.taskai.remote.model.TerminalShortcutStep
import com.taskai.remote.model.TerminalTheme
import com.taskai.remote.model.normalizeAgentChatDisplayStyle
import com.taskai.remote.model.normalizeSettingsRecord
import com.taskai.remote.model.normalizeTerminalFontSize
import com.taskai.remote.model.normalizeTerminalTheme
import com.taskai.remote.model.parseTerminalColor
import com.taskai.remote.model.terminalThemeSelectionBaseColor
import com.taskai.remote.model.terminalThemeSelectionOpacity
import com.taskai.remote.model.terminalThemeWithSelectionBaseColor
import com.taskai.remote.model.terminalThemeWithSelectionOpacity
import com.taskai.remote.model.updateTerminalThemeColor
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import java.util.UUID
import kotlin.math.roundToInt

private data class MenuEditorTarget(val item: TaskMenuItem, val isCreate: Boolean)
private data class CommandEditorTarget(val command: LifecycleCommand, val isCreate: Boolean)
private data class ChainEditorTarget(val chain: LifecycleCommandChain, val isCreate: Boolean)
private data class PresetEditorTarget(val preset: LifecyclePreset, val isCreate: Boolean)

private val basicThemeFields = listOf(
    "background" to "背景",
    "foreground" to "前景",
    "cursor" to "光标",
    "cursorAccent" to "光标反差",
    "selectionForeground" to "选区前景",
)

private val ansiThemeFields = listOf(
    "black" to "黑",
    "red" to "红",
    "green" to "绿",
    "yellow" to "黄",
    "blue" to "蓝",
    "magenta" to "洋红",
    "cyan" to "青",
    "white" to "白",
)

private val brightAnsiThemeFields = listOf(
    "brightBlack" to "亮黑",
    "brightRed" to "亮红",
    "brightGreen" to "亮绿",
    "brightYellow" to "亮黄",
    "brightBlue" to "亮蓝",
    "brightMagenta" to "亮洋红",
    "brightCyan" to "亮青",
    "brightWhite" to "亮白",
)

@Composable
fun SettingsScreen(viewModel: TaskAIViewModel, onBack: () -> Unit) {
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val shells by viewModel.shells.collectAsStateWithLifecycle()
    val fonts by viewModel.terminalFonts.collectAsStateWithLifecycle()
    val commands by viewModel.lifecycleCommands.collectAsStateWithLifecycle()
    val chains by viewModel.lifecycleChains.collectAsStateWithLifecycle()
    val presets by viewModel.lifecyclePresets.collectAsStateWithLifecycle()
    val tasks by viewModel.tasks.collectAsStateWithLifecycle()
    val localUi by viewModel.localUi.collectAsStateWithLifecycle()
    val agentCatalog by viewModel.agentCatalog.collectAsStateWithLifecycle()
    val totpBinding by viewModel.totpBinding.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var draft by remember { mutableStateOf<SettingsRecord?>(null) }
    var saving by remember { mutableStateOf(false) }
    var shortcutDialog by remember { mutableStateOf<TerminalShortcut?>(null) }
    var menuEditorTarget by remember { mutableStateOf<MenuEditorTarget?>(null) }
    var commandEditorTarget by remember { mutableStateOf<CommandEditorTarget?>(null) }
    var chainEditorTarget by remember { mutableStateOf<ChainEditorTarget?>(null) }
    var presetEditorTarget by remember { mutableStateOf<PresetEditorTarget?>(null) }
    var templateEditorTarget by remember { mutableStateOf<TaskTemplate?>(null) }
    var statusHelpOpen by remember { mutableStateOf(false) }
    var themeExpanded by remember { mutableStateOf(false) }
    var showTotpBindDialog by remember { mutableStateOf(false) }

    if (showTotpBindDialog) {
        TotpBindDialog(viewModel) { showTotpBindDialog = false }
    }

    LaunchedEffect(agentCatalog) {
        if (agentCatalog == null) viewModel.loadAgentCatalog(silent = true)
    }

    LaunchedEffect(settings) {
        val loaded = settings
        if (draft == null && loaded != null) draft = normalizeSettingsRecord(loaded)
    }

    val current = draft
    if (current == null) {
        AppScreen(title = "设置", onBack = onBack) { padding ->
            Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                FullScreenLoading("正在加载设置…")
            }
        }
        return
    }

    val activeTaskTemplateIds = remember(tasks) {
        tasks.filter { (it.status == "pending" || it.status == "running") && !it.taskTemplateId.isNullOrBlank() }
            .mapNotNull { it.taskTemplateId }
            .toSet()
    }
    val hasLegacyActiveTemplateFields = remember(tasks) {
        tasks.any { task ->
            (task.status == "pending" || task.status == "running") &&
                task.taskTemplateId.isNullOrBlank() &&
                task.templateFields.isNotEmpty()
        }
    }

    fun setDefaultPreset(presetId: String) {
        scope.launch {
            if (viewModel.saveDefaultLifecyclePreset(presetId)) {
                val saved = viewModel.settings.value
                if (saved != null) {
                    draft = draft?.copy(
                        defaultLifecyclePresetId = saved.defaultLifecyclePresetId,
                        lifecyclePresets = saved.lifecyclePresets,
                    )
                }
            }
        }
    }

    fun updateTemplates(templates: List<TaskTemplate>, activeTemplateId: String) {
        draft = draft?.copy(taskTemplates = templates, activeTaskTemplateId = activeTemplateId)
    }

    AppScreen(
        title = "设置",
        onBack = onBack,
        actions = {
            TextButton(
                onClick = {
                    if (saving) return@TextButton
                    scope.launch {
                        saving = true
                        val saved = viewModel.saveSettings(current)
                        saving = false
                        if (saved != null) draft = normalizeSettingsRecord(saved)
                    }
                },
                enabled = !saving,
            ) { Text(if (saving) "保存中…" else "保存") }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            LocalBackgroundSection(viewModel, localUi.localBackgroundImagePath, localUi.localBackgroundVideoPath)

            SectionCard(title = "本机 TOTP 绑定") {
                Text(
                    if (totpBinding != null) "已绑定本机 TOTP，登录时自动生成验证码。" else "未绑定本机 TOTP，登录时需要手动输入验证码。",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(8.dp))
                Button(onClick = { showTotpBindDialog = true }, modifier = Modifier.fillMaxWidth()) {
                    Text(if (totpBinding != null) "管理本机 TOTP 绑定" else "绑定本机 TOTP")
                }
            }

            SectionCard(title = "工作区与外观") {
                OutlinedTextField(
                    value = current.workspaceRoot,
                    onValueChange = { draft = current.copy(workspaceRoot = it) },
                    label = { Text("工作区根目录") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(6.dp))
                NumberField("Git 扫描深度", current.gitScanDepth) { value ->
                    draft = current.copy(gitScanDepth = value.coerceIn(1, 10))
                }
                Spacer(Modifier.height(6.dp))
                SelectField(
                    label = "颜色方案",
                    value = current.colorScheme,
                    options = listOf("light" to "浅色", "dark" to "深色"),
                    onSelect = { draft = current.copy(colorScheme = it) },
                )
                Spacer(Modifier.height(6.dp))
                SelectField(
                    label = "默认任务标签",
                    value = current.activeTaskStatus,
                    options = listOf("pending" to "未执行", "running" to "执行中", "completed" to "已完成"),
                    onSelect = { draft = current.copy(activeTaskStatus = it) },
                )
                Spacer(Modifier.height(10.dp))
                Text("Agent 聊天界面样式", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(4.dp))
                AgentChatStyleCards(
                    value = normalizeAgentChatDisplayStyle(current.agentChatDisplayStyle),
                    onSelect = { draft = current.copy(agentChatDisplayStyle = it) },
                )
                Spacer(Modifier.height(6.dp))
                SelectField(
                    label = "Agent 默认权限模式",
                    value = current.agentChatPermissionMode,
                    options = listOf("approval" to "每次操作前询问", "bypass" to "跳过权限（和终端一致）"),
                    onSelect = { draft = current.copy(agentChatPermissionMode = it) },
                )
            }

            SectionCard(title = "Shell 与状态管理") {
                SelectField(
                    label = "探测到的 Shell",
                    value = if (current.shellPath in shells) current.shellPath else "",
                    options = listOf("" to "手动设置路径") + shells.map { it to it },
                    onSelect = { value ->
                        if (value.isNotEmpty()) draft = current.copy(shellPath = value)
                    },
                )
                Spacer(Modifier.height(4.dp))
                OutlinedTextField(
                    value = current.shellPath,
                    onValueChange = { draft = current.copy(shellPath = it) },
                    label = { Text("Shell 路径") },
                    supportingText = { Text("此 Shell 会启动任务终端，并提供自定义命令所需的初始化环境。") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                val statusMode = current.statusManagementMode
                val statusDescription = when (statusMode) {
                    "output-change" -> "终端画面实际变化会在 1.5 秒内显示为工作中，未选中的终端静默后显示为未读。"
                    "http" -> "状态由 HTTP 接口更新；终端输出不会自动改变状态。"
                    else -> "终端标题变化会在 1.5 秒内显示为工作中，未选中的终端随后显示为未读。"
                }
                Text(
                    "状态仅保存在本次应用会话中：$statusDescription",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(4.dp))
                SelectField(
                    label = "状态管理方式",
                    value = statusMode,
                    options = listOf(
                        "title-change" to "根据终端标题变化",
                        "output-change" to "根据终端输出变化",
                        "http" to "通过 HTTP 接口",
                    ),
                    onSelect = { draft = current.copy(statusManagementMode = it) },
                )
                val httpServiceActive = statusMode == "http" || current.httpServiceEnabled
                Spacer(Modifier.height(4.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = httpServiceActive,
                        enabled = statusMode != "http",
                        onCheckedChange = { checked -> draft = current.copy(httpServiceEnabled = checked) },
                    )
                    Text(
                        if (statusMode == "http") "通过 HTTP 状态管理自动启用本机 HTTP 服务" else "启用本机 HTTP 服务",
                    )
                }
                if (httpServiceActive) {
                    NumberField("状态管理 HTTP 端口", current.statusManagementHTTPPort) { value ->
                        draft = current.copy(statusManagementHTTPPort = value.coerceIn(0, 65535))
                    }
                    Text(
                        "仅监听 127.0.0.1；关闭独立服务且状态不使用 HTTP 时会停止服务。",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    OutlinedButton(
                        onClick = { statusHelpOpen = true },
                        modifier = Modifier.padding(top = 4.dp),
                    ) { Text("查看 HTTP 接口使用说明") }
                }
            }

            SectionCard(title = "终端外观") {
                val fontOptions = buildList {
                    add("" to "系统默认")
                    fonts.forEach { candidate -> add(candidate.family to candidate.family) }
                }
                SelectField(
                    label = "终端字体",
                    value = current.terminalFontFamily,
                    options = fontOptions,
                    onSelect = { draft = current.copy(terminalFontFamily = it) },
                )
                Spacer(Modifier.height(6.dp))
                NumberField("终端字号", normalizeTerminalFontSize(current.terminalFontSize)) { value ->
                    draft = current.copy(terminalFontSize = value.coerceIn(10, 24))
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    "终端配色独立于应用亮暗模式；编辑仅会更新此处预览，保存后才应用到终端。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedButton(
                    onClick = { themeExpanded = !themeExpanded },
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                ) { Text(if (themeExpanded) "收起自定义终端颜色" else "自定义终端颜色") }
                if (themeExpanded) {
                    TerminalThemeEditor(
                        theme = current.terminalTheme,
                        fontSize = normalizeTerminalFontSize(current.terminalFontSize),
                        onChange = { draft = current.copy(terminalTheme = it) },
                        onReset = { draft = current.copy(terminalTheme = TerminalTheme()) },
                    )
                }
            }

            SectionCard(title = "终端快捷键") {
                Text(
                    "只在当前聚焦的活动终端生效。文本动作按原样写入，按键动作发送对应的终端按键输入。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                val candidatePrograms = candidateProgramsForShortcuts(current.shellPath, current.taskMenuItems)
                if (current.terminalShortcuts.isEmpty()) {
                    Text(
                        "尚未配置快捷键",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 6.dp),
                    )
                }
                current.terminalShortcuts.forEach { shortcut ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(shortcut.shortcut.ifBlank { "（未设置按键组合）" }, fontWeight = FontWeight.Medium)
                            Text(
                                shortcut.steps.joinToString(" ") { step ->
                                    when (step.kind) {
                                        "text" -> step.text.orEmpty()
                                        "enter" -> "Enter"
                                        else -> (step.modifiers.orEmpty() + step.key.orEmpty()).filter { it.isNotBlank() }.joinToString("+")
                                    }
                                }.ifBlank { "无动作" },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (!shortcut.includePrograms.isNullOrEmpty()) {
                                Text(
                                    "仅限程序：${shortcut.includePrograms.joinToString("、")}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        TextButton(onClick = { shortcutDialog = shortcut }) { Text("编辑") }
                        TextButton(onClick = {
                            draft = current.copy(terminalShortcuts = current.terminalShortcuts.filterNot { it.id == shortcut.id })
                        }) { Text("删除") }
                    }
                }
                OutlinedButton(
                    onClick = {
                        shortcutDialog = TerminalShortcut(
                            id = UUID.randomUUID().toString(),
                            shortcut = "",
                            steps = listOf(
                                TerminalShortcutStep(kind = "text", text = "\\"),
                                TerminalShortcutStep(kind = "key", key = "Enter", modifiers = emptyList()),
                            ),
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("新增快捷键") }
            }

            SectionCard(title = "终端备注模板") {
                Text(
                    "每条备注按“原文、备注”两行输出；发送时会在全部记录后追加统一后缀和换行。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedTextField(
                    value = current.terminalNoteTemplate.originalPrefix,
                    onValueChange = { draft = current.copy(terminalNoteTemplate = current.terminalNoteTemplate.copy(originalPrefix = it)) },
                    label = { Text("原文前缀") },
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = current.terminalNoteTemplate.notePrefix,
                    onValueChange = { draft = current.copy(terminalNoteTemplate = current.terminalNoteTemplate.copy(notePrefix = it)) },
                    label = { Text("备注前缀") },
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = current.terminalNoteTemplate.listSuffix,
                    onValueChange = { draft = current.copy(terminalNoteTemplate = current.terminalNoteTemplate.copy(listSuffix = it)) },
                    label = { Text("列表统一后缀") },
                    supportingText = { Text("可留空。发送时仍会保留结尾换行。") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            SectionCard(title = "任务菜单") {
                Text(
                    "右键菜单与“任务操作”下拉菜单共用此顺序。系统项可改名与调序，固定操作不可修改。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedButton(
                    onClick = {
                        menuEditorTarget = MenuEditorTarget(
                            item = TaskMenuItem(
                                id = "custom-${UUID.randomUUID()}",
                                kind = "command",
                                name = "自定义命令",
                                command = "",
                                arguments = emptyList(),
                                showTerminal = true,
                            ),
                            isCreate = true,
                        )
                    },
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                ) { Text("新增菜单项") }
                current.taskMenuItems.forEachIndexed { index, item ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(item.name, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                when (item.kind) {
                                    "command" -> listOfNotNull(item.command?.takeIf { it.isNotBlank() }, item.arguments?.takeIf { it.isNotEmpty() }?.joinToString(" ")).joinToString(" ")
                                    "agent-chat" -> "代理聊天"
                                    else -> "系统固定操作"
                                }.ifBlank { "未配置命令" },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                when {
                                    item.kind == "command" -> if (item.showTerminal) "显示终端" else "后台启动"
                                    item.kind == "agent-chat" -> "代理聊天"
                                    else -> "系统固定"
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                        TextButton(onClick = { menuEditorTarget = MenuEditorTarget(item, false) }) { Text("编辑") }
                        TextButton(
                            onClick = {
                                val list = current.taskMenuItems.toMutableList()
                                val target = index - 1
                                if (target >= 0) {
                                    val moved = list.removeAt(index)
                                    list.add(target, moved)
                                    draft = current.copy(taskMenuItems = list)
                                }
                            },
                            enabled = index > 0,
                        ) { Text("上移") }
                        TextButton(
                            onClick = {
                                val list = current.taskMenuItems.toMutableList()
                                val target = index + 1
                                if (target < list.size) {
                                    val moved = list.removeAt(index)
                                    list.add(target, moved)
                                    draft = current.copy(taskMenuItems = list)
                                }
                            },
                            enabled = index < current.taskMenuItems.lastIndex,
                        ) { Text("下移") }
                    }
                }
            }

            SectionCard(title = "生命周期编排") {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("命令链预设", fontWeight = FontWeight.Bold)
                        Text(
                            "新建任务可一键套用预设；任务创建后保留独立的链选择。",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    TextButton(onClick = {
                        presetEditorTarget = PresetEditorTarget(LifecyclePreset(id = "", name = "", chains = emptyMap()), true)
                    }) { Text("新增预设") }
                }
                SelectField(
                    label = "默认预设",
                    value = current.defaultLifecyclePresetId,
                    options = listOf("" to "不设置默认预设") + presets.map { it.id to it.name },
                    onSelect = { presetId -> setDefaultPreset(presetId) },
                )
                if (presets.isEmpty()) {
                    Text(
                        "尚无命令链预设。",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 4.dp),
                    )
                }
                presets.forEach { preset ->
                    val isDefault = preset.id == current.defaultLifecyclePresetId
                    Column(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(preset.name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            if (isDefault) {
                                Text("默认", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            }
                        }
                        val summary = LIFECYCLE_HOOK_IDS.mapNotNull { hook ->
                            val chainId = preset.chains[hook].orEmpty()
                            if (chainId.isBlank()) null else {
                                val chainName = chains.firstOrNull { it.id == chainId }?.name ?: "已删除命令链"
                                "${lifecycleHookLabel(hook)}: $chainName"
                            }
                        }.joinToString("；")
                        Text(
                            summary.ifBlank { "不执行命令链" },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Row {
                            TextButton(onClick = {
                                presetEditorTarget = PresetEditorTarget(
                                    preset.copy(chains = preset.chains.toMap()),
                                    false,
                                )
                            }) { Text("编辑") }
                            TextButton(onClick = { scope.launch { viewModel.copyLifecyclePreset(preset.id) } }) { Text("复制") }
                            TextButton(onClick = { setDefaultPreset(if (isDefault) "" else preset.id) }) {
                                Text(if (isDefault) "取消默认" else "设为默认")
                            }
                            TextButton(onClick = { scope.launch { viewModel.deleteLifecyclePreset(preset.id) } }) { Text("删除") }
                        }
                    }
                }

                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("命令库", fontWeight = FontWeight.Bold)
                        Text(
                            "系统目录命令只读；自定义命令通过所选 Shell 执行。",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    TextButton(onClick = {
                        commandEditorTarget = CommandEditorTarget(
                            LifecycleCommand(
                                id = "",
                                kind = "custom",
                                name = "",
                                command = "",
                                arguments = emptyList(),
                                chainArgumentMode = "disabled",
                                applicableHooks = emptyList(),
                            ),
                            true,
                        )
                    }) { Text("新增命令") }
                }
                commands.forEach { command ->
                    Column(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(command.name, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                            Text(
                                if (command.kind == "custom") "自定义" else "系统",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                        Text(
                            if (command.kind == "custom") {
                                listOfNotNull(command.command?.takeIf { it.isNotBlank() }, command.arguments.takeIf { it.isNotEmpty() }?.joinToString(" "))
                                    .joinToString(" ").ifBlank { "未配置命令" }
                            } else "系统内置命令",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        if (!command.documentation.isNullOrBlank()) {
                            Text(
                                command.documentation,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "适用：${lifecycleHooksLabelText(command.applicableHooks)}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.weight(1f),
                            )
                            if (command.kind == "custom") {
                                TextButton(onClick = {
                                    commandEditorTarget = CommandEditorTarget(
                                        command.copy(arguments = command.arguments.toList(), applicableHooks = command.applicableHooks.toList()),
                                        false,
                                    )
                                }) { Text("编辑") }
                                TextButton(onClick = {
                                    scope.launch { viewModel.deleteLifecycleCommand(command.id) }
                                }) { Text("删除") }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("命令链", fontWeight = FontWeight.Bold)
                        Text(
                            "同一条链可被多个钩子和任务复用，修改将在下次执行或重试时生效。",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    TextButton(onClick = {
                        chainEditorTarget = ChainEditorTarget(
                            LifecycleCommandChain(id = "", name = "", commands = emptyList(), applicableHooks = emptyList()),
                            true,
                        )
                    }) { Text("新增链") }
                }
                val commandNames = remember(commands) { commands.associate { it.id to it.name } }
                chains.forEach { chain ->
                    Column(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(chain.name, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                            TextButton(onClick = {
                                chainEditorTarget = ChainEditorTarget(
                                    chain.copy(
                                        commands = chain.commands.map { it.copy(arguments = it.arguments.toList()) },
                                        applicableHooks = chain.applicableHooks.toList(),
                                    ),
                                    false,
                                )
                            }) { Text("编辑") }
                            TextButton(onClick = { scope.launch { viewModel.copyLifecycleChain(chain.id) } }) { Text("复制") }
                            TextButton(onClick = { scope.launch { viewModel.deleteLifecycleChain(chain.id) } }) { Text("删除") }
                        }
                        Text(
                            chain.commands.joinToString(" → ") { reference -> commandNames[reference.commandId] ?: "已删除命令" }
                                .ifBlank { "未配置命令" },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            "适用：${lifecycleHooksLabelText(chain.applicableHooks)}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            SectionCard(title = "任务模板") {
                Text(
                    "当前模板决定新建、编辑、HTTP 和生命周期命令链可见的字段。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("任务模板", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                    TextButton(onClick = {
                        templateEditorTarget = TaskTemplate(
                            id = "task-template-${UUID.randomUUID()}",
                            name = "",
                            fields = listOf(
                                TaskTemplateField(
                                    key = "",
                                    displayName = "",
                                    inputType = "string",
                                    required = false,
                                    defaultValue = JsonPrimitive(""),
                                    injectEnvironment = false,
                                    multiple = false,
                                    updatable = true,
                                ),
                            ),
                        )
                    }) { Text("新增模板") }
                }
                SelectField(
                    label = "当前任务模板",
                    value = current.activeTaskTemplateId,
                    options = listOf("" to "不使用任务模板") + current.taskTemplates.map { it.id to it.name },
                    onSelect = { templateId -> updateTemplates(current.taskTemplates, templateId) },
                )
                if (current.taskTemplates.isEmpty()) {
                    Text(
                        "暂无任务模板。新建模板后可选择为当前模板。",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 4.dp),
                    )
                }
                current.taskTemplates.forEach { template ->
                    val blockedReason = when {
                        hasLegacyActiveTemplateFields -> "未执行或执行中的旧任务包含无法归属的模板字段，完成这些任务后才能删除模板"
                        template.id in activeTaskTemplateIds -> "未执行或执行中的任务正在使用此模板，暂不能删除"
                        else -> null
                    }
                    Column(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(template.name, fontWeight = FontWeight.Medium)
                                Text(
                                    "${template.fields.size} 个字段" + if (template.id == current.activeTaskTemplateId) " · 当前使用" else "",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            TextButton(onClick = {
                                templateEditorTarget = template.copy(fields = template.fields.map { it.copy() })
                            }) { Text("编辑") }
                            TextButton(
                                onClick = {
                                    val remaining = current.taskTemplates.filterNot { it.id == template.id }
                                    val nextActive = if (current.activeTaskTemplateId == template.id) "" else current.activeTaskTemplateId
                                    updateTemplates(remaining, nextActive)
                                },
                                enabled = blockedReason == null,
                            ) { Text("删除") }
                        }
                        if (blockedReason != null) {
                            Text(
                                blockedReason,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
        }
    }

    shortcutDialog?.let { shortcut ->
        ShortcutEditorDialog(
            shortcut = shortcut,
            candidatePrograms = candidateProgramsForShortcuts(current.shellPath, current.taskMenuItems),
            onDismiss = { shortcutDialog = null },
            onSave = { updated ->
                val exists = current.terminalShortcuts.any { it.id == updated.id }
                val next = if (exists) {
                    current.terminalShortcuts.map { if (it.id == updated.id) updated else it }
                } else current.terminalShortcuts + updated
                draft = current.copy(terminalShortcuts = next)
                shortcutDialog = null
            },
        )
    }

    menuEditorTarget?.let { target ->
        MenuItemEditorDialog(
            item = target.item,
            isCreate = target.isCreate,
            onDismiss = { menuEditorTarget = null },
            onSave = { updated ->
                val next = if (target.isCreate) {
                    current.taskMenuItems + updated
                } else {
                    current.taskMenuItems.map { if (it.id == updated.id) updated else it }
                }
                draft = current.copy(taskMenuItems = next)
                menuEditorTarget = null
            },
            onDelete = if (target.isCreate) null else {
                {
                    draft = current.copy(taskMenuItems = current.taskMenuItems.filterNot { it.id == target.item.id })
                    menuEditorTarget = null
                }
            },
        )
    }

    commandEditorTarget?.let { target ->
        LifecycleCommandEditorDialog(
            command = target.command,
            isCreate = target.isCreate,
            onDismiss = { commandEditorTarget = null },
            onSave = { updated ->
                scope.launch {
                    val saved = viewModel.saveLifecycleCommand(updated)
                    if (saved != null) commandEditorTarget = null
                }
            },
        )
    }

    chainEditorTarget?.let { target ->
        LifecycleChainEditorDialog(
            chain = target.chain,
            isCreate = target.isCreate,
            commands = commands,
            onDismiss = { chainEditorTarget = null },
            onSave = { updated ->
                scope.launch {
                    val saved = viewModel.saveLifecycleChain(updated)
                    if (saved != null) chainEditorTarget = null
                }
            },
        )
    }

    presetEditorTarget?.let { target ->
        LifecyclePresetEditorDialog(
            preset = target.preset,
            isCreate = target.isCreate,
            chains = chains,
            onDismiss = { presetEditorTarget = null },
            onSave = { updated ->
                scope.launch {
                    val saved = viewModel.saveLifecyclePreset(updated)
                    if (saved != null) presetEditorTarget = null
                }
            },
        )
    }

    templateEditorTarget?.let { template ->
        TaskTemplateEditorDialog(
            template = template,
            existingTemplates = current.taskTemplates,
            onDismiss = { templateEditorTarget = null },
            onSave = { updated ->
                val exists = current.taskTemplates.any { it.id == updated.id }
                val next = if (exists) {
                    current.taskTemplates.map { if (it.id == updated.id) updated else it }
                } else current.taskTemplates + updated
                updateTemplates(next, current.activeTaskTemplateId)
                templateEditorTarget = null
            },
        )
    }

    if (statusHelpOpen) {
        StatusHelpDialog { statusHelpOpen = false }
    }
}

@Composable
private fun TerminalThemeEditor(
    theme: TerminalTheme,
    fontSize: Int,
    onChange: (TerminalTheme) -> Unit,
    onReset: () -> Unit,
) {
    val previewTheme = normalizeTerminalTheme(theme)
    val background = parseTerminalColor(previewTheme.background)
    val foreground = parseTerminalColor(previewTheme.foreground)
    val green = parseTerminalColor(previewTheme.green)
    val brightWhite = parseTerminalColor(previewTheme.brightWhite)
    val selectionBackground = parseTerminalColor(previewTheme.selectionBackground)
    val selectionForeground = parseTerminalColor(previewTheme.selectionForeground)
    val previewStyle = androidx.compose.ui.text.TextStyle(
        fontFamily = FontFamily.Monospace,
        fontSize = fontSize.sp,
    )

    Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(background, RoundedCornerShape(8.dp))
                .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(8.dp))
                .padding(12.dp),
        ) {
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(color = green)) { append("taskai") }
                    withStyle(SpanStyle(color = foreground)) { append(" $ git status") }
                },
                style = previewStyle,
            )
            Text(
                "On branch main",
                color = brightWhite,
                style = previewStyle,
            )
            Box(
                modifier = Modifier
                    .background(selectionBackground, RoundedCornerShape(3.dp))
                    .padding(horizontal = 4.dp, vertical = 1.dp),
            ) {
                Text("已选择的终端输出", color = selectionForeground, style = previewStyle)
            }
        }

        Text("基础颜色", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
        basicThemeFields.forEach { (key, label) ->
            ThemeColorField(
                label = label,
                value = themeValue(theme, key),
                onChange = { value -> onChange(updateTerminalThemeColor(theme, key, value)) },
            )
        }
        val selectionOpacity = terminalThemeSelectionOpacity(theme)
        val selectionBase = theme.selectionBackground.take(7)
        val selectionAlphaSuffix = theme.selectionBackground.takeIf { it.length == 9 }?.substring(7, 9) ?: "FF"
        ThemeColorField(
            label = "选区背景",
            value = selectionBase,
            onChange = { value -> onChange(theme.copy(selectionBackground = value + selectionAlphaSuffix)) },
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("选区透明度", style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f))
            Text("$selectionOpacity%", style = MaterialTheme.typography.labelMedium)
        }
        Slider(
            value = selectionOpacity.toFloat(),
            onValueChange = { value ->
                val normalized = normalizeTerminalTheme(theme)
                val normalizedOpacity = value.roundToInt().coerceIn(0, 100)
                val alpha = Math.round(normalizedOpacity / 100f * 255f).toString(16).uppercase().padStart(2, '0')
                onChange(theme.copy(selectionBackground = normalized.selectionBackground.take(7) + alpha))
            },
            valueRange = 0f..100f,
        )

        Text("常规 ANSI", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
        ansiThemeFields.forEach { (key, label) ->
            ThemeColorField(
                label = label,
                value = themeValue(theme, key),
                onChange = { value -> onChange(updateTerminalThemeColor(theme, key, value)) },
            )
        }
        Text("高亮 ANSI", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
        brightAnsiThemeFields.forEach { (key, label) ->
            ThemeColorField(
                label = label,
                value = themeValue(theme, key),
                onChange = { value -> onChange(updateTerminalThemeColor(theme, key, value)) },
            )
        }
        OutlinedButton(
            onClick = onReset,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
        ) { Text("恢复默认终端配色") }
    }
}

private fun themeValue(theme: TerminalTheme, key: String): String = when (key) {
    "background" -> theme.background
    "foreground" -> theme.foreground
    "cursor" -> theme.cursor
    "cursorAccent" -> theme.cursorAccent
    "selectionForeground" -> theme.selectionForeground
    "black" -> theme.black
    "red" -> theme.red
    "green" -> theme.green
    "yellow" -> theme.yellow
    "blue" -> theme.blue
    "magenta" -> theme.magenta
    "cyan" -> theme.cyan
    "white" -> theme.white
    "brightBlack" -> theme.brightBlack
    "brightRed" -> theme.brightRed
    "brightGreen" -> theme.brightGreen
    "brightYellow" -> theme.brightYellow
    "brightBlue" -> theme.brightBlue
    "brightMagenta" -> theme.brightMagenta
    "brightCyan" -> theme.brightCyan
    "brightWhite" -> theme.brightWhite
    else -> ""
}

@Composable
private fun ThemeColorField(label: String, value: String, onChange: (String) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(28.dp)
                .background(parseTerminalColor(value), RoundedCornerShape(4.dp))
                .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(4.dp)),
        )
        Spacer(Modifier.width(8.dp))
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            label = { Text(label) },
            singleLine = true,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun NumberField(label: String, value: Int, onChange: (Int) -> Unit) {
    var text by remember(value) { mutableStateOf(value.toString()) }
    OutlinedTextField(
        value = text,
        onValueChange = { input ->
            text = input.filter { it.isDigit() }
            text.toIntOrNull()?.let(onChange)
        },
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
fun SelectField(
    label: String,
    value: String,
    options: List<Pair<String, String>>,
    enabled: Boolean = true,
    onSelect: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    val currentLabel = options.firstOrNull { it.first == value }?.second ?: value.ifBlank { "未选择" }
    Column(modifier = Modifier.fillMaxWidth()) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Box(modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = { expanded = true }, enabled = enabled, modifier = Modifier.fillMaxWidth()) { Text(currentLabel) }
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                options.forEach { (optionValue, optionLabel) ->
                    DropdownMenuItem(text = { Text(optionLabel) }, onClick = {
                        expanded = false
                        onSelect(optionValue)
                    })
                }
            }
        }
    }
}
