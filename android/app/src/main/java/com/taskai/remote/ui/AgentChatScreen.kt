package com.taskai.remote.ui

import android.media.MediaPlayer
import android.net.Uri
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import android.graphics.BitmapFactory
import com.taskai.remote.model.AgentApproval
import com.taskai.remote.model.AgentCommand
import com.taskai.remote.model.AgentAttachment
import com.taskai.remote.model.AgentChatItem
import com.taskai.remote.model.AgentChatState
import com.taskai.remote.model.AgentHistorySummary
import com.taskai.remote.model.AgentInputPart
import com.taskai.remote.model.AgentQuestion
import com.taskai.remote.model.AgentQuestionAnswer
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentSkill
import com.taskai.remote.state.formatQuoteBlock
import com.taskai.remote.state.formatTerminalNotes
import com.taskai.remote.state.terminalEventKey
import com.taskai.remote.model.AgentTruncatePlan
import com.taskai.remote.state.AgentSessionRecord
import com.taskai.remote.state.AgentSystemNotification
import com.taskai.remote.state.agentSystemNotificationTitle
import com.taskai.remote.state.composeQuotedMessage
import com.taskai.remote.state.parseAgentSystemNotification
import com.taskai.remote.state.AttachmentValidator
import com.taskai.remote.state.QueuedAgentMessage
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

private data class PendingTruncate(
    val item: AgentChatItem,
    val newText: String,
    val plan: AgentTruncatePlan,
    val editing: Boolean,
)

@Composable
fun AgentChatScreen(
    viewModel: TaskAIViewModel,
    sessionId: String,
    onBack: () -> Unit,
    onOpenAgent: (String) -> Unit,
) {
    val sessions by viewModel.agentSessions.collectAsStateWithLifecycle()
    val chatStates by viewModel.agentChatStates.collectAsStateWithLifecycle()
    val queues by viewModel.agentQueues.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val localUi by viewModel.localUi.collectAsStateWithLifecycle()
    val tasks by viewModel.tasks.collectAsStateWithLifecycle()
    val sideQuestionMap by viewModel.agentSideQuestions.collectAsStateWithLifecycle()
    val session = sessions.firstOrNull { it.id == sessionId }
    val taskTitle = tasks.firstOrNull { it.id == session?.taskId }?.title.orEmpty()
    val privilegeContext = listOfNotNull(
        session?.info?.agent?.let { "Agent：${if (it == "codex") "Codex" else "Claude"}" },
        taskTitle.takeIf { it.isNotBlank() }?.let { "任务：$it" },
        session?.displayName()?.let { "会话：$it" },
    ).joinToString(" · ")
    val chat = chatStates[sessionId] ?: AgentChatState()
    val queue = queues[sessionId].orEmpty()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var input by remember(sessionId) { mutableStateOf(viewModel.agentDraft(sessionId)) }
    var pendingAttachments by remember(sessionId) { mutableStateOf<List<AgentAttachment>>(emptyList()) }
    var uploading by remember { mutableStateOf(false) }
    var moreMenuOpen by remember { mutableStateOf(false) }
    var hasMoreHistory by remember(sessionId) { mutableStateOf(false) }
    var loadingHistory by remember { mutableStateOf(false) }
    var sideQuestionOpen by remember { mutableStateOf(false) }
    var sideQuestionDraft by remember { mutableStateOf("") }
    var clearSideQuestionsOpen by remember { mutableStateOf(false) }
    var expandedSideQuestions by remember(sessionId) { mutableStateOf<Set<String>>(emptySet()) }
    var quotedSelection by remember(sessionId) { mutableStateOf<String?>(null) }
    var paletteDismissed by remember(sessionId) { mutableStateOf(false) }
    var bubbleActionItem by remember(sessionId) { mutableStateOf<AgentChatItem?>(null) }
    var notesDialogOpen by remember { mutableStateOf(false) }
    var noteOriginalDraft by remember { mutableStateOf("") }
    var noteNoteDraft by remember { mutableStateOf("") }
    var userScrolledUp by remember(sessionId) { mutableStateOf(false) }
    var aliasOpen by remember { mutableStateOf(false) }
    var closeOpen by remember { mutableStateOf(false) }
    var historyOpen by remember { mutableStateOf(false) }
    var historyList by remember { mutableStateOf<List<AgentHistorySummary>?>(null) }
    var editItem by remember { mutableStateOf<AgentChatItem?>(null) }
    var editText by remember { mutableStateOf("") }
    var pendingTruncate by remember { mutableStateOf<PendingTruncate?>(null) }
    var selectedUserMessageId by remember(sessionId) { mutableStateOf<String?>(null) }
    var zoomedAttachment by remember { mutableStateOf<AgentAttachment?>(null) }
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
    LaunchedEffect(session?.id) {
        if (session != null) {
            viewModel.selectAgentSession(session)
            viewModel.rememberLastAgentPage(session)
            viewModel.hydrateAgentSession(session)
            hasMoreHistory = viewModel.agentHistoryHasMore(session.id)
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

    if (session == null) {
        AppScreen(title = "代理会话", onBack = onBack) { padding ->
            Column(modifier = Modifier.fillMaxSize().padding(padding)) {
                EmptyHint("会话已关闭或不存在")
                TextButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text("返回") }
            }
        }
        return
    }

    val compactStyle = settings?.agentChatDisplayStyle == "compact"
    val appBackground = LocalAppBackgroundMedia.current
    val reducedMotion = rememberReducedMotion()
    val hasVisibleAppBackground = appBackground != null && (!appBackground.isVideo || !reducedMotion)
    val darkPalette = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val compactPalette = remember(darkPalette) { CompactPalette.of(darkPalette) }
    val compactEntries = remember(chat.items, compactStyle) {
        if (compactStyle) groupCompactAgentActivity(chat.items) else emptyList()
    }
    val activeAgentSession = session.state == "working" || session.state == "starting"
    val lastCompactEntry = compactEntries.lastOrNull()
    val lastChatItem = chat.items.lastOrNull()
    val showPendingThinking = compactStyle &&
        activeAgentSession &&
        session.status != "question" &&
        lastCompactEntry !is CompactChatEntry.Activity &&
        !(lastChatItem?.kind == "assistant" && lastChatItem.streaming)
    val activityStarts = remember(sessionId) { mutableMapOf<String, Long>() }
    var activityDurations by remember(sessionId) { mutableStateOf<Map<String, Long>>(emptyMap()) }
    var pendingTurnStart by remember(sessionId) { mutableStateOf<Long?>(null) }
    LaunchedEffect(compactEntries, activeAgentSession, session.status, session.id, showPendingThinking) {
        if (!compactStyle) return@LaunchedEffect
        val now = System.currentTimeMillis()
        if (showPendingThinking && pendingTurnStart == null) {
            pendingTurnStart = now
        }
        val presentKeys = mutableSetOf<String>()
        val nextDurations = activityDurations.toMutableMap()
        var durationsChanged = false
        for (index in compactEntries.indices) {
            val entry = compactEntries[index]
            if (entry !is CompactChatEntry.Activity) continue
            presentKeys.add(entry.key)
            val live = index == compactEntries.lastIndex && activeAgentSession && session.status != "question"
            if (live) {
                if (!activityStarts.containsKey(entry.key)) {
                    activityStarts[entry.key] = pendingTurnStart ?: now
                    pendingTurnStart = null
                }
                continue
            }
            val start = activityStarts.remove(entry.key)
            if (start != null) {
                nextDurations[entry.key] = maxOf(0L, now - start)
                durationsChanged = true
                continue
            }
            val pendingStart = pendingTurnStart
            if (pendingStart != null) {
                pendingTurnStart = null
                if (!nextDurations.containsKey(entry.key)) {
                    nextDurations[entry.key] = maxOf(0L, now - pendingStart)
                    durationsChanged = true
                }
            }
        }
        val iterator = activityStarts.keys.iterator()
        while (iterator.hasNext()) {
            if (iterator.next() !in presentKeys) iterator.remove()
        }
        if (!activeAgentSession) {
            pendingTurnStart = null
        }
        if (durationsChanged) {
            activityDurations = nextDurations
        }
    }
    val compactListCount = compactEntries.size + if (showPendingThinking) 1 else 0
    val lastTextLength = chat.items.lastOrNull()?.text?.length ?: 0
    LaunchedEffect(if (compactStyle) compactListCount else chat.items.size, lastTextLength, hasMoreHistory, compactStyle) {
        val itemCount = if (compactStyle) compactListCount else chat.items.size
        if (itemCount > 0 && !userScrolledUp) {
            val headerOffset = if (hasMoreHistory) 1 else 0
            listState.scrollToItem(itemCount - 1 + headerOffset)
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
        val lastUser = chat.items.lastOrNull { it.kind == "user" } ?: return
        val parts = buildList {
            if (!lastUser.text.isNullOrBlank()) add(AgentInputPart(type = "text", text = lastUser.text))
            lastUser.attachments.forEach { add(AgentInputPart(type = "attachment", attachmentId = it.id)) }
        }
        if (parts.isNotEmpty()) {
            scope.launch {
                viewModel.sendAgentMessage(session, parts, lastUser.text.orEmpty().ifBlank { "（附件）" }, lastUser.attachments)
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
        if (!hasQuote && commandMatch != null && isAppLevelCommand(session.info.agent, commandMatch.groupValues[1])) {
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
                    if (session.info.agent == "claude") {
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
                    viewModel.compactAgentChat(session)
                    clearComposer()
                    return
                }
                "stop" -> {
                    viewModel.interruptAgentTurn(session)
                    clearComposer()
                    return
                }
                "btw" -> {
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

    val sessionTitle = session.alias?.trim()?.takeIf { it.isNotEmpty() }
        ?: session.info.title?.trim()?.takeIf { it.isNotEmpty() }
        ?: "新会话"
    AppScreen(
        title = sessionTitle,
        onBack = onBack,
        topBarColor = if (compactStyle) compactPalette.bgCanvas else MaterialTheme.colorScheme.surface,
        actions = {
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
                    DropdownMenuItem(text = { Text("旁问") }, onClick = {
                        moreMenuOpen = false
                        sideQuestionOpen = true
                    })
                    DropdownMenuItem(text = { Text("Fork 新会话") }, onClick = {
                        moreMenuOpen = false
                        scope.launch {
                            val record = viewModel.forkAgentChat(session)
                            if (record != null) onOpenAgent(record.id)
                        }
                    })
                    DropdownMenuItem(text = { Text("压缩上下文") }, onClick = {
                        moreMenuOpen = false
                        viewModel.compactAgentChat(session)
                        viewModel.showMessage("已请求压缩上下文")
                    })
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
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    if (compactStyle) {
                        if (chat.items.isEmpty() && !showPendingThinking) {
                            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                Text(
                                    "输入消息开始与 ${if (session.info.agent == "codex") "Codex" else "Claude"} 对话",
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
                                if (hasMoreHistory) {
                                    item(key = "load-older-history") {
                                        TextButton(
                                            onClick = {
                                                if (!loadingHistory) {
                                                    loadingHistory = true
                                                    scope.launch {
                                                        viewModel.loadOlderAgentHistory(session)
                                                        loadingHistory = false
                                                        hasMoreHistory = viewModel.agentHistoryHasMore(sessionId)
                                                    }
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth(),
                                        ) {
                                            Text(if (loadingHistory) "正在加载更早消息…" else "加载更早历史", color = compactPalette.textMuted, fontSize = 12.sp)
                                        }
                                    }
                                }
                                items(compactEntries.size) { index ->
                                    when (val entry = compactEntries[index]) {
                                        is CompactChatEntry.Activity -> {
                                            val live = index == compactEntries.lastIndex && activeAgentSession && session.status != "question"
                                            CompactActivityItem(
                                                steps = entry.steps,
                                                live = live,
                                                durationMs = activityDurations[entry.key],
                                                avatarSeed = compactAvatarSeed(session),
                                                palette = compactPalette,
                                            )
                                        }
                                        is CompactChatEntry.Item -> {
                                            val item = entry.item
                                            when (item.kind) {
                                                "user" -> {
                                                    val notification = parseAgentSystemNotification(item.text)
                                                    if (notification != null) {
                                                        SystemNotificationCard(notification, compact = true, palette = compactPalette)
                                                    } else {
                                                        CompactUserBubble(
                                                            item = item,
                                                            selected = selectedUserMessageId == item.id,
                                                            editable = !session.readOnly && (session.state == "idle" || session.state == "working"),
                                                            palette = compactPalette,
                                                            onToggleSelect = {
                                                                selectedUserMessageId = if (selectedUserMessageId == item.id) null else item.id
                                                            },
                                                            onEdit = {
                                                                editItem = item
                                                                editText = item.text.orEmpty()
                                                            },
                                                            onDelete = {
                                                                scope.launch {
                                                                    val plan = viewModel.planAgentTruncate(session, item.id) ?: return@launch
                                                                    pendingTruncate = PendingTruncate(item, "", plan, editing = false)
                                                                }
                                                            },
                                                            onOpenImage = { zoomedAttachment = it },
                                                            onLongPress = { bubbleActionItem = item },
                                                        )
                                                    }
                                                }
                                                "assistant" -> CompactAssistantBubble(item, compactPalette, onLongPress = { bubbleActionItem = item })
                                                "error" -> CompactErrorCard(item, compactPalette) { retryLastUserMessage() }
                                                "approval" -> item.request?.let { approval ->
                                                    CompactApprovalCard(item, approval, compactPalette) { decision ->
                                                        viewModel.respondAgentApproval(session, approval.requestId, decision)
                                                    }
                                                } ?: EmptyHint("审批请求")
                                                "question" -> CompactQuestionCard(item, compactPalette) { answers ->
                                                    viewModel.answerAgentQuestion(session, item.id, answers)
                                                }
                                                "privilege" -> item.privilege?.let { request ->
                                                    CompactPrivilegeCard(item, privilegeContext, compactPalette) { password, cancelled ->
                                                        viewModel.respondPrivilegeRequest(request.requestId, password, cancelled)
                                                    }
                                                } ?: EmptyHint("授权请求")
                                                else -> CompactAssistantBubble(item, compactPalette)
                                            }
                                        }
                                    }
                                }
                                if (showPendingThinking) {
                                    item(key = "pending-thinking") {
                                        CompactActivityItem(
                                            steps = emptyList(),
                                            live = true,
                                            durationMs = null,
                                            avatarSeed = compactAvatarSeed(session),
                                            palette = compactPalette,
                                        )
                                    }
                                }
                            }
                        }
                    } else if (chat.items.isEmpty()) {
                        EmptyHint(if (session.state == "starting") "正在启动代理会话…" else "还没有聊天记录")
                    } else {
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxSize(),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            if (hasMoreHistory) {
                                item(key = "load-older-history") {
                                    TextButton(
                                        onClick = {
                                            if (!loadingHistory) {
                                                loadingHistory = true
                                                scope.launch {
                                                    viewModel.loadOlderAgentHistory(session)
                                                    loadingHistory = false
                                                    hasMoreHistory = viewModel.agentHistoryHasMore(sessionId)
                                                }
                                            }
                                        },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) { Text(if (loadingHistory) "正在加载…" else "加载更早历史") }
                                }
                            }
                            items(chat.items.size) { index ->
                                val item = chat.items[index]
                                ChatItemView(
                                    item = item,
                                    compact = false,
                                    isLastUserMessage = item.kind == "user" && chat.items.drop(index + 1).none { it.kind == "user" },
                                    onCopy = {
                                        val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                                        clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("message", item.text.orEmpty()))
                                    },
                                    onEdit = {
                                        editItem = item
                                        editText = item.text.orEmpty()
                                    },
                                    onDelete = {
                                        scope.launch {
                                            val plan = viewModel.planAgentTruncate(session, item.id) ?: return@launch
                                            pendingTruncate = PendingTruncate(item, "", plan, editing = false)
                                        }
                                    },
                                    onRespondApproval = { decision ->
                                        viewModel.respondAgentApproval(session, item.request?.requestId ?: item.id, decision)
                                    },
                                    onAnswerQuestion = { answers ->
                                        viewModel.answerAgentQuestion(session, item.id, answers)
                                    },
                                    onRespondPrivilege = { requestId, password, cancelled ->
                                        viewModel.respondPrivilegeRequest(requestId, password, cancelled)
                                    },
                                    privilegeContext = privilegeContext,
                                    onRetryLastMessage = { retryLastUserMessage() },
                                    onOpenImage = { zoomedAttachment = it },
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
                                        val total = if (compactStyle) compactListCount else chat.items.size
                                        if (total > 0) {
                                            val headerOffset = if (hasMoreHistory) 1 else 0
                                            listState.scrollToItem(total - 1 + headerOffset)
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
                                    "${if (summary.agent == "codex") "Codex" else "Claude"} · ${summary.updatedAt}",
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
        ConfirmDialog(
            title = if (pending.editing) "编辑并重发" else "删除消息",
            message = message,
            confirmText = if (pending.editing) "重发" else "删除",
            destructive = !pending.editing,
            onConfirm = {
                pendingTruncate = null
                scope.launch {
                    val item = pending.item
                    if (pending.editing && item.attachments.isNotEmpty()) {
                        val attachmentIds = item.attachments.map { it.id }
                        if (!viewModel.validateAgentMessageAttachments(session, attachmentIds)) return@launch
                    }
                    val ok = viewModel.truncateAgentChat(session, item.id)
                    if (!ok) return@launch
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
            onDismiss = { pendingTruncate = null },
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

    CompactImagePreviewDialog(zoomedAttachment) { zoomedAttachment = null }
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
        Box {
            OutlinedButton(onClick = { modeMenu = true }, enabled = modeAllowed) {
                Text(if (session.info.mode == "approval") "需要审批" else "跳过权限")
            }
            DropdownMenu(expanded = modeMenu, onDismissRequest = { modeMenu = false }) {
                DropdownMenuItem(text = { Text(if (session.info.mode == "bypass") "✓ 跳过权限" else "跳过权限") }, onClick = {
                    modeMenu = false
                    viewModel.setAgentPermissionMode(session, "bypass")
                })
                DropdownMenuItem(text = { Text(if (session.info.mode == "approval") "✓ 需要审批" else "需要审批") }, onClick = {
                    modeMenu = false
                    viewModel.setAgentPermissionMode(session, "approval")
                })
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

@Composable
private fun ChatItemView(
    item: AgentChatItem,
    compact: Boolean,
    isLastUserMessage: Boolean,
    onCopy: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onRespondApproval: (String) -> Unit,
    onAnswerQuestion: (List<AgentQuestionAnswer>) -> Unit,
    onRespondPrivilege: suspend (String, String, Boolean) -> Boolean,
    privilegeContext: String,
    onRetryLastMessage: () -> Unit,
    onOpenImage: (AgentAttachment) -> Unit,
) {
    when (item.kind) {
        "user" -> {
            val notification = parseAgentSystemNotification(item.text)
            if (notification != null) {
                SystemNotificationCard(notification, compact = false, palette = null)
                return
            }
            Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.widthIn(max = 340.dp),
                ) {
                    Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
                        SelectionContainer {
                            Text(
                                item.text.orEmpty().ifBlank { "（附件）" },
                                color = MaterialTheme.colorScheme.onSurface,
                                style = MaterialTheme.typography.bodyMedium,
                            )
                        }
                        if (item.attachments.isNotEmpty()) {
                            DetailedAttachmentList(item.attachments, onOpenImage)
                        }
                    }
                }
                if (isLastUserMessage) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = onCopy) { Text("复制") }
                        TextButton(onClick = onEdit) { Text("编辑重发") }
                        TextButton(onClick = onDelete) { Text("删除") }
                    }
                }
            }
        }
        "assistant" -> Column(modifier = Modifier.fillMaxWidth()) {
            MarkdownText(item.text.orEmpty())
            if (item.streaming) {
                Text("▍", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
            }
        }
        "reasoning" -> CollapsibleCard(
            title = if (compact) "思考" else "思考过程",
            defaultExpanded = false,
        ) {
            SelectionContainer {
                Text(
                    item.text.orEmpty(),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        "tool" -> CollapsibleCard(
            title = listOfNotNull(
                item.title?.takeIf { it.isNotBlank() },
                item.name?.takeIf { it.isNotBlank() },
            ).firstOrNull() ?: "工具调用",
            subtitle = buildString {
                append(toolStatusLabel(item.status))
                if (!item.filePath.isNullOrBlank()) append(" · ${item.filePath}")
                if ((item.additions ?: 0) > 0 || (item.deletions ?: 0) > 0) append(" · +${item.additions ?: 0} -${item.deletions ?: 0}")
                if (item.durationMs != null) append(" · ${item.durationMs}ms")
                if (item.exitCode != null) append(" · 退出码 ${item.exitCode}")
            },
            statusColor = when (item.status) {
                "error", "failed", "declined" -> MaterialTheme.colorScheme.error
                "running", "inProgress" -> MaterialTheme.colorScheme.primary
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            },
            defaultExpanded = !compact && item.status != "success",
        ) {
            SelectionContainer {
                Column {
                    item.input?.let { input ->
                        Text("输入：${input.toString()}", fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                    }
                    if (!item.output.isNullOrBlank()) {
                        Text(item.output, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                    }
                    if (!item.diff.isNullOrBlank()) {
                        Text(item.diff, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                    }
                    if (!item.error.isNullOrBlank()) {
                        Text(item.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        "approval" -> item.request?.let { approval ->
            ApprovalCard(item = item, approval = approval, onRespond = onRespondApproval)
        } ?: EmptyHint("审批请求")
        "question" -> QuestionCard(item = item, onAnswer = onAnswerQuestion)
        "privilege" -> item.privilege?.let { request ->
            PrivilegeCard(item = item, contextLabel = privilegeContext) { password, cancelled ->
                onRespondPrivilege(request.requestId, password, cancelled)
            }
        } ?: EmptyHint("授权请求")
        "error" -> Surface(
            color = MaterialTheme.colorScheme.error.copy(alpha = 0.1f),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(10.dp)) {
                Text(
                    item.text.orEmpty(),
                    color = MaterialTheme.colorScheme.error,
                )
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
        else -> Text(item.text.orEmpty(), modifier = Modifier.fillMaxWidth())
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
private fun ApprovalCard(item: AgentChatItem, approval: AgentApproval, onRespond: (String) -> Unit) {
    val actions = listOf(
        "允许一次" to "allow-once",
        "本次会话始终允许" to "allow-session",
        "拒绝并继续" to "deny",
        "拒绝并中断" to "deny-interrupt",
    )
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
            approval.input?.let { input ->
                SelectionContainer {
                    Text(
                        input.toString(),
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
                actions.forEach { (label, value) ->
                    val primary = value == "allow-once"
                    val danger = value == "deny-interrupt"
                    OutlinedButton(
                        onClick = { onRespond(value) },
                        enabled = resolved == null,
                    ) {
                        Text(
                            label,
                            color = when {
                                primary -> MaterialTheme.colorScheme.primary
                                danger -> MaterialTheme.colorScheme.error
                                else -> MaterialTheme.colorScheme.onSurface
                            },
                        )
                    }
                }
            }
            if (resolved != null) {
                Text("已处理：${decisionLabel(resolved)}", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 8.dp))
            }
        }
    }
}

private fun decisionLabel(decision: String): String = when (decision) {
    "allow-once" -> "允许一次"
    "allow-session" -> "本次会话始终允许"
    "deny" -> "拒绝并继续"
    "deny-interrupt" -> "拒绝并中断"
    else -> decision
}

@Composable
private fun QuestionCard(item: AgentChatItem, onAnswer: (List<AgentQuestionAnswer>) -> Unit) {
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

private val appLevelCommands = listOf(
    AgentCommand(name = "resume", description = "恢复历史会话", kind = "command"),
    AgentCommand(name = "clear", description = "清空当前对话", kind = "command"),
    AgentCommand(name = "btw", description = "向当前会话旁问，不打断主任务", kind = "command"),
    AgentCommand(name = "fork", description = "复制当前会话到后台新会话", kind = "command"),
)

private fun buildSlashPalette(info: AgentSessionInfo): List<AgentCommand> {
    val result = mutableListOf<AgentCommand>()
    val seen = mutableSetOf<String>()
    for (command in appLevelCommands + info.commands.orEmpty()) {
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

private fun isAppLevelCommand(agent: String, name: String): Boolean {
    if (name == "resume" || name == "clear" || name == "fork" || name == "btw") return true
    return agent == "codex" && (name == "new" || name == "compact" || name == "stop")
}

private fun buildAgentInputParts(
    info: AgentSessionInfo,
    text: String,
    commandMatch: MatchResult?,
    attachments: List<AgentAttachment>,
): List<AgentInputPart> {
    val parts = mutableListOf<AgentInputPart>()
    if (commandMatch != null && info.agent == "codex") {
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
