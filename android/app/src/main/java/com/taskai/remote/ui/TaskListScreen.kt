package com.taskai.remote.ui

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.taskai.remote.model.SessionCatalogEntry
import com.taskai.remote.model.TaskMenuItem
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.agentColorToken
import com.taskai.remote.model.agentDisplayName
import com.taskai.remote.model.agentKindForCommand
import com.taskai.remote.net.ConnectionState
import com.taskai.remote.state.AgentSessionRecord
import com.taskai.remote.state.TaskAIViewModel
import com.taskai.remote.state.TaskStartFeedback
import com.taskai.remote.state.TerminalRecord
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// ------------------------- PC 任务列表配色与状态 -------------------------

private data class TaskListPalette(
    val surface: Color,
    val surface2: Color,
    val ink: Color,
    val muted: Color,
    val outline: Color,
    val cobalt: Color,
    val amber: Color,
    val violet: Color,
    val error: Color,
)

@Composable
private fun rememberTaskListPalette(): TaskListPalette {
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    return remember(dark) {
        if (dark) {
            TaskListPalette(
                surface = Color(0x9E161D36),
                surface2 = Color(0x80212A4A),
                ink = Color(0xFFE8ECFF),
                muted = Color(0xFF8A93C2),
                outline = Color(0x2E7C8CD2),
                cobalt = Color(0xFF2DE2E6),
                amber = Color(0xFFF3C969),
                violet = Color(0xFFB06BFF),
                error = Color(0xFFFF5D73),
            )
        } else {
            TaskListPalette(
                surface = Color(0xB8FFFFFF),
                surface2 = Color(0x80FFFFFF),
                ink = Color(0xFF0E1730),
                muted = Color(0xFF5A6588),
                outline = Color(0x1F14285A),
                cobalt = Color(0xFF0BA5BE),
                amber = Color(0xFFB97816),
                violet = Color(0xFF7C3AED),
                error = Color(0xFFE0413E),
            )
        }
    }
}

private enum class ItemDisplayStatus { IDLE, WORKING, UNREAD, WAITING, ERROR }

private fun itemStatusFromWire(status: String?): ItemDisplayStatus = when (status) {
    "working" -> ItemDisplayStatus.WORKING
    "unread" -> ItemDisplayStatus.UNREAD
    "waiting", "question" -> ItemDisplayStatus.WAITING
    "error", "exited" -> ItemDisplayStatus.ERROR
    else -> ItemDisplayStatus.IDLE
}

private fun realtimePriority(status: String): Int = when (status) {
    "error" -> 4
    "waiting" -> 3
    "unread" -> 2
    "working" -> 1
    else -> 0
}

private fun terminalDisplayStatus(terminal: TerminalRecord): ItemDisplayStatus {
    val raw = terminal.realtimeStatus?.takeIf { it.isNotBlank() }
        ?: if (terminal.state == "exited") "error" else "idle"
    return itemStatusFromWire(raw)
}

private fun terminalStatusLabel(terminal: TerminalRecord): String = when (terminalDisplayStatus(terminal)) {
    ItemDisplayStatus.WORKING -> "工作中"
    ItemDisplayStatus.UNREAD -> "未读"
    ItemDisplayStatus.WAITING -> "等待回答"
    ItemDisplayStatus.ERROR -> "异常"
    ItemDisplayStatus.IDLE -> "空闲"
}

private fun agentSessionDisplayStatus(session: AgentSessionRecord): ItemDisplayStatus = when (session.status) {
    "working" -> ItemDisplayStatus.WORKING
    "unread" -> ItemDisplayStatus.UNREAD
    "question" -> ItemDisplayStatus.WAITING
    "error" -> ItemDisplayStatus.ERROR
    else -> ItemDisplayStatus.IDLE
}

private fun agentSessionStatusLabel(status: String): String = when (status) {
    "working" -> "正在执行"
    "unread" -> "有未读回复"
    "error" -> "异常"
    "question" -> "等待回答"
    else -> "空闲"
}

private fun agentAvatarMood(session: AgentSessionRecord): String = when (session.status) {
    "working" -> "working"
    "question" -> "waiting"
    "error" -> "failed"
    "unread" -> "happy"
    else -> if (session.state == "starting") "thinking" else "idle"
}

private fun taskDisplayStatus(
    task: TaskRecord,
    terminals: List<TerminalRecord>,
    sessions: List<AgentSessionRecord>,
): Pair<ItemDisplayStatus, String> {
    var bestStatus = ItemDisplayStatus.IDLE
    var bestLabel = "空闲"
    var bestPriority = 0
    fun consider(status: ItemDisplayStatus, label: String, priority: Int) {
        if (priority > bestPriority) {
            bestStatus = status
            bestLabel = label
            bestPriority = priority
        }
    }
    task.realtimeStatus?.takeIf { it.isNotBlank() }?.let { raw ->
        val status = itemStatusFromWire(raw)
        consider(status, realtimeStatusLabel(raw), realtimePriority(raw))
    }
    terminals.forEach { terminal ->
        val status = terminalDisplayStatus(terminal)
        consider(status, terminalStatusLabel(terminal), realtimePriority(status.name.lowercase()))
    }
    sessions.forEach { session ->
        if (session.status == "question") {
            consider(ItemDisplayStatus.WAITING, "等待回答", 3)
        } else {
            when (val status = agentSessionDisplayStatus(session)) {
                ItemDisplayStatus.WORKING -> consider(status, "工作中", 1)
                ItemDisplayStatus.UNREAD -> consider(status, "未读", 2)
                ItemDisplayStatus.ERROR -> consider(status, "异常", 4)
                else -> consider(ItemDisplayStatus.IDLE, "空闲", 0)
            }
        }
    }
    return bestStatus to bestLabel
}

private fun statusBorderColor(status: ItemDisplayStatus, palette: TaskListPalette): Color = when (status) {
    ItemDisplayStatus.IDLE -> palette.outline
    ItemDisplayStatus.WORKING -> palette.cobalt
    ItemDisplayStatus.UNREAD -> palette.violet
    ItemDisplayStatus.WAITING -> palette.amber
    ItemDisplayStatus.ERROR -> palette.error
}

private fun statusBackgroundColor(status: ItemDisplayStatus, base: Color, palette: TaskListPalette): Color = when (status) {
    ItemDisplayStatus.IDLE -> base
    ItemDisplayStatus.WORKING -> lerp(base, palette.cobalt, 0.12f)
    ItemDisplayStatus.UNREAD -> lerp(base, palette.violet, 0.12f)
    ItemDisplayStatus.WAITING -> lerp(base, palette.amber, 0.10f)
    ItemDisplayStatus.ERROR -> lerp(base, palette.error, 0.12f)
}

@Composable
private fun rememberStatusPulse(active: Boolean, reducedMotion: Boolean): State<Float>? {
    if (!active || reducedMotion) return null
    val transition = rememberInfiniteTransition(label = "task-list-status")
    return transition.animateFloat(
        initialValue = 0.45f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1200), RepeatMode.Reverse),
        label = "task-list-status-alpha",
    )
}

@Composable
private fun BoxScope.StatusPulseBorder(pulse: State<Float>?, color: Color, radius: Dp) {
    if (pulse == null) return
    Box(
        modifier = Modifier
            .matchParentSize()
            .drawBehind {
                drawRoundRect(
                    color = color.copy(alpha = pulse.value),
                    cornerRadius = CornerRadius(radius.toPx(), radius.toPx()),
                    style = Stroke(width = 1.5.dp.toPx()),
                )
            },
    )
}

// ------------------------- 任务列表页 -------------------------

@Composable
fun TaskListScreen(
    viewModel: TaskAIViewModel,
    onOpenTask: (String) -> Unit,
    onOpenTerminal: (taskId: String, terminalId: String) -> Unit,
    onOpenAgent: (sessionId: String) -> Unit,
    onNewTask: () -> Unit,
    onEditTask: (taskId: String) -> Unit,
    onOpenSettings: () -> Unit,
    onOpenExtraInfo: () -> Unit,
    onOpenGitLab: () -> Unit,
) {
    val tasks by viewModel.tasks.collectAsStateWithLifecycle()
    val terminals by viewModel.terminals.collectAsStateWithLifecycle()
    val agentSessions by viewModel.agentSessions.collectAsStateWithLifecycle()
    val agentCatalog by viewModel.agentCatalog.collectAsStateWithLifecycle()
    val catalog by viewModel.sessionCatalog.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val localUi by viewModel.localUi.collectAsStateWithLifecycle()
    val loading by viewModel.initialLoading.collectAsStateWithLifecycle()
    val connection by viewModel.connectionState.collectAsStateWithLifecycle()
    val palette = rememberTaskListPalette()

    var status by remember { mutableStateOf(localUi.selectedTaskStatus.ifBlank { "pending" }) }
    var selectionMode by remember { mutableStateOf(false) }
    val selectedIds = remember { mutableStateListOf<String>() }
    val collapsedTaskIds = localUi.collapsedTaskIds.toSet()
    var shelvedExpanded by remember { mutableStateOf(false) }
    var topMenuOpen by remember { mutableStateOf(false) }
    var finishTarget by remember { mutableStateOf<TaskRecord?>(null) }
    var deleteTargets by remember { mutableStateOf<List<String>>(emptyList()) }
    var transferTarget by remember { mutableStateOf<SessionCatalogEntry?>(null) }
    var aliasTerminal by remember { mutableStateOf<TerminalRecord?>(null) }
    var aliasAgent by remember { mutableStateOf<AgentSessionRecord?>(null) }
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    val startFeedback by viewModel.startFeedback.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val reducedMotion = remember {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    var activeFeedback by remember { mutableStateOf<TaskStartFeedback?>(null) }

    LaunchedEffect(agentCatalog) {
        if (agentCatalog == null) viewModel.loadAgentCatalog(silent = true)
    }

    LaunchedEffect(startFeedback?.sequence) {
        val feedback = startFeedback ?: return@LaunchedEffect
        if (status != "running") {
            status = "running"
            viewModel.setSelectedTaskStatus("running")
        }
        val runningTasks = viewModel.tasks.value.filter { it.status == "running" && !it.shelved }
        val targetIndex = runningTasks.indexOfFirst { it.id == feedback.taskId }
        if (targetIndex < 0) {
            viewModel.consumeStartFeedback(feedback.sequence)
            return@LaunchedEffect
        }
        // 等待目标列表完成布局，再按需把目标条目滚入完整可视区域。
        var attempts = 0
        while (attempts < 6) {
            withFrameNanos { }
            attempts += 1
            val info = listState.layoutInfo
            if (info.totalItemsCount > targetIndex) {
                val visible = info.visibleItemsInfo.firstOrNull { it.index == targetIndex }
                val fullyVisible = visible != null &&
                    visible.offset >= info.viewportStartOffset &&
                    visible.offset + visible.size <= info.viewportEndOffset
                if (fullyVisible) break
                if (info.visibleItemsInfo.isNotEmpty()) {
                    listState.scrollToItem(targetIndex)
                    withFrameNanos { }
                    break
                }
            }
        }
        activeFeedback = feedback
        delay(700)
        if (activeFeedback?.sequence == feedback.sequence) activeFeedback = null
        viewModel.consumeStartFeedback(feedback.sequence)
    }

    LaunchedEffect(localUi.selectedTaskStatus) {
        if (localUi.selectedTaskStatus.isNotBlank() && localUi.selectedTaskStatus != status) {
            status = localUi.selectedTaskStatus
        }
    }

    val counts = mapOf(
        "pending" to tasks.count { it.status == "pending" },
        "running" to tasks.count { it.status == "running" },
        "completed" to tasks.count { it.status == "completed" },
    )
    val statusTasks = tasks.filter { it.status == status }
    val visibleTasks = if (status == "running") statusTasks.filterNot { it.shelved } else statusTasks
    val shelvedTasks = if (status == "running") statusTasks.filter { it.shelved } else emptyList()
    val deletableIds = statusTasks.filter { canDeleteTaskRecord(it) }.map { it.id }
    val displayMenuItems = settings?.taskMenuItems.orEmpty()
    val lastPage = localUi.lastPage
    val selectedTaskId = lastPage?.taskId
    val selectedTerminalId = if (lastPage?.kind == "terminal") lastPage.terminalId else null
    val selectedAgentSessionId = if (lastPage?.kind == "agent") lastPage.agentSessionId else null

    fun openSessionEntry(entry: SessionCatalogEntry) {
        if (entry.owned) {
            scope.launch {
                if (entry.kind == "terminal") {
                    val record = viewModel.attachTransferredTerminal(entry)
                    if (record != null) onOpenTerminal(record.taskId, record.id)
                } else {
                    val record = viewModel.attachTransferredAgent(entry)
                    if (record != null) onOpenAgent(record.id)
                }
            }
        } else {
            transferTarget = entry
        }
    }

    fun reorder(task: TaskRecord, offset: Int) {
        val ordered = tasks.filter { it.status == task.status }.map { it.id }.toMutableList()
        val index = ordered.indexOf(task.id)
        val target = index + offset
        if (index < 0 || target < 0 || target >= ordered.size) return
        val tmp = ordered[index]
        ordered[index] = ordered[target]
        ordered[target] = tmp
        viewModel.reorderTasks(task.status, ordered)
    }

    fun switchStatus(next: String) {
        if (next == status) return
        selectionMode = false
        selectedIds.clear()
        status = next
        viewModel.setSelectedTaskStatus(next)
    }

    AppScreen(
        title = "任务工作台",
        topBarColor = palette.surface,
        actions = {
            IconButton(onClick = onOpenSettings) {
                Icon(Icons.Default.Settings, contentDescription = "设置", tint = palette.ink)
            }
            Box {
                IconButton(onClick = { topMenuOpen = true }) {
                    Icon(Icons.Default.MoreVert, contentDescription = "更多", tint = palette.ink)
                }
                DropdownMenu(expanded = topMenuOpen, onDismissRequest = { topMenuOpen = false }) {
                    DropdownMenuItem(text = { Text("信息管理") }, onClick = {
                        topMenuOpen = false
                        onOpenExtraInfo()
                    })
                    DropdownMenuItem(text = { Text("GitLab 导入") }, onClick = {
                        topMenuOpen = false
                        onOpenGitLab()
                    })
                    DropdownMenuItem(text = { Text("刷新数据") }, onClick = {
                        topMenuOpen = false
                        viewModel.refreshAll()
                    })
                    DropdownMenuItem(text = { Text("退出登录") }, onClick = {
                        topMenuOpen = false
                        viewModel.logout()
                    })
                }
            }
        },
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(palette.surface),
        ) {
        Column(modifier = Modifier.fillMaxSize()) {
            TaskListSidebarHeader(
                selectionMode = selectionMode,
                selectedCount = selectedIds.size,
                deletableCount = deletableIds.size,
                canSelectDeletion = !selectionMode && (status == "pending" || status == "completed") && deletableIds.isNotEmpty(),
                hasTasks = visibleTasks.isNotEmpty(),
                hasCollapsed = visibleTasks.any { it.id in collapsedTaskIds },
                palette = palette,
                onToggleSelectAll = {
                    if (selectedIds.size == deletableIds.size) selectedIds.clear() else {
                        selectedIds.clear()
                        selectedIds.addAll(deletableIds)
                    }
                },
                onDeleteSelected = { deleteTargets = selectedIds.toList() },
                onCancelSelection = {
                    selectionMode = false
                    selectedIds.clear()
                },
                onEnterSelection = { selectionMode = true },
                onToggleAllCollapsed = {
                    viewModel.setTasksCollapsed(visibleTasks.map { it.id }, !visibleTasks.any { it.id in collapsedTaskIds })
                },
                onNewTask = onNewTask,
            )
            TaskStatusTabs(status = status, counts = counts, palette = palette, onSelect = ::switchStatus)
            if (loading && tasks.isEmpty()) {
                EmptyHint("正在加载任务…")
            } else if (visibleTasks.isEmpty() && shelvedTasks.isEmpty()) {
                EmptyHint("暂无${taskStatusLabel(status)}任务")
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 10.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(visibleTasks.size, key = { visibleTasks[it].id }) { index ->
                        val task = visibleTasks[index]
                        TaskGroup(
                            task = task,
                            collapsed = task.id in collapsedTaskIds,
                            selectionMode = selectionMode,
                            selectedForDeletion = task.id in selectedIds,
                            selectable = task.id in deletableIds,
                            selected = task.id == selectedTaskId,
                            terminals = terminals.filter { it.taskId == task.id },
                            agents = agentSessions.filter { it.taskId == task.id },
                            foreignSessions = catalog.filter { it.taskId == task.id && !it.owned },
                            menuItems = displayMenuItems,
                            selectedTerminalId = selectedTerminalId,
                            selectedAgentSessionId = selectedAgentSessionId,
                            palette = palette,
                            reducedMotion = reducedMotion,
                            canMoveUp = index > 0,
                            canMoveDown = index < visibleTasks.lastIndex,
                            feedbackMode = activeFeedback?.takeIf { it.taskId == task.id }?.let { if (reducedMotion) "static" else "flash" },
                            feedbackToken = activeFeedback?.takeIf { it.taskId == task.id }?.sequence ?: 0L,
                            onToggleCollapsed = { viewModel.setTaskCollapsed(task.id, task.id !in collapsedTaskIds) },
                            onSelect = {
                                if (selectionMode) {
                                    if (task.id in selectedIds) selectedIds.remove(task.id) else selectedIds.add(task.id)
                                } else {
                                    onOpenTask(task.id)
                                }
                            },
                            onEdit = { onEditTask(task.id) },
                            onStart = { viewModel.startTask(task.id) },
                            onFinish = { finishTarget = task },
                            onRetry = { viewModel.retryLifecycle(task.id) },
                            onShelve = { viewModel.setTaskShelved(task.id, !task.shelved) },
                            onDelete = { deleteTargets = listOf(task.id) },
                            onMoveUp = { reorder(task, -1) },
                            onMoveDown = { reorder(task, 1) },
                            onMenuCommand = { item ->
                                when (item.kind) {
                                    "edit-task" -> onEditTask(task.id)
                                    "create-terminal" -> scope.launch {
                                        val record = viewModel.createTerminal(task.id)
                                        if (record != null) onOpenTerminal(record.taskId, record.id)
                                    }
                                    "toggle-shelved" -> viewModel.setTaskShelved(task.id, !task.shelved)
                                    "command" -> scope.launch {
                                        val record = viewModel.executeTaskMenuCommand(task.id, item.id)
                                        if (record != null) onOpenTerminal(record.taskId, record.id)
                                    }
                                    "agent-chat" -> {
                                        val agent = item.agent?.takeIf { it.isNotBlank() } ?: agentKindForCommand(item.command)
                                        if (agent.isNullOrBlank()) {
                                            viewModel.showErrorText("无法识别代理类型，请检查代理能力目录")
                                        } else {
                                            scope.launch {
                                                val record = viewModel.startAgentChat(task.id, agent, item.command.orEmpty())
                                                if (record != null) onOpenAgent(record.id)
                                            }
                                        }
                                    }
                                }
                            },
                            onOpenTerminal = { onOpenTerminal(task.id, it.id) },
                            onOpenAgent = { onOpenAgent(it.id) },
                            onOpenCatalogEntry = { openSessionEntry(it) },
                            onAliasTerminal = { aliasTerminal = it },
                            onAliasAgent = { aliasAgent = it },
                            onCloseTerminal = { viewModel.closeTerminal(task.id, it.id) },
                            onCloseAgent = { viewModel.closeAgentChat(it) },
                        )
                    }
                    if (status == "running" && shelvedTasks.isNotEmpty()) {
                        item(key = "shelved-toggle") {
                            ShelvedToggleRow(
                                expanded = shelvedExpanded,
                                count = shelvedTasks.size,
                                palette = palette,
                                onToggle = { shelvedExpanded = !shelvedExpanded },
                            )
                        }
                        if (shelvedExpanded) {
                            items(shelvedTasks.size, key = { "shelved-${shelvedTasks[it].id}" }) { index ->
                                val task = shelvedTasks[index]
                                TaskGroup(
                                    task = task,
                                    collapsed = task.id in collapsedTaskIds,
                                    selectionMode = false,
                                    selectedForDeletion = false,
                                    selectable = false,
                                    selected = task.id == selectedTaskId,
                                    terminals = terminals.filter { it.taskId == task.id },
                                    agents = agentSessions.filter { it.taskId == task.id },
                                    foreignSessions = catalog.filter { it.taskId == task.id && !it.owned },
                                    menuItems = displayMenuItems,
                                    selectedTerminalId = selectedTerminalId,
                                    selectedAgentSessionId = selectedAgentSessionId,
                                    palette = palette,
                                    reducedMotion = reducedMotion,
                                    canMoveUp = false,
                                    canMoveDown = false,
                                    onToggleCollapsed = { viewModel.setTaskCollapsed(task.id, task.id !in collapsedTaskIds) },
                                    onSelect = { onOpenTask(task.id) },
                                    onEdit = { onEditTask(task.id) },
                                    onStart = { viewModel.startTask(task.id) },
                                    onFinish = { finishTarget = task },
                                    onRetry = { viewModel.retryLifecycle(task.id) },
                                    onShelve = { viewModel.setTaskShelved(task.id, !task.shelved) },
                                    onDelete = { deleteTargets = listOf(task.id) },
                                    onMoveUp = {},
                                    onMoveDown = {},
                                    onMenuCommand = { item ->
                                        when (item.kind) {
                                            "edit-task" -> onEditTask(task.id)
                                            "toggle-shelved" -> viewModel.setTaskShelved(task.id, !task.shelved)
                                            "command" -> scope.launch {
                                                val record = viewModel.executeTaskMenuCommand(task.id, item.id)
                                                if (record != null) onOpenTerminal(record.taskId, record.id)
                                            }
                                            "agent-chat" -> {
                                                val agent = item.agent?.takeIf { it.isNotBlank() } ?: agentKindForCommand(item.command)
                                                if (agent.isNullOrBlank()) {
                                                    viewModel.showErrorText("无法识别代理类型，请检查代理能力目录")
                                                } else {
                                                    scope.launch {
                                                        val record = viewModel.startAgentChat(task.id, agent, item.command.orEmpty())
                                                        if (record != null) onOpenAgent(record.id)
                                                    }
                                                }
                                            }
                                        }
                                    },
                                    onOpenTerminal = { onOpenTerminal(task.id, it.id) },
                                    onOpenAgent = { onOpenAgent(it.id) },
                                    onOpenCatalogEntry = { openSessionEntry(it) },
                                    onAliasTerminal = { aliasTerminal = it },
                                    onAliasAgent = { aliasAgent = it },
                                    onCloseTerminal = { viewModel.closeTerminal(task.id, it.id) },
                                    onCloseAgent = { viewModel.closeAgentChat(it) },
                                )
                            }
                        }
                    }
                }
            }
        }
        if (connection != ConnectionState.CONNECTED) {
            val connecting = connection == ConnectionState.CONNECTING
            val accent = if (connecting) palette.cobalt else palette.error
            Row(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 18.dp)
                    .background(palette.surface2.copy(alpha = 0.96f), RoundedCornerShape(50))
                    .border(1.dp, accent.copy(alpha = 0.65f), RoundedCornerShape(50))
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .background(accent, RoundedCornerShape(50)),
                )
                Text(
                    if (connecting) "正在连接…" else "已断开，重连中…",
                    style = MaterialTheme.typography.labelMedium,
                    color = palette.ink,
                )
            }
        }
        }
    }

    finishTarget?.let { task ->
        ConfirmDialog(
            title = "结束任务",
            message = "确认结束任务「${task.title}」？",
            confirmText = "结束",
            onConfirm = {
                viewModel.finishTask(task.id)
                finishTarget = null
            },
            onDismiss = { finishTarget = null },
        )
    }

    if (deleteTargets.isNotEmpty()) {
        ConfirmDialog(
            title = "删除任务",
            message = if (deleteTargets.size == 1) "确认删除选中的任务记录？" else "确认删除选中的 ${deleteTargets.size} 个任务记录？",
            confirmText = "删除",
            destructive = true,
            onConfirm = {
                viewModel.deleteTasks(deleteTargets)
                deleteTargets = emptyList()
                selectionMode = false
                selectedIds.clear()
            },
            onDismiss = { deleteTargets = emptyList() },
        )
    }

    transferTarget?.let { entry ->
        val kindLabel = if (entry.kind == "terminal") "终端" else "代理会话"
        ConfirmDialog(
            title = "转移会话所有权",
            message = "该$kindLabel 归属 ${entry.ownerLabel}，确认转移到当前设备并继续操作？",
            confirmText = "确认转移",
            onConfirm = {
                val target = entry
                transferTarget = null
                scope.launch {
                    if (viewModel.transferSessionOwnership(target)) {
                        if (target.kind == "terminal") {
                            val record = viewModel.attachTransferredTerminal(target)
                            if (record != null) onOpenTerminal(record.taskId, record.id)
                        } else {
                            val record = viewModel.attachTransferredAgent(target)
                            if (record != null) onOpenAgent(record.id)
                        }
                    }
                }
            },
            onDismiss = { transferTarget = null },
        )
    }

    aliasTerminal?.let { terminal ->
        TextPromptDialog(
            title = "终端别名",
            label = "输入别名（留空恢复默认）",
            initial = terminal.alias.orEmpty(),
            onConfirm = { value ->
                viewModel.setTerminalAlias(terminal.taskId, terminal.id, value)
                aliasTerminal = null
            },
            onDismiss = { aliasTerminal = null },
        )
    }

    aliasAgent?.let { session ->
        TextPromptDialog(
            title = "代理会话别名",
            label = "输入别名（留空恢复默认）",
            initial = session.alias.orEmpty(),
            onConfirm = { value ->
                viewModel.setAgentAlias(session.id, value)
                aliasAgent = null
            },
            onDismiss = { aliasAgent = null },
        )
    }
}

// ------------------------- 顶部栏、标签页 -------------------------

@Composable
private fun TaskListSidebarHeader(
    selectionMode: Boolean,
    selectedCount: Int,
    deletableCount: Int,
    canSelectDeletion: Boolean,
    hasTasks: Boolean,
    hasCollapsed: Boolean,
    palette: TaskListPalette,
    onToggleSelectAll: () -> Unit,
    onDeleteSelected: () -> Unit,
    onCancelSelection: () -> Unit,
    onEnterSelection: () -> Unit,
    onToggleAllCollapsed: () -> Unit,
    onNewTask: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().height(40.dp).padding(start = 12.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "任务与终端",
            color = palette.muted,
            fontSize = 11.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.8.sp,
            modifier = Modifier.weight(1f),
        )
        if (selectionMode) {
            Text("已选 $selectedCount 项", color = palette.muted, fontSize = 11.sp)
            HeaderTextButton("全选", enabled = deletableCount > 0, color = palette.ink, onClick = onToggleSelectAll)
            HeaderTextButton("删除", enabled = selectedCount > 0, color = palette.error, onClick = onDeleteSelected)
            HeaderTextButton("取消", color = palette.muted, onClick = onCancelSelection)
        } else {
            if (canSelectDeletion) {
                IconButton(onClick = onEnterSelection, modifier = Modifier.size(32.dp)) {
                    Icon(Icons.Default.Check, contentDescription = "选择删除", tint = palette.muted, modifier = Modifier.size(18.dp))
                }
            }
            IconButton(onClick = onToggleAllCollapsed, enabled = hasTasks, modifier = Modifier.size(32.dp)) {
                Icon(
                    if (hasCollapsed) Icons.Default.KeyboardArrowDown else Icons.Default.KeyboardArrowUp,
                    contentDescription = if (hasCollapsed) "展开全部任务" else "收起全部任务",
                    tint = if (hasTasks) palette.muted else palette.muted.copy(alpha = 0.35f),
                    modifier = Modifier.size(20.dp),
                )
            }
            IconButton(onClick = onNewTask, modifier = Modifier.size(32.dp)) {
                Icon(Icons.Default.Add, contentDescription = "新建任务", tint = palette.cobalt, modifier = Modifier.size(20.dp))
            }
        }
    }
}

@Composable
private fun HeaderTextButton(label: String, enabled: Boolean = true, color: Color, onClick: () -> Unit) {
    TextButton(
        onClick = onClick,
        enabled = enabled,
        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
        modifier = Modifier.height(32.dp),
    ) {
        Text(
            label,
            color = if (enabled) color else color.copy(alpha = 0.35f),
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
        )
    }
}

@Composable
private fun TaskStatusTabs(
    status: String,
    counts: Map<String, Int>,
    palette: TaskListPalette,
    onSelect: (String) -> Unit,
) {
    Row(modifier = Modifier.fillMaxWidth().height(40.dp).background(palette.surface)) {
        listOf("pending", "running", "completed").forEachIndexed { index, key ->
            val active = key == status
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .background(if (active) palette.surface2 else Color.Transparent)
                    .clickable { onSelect(key) },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "${taskStatusLabel(key)} (${counts[key] ?: 0})",
                    color = if (active) palette.ink else palette.muted,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.4.sp,
                    maxLines = 1,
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
            if (index < 2) {
                Box(modifier = Modifier.width(1.dp).fillMaxHeight().background(palette.outline))
            }
        }
    }
    Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(palette.outline))
}

@Composable
private fun ShelvedToggleRow(expanded: Boolean, count: Int, palette: TaskListPalette, onToggle: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .drawBehind { drawLine(palette.outline.copy(alpha = 0.7f), Offset(0f, 0f), Offset(size.width, 0f), 1.dp.toPx()) }
            .clickable(onClick = onToggle)
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(
            if (expanded) Icons.Default.KeyboardArrowDown else Icons.Default.KeyboardArrowRight,
            contentDescription = if (expanded) "收起已搁置任务" else "展开已搁置任务",
            tint = palette.ink,
            modifier = Modifier.size(18.dp),
        )
        Text("已搁置 ($count)", color = palette.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

// ------------------------- 任务组、任务卡和子项 -------------------------

@Composable
private fun TaskGroup(
    task: TaskRecord,
    collapsed: Boolean,
    selectionMode: Boolean,
    selectedForDeletion: Boolean,
    selectable: Boolean,
    selected: Boolean,
    terminals: List<TerminalRecord>,
    agents: List<AgentSessionRecord>,
    foreignSessions: List<SessionCatalogEntry>,
    menuItems: List<TaskMenuItem>,
    selectedTerminalId: String?,
    selectedAgentSessionId: String?,
    palette: TaskListPalette,
    reducedMotion: Boolean,
    canMoveUp: Boolean,
    canMoveDown: Boolean,
    feedbackMode: String? = null,
    feedbackToken: Long = 0L,
    onToggleCollapsed: () -> Unit,
    onSelect: () -> Unit,
    onEdit: () -> Unit,
    onStart: () -> Unit,
    onFinish: () -> Unit,
    onRetry: () -> Unit,
    onShelve: () -> Unit,
    onDelete: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
    onMenuCommand: (TaskMenuItem) -> Unit,
    onOpenTerminal: (TerminalRecord) -> Unit,
    onOpenAgent: (AgentSessionRecord) -> Unit,
    onOpenCatalogEntry: (SessionCatalogEntry) -> Unit,
    onAliasTerminal: (TerminalRecord) -> Unit,
    onAliasAgent: (AgentSessionRecord) -> Unit,
    onCloseTerminal: (TerminalRecord) -> Unit,
    onCloseAgent: (AgentSessionRecord) -> Unit,
) {
    val taskColor = parseHexColor(task.color)
    val shape = RoundedCornerShape(10.dp)
    val flashProgress = remember { Animatable(0f) }
    LaunchedEffect(feedbackMode, feedbackToken) {
        if (feedbackMode == null) {
            flashProgress.snapTo(0f)
            return@LaunchedEffect
        }
        if (feedbackMode == "static") {
            flashProgress.snapTo(1f)
            delay(450)
            flashProgress.animateTo(0f, tween(150))
        } else {
            flashProgress.snapTo(0f)
            repeat(2) {
                flashProgress.animateTo(1f, tween(175))
                flashProgress.animateTo(0f, tween(175))
            }
        }
    }

    val execution = task.lifecycleExecution
    val lockMenu = execution != null
    val effectiveSelected = if (selectionMode) selectedForDeletion else selected
    val collapsedStatus = taskDisplayStatus(task, terminals, agents)
    val displayStatus = if (task.status == "running" && collapsed) collapsedStatus.first else null
    val statusColor = displayStatus?.let { statusBorderColor(it, palette) }
    val rowBackground = when {
        displayStatus != null && displayStatus != ItemDisplayStatus.IDLE ->
            statusBackgroundColor(displayStatus, palette.surface2, palette)
        effectiveSelected -> lerp(palette.surface, palette.cobalt, 0.10f)
        else -> lerp(palette.surface, taskColor, 0.04f)
    }
    val rowBorderBase = when {
        effectiveSelected -> palette.cobalt
        displayStatus != null && displayStatus != ItemDisplayStatus.IDLE -> statusColor ?: palette.outline
        else -> Color.Transparent
    }
    val flashStrength = flashProgress.value.coerceIn(0f, 1f)
    val rowBorder = if (flashStrength > 0f) lerp(rowBorderBase, taskColor, flashStrength) else rowBorderBase
    val pulse = rememberStatusPulse(
        active = displayStatus == ItemDisplayStatus.WORKING || displayStatus == ItemDisplayStatus.WAITING,
        reducedMotion = reducedMotion,
    )

    Column(modifier = Modifier.fillMaxWidth()) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp)
                .height(60.dp)
                .clip(shape)
                .background(rowBackground)
                .border(1.dp, rowBorder, shape),
        ) {
            Box(modifier = Modifier.align(Alignment.CenterStart).width(3.dp).fillMaxHeight().background(taskColor))
            if (statusColor != null) {
                StatusPulseBorder(pulse, statusColor, 10.dp)
            }
            if (flashStrength > 0f) {
                Box(modifier = Modifier.matchParentSize().border(2.dp, taskColor.copy(alpha = flashStrength), shape))
            }
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .semantics {
                        if (displayStatus != null) stateDescription = collapsedStatus.second
                    },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TaskRowContent(
                    task = task,
                    collapsed = collapsed,
                    executionLabel = execution?.let { formatLifecycleExecution(task) },
                    executionFailed = execution?.state == "failed",
                    selectionMode = selectionMode,
                    selectedForDeletion = selectedForDeletion,
                    selectable = selectable,
                    lockMenu = lockMenu,
                    activeMenuItems = if (!lockMenu) {
                        menuItems.filter { item ->
                            item.showInApp != false &&
                                item.kind != "open-folder" &&
                                (task.status == "running" || item.kind == "edit-task")
                        }
                    } else emptyList(),
                    canMoveUp = canMoveUp,
                    canMoveDown = canMoveDown,
                    palette = palette,
                    onSelect = onSelect,
                    onToggleCollapsed = onToggleCollapsed,
                    onStart = onStart,
                    onFinish = onFinish,
                    onRetry = onRetry,
                    onDelete = onDelete,
                    onMoveUp = onMoveUp,
                    onMoveDown = onMoveDown,
                    onEdit = onEdit,
                    onMenuCommand = onMenuCommand,
                )
            }
        }
        val hasChildren = terminals.isNotEmpty() || agents.isNotEmpty() || foreignSessions.isNotEmpty()
        if (!collapsed && (hasChildren || task.status == "running")) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 20.dp, end = 8.dp, top = 2.dp, bottom = 6.dp)
                    .drawBehind {
                        drawRect(
                            color = taskColor.copy(alpha = 0.45f),
                            topLeft = Offset(0f, 0f),
                            size = Size(2.dp.toPx(), size.height),
                        )
                    }
                    .padding(start = 12.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    terminals.forEach { terminal ->
                        TerminalCard(
                            terminal = terminal,
                            selected = !selectionMode && selectedTerminalId == terminal.id,
                            palette = palette,
                            reducedMotion = reducedMotion,
                            onClick = { onOpenTerminal(terminal) },
                            onAlias = { onAliasTerminal(terminal) },
                            onClose = { onCloseTerminal(terminal) },
                        )
                    }
                    agents.forEach { session ->
                        AgentCard(
                            session = session,
                            selected = !selectionMode && selectedAgentSessionId == session.id,
                            palette = palette,
                            reducedMotion = reducedMotion,
                            onClick = { onOpenAgent(session) },
                            onAlias = { onAliasAgent(session) },
                            onClose = { onCloseAgent(session) },
                        )
                    }
                    foreignSessions.forEach { entry ->
                        ForeignSessionCard(
                            entry = entry,
                            palette = palette,
                            onClick = { onOpenCatalogEntry(entry) },
                        )
                    }
                    if (task.status == "running" && !hasChildren) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(">_", color = palette.muted, fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
                            Text("点击任务菜单可新增终端或代理聊天", color = palette.muted, fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TaskRowContent(
    task: TaskRecord,
    collapsed: Boolean,
    executionLabel: String?,
    executionFailed: Boolean,
    selectionMode: Boolean,
    selectedForDeletion: Boolean,
    selectable: Boolean,
    lockMenu: Boolean,
    activeMenuItems: List<TaskMenuItem>,
    canMoveUp: Boolean,
    canMoveDown: Boolean,
    palette: TaskListPalette,
    onSelect: () -> Unit,
    onToggleCollapsed: () -> Unit,
    onStart: () -> Unit,
    onFinish: () -> Unit,
    onRetry: () -> Unit,
    onDelete: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
    onEdit: () -> Unit,
    onMenuCommand: (TaskMenuItem) -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    Row(
        modifier = Modifier
            .fillMaxSize()
            .clickable(enabled = !selectionMode || selectable) { onSelect() }
            .padding(start = 10.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (selectionMode) {
            Checkbox(
                checked = selectedForDeletion,
                enabled = selectable,
                onCheckedChange = { onSelect() },
                modifier = Modifier.size(32.dp),
            )
            Spacer(Modifier.width(2.dp))
        }
        if (task.status == "running") {
            Box(
                modifier = Modifier
                    .size(24.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .clickable { onToggleCollapsed() },
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (!collapsed) Icons.Default.KeyboardArrowDown else Icons.Default.KeyboardArrowRight,
                    contentDescription = "展开或收起任务",
                    tint = palette.muted,
                    modifier = Modifier.size(18.dp),
                )
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                task.title,
                color = palette.ink,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.ExtraBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                task.description.ifBlank { "暂无描述" },
                color = palette.muted,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 1.dp),
            )
        }
        if (!executionLabel.isNullOrBlank()) {
            val chipColor = if (executionFailed) palette.error else palette.amber
            Box(
                modifier = Modifier
                    .padding(start = 4.dp)
                    .widthIn(max = 120.dp)
                    .background(chipColor.copy(alpha = if (executionFailed) 0.08f else 0.16f), RoundedCornerShape(4.dp))
                    .border(1.5.dp, chipColor, RoundedCornerShape(4.dp))
                    .padding(horizontal = 5.dp, vertical = 2.dp),
            ) {
                Text(
                    executionLabel,
                    color = chipColor,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (!selectionMode) {
            if (task.status == "pending") {
                TaskActionButton(
                    description = "执行任务",
                    enabled = !lockMenu,
                    background = palette.cobalt.copy(alpha = 0.16f),
                    borderColor = palette.cobalt.copy(alpha = 0.55f),
                    onClick = onStart,
                ) { PlayIcon(palette.cobalt, if (lockMenu) 0.35f else 1f) }
            }
            if (task.status == "running") {
                TaskActionButton(
                    description = "结束任务",
                    enabled = !lockMenu,
                    background = palette.error.copy(alpha = 0.14f),
                    borderColor = palette.error.copy(alpha = 0.55f),
                    onClick = onFinish,
                ) { StopIcon(palette.error, if (lockMenu) 0.35f else 1f) }
            }
            if (executionFailed) {
                TaskActionButton(
                    description = "重试命令链",
                    enabled = true,
                    background = palette.error.copy(alpha = 0.14f),
                    borderColor = palette.error.copy(alpha = 0.55f),
                    onClick = onRetry,
                ) {
                    Text("↻", color = palette.error, fontSize = 16.sp, fontWeight = FontWeight.Bold, lineHeight = 16.sp)
                }
            }
            Box {
                IconButton(
                    onClick = { menuOpen = true },
                    enabled = !lockMenu,
                    modifier = Modifier.size(30.dp),
                ) {
                    Icon(
                        Icons.Default.MoreVert,
                        contentDescription = "任务操作",
                        tint = if (lockMenu) palette.muted.copy(alpha = 0.35f) else palette.ink,
                        modifier = Modifier.size(18.dp),
                    )
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    activeMenuItems.forEach { item ->
                        val label = when {
                            item.kind == "toggle-shelved" && task.shelved -> item.unshelveName?.takeIf { it.isNotBlank() } ?: "取消搁置"
                            else -> item.name
                        }
                        DropdownMenuItem(
                            text = {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        menuItemGlyph(item, task.shelved),
                                        fontSize = 12.sp,
                                        color = palette.muted,
                                        modifier = Modifier.width(20.dp),
                                    )
                                    Text(label, fontSize = 13.sp)
                                }
                            },
                            onClick = {
                                menuOpen = false
                                if (item.kind == "edit-task") onEdit() else onMenuCommand(item)
                            },
                        )
                    }
                    if (activeMenuItems.isNotEmpty()) {
                        Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(palette.outline))
                    }
                    if (canMoveUp) {
                        DropdownMenuItem(text = { Text("上移", fontSize = 13.sp) }, onClick = {
                            menuOpen = false
                            onMoveUp()
                        })
                    }
                    if (canMoveDown) {
                        DropdownMenuItem(text = { Text("下移", fontSize = 13.sp) }, onClick = {
                            menuOpen = false
                            onMoveDown()
                        })
                    }
                    if (canDeleteTaskRecord(task)) {
                        DropdownMenuItem(
                            text = { Text("删除任务", color = palette.error, fontSize = 13.sp) },
                            onClick = {
                                menuOpen = false
                                onDelete()
                            },
                        )
                    }
                }
            }
        }
    }
}

private fun menuItemGlyph(item: TaskMenuItem, shelved: Boolean): String = when (item.kind) {
    "edit-task" -> "✎"
    "create-terminal" -> ">_"
    "toggle-shelved" -> if (shelved) "▣" else "▢"
    "command" -> if (item.showTerminal) ">_" else "↗"
    "agent-chat" -> "✦"
    else -> "•"
}

@Composable
private fun TaskActionButton(
    description: String,
    enabled: Boolean,
    background: Color,
    borderColor: Color,
    onClick: () -> Unit,
    content: @Composable () -> Unit,
) {
    val shape = RoundedCornerShape(9.dp)
    val buttonBackground = if (enabled) background else background.copy(alpha = background.alpha * 0.45f)
    val buttonBorder = if (enabled) borderColor else borderColor.copy(alpha = borderColor.alpha * 0.4f)
    Box(
        modifier = Modifier
            .size(32.dp)
            .clip(shape)
            .background(buttonBackground)
            .border(1.dp, buttonBorder, shape)
            .clickable(enabled = enabled, onClick = onClick)
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { content() }
}

@Composable
private fun PlayIcon(color: Color, alpha: Float = 1f) {
    Canvas(modifier = Modifier.size(12.dp)) {
        val canvasWidth = size.width
        val canvasHeight = size.height
        val path = Path().apply {
            moveTo(canvasWidth * 0.20f, canvasHeight * 0.10f)
            lineTo(canvasWidth * 0.88f, canvasHeight * 0.50f)
            lineTo(canvasWidth * 0.20f, canvasHeight * 0.90f)
            close()
        }
        drawPath(path, color = color.copy(alpha = alpha))
    }
}

@Composable
private fun StopIcon(color: Color, alpha: Float = 1f) {
    Canvas(modifier = Modifier.size(12.dp)) {
        val side = size.minDimension * 0.76f
        val offset = (size.minDimension - side) / 2f
        drawRoundRect(
            color = color.copy(alpha = alpha),
            topLeft = Offset(offset, offset),
            size = Size(side, side),
            cornerRadius = CornerRadius(2.dp.toPx(), 2.dp.toPx()),
        )
    }
}

@Composable
private fun TaskRowIconButton(
    label: String,
    description: String,
    tint: Color,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(30.dp)) {
        Text(
            label,
            color = if (enabled) tint else tint.copy(alpha = 0.35f),
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.semantics { contentDescription = description },
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun TerminalCard(
    terminal: TerminalRecord,
    selected: Boolean,
    palette: TaskListPalette,
    reducedMotion: Boolean,
    onClick: () -> Unit,
    onAlias: () -> Unit,
    onClose: () -> Unit,
) {
    val status = terminalDisplayStatus(terminal)
    val shape = RoundedCornerShape(8.dp)
    val borderColor = if (selected) palette.cobalt else statusBorderColor(status, palette)
    val background = if (selected && status == ItemDisplayStatus.IDLE) {
        lerp(palette.surface2, palette.cobalt, 0.10f)
    } else {
        statusBackgroundColor(status, palette.surface2, palette)
    }
    val pulse = rememberStatusPulse(
        active = status == ItemDisplayStatus.WORKING || status == ItemDisplayStatus.WAITING,
        reducedMotion = reducedMotion,
    )
    val title = terminal.alias?.takeIf { it.isNotBlank() } ?: terminal.title?.takeIf { it.isNotBlank() } ?: "终端"
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 46.dp)
            .clip(shape)
            .background(background)
            .border(1.dp, borderColor, shape),
    ) {
        StatusPulseBorder(pulse, statusBorderColor(status, palette), 8.dp)
        if (selected) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(start = 3.dp)
                    .width(4.dp)
                    .height(28.dp)
                    .background(palette.cobalt, RoundedCornerShape(50)),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 46.dp)
                .combinedClickable(onClick = onClick, onLongClick = onAlias)
                .semantics { stateDescription = terminalStatusLabel(terminal) }
                .padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(modifier = Modifier.width(44.dp).height(44.dp), contentAlignment = Alignment.Center) {
                Text(
                    ">_",
                    color = if (terminal.state == "exited") palette.muted else palette.cobalt,
                    fontSize = 13.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                )
            }
            Spacer(Modifier.width(2.dp))
            Text(
                title,
                color = palette.ink,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            TaskRowIconButton("×", "关闭终端", palette.muted, enabled = true, onClick = onClose)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun AgentCard(
    session: AgentSessionRecord,
    selected: Boolean,
    palette: TaskListPalette,
    reducedMotion: Boolean,
    onClick: () -> Unit,
    onAlias: () -> Unit,
    onClose: () -> Unit,
) {
    val status = agentSessionDisplayStatus(session)
    val shape = RoundedCornerShape(8.dp)
    val borderColor = if (selected) palette.cobalt else statusBorderColor(status, palette)
    val background = if (selected && status == ItemDisplayStatus.IDLE) {
        lerp(palette.surface2, palette.cobalt, 0.10f)
    } else {
        statusBackgroundColor(status, palette.surface2, palette)
    }
    val pulse = rememberStatusPulse(
        active = status == ItemDisplayStatus.WORKING || status == ItemDisplayStatus.WAITING,
        reducedMotion = reducedMotion,
    )
    val title = session.alias?.trim()?.takeIf { it.isNotEmpty() }
        ?: session.info.title?.trim()?.takeIf { it.isNotEmpty() }
        ?: "新会话"
    val agentColor = when (agentColorToken(session.info.agent)) {
        "violet" -> palette.violet
        "cobalt" -> palette.cobalt
        else -> palette.muted
    }
    val agentLabel = agentDisplayName(session.info.agent)
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 60.dp)
            .clip(shape)
            .background(background)
            .border(1.dp, borderColor, shape),
    ) {
        StatusPulseBorder(pulse, statusBorderColor(status, palette), 8.dp)
        if (selected) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(start = 3.dp)
                    .width(4.dp)
                    .height(40.dp)
                    .background(palette.cobalt, RoundedCornerShape(50)),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 60.dp)
                .combinedClickable(onClick = onClick, onLongClick = onAlias)
                .semantics { stateDescription = agentSessionStatusLabel(session.status) }
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CompactAvatar(
                seed = "${session.info.agent}:${session.id}",
                mood = agentAvatarMood(session),
                size = 44.dp,
            )
            Spacer(Modifier.width(8.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        title,
                        color = palette.ink,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(4.dp))
                    Box(
                        modifier = Modifier
                            .background(agentColor.copy(alpha = 0.10f), RoundedCornerShape(4.dp))
                            .padding(horizontal = 4.dp, vertical = 1.dp),
                    ) {
                        Text(agentLabel, color = agentColor, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Text(
                    agentSessionStatusLabel(session.status),
                    color = palette.muted,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 1.dp),
                )
            }
            TaskRowIconButton("×", "关闭代理会话", palette.muted, enabled = true, onClick = onClose)
        }
    }
}

@Composable
private fun ForeignSessionCard(
    entry: SessionCatalogEntry,
    palette: TaskListPalette,
    onClick: () -> Unit,
) {
    val name = entry.name?.takeIf { it.isNotBlank() } ?: entry.sessionId
    val statusLabel = when (entry.state) {
        "active" -> "运行中"
        "working" -> "执行中"
        "waiting-approval" -> "等待审批"
        "exited" -> "已退出"
        "idle" -> "空闲"
        else -> entry.state
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clickable(onClick = onClick)
            .drawBehind {
                drawLine(
                    color = palette.outline.copy(alpha = 0.35f),
                    start = Offset(0f, size.height),
                    end = Offset(size.width, size.height),
                    strokeWidth = 1.dp.toPx(),
                )
            }
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(modifier = Modifier.width(40.dp).height(40.dp), contentAlignment = Alignment.Center) {
            Text(
                if (entry.kind == "terminal") ">_" else "AI",
                color = palette.muted,
                fontSize = 12.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
            )
        }
        Spacer(Modifier.width(2.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    name,
                    color = palette.ink,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(4.dp))
                Box(
                    modifier = Modifier
                        .background(palette.muted.copy(alpha = 0.15f), RoundedCornerShape(4.dp))
                        .padding(horizontal = 4.dp, vertical = 1.dp),
                ) {
                    Text("归属 ${entry.ownerLabel}", color = palette.muted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                }
            }
            Text(
                "$statusLabel · 点击转移所有权",
                color = palette.muted,
                fontSize = 12.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 1.dp),
            )
        }
    }
}
