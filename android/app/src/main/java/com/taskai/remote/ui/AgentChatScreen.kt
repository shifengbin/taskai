package com.taskai.remote.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import android.graphics.BitmapFactory
import com.taskai.remote.model.AgentApproval
import com.taskai.remote.model.AgentCommand
import com.taskai.remote.model.AgentElicitationData
import com.taskai.remote.model.AgentFileLink
import com.taskai.remote.model.AgentElicitationField
import com.taskai.remote.model.AgentGoal
import com.taskai.remote.model.AgentNoticeData
import com.taskai.remote.model.AgentReviewTarget
import com.taskai.remote.model.AgentTimelineEntry
import com.taskai.remote.model.AgentTimelineStep
import com.taskai.remote.model.AgentTimelineStepDetail
import com.taskai.remote.model.AgentTimelineTurn
import com.taskai.remote.model.agentApprovalActions
import com.taskai.remote.model.agentApprovalDetails
import com.taskai.remote.model.agentAppCommands
import com.taskai.remote.model.agentDecisionLabel
import com.taskai.remote.model.agentDescriptor
import com.taskai.remote.model.agentDisplayName
import com.taskai.remote.model.agentHandlesAppCommand
import com.taskai.remote.model.agentPermissionModeLabel
import com.taskai.remote.model.agentPermissionModeOptions
import com.taskai.remote.model.agentSupports
import com.taskai.remote.model.buildElicitationContent
import com.taskai.remote.model.buildReviewTarget
import com.taskai.remote.model.goalStatusLabel
import com.taskai.remote.model.mcpAuthStatusLabel
import com.taskai.remote.model.mcpStatusLabel
import com.taskai.remote.model.AgentAttachment
import com.taskai.remote.model.AgentHistorySummary
import com.taskai.remote.model.AgentInputPart
import com.taskai.remote.model.AgentQuestion
import com.taskai.remote.model.AgentQuestionAnswer
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentSkill
import com.taskai.remote.state.AGENT_TIMELINE_VIEW_COMPACT
import com.taskai.remote.state.AGENT_TIMELINE_VIEW_DETAILED
import com.taskai.remote.state.AgentFileChangesState
import com.taskai.remote.state.AgentStepDetailState
import com.taskai.remote.state.AgentTimelineState
import com.taskai.remote.state.AgentTurnStepsState
import com.taskai.remote.state.formatQuoteBlock
import com.taskai.remote.state.formatTerminalNotes
import com.taskai.remote.state.lastUserEntry
import com.taskai.remote.state.terminalEventKey
import com.taskai.remote.model.AgentTruncatePlan
import com.taskai.remote.state.AgentSessionRecord
import com.taskai.remote.state.AgentSystemNotification
import com.taskai.remote.state.createEmptyTimelineState
import com.taskai.remote.state.rewindUnavailableReason
import com.taskai.remote.state.agentSystemNotificationTitle
import com.taskai.remote.state.composeQuotedMessage
import com.taskai.remote.state.parseAgentSystemNotification
import com.taskai.remote.state.AttachmentValidator
import com.taskai.remote.state.QueuedAgentMessage
import com.taskai.remote.state.TaskAIViewModel
import com.taskai.remote.state.timelineGroupStepIds
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

private data class PendingTruncate(
    val item: AgentTimelineEntry,
    val newText: String,
    val plan: AgentTruncatePlan,
    val editing: Boolean,
)

private data class DetailedTimelineRow(
    val turnId: String,
    val entry: AgentTimelineEntry,
)

@Composable
fun AgentChatScreen(
    viewModel: TaskAIViewModel,
    sessionId: String,
    onBack: () -> Unit,
    onOpenAgent: (String) -> Unit,
) {
    val sessions by viewModel.agentSessions.collectAsStateWithLifecycle()
    val timelineStates by viewModel.agentTimelineStates.collectAsStateWithLifecycle()
    val agentCatalog by viewModel.agentCatalog.collectAsStateWithLifecycle()
    val queues by viewModel.agentQueues.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val localUi by viewModel.localUi.collectAsStateWithLifecycle()
    val tasks by viewModel.tasks.collectAsStateWithLifecycle()
    val sideQuestionMap by viewModel.agentSideQuestions.collectAsStateWithLifecycle()
    val session = sessions.firstOrNull { it.id == sessionId }
    val taskTitle = tasks.firstOrNull { it.id == session?.taskId }?.title.orEmpty()
    val privilegeContext = listOfNotNull(
        session?.info?.agent?.takeIf { it.isNotBlank() }?.let { "Agent：${agentDisplayName(it)}" },
        taskTitle.takeIf { it.isNotBlank() }?.let { "任务：$it" },
        session?.displayName()?.let { "会话：$it" },
    ).joinToString(" · ")
    val compactStyle = settings?.agentChatDisplayStyle == "compact"
    val desiredTimelineView = if (compactStyle) AGENT_TIMELINE_VIEW_COMPACT else AGENT_TIMELINE_VIEW_DETAILED
    val chat = timelineStates[sessionId] ?: createEmptyTimelineState(desiredTimelineView)
    val queue = queues[sessionId].orEmpty()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var input by remember(sessionId) { mutableStateOf(viewModel.agentDraft(sessionId)) }
    var pendingAttachments by remember(sessionId) { mutableStateOf<List<AgentAttachment>>(emptyList()) }
    var uploading by remember { mutableStateOf(false) }
    var moreMenuOpen by remember { mutableStateOf(false) }
    var sideQuestionOpen by remember { mutableStateOf(false) }
    var sideQuestionDraft by remember { mutableStateOf("") }
    var clearSideQuestionsOpen by remember { mutableStateOf(false) }
    var expandedSideQuestions by remember(sessionId) { mutableStateOf<Set<String>>(emptySet()) }
    var quotedSelection by remember(sessionId) { mutableStateOf<String?>(null) }
    var paletteDismissed by remember(sessionId) { mutableStateOf(false) }
    var bubbleActionItem by remember(sessionId) { mutableStateOf<AgentTimelineEntry?>(null) }
    var notesDialogOpen by remember { mutableStateOf(false) }
    var noteOriginalDraft by remember { mutableStateOf("") }
    var noteNoteDraft by remember { mutableStateOf("") }
    var userScrolledUp by remember(sessionId) { mutableStateOf(false) }
    var aliasOpen by remember { mutableStateOf(false) }
    var closeOpen by remember { mutableStateOf(false) }
    var historyOpen by remember { mutableStateOf(false) }
    var historyList by remember { mutableStateOf<List<AgentHistorySummary>?>(null) }
    var editItem by remember { mutableStateOf<AgentTimelineEntry?>(null) }
    var editText by remember { mutableStateOf("") }
    var pendingTruncate by remember { mutableStateOf<PendingTruncate?>(null) }
    var mcpPanelOpen by remember { mutableStateOf(false) }
    var mcpRefreshing by remember { mutableStateOf(false) }
    var mcpError by remember { mutableStateOf<String?>(null) }
    var reviewDialogOpen by remember { mutableStateOf(false) }
    var reviewType by remember { mutableStateOf("uncommittedChanges") }
    var reviewBranch by remember { mutableStateOf("") }
    var reviewSha by remember { mutableStateOf("") }
    var reviewInstructions by remember { mutableStateOf("") }
    var reviewSubmitting by remember { mutableStateOf(false) }
    var reviewError by remember { mutableStateOf<String?>(null) }
    var chatActionDialog by remember { mutableStateOf<String?>(null) }
    var chatActionSubmitting by remember { mutableStateOf(false) }
    var chatActionError by remember { mutableStateOf<String?>(null) }
    var selectedUserMessageId by remember(sessionId) { mutableStateOf<String?>(null) }
    val zoomedAttachmentState = remember { mutableStateOf<AgentAttachment?>(null) }
    val listState = rememberLazyListState()
    LaunchedEffect(listState) {
        launch {
            listState.interactionSource.interactions.collect { interaction ->
                if (interaction is DragInteraction.Stop || interaction is DragInteraction.Cancel) {
                    if (listState.canScrollForward) userScrolledUp = true
                }
            }
        }
        snapshotFlow { listState.canScrollForward }.collect { canForward ->
            if (!canForward) userScrolledUp = false
        }
    }

    LaunchedEffect(input) {
        paletteDismissed = false
    }
    LaunchedEffect(session?.id, compactStyle) {
        if (session != null) {
            if (agentCatalog == null) viewModel.loadAgentCatalog(silent = true)
            viewModel.selectAgentSession(session)
            viewModel.rememberLastAgentPage(session)
            viewModel.switchAgentTimelineView(session, desiredTimelineView)
        }
    }
    DisposableEffect(sessionId) {
        onDispose { viewModel.selectAgentSession(null) }
    }
    LaunchedEffect(Unit) {
        viewModel.transferEvents.collect { event ->
            if (event.kind == "agent" && event.sessionId == sessionId) onBack()
        }
    }
    LaunchedEffect(historyOpen) {
        if (historyOpen) {
            historyList = null
            historyList = session?.let { viewModel.listAgentSessionHistory(it.taskId) }
        }
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        val current = session ?: return@rememberLauncherForActivityResult
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        uploading = true
        scope.launch {
            try {
                for (uri in uris) {
                    val bytes = withContext(Dispatchers.IO) {
                        runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                    }
                    if (bytes == null) {
                        viewModel.showErrorText("读取附件失败")
                        continue
                    }
                    val name = queryDisplayName(context, uri)
                    val sizeError = AttachmentValidator.errorForSize(name, bytes.size.toLong())
                    if (sizeError != null) {
                        viewModel.showErrorText(sizeError)
                        continue
                    }
                    val mediaType = AttachmentValidator.mediaTypeOrFallback(context.contentResolver.getType(uri))
                    val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    val added = viewModel.addAgentAttachmentData(current, name, mediaType, encoded)
                    if (added != null) {
                        pendingAttachments = pendingAttachments + added
                    }
                }
            } finally {
                uploading = false
            }
        }
    }

    val pendingFileDownload = remember { mutableStateOf<AgentFileLink?>(null) }
    val downloadPermissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val pending = pendingFileDownload.value
        pendingFileDownload.value = null
        if (granted && pending != null) {
            viewModel.downloadAgentFile(pending)
        } else if (!granted) {
            viewModel.showMessage("需要存储权限才能保存到下载目录")
        }
    }

    if (session == null) {
        AppScreen(title = "代理会话", onBack = onBack) { padding ->
            Column(modifier = Modifier.fillMaxSize().padding(padding)) {
                EmptyHint("会话已关闭或不存在")
                TextButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text("返回") }
            }
        }
        return
    }

    val appBackground = LocalAppBackgroundMedia.current
    val reducedMotion = rememberReducedMotion()
    val hasVisibleAppBackground = appBackground != null && (!appBackground.isVideo || !reducedMotion)
    val darkPalette = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val compactPalette = remember(darkPalette) { CompactPalette.of(darkPalette) }
    val activeAgentSession = session.state == "working" || session.state == "starting"
    val canEditMessages = agentSupports(session.info.agent) { it.messageEdit }
    val canDeleteMessages = agentSupports(session.info.agent) { it.messageDelete }
    val canEditOrDelete = canEditMessages || canDeleteMessages
    val canSideQuestion = agentSupports(session.info.agent) { it.sideQuestion }
    val canFork = agentSupports(session.info.agent) { it.fork }
    val canCompact = agentSupports(session.info.agent) { it.compact }
    val canMcp = agentSupports(session.info.agent) { it.mcp }
    val canSkills = agentSupports(session.info.agent) { it.skills }
    val canGoal = agentSupports(session.info.agent) { it.goal }
    val canReview = agentSupports(session.info.agent) { it.review }
    val canStopTasks = agentSupports(session.info.agent) { it.backgroundTaskStop }
    val canSessionManage = agentSupports(session.info.agent) { it.sessionManage }
    val canClearInPlace = agentSupports(session.info.agent) { it.clearInPlace }
    val canCompactInstruction = agentSupports(session.info.agent) { it.compactInstruction }
    val detailedRows = remember(chat.turns) {
        chat.turns.flatMap { turn -> turn.entries.map { DetailedTimelineRow(turn.id, it) } }
    }
    val lastTextLength = chat.turns.lastOrNull()?.entries?.lastOrNull()?.text?.length ?: 0
    val listItemCount = if (compactStyle) chat.turns.size else detailedRows.size
    LaunchedEffect(listItemCount, lastTextLength, chat.hasMore, compactStyle) {
        if (listItemCount > 0 && !userScrolledUp) {
            val headerOffset = if (chat.hasMore) 1 else 0
            listState.scrollToItem(listItemCount - 1 + headerOffset)
        }
    }

    val noteKey = terminalEventKey(session.taskId, sessionId)
    val notes = localUi.terminalNotes[noteKey].orEmpty()
    val noteTemplate = settings?.terminalNoteTemplate
    val clearNotesAfterAction = localUi.noteClearAfterAction[noteKey] ?: true
    val sideQuestions = sideQuestionMap[sessionId].orEmpty()

    fun clearComposer() {
        input = ""
        viewModel.setAgentDraft(sessionId, "")
        pendingAttachments = emptyList()
    }

    fun retryLastUserMessage() {
        val lastUser = lastUserEntry(chat) ?: return
        val text = lastUser.text.orEmpty()
        val parts = buildList {
            if (text.isNotBlank()) add(AgentInputPart(type = "text", text = text))
            lastUser.attachments.forEach { add(AgentInputPart(type = "attachment", attachmentId = it.id)) }
        }
        if (parts.isNotEmpty()) {
            scope.launch {
                viewModel.sendAgentMessage(session, parts, text.ifBlank { "（附件）" }, lastUser.attachments)
            }
        }
    }

    fun restartCurrentSession() {
        scope.launch {
            val record = viewModel.restartAgentChat(session)
            if (record != null) onOpenAgent(record.id) else onBack()
        }
    }

    fun sendSelectionInstruction(instruction: String, quote: String) {
        val body = "${instruction.trim()}\n\n${formatQuoteBlock(quote)}"
        val parts = listOf(AgentInputPart(type = "text", text = body))
        if (session.state == "working") {
            viewModel.enqueueAgentMessage(session.id, parts, body, emptyList())
        } else {
            scope.launch { viewModel.sendAgentMessage(session, parts, body, emptyList()) }
        }
    }

    fun submitInput(forceQueue: Boolean = false) {
        if (session.state == "starting" || session.state == "exited" || session.readOnly) return
        val text = input.trim()
        val hasQuote = compactStyle && !quotedSelection.isNullOrBlank()
        if (text.isEmpty() && !hasQuote && pendingAttachments.isEmpty()) return
        val commandMatch = if (!hasQuote) slashCommandMatch(text) else null
        if (!hasQuote && commandMatch != null && agentHandlesAppCommand(session.info.agent, commandMatch.groupValues[1])) {
            val name = commandMatch.groupValues[1]
            val rest = commandMatch.groups[2]?.value?.trim().orEmpty()
            if (session.state != "idle" && name != "btw" && name != "fork") return
            when (name) {
                "resume" -> {
                    historyOpen = true
                    clearComposer()
                    return
                }
                "clear" -> {
                    if (canClearInPlace) {
                        scope.launch {
                            viewModel.sendAgentMessage(
                                session,
                                listOf(AgentInputPart(type = "text", text = "/clear")),
                                "/clear",
                                emptyList(),
                            )
                        }
                        viewModel.clearAgentChat(session)
                    } else {
                        restartCurrentSession()
                    }
                    clearComposer()
                    return
                }
                "new" -> {
                    restartCurrentSession()
                    clearComposer()
                    return
                }
                "compact" -> {
                    if (!canCompact) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持压缩上下文")
                        clearComposer()
                        return
                    }
                    if (!canCompactInstruction && rest.isNotEmpty()) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持压缩说明，将忽略说明并执行普通压缩")
                    }
                    viewModel.compactAgentChat(session, rest)
                    clearComposer()
                    return
                }
                "review" -> {
                    if (!canReview) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持代码审查")
                        clearComposer()
                        return
                    }
                    reviewError = null
                    reviewDialogOpen = true
                    clearComposer()
                    return
                }
                "rename" -> {
                    clearComposer()
                    if (!canSessionManage) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持重命名会话")
                    } else if (rest.isEmpty()) {
                        viewModel.showMessage("用法：/rename 新名称")
                    } else {
                        scope.launch { viewModel.renameAgentChat(session, rest) }
                    }
                    return
                }
                "archive" -> {
                    clearComposer()
                    if (!canSessionManage) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持归档会话")
                        return
                    }
                    chatActionError = null
                    chatActionDialog = "archive"
                    return
                }
                "delete" -> {
                    clearComposer()
                    if (!canSessionManage) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持删除会话")
                        return
                    }
                    chatActionError = null
                    chatActionDialog = "delete"
                    return
                }
                "goal" -> {
                    clearComposer()
                    if (!canGoal) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持会话目标")
                        return
                    }
                    when {
                        rest.isEmpty() -> {
                            val goal = session.goal
                            viewModel.showMessage(if (goal == null) "当前会话没有设置目标" else "当前目标：${goal.objective}（${goalStatusLabel(goal.status)}）")
                        }
                        rest.equals("clear", ignoreCase = true) -> scope.launch { viewModel.clearAgentChatGoal(session) }
                        else -> scope.launch { viewModel.setAgentChatGoal(session, rest) }
                    }
                    return
                }
                "stop" -> {
                    viewModel.interruptAgentTurn(session)
                    clearComposer()
                    return
                }
                "btw" -> {
                    if (!canSideQuestion) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持旁问")
                        clearComposer()
                        return
                    }
                    if (sideQuestions.any { it.pending }) {
                        viewModel.showErrorText("当前会话已有旁问正在等待答案，请稍后再试")
                    } else if (rest.isNotEmpty()) {
                        viewModel.askAgentSideQuestionEntry(session, rest)
                        sideQuestionOpen = true
                    } else if (sideQuestions.isNotEmpty()) {
                        sideQuestionOpen = true
                    } else {
                        viewModel.showMessage("用法：/btw 问题")
                    }
                    clearComposer()
                    return
                }
                "fork" -> {
                    if (!canFork) {
                        viewModel.showMessage("${agentDisplayName(session.info.agent)} 不支持 Fork 会话")
                        clearComposer()
                        return
                    }
                    scope.launch { viewModel.forkAgentChat(session, rest) }
                    clearComposer()
                    return
                }
            }
        }
        val attachments = pendingAttachments
        val messageText = if (hasQuote) composeQuotedMessage(quotedSelection.orEmpty(), text) else text
        val parts = buildAgentInputParts(session.info, messageText, commandMatch, attachments)
        val queueMode = forceQueue || session.state == "working"
        if (queueMode) {
            viewModel.enqueueAgentMessage(session.id, parts, messageText.ifEmpty { "（附件）" }, attachments)
            clearComposer()
            quotedSelection = null
        } else {
            scope.launch {
                val sent = viewModel.sendAgentMessage(session, parts, messageText.ifEmpty { "（附件）" }, attachments)
                if (sent) {
                    clearComposer()
                    quotedSelection = null
                }
            }
        }
    }

    val slashToken = slashQuery(input)
    val paletteItems = buildSlashPalette(session.info)
    val filteredPalette = if (slashToken != null && !paletteDismissed) {
        paletteItems.filter { it.name.contains(slashToken, ignoreCase = true) }
    } else emptyList()
    val paletteOpen = slashToken != null && !paletteDismissed && filteredPalette.isNotEmpty()
    val showJump = userScrolledUp && listState.canScrollForward

    val agentFileHandler = remember(session.taskId) {
        AgentFileUiHandler(
            taskId = session.taskId,
            baseUrl = { viewModel.remoteBaseUrl() },
            resolve = { target -> viewModel.resolveAgentFileLink(session.taskId, target) },
            loadImage = { link -> viewModel.loadAgentFileImage(link) },
            loadPreview = { url -> viewModel.loadAgentFilePreview(url) },
            fetchResource = { url, referer -> viewModel.fetchAgentFileResource(url, referer) },
            onDownload = { link ->
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                    context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
                ) {
                    pendingFileDownload.value = link
                    downloadPermissionLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                } else {
                    viewModel.downloadAgentFile(link)
                }
            },
            onOpenImage = { attachment -> zoomedAttachmentState.value = attachment },
        )
    }

    val sessionTitle = session.alias?.trim()?.takeIf { it.isNotEmpty() }
        ?: session.info.title?.trim()?.takeIf { it.isNotEmpty() }
        ?: "新会话"
    AppScreen(
        title = sessionTitle,
        onBack = onBack,
        topBarColor = if (compactStyle) compactPalette.bgCanvas else MaterialTheme.colorScheme.surface,
        actions = {
            if (canMcp && session.mcpServers.isNotEmpty()) {
                TextButton(onClick = { mcpPanelOpen = true }) { Text("MCP ${session.mcpServers.size}") }
            }
            if (!compactStyle) {
                TextButton(onClick = { notesDialogOpen = true }) { Text("备注(${notes.size})") }
            }
            if (compactStyle) {
                IconButton(onClick = { closeOpen = true }) {
                    Icon(Icons.Default.Close, contentDescription = "关闭会话")
                }
            }
            Box {
                IconButton(onClick = { moreMenuOpen = true }) {
                    Icon(Icons.Default.MoreVert, contentDescription = "更多")
                }
                DropdownMenu(expanded = moreMenuOpen, onDismissRequest = { moreMenuOpen = false }) {
                    DropdownMenuItem(text = { Text("重命名别名") }, onClick = {
                        moreMenuOpen = false
                        aliasOpen = true
                    })
                    if (!session.info.sessionRef.isNullOrBlank()) {
                        DropdownMenuItem(text = { Text("复制会话 ID") }, onClick = {
                            moreMenuOpen = false
                            val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                            clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("session", session.info.sessionRef))
                            viewModel.showMessage("已复制会话 ID")
                        })
                    }
                    DropdownMenuItem(text = { Text("历史会话") }, onClick = {
                        moreMenuOpen = false
                        historyOpen = true
                    })
                    if (canSideQuestion) {
                        DropdownMenuItem(text = { Text("旁问") }, onClick = {
                            moreMenuOpen = false
                            sideQuestionOpen = true
                        })
                    }
                    if (canFork) {
                        DropdownMenuItem(text = { Text("Fork 新会话") }, onClick = {
                            moreMenuOpen = false
                            scope.launch {
                                val record = viewModel.forkAgentChat(session)
                                if (record != null) onOpenAgent(record.id)
                            }
                        })
                    }
                    if (canCompact) {
                        DropdownMenuItem(text = { Text("压缩上下文") }, onClick = {
                            moreMenuOpen = false
                            viewModel.compactAgentChat(session)
                            viewModel.showMessage("已请求压缩上下文")
                        })
                    }
                    if (canSkills) {
                        DropdownMenuItem(text = { Text("刷新技能列表") }, onClick = {
                            moreMenuOpen = false
                            scope.launch {
                                if (viewModel.refreshAgentChatSkills(session)) {
                                    viewModel.showMessage("已刷新技能列表")
                                }
                            }
                        })
                    }
                    DropdownMenuItem(text = { Text("新建会话") }, onClick = {
                        moreMenuOpen = false
                        val agent = session.info.agent
                        val command = session.info.command.orEmpty()
                        scope.launch {
                            viewModel.closeAgentChat(session)
                            val record = viewModel.startAgentChat(session.taskId, agent, command)
                            if (record != null) onOpenAgent(record.id) else onBack()
                        }
                    })
                    DropdownMenuItem(text = { Text("关闭会话", color = MaterialTheme.colorScheme.error) }, onClick = {
                        moreMenuOpen = false
                        closeOpen = true
                    })
                }
            }
        },
    ) { padding ->
        CompositionLocalProvider(LocalAgentFileHandler provides agentFileHandler) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .then(
                    if (compactStyle && !hasVisibleAppBackground) Modifier.background(compactPalette.bgCanvas) else Modifier,
                ),
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                if (session.readOnly) {
                    ReadOnlySessionBanner(
                        session = session,
                        compactPalette = if (compactStyle) compactPalette else null,
                        onRetry = {
                            scope.launch {
                                val record = viewModel.retryReadOnlyAgentSession(session)
                                if (record != null) onOpenAgent(record.id)
                            }
                        },
                    )
                }
                if (compactStyle) {
                    CompactControlBar(viewModel, session, compactPalette)
                } else {
                    ChatControlBar(viewModel, session)
                }
                if (canGoal) {
                    session.goal?.let { goal ->
                        GoalBanner(goal, compactPalette = if (compactStyle) compactPalette else null)
                    }
                }
                TimelineLoadStatus(chat) { viewModel.retryTimeline(session, desiredTimelineView) }
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    val loadOlderTimeline: () -> Unit = {
                        if (!chat.loadingOlder) {
                            scope.launch { viewModel.loadOlderAgentTimeline(session) }
                        }
                    }
                    if (compactStyle) {
                        if (chat.turns.isEmpty() && !chat.loading && chat.error == null) {
                            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                Text(
                                    "输入消息开始与 ${agentDisplayName(session.info.agent)} 对话",
                                    color = compactPalette.textMuted,
                                    fontSize = 13.sp,
                                )
                            }
                        } else {
                            LazyColumn(
                                state = listState,
                                modifier = Modifier.fillMaxSize(),
                                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                if (chat.hasMore) {
                                    item(key = "load-older-history") {
                                        TextButton(onClick = loadOlderTimeline, modifier = Modifier.fillMaxWidth()) {
                                            Text(
                                                if (chat.loadingOlder) "正在加载更早消息…" else "加载更早历史",
                                                color = compactPalette.textMuted,
                                                fontSize = 12.sp,
                                            )
                                        }
                                    }
                                }
                                items(chat.turns.size, key = { chat.turns[it].id }) { index ->
                                    val turn = chat.turns[index]
                                    CompactTimelineTurnView(
                                        viewModel = viewModel,
                                        session = session,
                                        turn = turn,
                                        chat = chat,
                                        palette = compactPalette,
                                        reducedMotion = reducedMotion,
                                        selectedUserMessageId = selectedUserMessageId,
                                        canEditMessages = canEditMessages,
                                        canDeleteMessages = canDeleteMessages,
                                        privilegeContext = privilegeContext,
                                        onSelectUserMessage = { id ->
                                            selectedUserMessageId = if (selectedUserMessageId == id) null else id
                                        },
                                        onEditEntry = { entry ->
                                            editItem = entry
                                            editText = entry.text.orEmpty()
                                        },
                                        onDeleteEntry = { entry ->
                                            scope.launch {
                                                val plan = viewModel.planAgentTruncate(session, entry.id) ?: return@launch
                                                pendingTruncate = PendingTruncate(entry, "", plan, editing = false)
                                            }
                                        },
                                        onBubbleAction = { entry -> bubbleActionItem = entry },
                                        onOpenImage = { zoomedAttachmentState.value = it },
                                        onRetryLastMessage = { retryLastUserMessage() },
                                    )
                                }
                            }
                        }
                    } else if (chat.turns.isEmpty() && !chat.loading && chat.error == null) {
                        EmptyHint(if (session.state == "starting") "正在启动代理会话…" else "还没有聊天记录")
                    } else {
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxSize(),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            if (chat.hasMore) {
                                item(key = "load-older-history") {
                                    TextButton(onClick = loadOlderTimeline, modifier = Modifier.fillMaxWidth()) {
                                        Text(if (chat.loadingOlder) "正在加载…" else "加载更早历史")
                                    }
                                }
                            }
                            items(detailedRows.size, key = { "${detailedRows[it].turnId}:${detailedRows[it].entry.kind}:${detailedRows[it].entry.id}" }) { index ->
                                val row = detailedRows[index]
                                val lastUser = lastUserEntry(chat)
                                DetailedTimelineEntryView(
                                    viewModel = viewModel,
                                    session = session,
                                    turnId = row.turnId,
                                    entry = row.entry,
                                    chat = chat,
                                    isLastUserMessage = row.entry.kind == "user" && row.entry.id == lastUser?.id,
                                    canEditMessages = canEditMessages,
                                    canDeleteMessages = canDeleteMessages,
                                    privilegeContext = privilegeContext,
                                    onCopy = { text ->
                                        val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                                        clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("message", text))
                                    },
                                    onEdit = { entry ->
                                        editItem = entry
                                        editText = entry.text.orEmpty()
                                    },
                                    onDelete = { entry ->
                                        scope.launch {
                                            val plan = viewModel.planAgentTruncate(session, entry.id) ?: return@launch
                                            pendingTruncate = PendingTruncate(entry, "", plan, editing = false)
                                        }
                                    },
                                    onRetryLastMessage = { retryLastUserMessage() },
                                    onOpenImage = { zoomedAttachmentState.value = it },
                                )
                            }
                        }
                    }
                    if (showJump) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .padding(bottom = 8.dp)
                                .background(
                                    if (compactStyle) compactPalette.bgSurface else MaterialTheme.colorScheme.surface,
                                    CircleShape,
                                )
                                .border(
                                    1.dp,
                                    if (compactStyle) compactPalette.border else MaterialTheme.colorScheme.outline,
                                    CircleShape,
                                )
                                .clickable {
                                    userScrolledUp = false
                                    scope.launch {
                                        if (listItemCount > 0) {
                                            val headerOffset = if (chat.hasMore) 1 else 0
                                            listState.scrollToItem(listItemCount - 1 + headerOffset)
                                        }
                                    }
                                }
                                .padding(horizontal = 14.dp, vertical = 6.dp),
                        ) {
                            Text(
                                "回到底部",
                                color = if (compactStyle) compactPalette.textPrimary else MaterialTheme.colorScheme.onSurface,
                                fontSize = 12.sp,
                            )
                        }
                    }
                }
                AgentTaskPanel(
                    tasks = session.tasks,
                    palette = if (compactStyle) compactPalette else null,
                    canStop = canStopTasks,
                    onStop = { taskId -> viewModel.stopAgentBackgroundTask(session, taskId) },
                )
                if (chat.requestError != null || chat.lastError != null) {
                    val errorText = chat.requestError?.let { error ->
                        val retry = if (error.retrying) "（第 ${error.attempt ?: 1}/${error.maxRetries ?: 0} 次重试中）" else ""
                        "${error.message}$retry"
                    } ?: chat.lastError.orEmpty()
                    if (compactStyle) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 4.dp)
                                .background(compactPalette.dangerSoft, RoundedCornerShape(14.dp))
                                .border(1.dp, compactPalette.dangerBorder, RoundedCornerShape(14.dp))
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(errorText, color = compactPalette.dangerText, fontSize = 13.sp, modifier = Modifier.weight(1f))
                            Text(
                                "重试",
                                color = compactPalette.dangerText,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.clickable { retryLastUserMessage() }.padding(start = 8.dp),
                            )
                        }
                    } else {
                        Surface(
                            color = MaterialTheme.colorScheme.errorContainer,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(errorText, color = MaterialTheme.colorScheme.onErrorContainer, modifier = Modifier.weight(1f))
                                TextButton(onClick = { retryLastUserMessage() }) { Text("重试") }
                            }
                        }
                    }
                }
                if (!compactStyle && session.state == "working") {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("代理执行中…", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                        OutlinedButton(onClick = { viewModel.interruptAgentTurn(session) }) { Text("停止") }
                    }
                }
                if (!compactStyle && queue.isNotEmpty()) {
                    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("待发送队列（${queue.size}）", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                            Text("回合结束后自动发送", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        queue.forEach { queued ->
                            QueuedMessageRow(
                                queued = queued,
                                onSteer = { scope.launch { viewModel.steerAgentMessage(session, queued) } },
                                onEdit = { text -> viewModel.editQueuedMessage(session.id, queued.id, text) },
                                onRemove = { viewModel.removeQueuedMessage(session.id, queued.id) },
                            )
                        }
                    }
                }
                if (paletteOpen) {
                    SlashCommandPalette(
                        items = filteredPalette,
                        compactPalette = if (compactStyle) compactPalette else null,
                        onSelect = { item ->
                            val token = slashToken.orEmpty()
                            val rest = input.drop(1 + token.length)
                            val next = "/${item.name} ${rest.trimStart()}"
                            input = next
                            viewModel.setAgentDraft(sessionId, next)
                            paletteDismissed = true
                        },
                    )
                }
                if (compactStyle) {
                    CompactComposer(
                        palette = if (!hasVisibleAppBackground) compactPalette else compactPalette.copy(bgCanvas = compactPalette.bgCanvas.copy(alpha = 0.82f)),
                        session = session,
                        input = input,
                        onInputChange = {
                            input = it
                            viewModel.setAgentDraft(sessionId, it)
                        },
                        attachments = pendingAttachments,
                        uploading = uploading,
                        onAddAttachment = { filePicker.launch(arrayOf("*/*")) },
                        onRemoveAttachment = { attachment ->
                            viewModel.removeAgentAttachment(session, attachment.id)
                            pendingAttachments = pendingAttachments.filterNot { it.id == attachment.id }
                        },
                        queuedMessages = queue,
                        onSend = { submitInput(false) },
                        onEnqueue = { submitInput(true) },
                        onStop = { viewModel.interruptAgentTurn(session) },
                        onSteer = { queued -> scope.launch { viewModel.steerAgentMessage(session, queued) } },
                        onEditQueued = { queued, text -> viewModel.editQueuedMessage(session.id, queued.id, text) },
                        onRemoveQueued = { messageId -> viewModel.removeQueuedMessage(session.id, messageId) },
                        quotedSelection = quotedSelection,
                        onClearQuote = { quotedSelection = null },
                        readOnly = session.readOnly,
                    )
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(MaterialTheme.colorScheme.surface)
                            .imePadding()
                            .padding(8.dp),
                    ) {
                        if (pendingAttachments.isNotEmpty()) {
                            Row(
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(bottom = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                pendingAttachments.forEach { attachment ->
                                    val thumb = rememberPreviewBitmap(attachment.previewDataUrl)
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        if (thumb != null) {
                                            Image(bitmap = thumb, contentDescription = attachment.name, modifier = Modifier.size(24.dp))
                                        } else {
                                            Text("📎", style = MaterialTheme.typography.labelMedium)
                                        }
                                        Text(attachment.name, style = MaterialTheme.typography.labelMedium)
                                        TextButton(onClick = {
                                            viewModel.removeAgentAttachment(session, attachment.id)
                                            pendingAttachments = pendingAttachments.filterNot { it.id == attachment.id }
                                        }) { Text("×") }
                                    }
                                }
                            }
                        }
                        if (uploading) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator(modifier = Modifier.height(16.dp), strokeWidth = 2.dp)
                                Text("正在上传附件…", modifier = Modifier.padding(start = 8.dp), style = MaterialTheme.typography.labelMedium)
                            }
                        }
                        OutlinedTextField(
                            value = input,
                            onValueChange = {
                                input = it
                                viewModel.setAgentDraft(sessionId, it)
                            },
                            enabled = !session.readOnly && session.state != "starting" && session.state != "exited",
                            placeholder = {
                                Text(
                                    when {
                                        session.readOnly -> "当前为只读会话，无法发送消息"
                                        session.state == "starting" -> "会话正在启动…"
                                        session.state == "working" -> "输入消息，发送后进入队列…"
                                        else -> "输入消息…"
                                    },
                                )
                            },
                            modifier = Modifier.fillMaxWidth(),
                            maxLines = 4,
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            OutlinedButton(
                                onClick = { filePicker.launch(arrayOf("*/*")) },
                                enabled = !uploading && !session.readOnly && session.state != "exited",
                            ) { Text("添加附件") }
                            Spacer(Modifier.weight(1f))
                            Button(
                                onClick = { submitInput(false) },
                                enabled = !session.readOnly && session.state != "starting" && session.state != "exited" &&
                                    !uploading && (input.isNotBlank() || pendingAttachments.isNotEmpty()),
                            ) { Text(if (session.state == "working") "排队发送" else "发送") }
                        }
                    }
                }
                if (session.state == "exited" && !session.readOnly) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "会话已退出。",
                            color = if (compactStyle) compactPalette.dangerText else MaterialTheme.colorScheme.error,
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            "重新启动",
                            color = if (compactStyle) compactPalette.accentText else MaterialTheme.colorScheme.primary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.clickable { restartCurrentSession() }.padding(4.dp),
                        )
                    }
                }
            }
        }
    }

    if (aliasOpen) {
        TextPromptDialog(
            title = "代理会话别名",
            label = "输入别名（留空恢复默认）",
            initial = session.alias.orEmpty(),
            onConfirm = { value ->
                viewModel.setAgentAlias(session.id, value)
                aliasOpen = false
            },
            onDismiss = { aliasOpen = false },
        )
    }

    if (closeOpen) {
        ConfirmDialog(
            title = "关闭会话",
            message = "确认关闭该代理会话？",
            confirmText = "关闭",
            onConfirm = {
                closeOpen = false
                viewModel.closeAgentChat(session)
                onBack()
            },
            onDismiss = { closeOpen = false },
        )
    }

    if (historyOpen) {
        AlertDialog(
            onDismissRequest = { historyOpen = false },
            title = { Text("历史会话", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.fillMaxWidth().height(320.dp).verticalScroll(rememberScrollState())) {
                    val list = historyList
                    if (list == null) {
                        Text("正在加载…", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else if (list.isEmpty()) {
                        Text("暂无历史会话", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        list.forEach { summary ->
                            Column(modifier = Modifier.fillMaxWidth().clickable {
                                historyOpen = false
                                scope.launch {
                                    val record = viewModel.resumeAgentChat(session.taskId, summary.agent, summary.sessionRef)
                                    if (record != null) onOpenAgent(record.id)
                                }
                            }.padding(vertical = 6.dp)) {
                                Text(summary.title.ifBlank { summary.sessionRef }, fontWeight = FontWeight.Medium)
                                Text(
                                    "${agentDisplayName(summary.agent)} · ${summary.updatedAt}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { historyOpen = false }) { Text("关闭") } },
        )
    }

    editItem?.let { item ->
        AlertDialog(
            onDismissRequest = { editItem = null },
            title = { Text("编辑消息", fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = editText,
                    onValueChange = { editText = it },
                    label = { Text("消息内容") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                Button(onClick = {
                    val target = item
                    val newText = editText.trim()
                    editItem = null
                    scope.launch {
                        val plan = viewModel.planAgentTruncate(session, target.id) ?: return@launch
                        pendingTruncate = PendingTruncate(target, newText, plan, editing = true)
                    }
                }, enabled = editText.trim().isNotEmpty() || item.attachments.isNotEmpty()) { Text("继续") }
            },
            dismissButton = { TextButton(onClick = { editItem = null }) { Text("取消") } },
        )
    }

    pendingTruncate?.let { pending ->
        val message = buildString {
            append("此操作会删除 ${pending.plan.deleteCount} 条消息")
            if (pending.plan.adjustedForTurnBoundary) append("（已自动调整到回合边界）")
            append("，确认继续？")
        }
        val rewindReason = rewindUnavailableReason(session, pending.item.id)
        var rewindChecked by remember(pending.item.id) { mutableStateOf(false) }
        var truncateSubmitting by remember(pending.item.id) { mutableStateOf(false) }
        var truncateError by remember(pending.item.id) { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (!truncateSubmitting) pendingTruncate = null },
            title = { Text(if (pending.editing) "编辑并重发" else "删除消息", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Text(message)
                    if (rewindReason == null) {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp)) {
                            Checkbox(
                                checked = rewindChecked,
                                enabled = !truncateSubmitting,
                                onCheckedChange = { rewindChecked = it },
                            )
                            Text("同时还原文件改动")
                        }
                        Text(
                            "仅还原主对话中的 Write/Edit/NotebookEdit 文件改动，Bash 命令和子代理修改不在范围内。",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        Text(
                            rewindReason,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                    truncateError?.let { error ->
                        Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 8.dp))
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !truncateSubmitting,
                    onClick = {
                        if (truncateSubmitting) return@Button
                        truncateSubmitting = true
                        truncateError = null
                        scope.launch {
                            val item = pending.item
                            if (rewindChecked && rewindReason == null) {
                                val rewindResult = viewModel.rewindAgentChatFiles(session, item.id)
                                if (rewindResult == null) {
                                    truncateError = "还原文件失败，已取消截断"
                                    truncateSubmitting = false
                                    return@launch
                                }
                            }
                            if (pending.editing && item.attachments.isNotEmpty()) {
                                val attachmentIds = item.attachments.map { it.id }
                                if (!viewModel.validateAgentMessageAttachments(session, attachmentIds)) {
                                    truncateSubmitting = false
                                    return@launch
                                }
                            }
                            val ok = viewModel.truncateAgentChat(session, item.id)
                            if (!ok) {
                                truncateSubmitting = false
                                return@launch
                            }
                            pendingTruncate = null
                            if (pending.editing) {
                                val parts = buildList {
                                    if (pending.newText.isNotBlank()) add(AgentInputPart(type = "text", text = pending.newText))
                                    item.attachments.forEach { add(AgentInputPart(type = "attachment", attachmentId = it.id)) }
                                }
                                if (parts.isNotEmpty()) {
                                    viewModel.sendAgentMessage(session, parts, pending.newText.ifBlank { "（附件）" }, item.attachments)
                                }
                            }
                        }
                    },
                ) {
                    Text(if (truncateSubmitting) "处理中…" else if (pending.editing) "重发" else "删除", color = if (pending.editing) MaterialTheme.colorScheme.onPrimary else Color(0xFFFFE4E6))
                }
            },
            dismissButton = {
                TextButton(enabled = !truncateSubmitting, onClick = { pendingTruncate = null }) { Text("取消") }
            },
        )
    }

    if (mcpPanelOpen && session != null && canMcp) {
        AlertDialog(
            onDismissRequest = { if (!mcpRefreshing) mcpPanelOpen = false },
            title = { Text("MCP 服务", fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    modifier = Modifier.fillMaxWidth().heightIn(max = 360.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    mcpError?.let { message ->
                        Text("刷新失败：$message", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium)
                    }
                    if (session.mcpServers.isEmpty()) {
                        Text("当前会话没有 MCP 服务", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    session.mcpServers.forEach { server ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp))
                                .padding(8.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    server.name,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.weight(1f),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(mcpStatusLabel(server.status), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            server.authStatus?.takeIf { it.isNotBlank() }?.let {
                                Text("认证：${mcpAuthStatusLabel(it)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            server.toolCount?.let {
                                Text("工具数：$it", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            server.error?.takeIf { it.isNotBlank() }?.let {
                                Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !mcpRefreshing,
                    onClick = {
                        mcpRefreshing = true
                        mcpError = null
                        scope.launch {
                            val updated = viewModel.refreshAgentChatMCP(session)
                            if (updated == null) mcpError = "请稍后重试"
                            mcpRefreshing = false
                        }
                    },
                ) { Text(if (mcpRefreshing) "刷新中…" else "刷新") }
            },
            dismissButton = { TextButton(enabled = !mcpRefreshing, onClick = { mcpPanelOpen = false }) { Text("关闭") } },
        )
    }

    if (reviewDialogOpen && session != null) {
        AlertDialog(
            onDismissRequest = { if (!reviewSubmitting) { reviewDialogOpen = false; reviewError = null } },
            title = { Text("代码审查", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                    listOf(
                        "uncommittedChanges" to "未提交变更",
                        "baseBranch" to "基准分支",
                        "commit" to "提交",
                        "custom" to "自定义说明",
                    ).forEach { (value, label) ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().clickable(enabled = !reviewSubmitting) {
                                reviewType = value
                                reviewError = null
                            },
                        ) {
                            Checkbox(checked = reviewType == value, enabled = !reviewSubmitting, onCheckedChange = { reviewType = value; reviewError = null })
                            Text(label)
                        }
                    }
                    if (reviewType == "baseBranch") {
                        OutlinedTextField(
                            value = reviewBranch,
                            onValueChange = { reviewBranch = it },
                            label = { Text("基准分支") },
                            enabled = !reviewSubmitting,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        )
                    }
                    if (reviewType == "commit") {
                        OutlinedTextField(
                            value = reviewSha,
                            onValueChange = { reviewSha = it },
                            label = { Text("提交 SHA") },
                            enabled = !reviewSubmitting,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        )
                    }
                    if (reviewType == "custom") {
                        OutlinedTextField(
                            value = reviewInstructions,
                            onValueChange = { reviewInstructions = it },
                            label = { Text("自定义审查说明") },
                            enabled = !reviewSubmitting,
                            minLines = 3,
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        )
                    }
                    reviewError?.let { message ->
                        Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 8.dp))
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !reviewSubmitting,
                    onClick = {
                        if (reviewSubmitting) return@Button
                        val (target, error) = buildReviewTarget(reviewType, reviewBranch, reviewSha, reviewInstructions)
                        if (target == null) {
                            reviewError = error
                            return@Button
                        }
                        reviewSubmitting = true
                        reviewError = null
                        scope.launch {
                            val ok = viewModel.startAgentChatReview(session, target)
                            reviewSubmitting = false
                            if (ok) {
                                reviewDialogOpen = false
                                reviewType = "uncommittedChanges"
                                reviewBranch = ""
                                reviewSha = ""
                                reviewInstructions = ""
                            } else {
                                reviewError = "启动代码审查失败，请稍后重试"
                            }
                        }
                    },
                ) { Text(if (reviewSubmitting) "正在启动…" else "开始审查") }
            },
            dismissButton = {
                TextButton(enabled = !reviewSubmitting, onClick = { reviewDialogOpen = false; reviewError = null }) { Text("取消") }
            },
        )
    }

    chatActionDialog?.let { action ->
        val isArchive = action == "archive"
        val isFinalDelete = action == "delete-final"
        AlertDialog(
            onDismissRequest = { if (!chatActionSubmitting) { chatActionDialog = null; chatActionError = null } },
            title = {
                Text(
                    when {
                        isArchive -> "归档当前会话？"
                        isFinalDelete -> "再次确认删除？"
                        else -> "删除当前会话？"
                    },
                    fontWeight = FontWeight.Bold,
                )
            },
            text = {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        when {
                            isArchive -> "归档后将关闭当前会话并从会话列表移除。"
                            isFinalDelete -> "会话历史与本地记录将被删除且无法恢复。"
                            else -> "删除后将关闭当前会话；继续后会再次确认。"
                        },
                    )
                    chatActionError?.let { message ->
                        Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 8.dp))
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !chatActionSubmitting,
                    onClick = {
                        if (chatActionSubmitting || session == null) return@Button
                        if (action == "delete") {
                            chatActionDialog = "delete-final"
                            chatActionError = null
                            return@Button
                        }
                        chatActionSubmitting = true
                        chatActionError = null
                        scope.launch {
                            val ok = if (isArchive) viewModel.archiveAgentChat(session) else viewModel.deleteAgentChat(session)
                            chatActionSubmitting = false
                            if (ok) {
                                chatActionDialog = null
                                onBack()
                            } else {
                                chatActionError = "操作失败，请稍后重试"
                            }
                        }
                    },
                ) {
                    Text(
                        when {
                            chatActionSubmitting -> "处理中…"
                            isArchive -> "归档"
                            isFinalDelete -> "确认删除"
                            else -> "继续删除"
                        },
                        color = if (isArchive) MaterialTheme.colorScheme.onPrimary else Color(0xFFFFE4E6),
                    )
                }
            },
            dismissButton = {
                TextButton(enabled = !chatActionSubmitting, onClick = { chatActionDialog = null; chatActionError = null }) { Text("取消") }
            },
        )
    }

    if (sideQuestionOpen) {
        AlertDialog(
            onDismissRequest = { sideQuestionOpen = false },
            title = { Text("旁问", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.fillMaxWidth().height(420.dp).verticalScroll(rememberScrollState())) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "旁问基于当前会话上下文回答，不会发送到主对话记录。",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f),
                        )
                        if (sideQuestions.isNotEmpty()) {
                            Text(
                                "清空",
                                color = MaterialTheme.colorScheme.error,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.clickable { clearSideQuestionsOpen = true }.padding(4.dp),
                            )
                        }
                    }
                    if (sideQuestions.isEmpty()) {
                        Text(
                            "使用 /btw 问题 向当前会话旁问，不会写入主对话记录。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(vertical = 8.dp),
                        )
                    }
                    sideQuestions.forEach { entry ->
                        val expanded = entry.pending || entry.id in expandedSideQuestions
                        Column(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth().clickable(enabled = !entry.pending) {
                                    expandedSideQuestions = if (expanded) expandedSideQuestions - entry.id else expandedSideQuestions + entry.id
                                },
                                verticalAlignment = Alignment.Top,
                            ) {
                                Text(if (expanded) "▾ " else "▸ ", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("问：${entry.question}", fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                                if (entry.pending) {
                                    Text("正在回答…", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                            if (expanded) {
                                when {
                                    entry.pending -> Text("正在等待答案…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 16.dp, top = 4.dp))
                                    entry.error != null -> Text(entry.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(start = 16.dp, top = 4.dp))
                                    else -> {
                                        Column(modifier = Modifier.padding(start = 16.dp, top = 4.dp)) {
                                            Text("答：", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            MarkdownText(entry.answer.orEmpty())
                                        }
                                        Row(modifier = Modifier.fillMaxWidth().padding(start = 16.dp, top = 2.dp), horizontalArrangement = Arrangement.End) {
                                            if (!entry.answer.isNullOrBlank()) {
                                                Text(
                                                    "复制",
                                                    color = MaterialTheme.colorScheme.primary,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.clickable {
                                                        val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                                                        clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("side-question", entry.answer))
                                                        viewModel.showMessage("已复制旁问答案")
                                                    }.padding(6.dp),
                                                )
                                            }
                                            if (!entry.pending) {
                                                Text(
                                                    "在后台确认",
                                                    color = MaterialTheme.colorScheme.secondary,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.clickable {
                                                        scope.launch { viewModel.confirmAgentSideQuestion(session, entry) }
                                                    }.padding(6.dp),
                                                )
                                            }
                                            Text(
                                                "删除",
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                modifier = Modifier.clickable { viewModel.deleteAgentSideQuestion(sessionId, entry.id) }.padding(6.dp),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                    OutlinedTextField(
                        value = sideQuestionDraft,
                        onValueChange = { sideQuestionDraft = it },
                        label = { Text("问题") },
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val question = sideQuestionDraft.trim()
                        if (question.isEmpty() || sideQuestions.any { it.pending }) return@Button
                        sideQuestionDraft = ""
                        viewModel.askAgentSideQuestionEntry(session, question)
                        sideQuestionOpen = true
                    },
                    enabled = sideQuestionDraft.isNotBlank() && sideQuestions.none { it.pending },
                ) { Text("提问") }
            },
            dismissButton = { TextButton(onClick = { sideQuestionOpen = false }) { Text("关闭") } },
        )
    }

    if (clearSideQuestionsOpen) {
        ConfirmDialog(
            title = "清空旁问",
            message = "确认清空当前会话的全部旁问记录？",
            confirmText = "清空",
            destructive = true,
            onConfirm = {
                viewModel.clearAgentSideQuestions(sessionId)
                expandedSideQuestions = emptySet()
                clearSideQuestionsOpen = false
            },
            onDismiss = { clearSideQuestionsOpen = false },
        )
    }

    bubbleActionItem?.let { item ->
        val quote = item.text.orEmpty().trim()
        AlertDialog(
            onDismissRequest = { bubbleActionItem = null },
            title = { Text("消息操作", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
                    if (quote.isNotEmpty()) {
                        Text(quote.take(240), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 8.dp))
                    }
                    TextButton(onClick = {
                        val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                        clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("message", item.text.orEmpty()))
                        bubbleActionItem = null
                    }, modifier = Modifier.fillMaxWidth()) { Text("复制消息") }
                    if (compactStyle && quote.isNotEmpty()) {
                        TextButton(onClick = {
                            quotedSelection = quote
                            bubbleActionItem = null
                        }, modifier = Modifier.fillMaxWidth()) { Text("引用") }
                        Text("发送指令", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
                        selectionActionInstructions.forEach { (label, instruction) ->
                            TextButton(onClick = {
                                sendSelectionInstruction(instruction, quote)
                                bubbleActionItem = null
                            }, modifier = Modifier.fillMaxWidth()) { Text(label) }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { bubbleActionItem = null }) { Text("关闭") } },
        )
    }

    if (notesDialogOpen) {
        val formatted = formatTerminalNotes(
            notes,
            noteTemplate?.originalPrefix ?: "原文：",
            noteTemplate?.notePrefix ?: "备注：",
            noteTemplate?.listSuffix.orEmpty(),
        )
        AlertDialog(
            onDismissRequest = { notesDialogOpen = false },
            title = { Text("对话备注", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.fillMaxWidth().height(420.dp).verticalScroll(rememberScrollState())) {
                    Text("${notes.size} 条", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (notes.isEmpty()) {
                        Text("还没有备注", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 6.dp))
                    }
                    notes.forEach { note ->
                        Column(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            if (note.original.isNotBlank()) {
                                Text("原文：${note.original}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text("备注：${note.note}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    OutlinedTextField(
                        value = noteOriginalDraft,
                        onValueChange = { noteOriginalDraft = it },
                        label = { Text("原文") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    )
                    OutlinedTextField(
                        value = noteNoteDraft,
                        onValueChange = { noteNoteDraft = it },
                        label = { Text("备注内容") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.Checkbox(
                            checked = clearNotesAfterAction,
                            onCheckedChange = { viewModel.setNoteClearAfterAction(noteKey, it) },
                        )
                        Text("操作后清空")
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                viewModel.addNoteForKey(noteKey, noteOriginalDraft, noteNoteDraft)
                                noteNoteDraft = ""
                            },
                            enabled = noteNoteDraft.isNotBlank(),
                        ) { Text("添加备注") }
                        OutlinedButton(
                            onClick = { viewModel.clearNotesForKey(noteKey) },
                            enabled = notes.isNotEmpty(),
                        ) { Text("清空") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
                        OutlinedButton(
                            onClick = {
                                val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                                clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("agent-notes", formatted.trimEnd()))
                                if (clearNotesAfterAction) viewModel.clearNotesForKey(noteKey)
                            },
                            enabled = notes.isNotEmpty(),
                        ) { Text("复制") }
                        OutlinedButton(
                            onClick = {
                                val block = formatted.trim()
                                input = if (input.isBlank()) block else input + "\n" + block
                                viewModel.setAgentDraft(sessionId, input)
                                if (clearNotesAfterAction) viewModel.clearNotesForKey(noteKey)
                            },
                            enabled = notes.isNotEmpty() && !session.readOnly && session.state != "exited",
                        ) { Text("填入输入框") }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { notesDialogOpen = false }) { Text("关闭") } },
        )
    }

    CompactImagePreviewDialog(zoomedAttachmentState.value) { zoomedAttachmentState.value = null }
        }
}

@Composable
private fun QueuedMessageRow(
    queued: QueuedAgentMessage,
    onSteer: () -> Unit,
    onEdit: (String) -> Unit,
    onRemove: () -> Unit,
) {
    var editing by remember(queued.id) { mutableStateOf(false) }
    var draft by remember(queued.id) { mutableStateOf(queued.text) }
    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant,
        shape = MaterialTheme.shapes.small,
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
    ) {
        if (editing) {
            Column(modifier = Modifier.fillMaxWidth().padding(8.dp)) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    label = { Text("编辑排队消息") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = {
                        draft = queued.text
                        editing = false
                    }) { Text("取消") }
                    TextButton(
                        onClick = {
                            onEdit(draft.trim())
                            editing = false
                        },
                        enabled = draft.isNotBlank(),
                    ) { Text("保存") }
                }
            }
        } else {
            Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(queued.text.ifBlank { "（附件）" }, style = MaterialTheme.typography.bodySmall)
                    if (queued.attachments.isNotEmpty()) {
                        Text(
                            "附件：${queued.attachments.joinToString("、") { it.name }}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                TextButton(onClick = onSteer) { Text("立即发送") }
                TextButton(onClick = { draft = queued.text; editing = true }) { Text("编辑") }
                TextButton(onClick = onRemove) { Text("×") }
            }
        }
    }
}

@Composable
private fun ChatControlBar(viewModel: TaskAIViewModel, session: AgentSessionRecord) {
    var modelMenu by remember { mutableStateOf(false) }
    var effortMenu by remember { mutableStateOf(false) }
    var modeMenu by remember { mutableStateOf(false) }
    val models = session.info.models.orEmpty()
    val currentModel = models.firstOrNull { it.value == session.info.model || it.resolvedModel == session.info.model }
    val efforts = currentModel?.effortLevels.orEmpty()
    val modeAllowed = !session.readOnly
    val modelAllowed = !session.readOnly && session.state == "idle" && models.isNotEmpty()
    val effortAllowed = modelAllowed && efforts.isNotEmpty()

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.9f))
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            agentSessionStatusLabel(session),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        val permissionModes = agentPermissionModeOptions(session.info.agent)
        if (permissionModes.isNotEmpty()) {
            Box {
                OutlinedButton(onClick = { modeMenu = true }, enabled = modeAllowed) {
                    Text(agentPermissionModeLabel(session.info.agent, session.info.mode))
                }
                DropdownMenu(expanded = modeMenu, onDismissRequest = { modeMenu = false }) {
                    permissionModes.forEach { option ->
                        DropdownMenuItem(
                            text = {
                                Column {
                                    Text((if (session.info.mode == option.value) "✓ " else "") + option.label)
                                    if (option.description.isNotBlank()) {
                                        Text(option.description, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                }
                            },
                            onClick = {
                                modeMenu = false
                                viewModel.setAgentPermissionMode(session, option.value)
                            },
                        )
                    }
                }
            }
        }
        if (models.isNotEmpty()) {
            Box {
                OutlinedButton(onClick = { modelMenu = true }, enabled = modelAllowed) {
                    Text(currentModel?.displayName ?: session.info.model?.takeIf { it.isNotBlank() } ?: "默认模型")
                }
                DropdownMenu(expanded = modelMenu, onDismissRequest = { modelMenu = false }) {
                    models.forEach { model ->
                        DropdownMenuItem(text = {
                            Column {
                                Text((if (model.value == currentModel?.value) "✓ " else "") + model.displayName.ifBlank { model.value })
                                if (!model.description.isNullOrBlank()) {
                                    Text(model.description, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }, onClick = {
                            modelMenu = false
                            viewModel.setAgentModel(session, model.value)
                        })
                    }
                }
            }
        }
        if (efforts.isNotEmpty()) {
            Box {
                OutlinedButton(onClick = { effortMenu = true }, enabled = effortAllowed) {
                    val current = efforts.firstOrNull { it.value == session.info.effort }
                    Text("思考：${current?.value?.takeIf { it.isNotBlank() } ?: "默认"}")
                }
                DropdownMenu(expanded = effortMenu, onDismissRequest = { effortMenu = false }) {
                    DropdownMenuItem(text = { Text((if (session.info.effort.isNullOrBlank()) "✓ " else "") + "默认") }, onClick = {
                        effortMenu = false
                        viewModel.setAgentEffort(session, "")
                    })
                    efforts.forEach { level ->
                        DropdownMenuItem(text = { Text((if (level.value == session.info.effort) "✓ " else "") + level.value.ifBlank { level.description.orEmpty() }) }, onClick = {
                            effortMenu = false
                            viewModel.setAgentEffort(session, level.value)
                        })
                    }
                }
            }
        }
    }
}

private fun agentStatusLabel(status: String): String = when (status) {
    "working" -> "工作中"
    "unread" -> "未读"
    "error" -> "异常"
    "question" -> "等待处理"
    else -> "空闲"
}

/** 精简样式按后端轮次渲染：用户气泡、回复、交互条目、总步骤汇总行和文件更改汇总行。 */
@Composable
private fun CompactTimelineTurnView(
    viewModel: TaskAIViewModel,
    session: AgentSessionRecord,
    turn: AgentTimelineTurn,
    chat: AgentTimelineState,
    palette: CompactPalette,
    reducedMotion: Boolean,
    selectedUserMessageId: String?,
    canEditMessages: Boolean,
    canDeleteMessages: Boolean,
    privilegeContext: String,
    onSelectUserMessage: (String?) -> Unit,
    onEditEntry: (AgentTimelineEntry) -> Unit,
    onDeleteEntry: (AgentTimelineEntry) -> Unit,
    onBubbleAction: (AgentTimelineEntry) -> Unit,
    onOpenImage: (AgentAttachment) -> Unit,
    onRetryLastMessage: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        turn.entries.forEach { entry ->
            when (entry.kind) {
                "user" -> {
                    if (parseAgentSystemNotification(entry.text) == null) {
                        val editableNow = !session.readOnly && (session.state == "idle" || session.state == "working")
                        CompactUserBubble(
                            item = entry,
                            selected = selectedUserMessageId == entry.id,
                            canEdit = editableNow && canEditMessages,
                            canDelete = editableNow && canDeleteMessages,
                            palette = palette,
                            onToggleSelect = { onSelectUserMessage(entry.id) },
                            onEdit = { onEditEntry(entry) },
                            onDelete = { onDeleteEntry(entry) },
                            onOpenImage = onOpenImage,
                            onLongPress = { onBubbleAction(entry) },
                        )
                    }
                }
                "assistant" -> CompactAssistantBubble(entry, palette, onLongPress = { onBubbleAction(entry) })
                "error" -> CompactErrorCard(entry, palette, onRetryLastMessage)
                "approval" -> entry.approval?.let { approval ->
                    CompactApprovalCard(entry, approval, palette) { decision ->
                        viewModel.respondAgentApproval(session, approval.requestId, decision)
                    }
                } ?: EmptyHint("审批请求")
                "question" -> CompactQuestionCard(entry, palette) { answers ->
                    viewModel.answerAgentQuestion(session, entry.id, answers)
                }
                "notice" -> entry.notice?.let { CompactNoticeCard(it, palette) } ?: EmptyHint("提示")
                "elicitation" -> entry.elicitation?.let { elicitation ->
                    CompactElicitationCard(entry, elicitation, palette) { _requestId, action, content ->
                        viewModel.respondAgentElicitation(session, elicitation.requestId, action, content)
                    }
                } ?: EmptyHint("授权请求")
                "privilege" -> entry.privilege?.let { request ->
                    CompactPrivilegeCard(entry, privilegeContext, palette) { password, cancelled ->
                        viewModel.respondPrivilegeRequest(request.requestId, password, cancelled)
                    }
                } ?: EmptyHint("授权请求")
                "compaction" -> {
                    val text = if (entry.compaction?.state == "failed") {
                        "上下文压缩失败" + (entry.compaction?.error?.takeIf { it.isNotBlank() }?.let { "：$it" } ?: "")
                    } else {
                        "上下文已压缩"
                    }
                    CompactNoticeCard(AgentNoticeData(kind = "compaction", level = "warning", text = text), palette)
                }
                else -> CompactAssistantBubble(entry, palette, onLongPress = { onBubbleAction(entry) })
            }
        }
        val running = turn.status == "running"
        val onLoadMoreSteps = {
            val cursor = chat.turnSteps[turn.id]?.nextCursor.orEmpty()
            if (cursor.isNotBlank()) viewModel.loadTurnSteps(session, turn.id, cursor)
        }
        if (running) {
            // 只有正在执行的活动行显示头像；等待首个输出的空卡片轮次不显示“思考中…”。
            if (compactShowRunningActivity(turn, session.state == "working")) {
                CompactStepsSummaryRow(
                    turn = turn,
                    stepsState = chat.turnSteps[turn.id],
                    stepDetails = chat.stepDetails,
                    expandedSteps = chat.expandedSteps,
                    expanded = turn.id in chat.expandedTurnSteps,
                    avatarSeed = compactAvatarSeed(session),
                    palette = palette,
                    reducedMotion = reducedMotion,
                    onToggle = { viewModel.toggleTurnSteps(session, turn.id) },
                    onToggleStep = { stepId -> viewModel.toggleStep(session, turn.id, stepId) },
                    onRetrySteps = { viewModel.loadTurnSteps(session, turn.id) },
                    onLoadMoreSteps = onLoadMoreSteps,
                    onRetryStepDetail = { stepId -> viewModel.retryStepDetail(session, stepId, turn.id) },
                    onLoadMoreStepDetail = { stepId -> viewModel.loadMoreStepDetail(session, stepId) },
                )
            }
            turn.fileChanges?.takeIf { it.fileCount > 0 }?.let { summary ->
                CompactFilesSummaryRow(
                    turnId = turn.id,
                    summary = summary,
                    filesState = chat.fileChanges[turn.id],
                    expanded = turn.id in chat.expandedFileTurns,
                    palette = palette,
                    onToggle = { viewModel.toggleFileChanges(session, turn.id) },
                    onRetry = { viewModel.loadTurnFileChanges(session, turn.id) },
                )
            }
        } else if (compactShowCompletedSummary(turn)) {
            CompactCompletedSummaryRow(
                turn = turn,
                stepsState = chat.turnSteps[turn.id],
                filesState = chat.fileChanges[turn.id],
                stepDetails = chat.stepDetails,
                expandedSteps = chat.expandedSteps,
                stepsExpanded = turn.id in chat.expandedTurnSteps,
                filesExpanded = turn.id in chat.expandedFileTurns,
                palette = palette,
                onToggleSteps = { viewModel.toggleTurnSteps(session, turn.id) },
                onToggleFiles = { viewModel.toggleFileChanges(session, turn.id) },
                onToggleStep = { stepId -> viewModel.toggleStep(session, turn.id, stepId) },
                onRetrySteps = { viewModel.loadTurnSteps(session, turn.id) },
                onLoadMoreSteps = onLoadMoreSteps,
                onRetryStepDetail = { stepId -> viewModel.retryStepDetail(session, stepId, turn.id) },
                onLoadMoreStepDetail = { stepId -> viewModel.loadMoreStepDetail(session, stepId) },
                onRetryFiles = { viewModel.loadTurnFileChanges(session, turn.id) },
            )
        }
    }
}

/** 详细样式按后端已分组的条目渲染，展开步骤时按需加载详情。 */
@Composable
private fun DetailedTimelineEntryView(
    viewModel: TaskAIViewModel,
    session: AgentSessionRecord,
    turnId: String,
    entry: AgentTimelineEntry,
    chat: AgentTimelineState,
    isLastUserMessage: Boolean,
    canEditMessages: Boolean,
    canDeleteMessages: Boolean,
    privilegeContext: String,
    onCopy: (String) -> Unit,
    onEdit: (AgentTimelineEntry) -> Unit,
    onDelete: (AgentTimelineEntry) -> Unit,
    onRetryLastMessage: () -> Unit,
    onOpenImage: (AgentAttachment) -> Unit,
) {
    when (entry.kind) {
        "user" -> {
            if (parseAgentSystemNotification(entry.text) != null) return
            Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.widthIn(max = 340.dp),
                ) {
                    Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
                        SelectionContainer {
                            Text(
                                entry.text.orEmpty().ifBlank { "（附件）" },
                                color = MaterialTheme.colorScheme.onSurface,
                                style = MaterialTheme.typography.bodyMedium,
                            )
                        }
                        if (entry.attachments.isNotEmpty()) {
                            DetailedAttachmentList(entry.attachments, onOpenImage)
                        }
                    }
                }
                if (isLastUserMessage) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = { onCopy(entry.text.orEmpty()) }) { Text("复制") }
                        if (!session.readOnly && canEditMessages) {
                            TextButton(onClick = { onEdit(entry) }) { Text("编辑重发") }
                        }
                        if (!session.readOnly && canDeleteMessages) {
                            TextButton(onClick = { onDelete(entry) }) { Text("删除") }
                        }
                    }
                }
            }
        }
        "assistant" -> Column(modifier = Modifier.fillMaxWidth()) {
            MarkdownText(entry.text.orEmpty(), streaming = entry.streaming)
            if (entry.streaming) {
                Text("▍", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
            }
        }
        "reasoning", "tool" -> DetailedStepEntryCard(
            entry = entry,
            turnId = turnId,
            chat = chat,
            expanded = entry.id in chat.expandedSteps,
            onToggle = { viewModel.toggleStep(session, turnId, entry.id) },
            onRetry = { viewModel.retryStepDetail(session, entry.id, turnId) },
            onLoadMore = { viewModel.loadMoreStepDetail(session, entry.id) },
        )
        "thinking-tools", "tool-group" -> DetailedGroupEntryCard(
            viewModel = viewModel,
            session = session,
            turnId = turnId,
            entry = entry,
            chat = chat,
        )
        "approval" -> entry.approval?.let { approval ->
            ApprovalCard(item = entry, approval = approval) { decision ->
                viewModel.respondAgentApproval(session, approval.requestId, decision)
            }
        } ?: EmptyHint("审批请求")
        "question" -> QuestionCard(item = entry) { answers ->
            viewModel.answerAgentQuestion(session, entry.id, answers)
        }
        "notice" -> entry.notice?.let { NoticeCard(it) } ?: EmptyHint("提示")
        "elicitation" -> entry.elicitation?.let { elicitation ->
            ElicitationCard(entry, elicitation) { requestId, action, content ->
                viewModel.respondAgentElicitation(session, requestId, action, content)
            }
        } ?: EmptyHint("授权请求")
        "privilege" -> entry.privilege?.let { request ->
            PrivilegeCard(item = entry, contextLabel = privilegeContext) { password, cancelled ->
                viewModel.respondPrivilegeRequest(request.requestId, password, cancelled)
            }
        } ?: EmptyHint("授权请求")
        "compaction" -> {
            val text = if (entry.compaction?.state == "failed") {
                "上下文压缩失败" + (entry.compaction?.error?.takeIf { it.isNotBlank() }?.let { "：$it" } ?: "")
            } else {
                "上下文已压缩"
            }
            NoticeCard(AgentNoticeData(kind = "compaction", level = "warning", text = text))
        }
        "error" -> Surface(
            color = MaterialTheme.colorScheme.error.copy(alpha = 0.1f),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(10.dp)) {
                Text(entry.text.orEmpty(), color = MaterialTheme.colorScheme.error)
                Text(
                    "重试上一条消息",
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .padding(top = 6.dp)
                        .clickable { onRetryLastMessage() },
                )
            }
        }
        else -> Text(entry.text.orEmpty(), modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun DetailedGroupEntryCard(
    viewModel: TaskAIViewModel,
    session: AgentSessionRecord,
    turnId: String,
    entry: AgentTimelineEntry,
    chat: AgentTimelineState,
) {
    val expanded = entry.id in chat.expandedGroups
    val title = if (entry.kind == "thinking-tools") "思考与工具" else "工具调用"
    val toolCount = entry.children.size
    val subtitle = buildString {
        if (entry.kind == "thinking-tools") {
            val thinkingCount = entry.stepIds.size
            if (thinkingCount > 0) append("思考 $thinkingCount 段")
            if (toolCount > 0) {
                if (isNotEmpty()) append(" · ")
                append("工具 $toolCount 个")
            }
        } else {
            append("工具 $toolCount 个")
        }
        entry.preview?.takeIf { it.isNotBlank() }?.let {
            if (isNotEmpty()) append(" · ")
            append(it)
        }
    }
    TimelineCollapsibleCard(
        title = title,
        subtitle = subtitle,
        expanded = expanded,
        onToggle = { viewModel.toggleDetailedGroup(session, turnId, entry) },
    ) {
        entry.stepIds.forEach { stepId ->
            val detailState = chat.stepDetails[stepId]
            Column(modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("✦ 思考", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.Bold)
                    if (detailState?.loading == true && detailState.detail == null) {
                        Text("正在加载…", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                DetailedStepDetailContent(
                    entry = null,
                    detailState = detailState,
                    fallbackPreview = null,
                    onRetry = { viewModel.retryStepDetail(session, stepId, turnId) },
                    onLoadMore = { viewModel.loadMoreStepDetail(session, stepId) },
                )
            }
        }
        entry.children.forEach { child ->
            DetailedStepEntryCard(
                entry = child,
                turnId = turnId,
                chat = chat,
                expanded = child.id in chat.expandedSteps,
                onToggle = { viewModel.toggleStep(session, turnId, child.id) },
                onRetry = { viewModel.retryStepDetail(session, child.id, turnId) },
                onLoadMore = { viewModel.loadMoreStepDetail(session, child.id) },
            )
        }
    }
}

@Composable
private fun DetailedStepEntryCard(
    entry: AgentTimelineEntry,
    turnId: String,
    chat: AgentTimelineState,
    expanded: Boolean,
    onToggle: () -> Unit,
    onRetry: () -> Unit,
    onLoadMore: () -> Unit,
) {
    val detailState = chat.stepDetails[entry.id]
    val title = when {
        entry.kind == "reasoning" -> "思考过程"
        !entry.title.isNullOrBlank() -> entry.title.orEmpty()
        !entry.name.isNullOrBlank() -> entry.name.orEmpty()
        entry.fileChange -> "文件变更"
        else -> "工具调用"
    }
    val subtitle = buildString {
        append(if (entry.kind == "reasoning") reasoningStatusLabel(entry.status) else toolStatusLabel(entry.status))
        if (!entry.filePath.isNullOrBlank()) append(" · ${entry.filePath}")
        if ((entry.additions ?: 0) > 0 || (entry.deletions ?: 0) > 0) append(" · +${entry.additions ?: 0} -${entry.deletions ?: 0}")
        if (entry.durationMs != null) append(" · ${entry.durationMs}ms")
        if (entry.exitCode != null) append(" · 退出码 ${entry.exitCode}")
        entry.summary?.takeIf { it.isNotBlank() }?.let { append(" · $it") }
    }
    TimelineCollapsibleCard(
        title = title,
        subtitle = subtitle,
        statusColor = when (entry.status) {
            "error", "failed", "declined" -> MaterialTheme.colorScheme.error
            "running", "inProgress" -> MaterialTheme.colorScheme.primary
            else -> MaterialTheme.colorScheme.onSurfaceVariant
        },
        expanded = expanded,
        onToggle = onToggle,
    ) {
        DetailedStepDetailContent(
            entry = entry,
            detailState = detailState,
            fallbackPreview = entry.preview,
            onRetry = onRetry,
            onLoadMore = onLoadMore,
        )
    }
}

private fun reasoningStatusLabel(status: String?): String = when (status) {
    "running", "inProgress" -> "思考中"
    "success", "completed" -> "思考完成"
    "error", "failed" -> "思考失败"
    null, "" -> "思考"
    else -> status
}

@Composable
private fun DetailedStepDetailContent(
    entry: AgentTimelineEntry?,
    detailState: AgentStepDetailState?,
    fallbackPreview: String?,
    onRetry: () -> Unit,
    onLoadMore: () -> Unit,
) {
    val loading = detailState?.loading == true || detailState?.loadingMore == true
    val detail = detailState?.detail
    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        detailState?.error?.takeIf { it.isNotBlank() }?.let { message ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelSmall, modifier = Modifier.weight(1f))
                Text(
                    "重试",
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.clickable(onClick = onRetry),
                )
            }
        }
        if (loading && detail == null) {
            Text("正在加载详情…", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (detail != null) {
            if (detail.kind == "reasoning") {
                SelectionContainer {
                    Text(
                        detail.text?.takeIf { it.isNotBlank() } ?: "（无内容）",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            } else {
                SelectionContainer {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        detail.input?.let { input ->
                            Text("输入：${input.toString()}", fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                        }
                        if (!detail.filePath.isNullOrBlank() || detail.additions != null || detail.deletions != null) {
                            Text(
                                listOfNotNull(
                                    detail.filePath?.takeIf { it.isNotBlank() },
                                    detail.additions?.let { "+$it" },
                                    detail.deletions?.let { "-$it" },
                                ).joinToString(" "),
                                fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                        if (!detail.diff.isNullOrBlank()) {
                            Text(detail.diff, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                        }
                        if (!detail.output.isNullOrBlank()) {
                            Text(detail.output, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                        }
                        if (!detail.error.isNullOrBlank()) {
                            Text(detail.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                        }
                        if (!detail.summary.isNullOrBlank() && detail.output.isNullOrBlank() && detail.diff.isNullOrBlank() && detail.text.isNullOrBlank()) {
                            Text(detail.summary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                if (detail.images.isNotEmpty()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        detail.images.forEach { image ->
                            val bitmap = rememberPreviewBitmap(image.dataUrl)
                            if (bitmap != null) {
                                Image(
                                    bitmap = bitmap,
                                    contentDescription = image.name ?: "工具图片",
                                    modifier = Modifier.size(72.dp).clip(RoundedCornerShape(6.dp)),
                                )
                            } else {
                                Text(image.name ?: "图片", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
                if (detail.imagesOmitted > 0) {
                    Text("另有 ${detail.imagesOmitted} 张图片未显示", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                detail.children.forEach { child -> DetailedChildStepDetail(child, depth = 1) }
                detail.subEntries.forEach { subEntry ->
                    val text = subEntry.text?.takeIf { it.isNotBlank() }
                        ?: subEntry.notice?.text?.takeIf { it.isNotBlank() }
                        ?: subEntry.title?.takeIf { it.isNotBlank() }
                    if (!text.isNullOrBlank()) {
                        Text(text, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            if (detailState?.hasMore == true) {
                Text(
                    if (loading) "正在加载更多…" else "加载更多",
                    color = MaterialTheme.colorScheme.primary,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.clickable(enabled = !loading, onClick = onLoadMore),
                )
            }
        } else if (!loading && detailState?.error.isNullOrBlank() && !fallbackPreview.isNullOrBlank()) {
            Text(fallbackPreview, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun DetailedChildStepDetail(detail: AgentTimelineStepDetail, depth: Int) {
    if (depth > 3) return
    val title = detail.title?.takeIf { it.isNotBlank() }
        ?: detail.name?.takeIf { it.isNotBlank() }
        ?: detail.kind.ifBlank { "子步骤" }
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(6.dp),
        modifier = Modifier.fillMaxWidth().padding(start = 8.dp * depth, top = 3.dp),
    ) {
        Column(modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp)) {
            Text(title, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
            if (!detail.text.isNullOrBlank()) {
                Text(detail.text, style = MaterialTheme.typography.bodySmall)
            }
            if (!detail.output.isNullOrBlank()) {
                Text(detail.output, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
            }
            if (!detail.diff.isNullOrBlank()) {
                Text(detail.diff, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
            }
            if (!detail.error.isNullOrBlank()) {
                Text(detail.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
            detail.children.forEach { child -> DetailedChildStepDetail(child, depth + 1) }
        }
    }
}

@Composable
private fun TimelineCollapsibleCard(
    title: String,
    subtitle: String? = null,
    statusColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    expanded: Boolean,
    onToggle: () -> Unit,
    content: @Composable () -> Unit,
) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.8f),
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth().clickable(onClick = onToggle).padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(title, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodySmall)
                    if (!subtitle.isNullOrBlank()) {
                        Text(subtitle, style = MaterialTheme.typography.labelSmall, color = statusColor)
                    }
                }
                Text(if (expanded) "收起" else "展开", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
            }
            if (expanded) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 4.dp),
                ) { content() }
            }
        }
    }
}

@Composable
private fun DetailedAttachmentList(attachments: List<AgentAttachment>, onOpenImage: (AgentAttachment) -> Unit) {
    Column(modifier = Modifier.padding(top = 4.dp)) {
        attachments.forEach { attachment ->
            val isImage = attachment.kind == "image" || attachment.previewDataUrl?.startsWith("data:image/") == true
            val bitmap = rememberPreviewBitmap(attachment.previewDataUrl)
            if (isImage && bitmap != null) {
                Image(
                    bitmap = bitmap,
                    contentDescription = attachment.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .size(96.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .clickable { onOpenImage(attachment) },
                )
            } else {
                Text(
                    "📎 ${attachment.name}",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.labelSmall,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

@Composable
private fun SystemNotificationCard(
    notification: AgentSystemNotification,
    compact: Boolean,
    palette: CompactPalette?,
) {
    var expanded by remember(notification.raw) { mutableStateOf(false) }
    val surfaceColor = palette?.bgSurface ?: MaterialTheme.colorScheme.surface
    val borderColor = palette?.border ?: MaterialTheme.colorScheme.outline.copy(alpha = 0.6f)
    val textColor = palette?.textPrimary ?: MaterialTheme.colorScheme.onSurface
    val mutedColor = palette?.textMuted ?: MaterialTheme.colorScheme.onSurfaceVariant
    val accentColor = palette?.accentText ?: MaterialTheme.colorScheme.primary
    val insetColor = palette?.insetBg ?: MaterialTheme.colorScheme.surfaceVariant
    Surface(
        color = surfaceColor,
        border = BorderStroke(1.dp, borderColor),
        shape = RoundedCornerShape(if (compact) 14.dp else 6.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { expanded = !expanded }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text("🔔", fontSize = 12.sp)
                Text(
                    agentSystemNotificationTitle(notification),
                    color = textColor,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                )
                if (!notification.status.isNullOrBlank()) {
                    Text(
                        notification.status,
                        color = accentColor,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .background(accentColor.copy(alpha = 0.1f), RoundedCornerShape(4.dp))
                            .padding(horizontal = 4.dp),
                    )
                }
                Text(
                    notification.summary ?: notification.taskId ?: "点击查看原始内容",
                    color = mutedColor,
                    fontSize = 12.sp,
                    maxLines = 1,
                    modifier = Modifier.weight(1f),
                )
            }
            if (expanded) {
                Text(
                    notification.raw,
                    color = mutedColor,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                        .background(insetColor, RoundedCornerShape(6.dp))
                        .padding(8.dp),
                )
            }
        }
    }
}

@Composable
private fun ReadOnlySessionBanner(
    session: AgentSessionRecord,
    compactPalette: CompactPalette?,
    onRetry: () -> Unit,
) {
    val palette = compactPalette
    val background = palette?.dangerSoft ?: MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.5f)
    val foreground = palette?.dangerText ?: MaterialTheme.colorScheme.error
    val border = palette?.dangerBorder ?: foreground.copy(alpha = 0.4f)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(background)
            .border(1.dp, border)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            "无法恢复实时会话，当前只显示历史记录。${session.error?.let { " $it" }.orEmpty()}",
            color = foreground,
            fontSize = 12.sp,
            modifier = Modifier.weight(1f),
        )
        Text(
            "重试恢复",
            color = foreground,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier
                .clickable { onRetry() }
                .padding(4.dp),
        )
    }
}

@Composable
private fun SlashCommandPalette(
    items: List<AgentCommand>,
    compactPalette: CompactPalette?,
    onSelect: (AgentCommand) -> Unit,
) {
    val palette = compactPalette
    Surface(
        color = palette?.bgSurface ?: MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, palette?.border ?: MaterialTheme.colorScheme.outline.copy(alpha = 0.4f)),
        shape = RoundedCornerShape(if (palette != null) 14.dp else 8.dp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
    ) {
        Column(modifier = Modifier.fillMaxWidth().height(220.dp).verticalScroll(rememberScrollState())) {
            items.forEach { item ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelect(item) }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "/${item.name}",
                        color = palette?.accentText ?: MaterialTheme.colorScheme.primary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        item.description.orEmpty(),
                        color = palette?.textMuted ?: MaterialTheme.colorScheme.onSurfaceVariant,
                        fontSize = 12.sp,
                        maxLines = 1,
                        modifier = Modifier.weight(1f),
                    )
                    if (item.kind == "skill") {
                        Text(
                            "技能",
                            color = palette?.textMuted ?: MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 10.sp,
                        )
                    }
                }
            }
        }
    }
}

private fun toolStatusLabel(status: String?): String = when (status) {
    "running", "inProgress" -> "执行中"
    "success" -> "完成"
    "error", "failed" -> "失败"
    "declined" -> "已拒绝"
    null, "" -> "状态未知"
    else -> status
}

@Composable
private fun CollapsibleCard(
    title: String,
    subtitle: String? = null,
    statusColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    defaultExpanded: Boolean = false,
    content: @Composable () -> Unit,
) {
    var expanded by remember { mutableStateOf(defaultExpanded) }
    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.8f),
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth().clickable { expanded = !expanded }.padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(title, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodySmall)
                    if (!subtitle.isNullOrBlank()) {
                        Text(subtitle, style = MaterialTheme.typography.labelSmall, color = statusColor)
                    }
                }
                Text(if (expanded) "收起" else "展开", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
            }
            if (expanded) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                ) { content() }
            }
        }
    }
}

@Composable
private fun ApprovalCard(item: AgentTimelineEntry, approval: AgentApproval, onRespond: (String) -> Unit) {
    val actions = agentApprovalActions(approval)
    val details = agentApprovalDetails(approval)
    val isPlan = approval.kind == "plan"
    val planText = approval.plan?.trim().orEmpty()
    val resolved = item.decision
    Surface(
        color = Color(0xFFFFFBEB),
        border = BorderStroke(2.dp, Color(0xFFF59E0B).copy(alpha = 0.6f)),
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(approval.title, fontWeight = FontWeight.Bold, color = Color(0xFF92400E))
            if (!approval.description.isNullOrBlank()) {
                Text(approval.description, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 4.dp))
            }
            if (!approval.toolName.isNullOrBlank()) {
                Text("工具：${approval.toolName}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (isPlan) {
                if (planText.isNotEmpty()) {
                    SelectionContainer {
                        Column(
                            modifier = Modifier
                                .padding(top = 6.dp)
                                .fillMaxWidth()
                                .heightIn(max = 260.dp)
                                .verticalScroll(rememberScrollState())
                                .background(Color(0xFFFEF3C7), RoundedCornerShape(6.dp))
                                .padding(8.dp),
                        ) {
                            MarkdownText(planText)
                        }
                    }
                } else {
                    Text("未提供计划正文，以下为原始输入。", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
                }
            }
            if (details.isNotEmpty()) {
                Column(
                    modifier = Modifier
                        .padding(top = 6.dp)
                        .fillMaxWidth()
                        .background(Color(0xFFFEF3C7).copy(alpha = 0.7f), RoundedCornerShape(6.dp))
                        .padding(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    details.forEach { (label, text) ->
                        Column {
                            Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            SelectionContainer { Text(text, style = MaterialTheme.typography.bodySmall) }
                        }
                    }
                }
            }
            if ((!isPlan || planText.isEmpty()) && approval.input != null) {
                SelectionContainer {
                    Text(
                        approval.input.toString(),
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier
                            .padding(top = 4.dp)
                            .fillMaxWidth()
                            .background(Color(0xFFFEF3C7), RoundedCornerShape(6.dp))
                            .padding(8.dp),
                    )
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                actions.forEach { action ->
                    OutlinedButton(
                        onClick = { onRespond(action.value) },
                        enabled = resolved == null,
                    ) {
                        Text(
                            action.label,
                            color = when {
                                action.primary -> MaterialTheme.colorScheme.primary
                                action.danger -> MaterialTheme.colorScheme.error
                                else -> MaterialTheme.colorScheme.onSurface
                            },
                        )
                    }
                }
            }
            if (resolved != null) {
                Text("已处理：${agentDecisionLabel(resolved)}", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 8.dp))
            }
        }
    }
}

@Composable
fun GoalBanner(goal: AgentGoal, compactPalette: CompactPalette? = null) {
    val background = compactPalette?.bgSurface ?: MaterialTheme.colorScheme.surfaceVariant
    val textColor = compactPalette?.textPrimary ?: MaterialTheme.colorScheme.onSurface
    val muted = compactPalette?.textMuted ?: MaterialTheme.colorScheme.onSurfaceVariant
    val duration = goal.timeUsedSeconds?.takeIf { it > 0 }?.let { seconds ->
        if (seconds < 60) "${seconds}秒" else "${seconds / 60}分${seconds % 60}秒"
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(background)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("目标", color = textColor, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
        Text(goal.objective, color = textColor, style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f))
        Text(goalStatusLabel(goal.status), color = muted, style = MaterialTheme.typography.labelSmall)
        if (goal.tokensUsed != null || goal.tokenBudget != null) {
            val used = goal.tokensUsed ?: 0L
            val text = if (goal.tokenBudget != null) "$used / ${goal.tokenBudget} tokens" else "$used tokens"
            Text(text, color = muted, style = MaterialTheme.typography.labelSmall)
        }
        duration?.let { Text("耗时 $it", color = muted, style = MaterialTheme.typography.labelSmall) }
    }
}

@Composable
private fun ElicitationCard(
    item: AgentTimelineEntry,
    elicitation: AgentElicitationData,
    onRespond: suspend (String, String, Map<String, Any?>?) -> Boolean,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val values = remember(elicitation.requestId) { mutableStateMapOf<String, Any?>() }
    var error by remember(elicitation.requestId) { mutableStateOf<String?>(null) }
    var submitting by remember(elicitation.requestId) { mutableStateOf(false) }
    var localResolved by remember(elicitation.requestId) { mutableStateOf<String?>(null) }
    val resolved = item.decision ?: localResolved
    val fields = elicitation.schema?.fields.orEmpty()

    fun submit(action: String) {
        if (submitting || !resolved.isNullOrEmpty()) return
        error = null
        var content: Map<String, Any?>? = null
        if (action == "accept" && elicitation.mode == "form") {
            val built = buildElicitationContent(fields, values.toMap())
            if (built.second != null) {
                error = built.second
                return
            }
            content = built.first
        }
        submitting = true
        scope.launch {
            val ok = onRespond(elicitation.requestId, action, content)
            submitting = false
            if (ok) {
                localResolved = action
            } else {
                error = "提交失败，请重试"
            }
        }
    }

    Surface(
        color = Color(0xFFF5F3FF),
        border = BorderStroke(2.dp, Color(0xFF8B5CF6).copy(alpha = 0.5f)),
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("MCP 授权请求", fontWeight = FontWeight.Bold, color = Color(0xFF5B21B6))
                elicitation.serverName?.takeIf { it.isNotBlank() }?.let {
                    Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            elicitation.message?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 4.dp))
            }
            if (elicitation.mode == "form") {
                fields.forEach { field ->
                    val label = field.title?.trim().orEmpty().ifBlank { field.name }
                    when (field.type) {
                        "boolean" -> Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = values[field.name] == true,
                                enabled = resolved.isNullOrEmpty() && !submitting,
                                onCheckedChange = { values[field.name] = it },
                            )
                            Text(label + if (field.required) " *" else "", style = MaterialTheme.typography.bodySmall)
                        }
                        "enum", "multiSelect" -> Column(modifier = Modifier.padding(top = 4.dp)) {
                            Text(label + if (field.required) " *" else "", style = MaterialTheme.typography.labelMedium)
                            field.options.orEmpty().forEach { option ->
                                val current = values[field.name]
                                val checked = if (field.type == "multiSelect") {
                                    (current as? List<*>)?.contains(option.value) == true
                                } else {
                                    current == option.value
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = checked,
                                        enabled = resolved.isNullOrEmpty() && !submitting,
                                        onCheckedChange = { isChecked ->
                                            if (field.type == "multiSelect") {
                                                val selected = (values[field.name] as? List<*>)?.filterIsInstance<String>().orEmpty().toMutableList()
                                                if (isChecked) {
                                                    if (!selected.contains(option.value)) selected.add(option.value)
                                                } else {
                                                    selected.remove(option.value)
                                                }
                                                values[field.name] = selected
                                            } else {
                                                values[field.name] = if (isChecked) option.value else ""
                                            }
                                        },
                                    )
                                    Text(option.label, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                        else -> OutlinedTextField(
                            value = values[field.name]?.toString().orEmpty(),
                            onValueChange = { values[field.name] = it },
                            label = { Text(label + if (field.required) " *" else "") },
                            enabled = resolved.isNullOrEmpty() && !submitting,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                        )
                    }
                }
            }
            if (elicitation.mode == "url") {
                elicitation.url?.takeIf { it.isNotBlank() }?.let { url ->
                    Text(url, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
                    TextButton(onClick = {
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                    }) { Text("打开链接") }
                }
            }
            if (elicitation.mode == "unsupported") {
                Text("当前授权表单格式不受支持，只能拒绝或取消。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 4.dp)) }
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (elicitation.mode != "unsupported") {
                    Button(onClick = { submit("accept") }, enabled = resolved.isNullOrEmpty() && !submitting) { Text("接受") }
                }
                OutlinedButton(onClick = { submit("decline") }, enabled = resolved.isNullOrEmpty() && !submitting) { Text("拒绝") }
                OutlinedButton(onClick = { submit("cancel") }, enabled = resolved.isNullOrEmpty() && !submitting) { Text("取消") }
            }
            resolved?.takeIf { it.isNotBlank() }?.let {
                val label = when (it) { "accept" -> "接受"; "decline" -> "拒绝"; "cancel" -> "取消"; else -> it }
                Text("已提交：$label", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
            }
        }
    }
}

@Composable
private fun NoticeCard(notice: AgentNoticeData) {
    val isError = notice.level == "error"
    val color = if (isError) MaterialTheme.colorScheme.error else Color(0xFF92400E)
    Surface(
        color = color.copy(alpha = 0.08f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.4f)),
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(notice.text, fontWeight = FontWeight.Bold, color = color)
            if (!notice.details.isNullOrBlank()) {
                Text(notice.details, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }
}

@Composable
private fun QuestionCard(item: AgentTimelineEntry, onAnswer: (List<AgentQuestionAnswer>) -> Unit) {
    val values = remember(item.id) { mutableStateMapOf<String, String>() }
    val submitted = item.submitted
    Surface(
        color = Color(0xFFEFF6FF),
        border = BorderStroke(2.dp, Color(0xFF60A5FA).copy(alpha = 0.5f)),
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text("需要你的回答", fontWeight = FontWeight.Bold, color = Color(0xFF1D4ED8))
            item.questions.forEach { question ->
                Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (!question.header.isNullOrBlank()) {
                        Text(question.header, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text(question.question, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
                    val current = values[question.id].orEmpty()
                    val selected = current.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                    question.options.orEmpty().forEachIndexed { index, option ->
                        val isSelected = option in selected
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(
                                    if (isSelected) MaterialTheme.colorScheme.primary.copy(alpha = 0.1f) else Color.Transparent,
                                    RoundedCornerShape(6.dp),
                                )
                                .border(
                                    1.dp,
                                    if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline.copy(alpha = 0.5f),
                                    RoundedCornerShape(6.dp),
                                )
                                .clickable(enabled = !submitted) {
                                    if (question.multiSelect) {
                                        val next = if (isSelected) selected - option else selected + option
                                        values[question.id] = next.joinToString(", ")
                                    } else {
                                        values[question.id] = option
                                    }
                                }
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                option,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold,
                                color = if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                                modifier = Modifier.weight(2f),
                            )
                            val description = question.optionDescriptions?.getOrNull(index).orEmpty()
                            if (description.isNotEmpty()) {
                                Text(
                                    description,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.weight(3f),
                                )
                            }
                        }
                    }
                    OutlinedTextField(
                        value = current,
                        onValueChange = { values[question.id] = it },
                        enabled = !submitted,
                        label = { Text("回答") },
                        visualTransformation = if (question.secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            Button(
                onClick = {
                    val answers = item.questions.map { question ->
                        val value = values[question.id].orEmpty()
                        AgentQuestionAnswer(questionId = question.id, answers = if (value.isNotEmpty()) listOf(value) else emptyList())
                    }
                    onAnswer(answers)
                },
                enabled = !submitted,
                modifier = Modifier.padding(top = 8.dp),
            ) { Text("提交回答") }
            if (submitted) {
                Text("已提交", color = Color(0xFF166534), modifier = Modifier.padding(top = 6.dp))
            }
        }
    }
}

private val selectionActionInstructions = listOf(
    "讲解" to "Explain this selected text.",
    "改进" to "Improve this selected text.",
    "缩短" to "Shorten this selected text.",
    "语气" to "Change the tone of this selected text.",
    "语法" to "Fix the grammar in this selected text.",
)

/** 应用级命令是否被当前代理能力描述声明支持；未声明的操作不展示入口。 */
private fun commandSupportedByCapabilities(agent: String, name: String): Boolean = when (name) {
    "review" -> agentSupports(agent) { it.review }
    "goal" -> agentSupports(agent) { it.goal }
    "compact" -> agentSupports(agent) { it.compact }
    "fork" -> agentSupports(agent) { it.fork }
    "btw" -> agentSupports(agent) { it.sideQuestion }
    "rename", "archive", "delete" -> agentSupports(agent) { it.sessionManage }
    else -> true
}

/** 命令面板项来自能力目录与当前会话命令，不写死代理专属命令列表。 */
private fun buildSlashPalette(info: AgentSessionInfo): List<AgentCommand> {
    val result = mutableListOf<AgentCommand>()
    val seen = mutableSetOf<String>()
    val commands = agentAppCommands(info.agent).filter { commandSupportedByCapabilities(info.agent, it.name) }
    for (command in commands + info.commands.orEmpty()) {
        if (command.name.isBlank() || !seen.add(command.name)) continue
        result.add(command.copy(kind = if (command.kind == "skill") "skill" else "command"))
    }
    for (skill in info.skills.orEmpty()) {
        if (skill.name.isBlank() || !seen.add(skill.name)) continue
        result.add(AgentCommand(name = skill.name, description = skill.description, kind = "skill"))
    }
    return result
}

private fun slashQuery(value: String): String? {
    if (!value.startsWith("/")) return null
    val match = Regex("^/([^\\s/]*)(\\s|$)").find(value) ?: return null
    if (match.groupValues[2].isNotEmpty()) return null
    return match.groupValues[1]
}

private fun slashCommandMatch(text: String): MatchResult? =
    Regex("^/([^\\s/]+)(?:\\s+([\\s\\S]*))?$").matchEntire(text)

private fun buildAgentInputParts(
    info: AgentSessionInfo,
    text: String,
    commandMatch: MatchResult?,
    attachments: List<AgentAttachment>,
): List<AgentInputPart> {
    val parts = mutableListOf<AgentInputPart>()
    if (commandMatch != null) {
        val skill = info.skills.orEmpty().firstOrNull { it.name == commandMatch.groupValues[1] }
        if (skill != null) {
            parts.add(AgentInputPart(type = "skill", name = skill.name, path = skill.path))
            val rest = commandMatch.groups[2]?.value?.trim().orEmpty()
            if (rest.isNotEmpty()) parts.add(AgentInputPart(type = "text", text = rest))
            attachments.forEach { parts.add(AgentInputPart(type = "attachment", attachmentId = it.id)) }
            return parts
        }
    }
    if (text.isNotEmpty()) parts.add(AgentInputPart(type = "text", text = text))
    attachments.forEach { parts.add(AgentInputPart(type = "attachment", attachmentId = it.id)) }
    return parts
}

private fun queryDisplayName(context: android.content.Context, uri: Uri): String {
    val projection = arrayOf(android.provider.OpenableColumns.DISPLAY_NAME)
    runCatching {
        context.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (index >= 0) {
                    val name = cursor.getString(index)
                    if (!name.isNullOrBlank()) return name
                }
            }
        }
    }
    return uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "附件"
}

/** 两种聊天样式共用的时间线加载和重试入口。 */
@Composable
internal fun TimelineLoadStatus(chat: AgentTimelineState, retry: () -> Unit) {
    if (!chat.loading && chat.error == null) return
    Column(Modifier.fillMaxWidth().padding(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        if (chat.loading) {
            Text("正在加载聊天记录…")
        } else {
            Text("聊天记录加载失败：${chat.error}")
            TextButton(onClick = retry) { Text("重新加载") }
        }
    }
}
