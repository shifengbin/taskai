package com.taskai.remote.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.taskai.remote.model.AgentDescriptor
import com.taskai.remote.model.GitRepositoryRecord
import com.taskai.remote.model.SettingsRecord
import com.taskai.remote.model.agentColorToken
import com.taskai.remote.model.agentDisplayName
import com.taskai.remote.model.TaskExtraInfo
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.state.AgentSessionRecord
import com.taskai.remote.state.TaskAIViewModel
import com.taskai.remote.state.TerminalRecord
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive

private data class DetailPalette(
    val isDark: Boolean,
    val surface: Color,
    val surface2: Color,
    val ink: Color,
    val muted: Color,
    val outline: Color,
    val cobalt: Color,
    val amber: Color,
    val violet: Color,
    val error: Color,
    val success: Color,
) {
    val onCobalt: Color get() = if (isDark) Color(0xFF042126) else Color.White
}

@Composable
private fun rememberDetailPalette(): DetailPalette {
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    return remember(dark) {
        if (dark) {
            DetailPalette(
                isDark = true,
                surface = Color(0x9E161D36),
                surface2 = Color(0x80212A4A),
                ink = Color(0xFFE8ECFF),
                muted = Color(0xFF8A93C2),
                outline = Color(0x2E7C8CD2),
                cobalt = Color(0xFF2DE2E6),
                amber = Color(0xFFF3C969),
                violet = Color(0xFFB06BFF),
                error = Color(0xFFFF5D73),
                success = Color(0xFF4ADE80),
            )
        } else {
            DetailPalette(
                isDark = false,
                surface = Color(0xB8FFFFFF),
                surface2 = Color(0x80FFFFFF),
                ink = Color(0xFF0E1730),
                muted = Color(0xFF5A6588),
                outline = Color(0x1F14285A),
                cobalt = Color(0xFF0BA5BE),
                amber = Color(0xFFB97816),
                violet = Color(0xFF7C3AED),
                error = Color(0xFFE0413E),
                success = Color(0xFF16A34A),
            )
        }
    }
}

@Composable
fun TaskDetailScreen(
    viewModel: TaskAIViewModel,
    taskId: String,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onOpenTerminal: (taskId: String, terminalId: String) -> Unit,
    onOpenAgent: (sessionId: String) -> Unit,
) {
    val tasks by viewModel.tasks.collectAsStateWithLifecycle()
    val terminals by viewModel.terminals.collectAsStateWithLifecycle()
    val agents by viewModel.agentSessions.collectAsStateWithLifecycle()
    val agentCatalog by viewModel.agentCatalog.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val task = tasks.firstOrNull { it.id == taskId }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val palette = rememberDetailPalette()
    var activeTab by remember(taskId) { mutableStateOf("project") }
    var finishOpen by remember { mutableStateOf(false) }
    var deleteOpen by remember { mutableStateOf(false) }
    var startRequested by remember { mutableStateOf(false) }
    var gitAvailable by remember { mutableStateOf(false) }
    var repositories by remember { mutableStateOf<List<GitRepositoryRecord>?>(null) }
    var gitLoading by remember { mutableStateOf(false) }
    var gitLoadError by remember { mutableStateOf<String?>(null) }
    val gitCommitMessages = remember { mutableStateMapOf<String, String>() }
    val gitBusyPaths = remember { mutableStateMapOf<String, Boolean>() }
    val gitErrors = remember { mutableStateMapOf<String, String>() }

    LaunchedEffect(agentCatalog) {
        if (agentCatalog == null) viewModel.loadAgentCatalog(silent = true)
    }

    LaunchedEffect(taskId) {
        viewModel.rememberLastTaskPage(taskId)
        gitAvailable = viewModel.hasTaskGitWorkspace(taskId)
        if (!gitAvailable) {
            repositories = emptyList()
            return@LaunchedEffect
        }
        gitLoading = true
        gitLoadError = null
        val list = viewModel.listTaskGitRepositories(taskId) { gitLoadError = it }
        gitLoading = false
        if (list != null) repositories = list
    }

    LaunchedEffect(task?.status) {
        if (startRequested && task?.status == "running") {
            startRequested = false
            onBack()
        }
    }

    fun loadGitRepositories() {
        if (gitLoading) return
        gitLoading = true
        gitLoadError = null
        scope.launch {
            val list = viewModel.listTaskGitRepositories(taskId) { gitLoadError = it }
            gitLoading = false
            if (list != null) repositories = list
        }
    }

    fun runGitAction(repository: GitRepositoryRecord) {
        if (gitBusyPaths[repository.path] == true) return
        if (repository.action == "commit" && gitCommitMessages[repository.path].orEmpty().trim().isEmpty()) {
            gitErrors[repository.path] = "必须填写提交信息"
            return
        }
        gitErrors.remove(repository.path)
        gitBusyPaths[repository.path] = true
        scope.launch {
            var actionError: String? = null
            val result = when (repository.action) {
                "commit" -> viewModel.commitTaskGitRepository(taskId, repository.path, gitCommitMessages[repository.path].orEmpty().trim()) {
                    actionError = it
                }
                "publish" -> viewModel.publishTaskGitRepository(taskId, repository.path) { actionError = it }
                "sync" -> viewModel.syncTaskGitRepository(taskId, repository.path) { actionError = it }
                else -> repository
            }
            if (result != null) {
                repositories = repositories?.map { if (it.path == repository.path) result else it }
                if (result.action != "commit") gitCommitMessages[repository.path] = ""
            } else {
                val refreshed = viewModel.listTaskGitRepositories(taskId)
                if (refreshed != null) repositories = refreshed
                gitErrors[repository.path] = actionError ?: "操作失败，请稍后重试"
            }
            gitBusyPaths[repository.path] = false
        }
    }

    val shownTab = if (gitAvailable && activeTab == "git") "git" else "project"

    AppScreen(
        title = "任务详情",
        onBack = onBack,
        topBarColor = palette.surface,
        actions = {
            if (task != null) {
                TextButton(onClick = onEdit) {
                    Text("编辑", color = palette.cobalt, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                }
            }
        },
    ) { padding ->
        if (task == null) {
            Column(modifier = Modifier.fillMaxSize().padding(padding)) {
                EmptyHint("任务不存在或已被删除")
                TextButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text("返回任务列表") }
            }
            return@AppScreen
        }
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 14.dp)
                .padding(top = 10.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            DetailHeading(task = task, palette = palette)
            DetailActionRow(
                task = task,
                startRequested = startRequested,
                palette = palette,
                onStart = {
                    startRequested = true
                    viewModel.startTask(task.id) { startRequested = false }
                },
                onFinish = { finishOpen = true },
                onShelve = { viewModel.setTaskShelved(task.id, !task.shelved) },
                onDelete = { deleteOpen = true },
            )
            task.lifecycleExecution?.let { execution ->
                LifecycleExecutionBanner(
                    task = task,
                    palette = palette,
                    onRetry = { viewModel.retryLifecycle(task.id) },
                )
            }
            if (gitAvailable) {
                DetailTabs(selectedTab = shownTab, palette = palette, onSelect = { activeTab = it })
            }
            if (shownTab == "git") {
                GitTabContent(
                    palette = palette,
                    gitLoading = gitLoading,
                    repositories = repositories,
                    gitLoadError = gitLoadError,
                    gitCommitMessages = gitCommitMessages,
                    gitBusyPaths = gitBusyPaths,
                    gitErrors = gitErrors,
                    onRefresh = { loadGitRepositories() },
                    onMessageChange = { path, value ->
                        gitCommitMessages[path] = value
                        gitErrors.remove(path)
                    },
                    onAction = { runGitAction(it) },
                )
            } else {
                ProjectTabContent(
                    task = task,
                    settings = settings,
                    terminals = terminals.filter { it.taskId == task.id },
                    agents = agents.filter { it.taskId == task.id },
                    agentDescriptors = agentCatalog?.agents.orEmpty().sortedBy { it.autoMenuOrder },
                    palette = palette,
                    onCopyLifecycleInput = {
                        scope.launch {
                            val value = viewModel.getLifecycleCommandInput(task.id)
                            if (value != null) {
                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                clipboard?.setPrimaryClip(ClipData.newPlainText("lifecycle-input", value))
                                viewModel.showMessage("已复制生命周期命令输入")
                            }
                        }
                    },
                    onCreateTerminal = {
                        scope.launch {
                            val record = viewModel.createTerminal(task.id)
                            if (record != null) onOpenTerminal(record.taskId, record.id)
                        }
                    },
                    onStartAgent = { agent ->
                        scope.launch {
                            val record = viewModel.startAgentChat(task.id, agent)
                            if (record != null) onOpenAgent(record.id)
                        }
                    },
                    onOpenTerminal = { onOpenTerminal(task.id, it.id) },
                    onOpenAgent = { onOpenAgent(it.id) },
                )
            }
        }
    }

    if (finishOpen) {
        ConfirmDialog(
            title = "结束任务",
            message = "确认结束任务「${task?.title.orEmpty()}」？",
            confirmText = "结束",
            onConfirm = {
                task?.let { viewModel.finishTask(it.id) }
                finishOpen = false
            },
            onDismiss = { finishOpen = false },
        )
    }
    if (deleteOpen) {
        ConfirmDialog(
            title = "删除任务",
            message = "确认删除选中的任务记录？",
            confirmText = "删除",
            destructive = true,
            onConfirm = {
                task?.let { viewModel.deleteTasks(listOf(it.id)) }
                deleteOpen = false
                onBack()
            },
            onDismiss = { deleteOpen = false },
        )
    }
}

// ------------------------- 标题与操作 -------------------------

@Composable
private fun DetailHeading(task: TaskRecord, palette: DetailPalette) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.Top) {
            Box(
                modifier = Modifier
                    .padding(top = 4.dp)
                    .width(4.dp)
                    .height(22.dp)
                    .background(parseHexColor(task.color), RoundedCornerShape(50)),
            )
            Spacer(Modifier.width(10.dp))
            Text(
                task.title,
                color = palette.ink,
                fontSize = 20.sp,
                lineHeight = 26.sp,
                fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            TaskStatusChip(task = task, palette = palette)
        }
        Text(
            task.description.ifBlank { "暂无任务描述" },
            color = if (task.description.isBlank()) palette.muted else palette.ink.copy(alpha = 0.84f),
            fontSize = 14.sp,
            lineHeight = 21.sp,
            modifier = Modifier.padding(top = 10.dp),
        )
        val meta = buildList {
            add("实时状态：${realtimeStatusLabel(task.realtimeStatus)}")
            add("颜色：${task.color}")
            add("创建：${task.createdAt}")
            task.completedAt?.takeIf { it.isNotBlank() }?.let { add("完成：$it") }
        }.joinToString("  ·  ")
        Text(
            meta,
            color = palette.muted,
            fontSize = 11.sp,
            lineHeight = 16.sp,
            modifier = Modifier.padding(top = 10.dp),
        )
    }
}

@Composable
private fun TaskStatusChip(task: TaskRecord, palette: DetailPalette) {
    val (background, border, foreground) = when (task.status) {
        "running" -> Triple(palette.cobalt.copy(alpha = 0.14f), palette.cobalt.copy(alpha = 0.5f), palette.cobalt)
        "completed" -> Triple(palette.success.copy(alpha = 0.12f), palette.success.copy(alpha = 0.45f), palette.success)
        else -> Triple(palette.surface2, palette.outline, palette.muted)
    }
    Box(
        modifier = Modifier
            .background(background, RoundedCornerShape(50))
            .border(1.dp, border, RoundedCornerShape(50))
            .padding(horizontal = 9.dp, vertical = 3.dp),
    ) {
        Text(
            taskStatusLabel(task.status) + if (task.shelved) " · 已搁置" else "",
            color = foreground,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
        )
    }
}

@Composable
private fun DetailActionRow(
    task: TaskRecord,
    startRequested: Boolean,
    palette: DetailPalette,
    onStart: () -> Unit,
    onFinish: () -> Unit,
    onShelve: () -> Unit,
    onDelete: () -> Unit,
) {
    val actions = buildList {
        if (task.status == "pending") add("start")
        if (task.status == "running") {
            add("finish")
            add("shelve")
        }
        if (canDeleteTaskRecord(task)) add("delete")
    }
    if (actions.isEmpty()) return
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        actions.forEach { action ->
            val shape = RoundedCornerShape(10.dp)
            when (action) {
                "start" -> Button(
                    onClick = onStart,
                    enabled = !startRequested,
                    shape = shape,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = palette.cobalt,
                        contentColor = palette.onCobalt,
                    ),
                    modifier = Modifier.weight(1f).height(42.dp),
                ) {
                    if (startRequested) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = palette.onCobalt)
                        Spacer(Modifier.width(6.dp))
                        Text("启动中…", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    } else {
                        Text("开始任务", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    }
                }
                "finish" -> Button(
                    onClick = onFinish,
                    shape = shape,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = palette.error,
                        contentColor = Color.White,
                    ),
                    modifier = Modifier.weight(1f).height(42.dp),
                ) { Text("结束任务", fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                "shelve" -> OutlinedButton(
                    onClick = onShelve,
                    shape = shape,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    border = BorderStroke(1.dp, palette.outline),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = palette.ink),
                    modifier = Modifier.weight(1f).height(42.dp),
                ) { Text(if (task.shelved) "取消搁置" else "搁置任务", fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                "delete" -> OutlinedButton(
                    onClick = onDelete,
                    shape = shape,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    border = BorderStroke(1.dp, palette.error.copy(alpha = 0.55f)),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = palette.error),
                    modifier = Modifier.weight(1f).height(42.dp),
                ) { Text("删除任务", fontSize = 13.sp, fontWeight = FontWeight.Bold) }
            }
        }
    }
}

@Composable
private fun LifecycleExecutionBanner(task: TaskRecord, palette: DetailPalette, onRetry: () -> Unit) {
    val execution = task.lifecycleExecution ?: return
    val failed = execution.state == "failed"
    val accent = if (failed) palette.error else palette.amber
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(accent.copy(alpha = 0.08f), RoundedCornerShape(12.dp))
            .border(1.dp, accent.copy(alpha = 0.5f), RoundedCornerShape(12.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(modifier = Modifier.size(8.dp).background(accent, RoundedCornerShape(50)))
            Spacer(Modifier.width(8.dp))
            Text(
                "${lifecycleHookLabel(execution.hook)} · ${execution.currentCommandName ?: "命令"}（${execution.currentIndex}/${execution.commandCount}）",
                color = palette.ink,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
        }
        if (!execution.error.isNullOrBlank()) {
            Text(
                execution.error,
                color = accent,
                fontSize = 12.sp,
                lineHeight = 18.sp,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
        if (failed) {
            Text(
                "重试生命周期命令链",
                color = palette.error,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .padding(top = 6.dp)
                    .clickable(onClick = onRetry)
                    .padding(vertical = 2.dp),
            )
        }
    }
}

@Composable
private fun DetailTabs(selectedTab: String, palette: DetailPalette, onSelect: (String) -> Unit) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.fillMaxWidth().height(38.dp)) {
            listOf("project" to "项目信息", "git" to "Git").forEach { (id, label) ->
                val active = id == selectedTab
                Box(
                    modifier = Modifier.weight(1f).height(38.dp).clickable { onSelect(id) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label,
                        color = if (active) palette.ink else palette.muted,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    if (active) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .fillMaxWidth()
                                .height(2.dp)
                                .background(palette.cobalt),
                        )
                    }
                }
            }
        }
        Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(palette.outline))
    }
}

// ------------------------- 项目信息页 -------------------------

@Composable
private fun ProjectTabContent(
    task: TaskRecord,
    settings: SettingsRecord?,
    terminals: List<TerminalRecord>,
    agents: List<AgentSessionRecord>,
    agentDescriptors: List<AgentDescriptor>,
    palette: DetailPalette,
    onCopyLifecycleInput: () -> Unit,
    onCreateTerminal: () -> Unit,
    onStartAgent: (String) -> Unit,
    onOpenTerminal: (TerminalRecord) -> Unit,
    onOpenAgent: (AgentSessionRecord) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        DetailSection(title = "终端与代理会话", palette = palette) {
            DetailCard(palette) {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    DetailSessionAction("新建终端", palette, Modifier, onCreateTerminal)
                    agentDescriptors.forEach { descriptor ->
                        val label = descriptor.displayName.ifBlank { descriptor.id }
                        if (label.isNotBlank()) {
                            DetailSessionAction(label, palette, Modifier) { onStartAgent(descriptor.id) }
                        }
                    }
                }
                if (terminals.isEmpty() && agents.isEmpty()) {
                    Text(
                        "暂无终端或代理会话",
                        color = palette.muted,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }
                terminals.forEach { terminal ->
                    DetailDivider(palette)
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable { onOpenTerminal(terminal) }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(modifier = Modifier.width(32.dp).height(32.dp), contentAlignment = Alignment.Center) {
                            Text(
                                ">_",
                                color = if (terminal.state == "exited") palette.muted else palette.cobalt,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Spacer(Modifier.width(6.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                terminal.alias?.takeIf { it.isNotBlank() } ?: terminal.title?.takeIf { it.isNotBlank() } ?: "终端",
                                color = palette.ink,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                if (terminal.state == "exited") "已退出" else "终端 · 运行中",
                                color = palette.muted,
                                fontSize = 11.sp,
                            )
                        }
                        Text("›", color = palette.muted, fontSize = 18.sp)
                    }
                }
                agents.forEach { session ->
                    DetailDivider(palette)
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable { onOpenAgent(session) }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CompactAvatar(
                            seed = "${session.info.agent}:${session.id}",
                            mood = detailAgentAvatarMood(session),
                            size = 32.dp,
                        )
                        Spacer(Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                session.displayName(),
                                color = palette.ink,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            val agentColor = when (agentColorToken(session.info.agent)) {
                                "cobalt" -> palette.cobalt
                                "violet" -> palette.violet
                                "amber" -> palette.amber
                                else -> palette.muted
                            }
                            Text(
                                "${agentDisplayName(session.info.agent)} · ${detailAgentStatusLabel(session.status)}",
                                color = agentColor,
                                fontSize = 11.sp,
                            )
                        }
                        Text("›", color = palette.muted, fontSize = 18.sp)
                    }
                }
            }
        }

        DetailSection(title = "任务模板", palette = palette) {
            val template = settings?.taskTemplates?.firstOrNull { it.id == task.taskTemplateId }
            if (template != null) {
                DetailCard(palette) {
                    Text(template.name, color = palette.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    template.fields.forEach { field ->
                        DetailDivider(palette)
                        val value = task.templateFields[field.key] ?: field.defaultValue
                        val display = templateValueText(value)
                        DetailValueBlock(label = field.displayName.ifBlank { field.key }, value = display, palette = palette)
                        val environment = if (field.inputType != "directories" && field.injectEnvironment) {
                            "TASKAI_${field.key.uppercase()}=$display"
                        } else null
                        Text(
                            "字段键 ${field.key} · " + (environment?.let { "环境变量 $it（仅自定义生命周期 Shell 命令）" } ?: "不生成环境变量"),
                            color = palette.muted,
                            fontSize = 11.sp,
                            lineHeight = 16.sp,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                }
            } else if (task.templateFields.isNotEmpty()) {
                DetailCard(palette) {
                    task.templateFields.entries.forEachIndexed { index, (key, value) ->
                        if (index > 0) DetailDivider(palette)
                        DetailValueBlock(label = key, value = templateValueText(value), palette = palette)
                        Text(
                            "字段键 $key",
                            color = palette.muted,
                            fontSize = 11.sp,
                            modifier = Modifier.padding(top = 3.dp),
                        )
                    }
                }
            } else {
                DetailInfoBox("未启用任务模板", palette)
            }
        }

        DetailSection(title = "额外信息", palette = palette) {
            if (task.extraInfo.isEmpty()) {
                DetailInfoBox("未添加额外信息", palette)
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    task.extraInfo.groupBy { it.catalogue.ifBlank { "未分类" } }.forEach { (catalogue, infos) ->
                        ExtraInfoCatalogueCard(catalogue = catalogue, infos = infos, palette = palette)
                    }
                }
            }
        }

        DetailSection(title = "系统环境变量", palette = palette) {
            DetailCard(palette) {
                listOf(
                    "TASKAI_TASK_ID" to "任务关联的自定义命令和前后置脚本",
                    "TASKAI_TERMINAL_ID" to "仅新建的普通终端和显示终端的自定义命令",
                    "TASKAI_STATUS_API" to "本机 HTTP 服务正在监听时，注入到之后新建的终端",
                ).forEachIndexed { index, (key, description) ->
                    if (index > 0) DetailDivider(palette)
                    Column(modifier = Modifier.fillMaxWidth()) {
                        Text(key, color = palette.ink, fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
                        Text(description, color = palette.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(top = 2.dp))
                    }
                }
            }
        }

        OutlinedButton(
            onClick = onCopyLifecycleInput,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, palette.outline),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = palette.cobalt),
            modifier = Modifier.fillMaxWidth().height(42.dp),
        ) {
            Text("复制当前命令链输入 JSON", fontSize = 13.sp, fontWeight = FontWeight.Bold)
        }

        if (task.status == "running" && !task.workspacePath.isNullOrBlank()) {
            DetailSection(title = "工作目录", palette = palette) {
                DetailCard(palette) {
                    Text(
                        task.workspacePath,
                        color = palette.ink,
                        fontSize = 12.sp,
                        lineHeight = 18.sp,
                        fontFamily = FontFamily.Monospace,
                    )
                }
            }
        }

    }
}

@Composable
private fun ExtraInfoCatalogueCard(catalogue: String, infos: List<TaskExtraInfo>, palette: DetailPalette) {
    DetailCard(palette) {
        Text(catalogue, color = palette.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        infos.forEachIndexed { index, info ->
            if (index > 0) DetailDivider(palette)
            val name = info.displayName?.takeIf { it.isNotBlank() }
                ?: info.fields.firstOrNull { it.key == "name" }?.value?.takeIf { it.isNotBlank() }
                ?: catalogue
            Text(
                name,
                color = palette.ink,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(top = if (index > 0) 8.dp else 6.dp),
            )
            info.fields.forEach { field ->
                DetailKeyValueRow(field.displayName.ifBlank { field.key }, field.value?.takeIf { it.isNotBlank() } ?: "—", palette)
            }
            info.parameters.forEach { parameter ->
                val value = if (parameter.inputType == "checkbox") {
                    if (parameter.value == "true") "是" else "否"
                } else {
                    parameter.value.takeIf { it.isNotBlank() } ?: "—"
                }
                DetailKeyValueRow(parameter.displayName.ifBlank { parameter.key }, value, palette)
            }
        }
    }
}

@Composable
private fun DetailSessionAction(label: String, palette: DetailPalette, modifier: Modifier, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick,
        shape = RoundedCornerShape(9.dp),
        border = BorderStroke(1.dp, palette.outline),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = palette.ink),
        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
        modifier = modifier.height(36.dp),
    ) {
        Text(label, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

// ------------------------- Git 页 -------------------------

@Composable
private fun GitTabContent(
    palette: DetailPalette,
    gitLoading: Boolean,
    repositories: List<GitRepositoryRecord>?,
    gitLoadError: String?,
    gitCommitMessages: Map<String, String>,
    gitBusyPaths: Map<String, Boolean>,
    gitErrors: Map<String, String>,
    onRefresh: () -> Unit,
    onMessageChange: (String, String) -> Unit,
    onAction: (GitRepositoryRecord) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Git 仓库", color = palette.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onRefresh, enabled = !gitLoading, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)) {
                Text(if (gitLoading) "读取中…" else "刷新", color = palette.cobalt, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
        gitLoadError?.let { DetailErrorBox(it, palette) }
        if (gitLoading && repositories == null) {
            DetailInfoBox("正在读取 Git 仓库…", palette)
        } else if (!gitLoading && gitLoadError == null && repositories.isNullOrEmpty()) {
            DetailInfoBox("当前工作目录没有 Git 仓库", palette)
        } else {
            repositories.orEmpty().forEach { repository ->
                GitRepositoryCard(
                    repository = repository,
                    palette = palette,
                    message = gitCommitMessages[repository.path].orEmpty(),
                    busy = gitBusyPaths[repository.path] == true,
                    error = gitErrors[repository.path],
                    onMessageChange = { onMessageChange(repository.path, it) },
                    onAction = { onAction(repository) },
                )
            }
        }
    }
}

@Composable
private fun GitRepositoryCard(
    repository: GitRepositoryRecord,
    palette: DetailPalette,
    message: String,
    busy: Boolean,
    error: String?,
    onMessageChange: (String) -> Unit,
    onAction: () -> Unit,
) {
    DetailCard(palette) {
        Text(
            repository.path,
            color = palette.ink,
            fontSize = 13.sp,
            lineHeight = 18.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
        )
        if (!repository.branch.isNullOrBlank() || !repository.remote.isNullOrBlank()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 7.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repository.branch?.takeIf { it.isNotBlank() }?.let { branch ->
                    Box(
                        modifier = Modifier
                            .background(palette.surface2, RoundedCornerShape(5.dp))
                            .border(1.dp, palette.outline, RoundedCornerShape(5.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) { Text(branch, color = palette.ink, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                }
                repository.remote?.takeIf { it.isNotBlank() }?.let { remote ->
                    Box(
                        modifier = Modifier
                            .background(palette.cobalt.copy(alpha = 0.10f), RoundedCornerShape(5.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Text(
                            remote,
                            color = palette.cobalt,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
        val status = when {
            repository.dirty -> "存在未提交改动"
            repository.branch.isNullOrBlank() -> "当前未处于本地分支"
            repository.remoteBranchExists -> "远程已有当前分支"
            else -> "远程尚无当前分支"
        }
        Text(status, color = palette.muted, fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
        if (!repository.notice.isNullOrBlank()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp)
                    .background(palette.amber.copy(alpha = 0.08f), RoundedCornerShape(8.dp))
                    .border(1.dp, palette.amber.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                Text(repository.notice, color = palette.ink, fontSize = 12.sp, lineHeight = 17.sp)
            }
        }
        if (repository.action == "commit") {
            OutlinedTextField(
                value = message,
                onValueChange = onMessageChange,
                label = { Text("提交信息") },
                enabled = !busy,
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            )
            Text(
                "将暂存并提交该仓库的全部改动。",
                color = palette.muted,
                fontSize = 11.sp,
                modifier = Modifier.padding(top = 3.dp),
            )
        }
        error?.let {
            Box(modifier = Modifier.padding(top = 8.dp)) { DetailErrorBox(it, palette) }
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (repository.action != "none") {
                val label = when (repository.action) {
                    "commit" -> "提交"
                    "publish" -> "发布分支"
                    "sync" -> "同步远程"
                    else -> "不可操作"
                }
                Button(
                    onClick = onAction,
                    enabled = !busy && !(repository.action == "sync" && repository.synchronized),
                    shape = RoundedCornerShape(9.dp),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 0.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = palette.cobalt,
                        contentColor = palette.onCobalt,
                    ),
                    modifier = Modifier.height(36.dp),
                ) {
                    if (busy) {
                        CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = palette.onCobalt)
                        Spacer(Modifier.width(6.dp))
                        Text("处理中…", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    } else {
                        Text(label, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
            } else {
                Text("当前不可操作", color = palette.muted, fontSize = 12.sp)
            }
        }
    }
}

// ------------------------- 通用详情组件 -------------------------

@Composable
private fun DetailSection(title: String, palette: DetailPalette, content: @Composable () -> Unit) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Text(
            title,
            color = palette.muted,
            fontSize = 11.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.8.sp,
            modifier = Modifier.padding(start = 2.dp, bottom = 6.dp),
        )
        content()
    }
}

@Composable
private fun DetailCard(palette: DetailPalette, content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(palette.surface, RoundedCornerShape(12.dp))
            .border(1.dp, palette.outline, RoundedCornerShape(12.dp))
            .padding(12.dp),
    ) { content() }
}

@Composable
private fun DetailInfoBox(text: String, palette: DetailPalette) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(palette.surface2.copy(alpha = 0.5f), RoundedCornerShape(12.dp))
            .border(1.dp, palette.outline, RoundedCornerShape(12.dp))
            .padding(horizontal = 12.dp, vertical = 11.dp),
    ) {
        Text(text, color = palette.muted, fontSize = 12.sp)
    }
}

@Composable
private fun DetailErrorBox(text: String, palette: DetailPalette) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(palette.error.copy(alpha = 0.08f), RoundedCornerShape(8.dp))
            .border(1.dp, palette.error.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
            .padding(horizontal = 8.dp, vertical = 6.dp),
    ) {
        Text(text, color = palette.error, fontSize = 12.sp, lineHeight = 17.sp)
    }
}

@Composable
private fun DetailDivider(palette: DetailPalette) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 8.dp)
            .height(1.dp)
            .background(palette.outline.copy(alpha = 0.65f)),
    )
}

@Composable
private fun DetailValueBlock(label: String, value: String, palette: DetailPalette) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Text(
            label,
            color = palette.muted,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 0.4.sp,
        )
        Text(
            value,
            color = palette.ink,
            fontSize = 14.sp,
            lineHeight = 20.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(top = 2.dp),
        )
    }
}

@Composable
private fun DetailKeyValueRow(label: String, value: String, palette: DetailPalette) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 5.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Text(
            label,
            color = palette.muted,
            fontSize = 12.sp,
            lineHeight = 18.sp,
            modifier = Modifier.width(96.dp),
        )
        Text(
            value,
            color = palette.ink,
            fontSize = 13.sp,
            lineHeight = 18.sp,
            modifier = Modifier.weight(1f),
        )
    }
}

private fun detailAgentAvatarMood(session: AgentSessionRecord): String = when (session.status) {
    "working" -> "working"
    "question" -> "waiting"
    "error" -> "failed"
    "unread" -> "happy"
    else -> if (session.state == "starting") "thinking" else "idle"
}

private fun detailAgentStatusLabel(status: String): String = when (status) {
    "working" -> "正在执行"
    "unread" -> "有未读回复"
    "error" -> "异常"
    "question" -> "等待回答"
    else -> "空闲"
}

private fun templateValueText(value: JsonElement?): String {
    if (value == null) return "—"
    return when (value) {
        is JsonPrimitive -> value.content.ifBlank { "—" }
        is JsonArray -> value.joinToString("、") { element ->
            (element as? JsonPrimitive)?.content.orEmpty()
        }.ifBlank { "—" }
        else -> value.toString()
    }
}
