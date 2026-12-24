package com.taskai.remote.ui

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.webkit.WebViewAssetLoader
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.TerminalEvent
import com.taskai.remote.model.TerminalShortcutStep
import com.taskai.remote.model.TerminalTheme
import com.taskai.remote.model.parseTerminalColor
import com.taskai.remote.state.TaskAIViewModel
import com.taskai.remote.state.terminalEventKey
import com.taskai.remote.state.TerminalNoteEntry
import com.taskai.remote.state.formatTerminalNotes
import com.taskai.remote.state.terminalShortcutData
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonPrimitive
import java.io.ByteArrayInputStream
import java.util.concurrent.ConcurrentLinkedQueue

private class TerminalFeedState {
    var snapshotApplied = false
    var snapshotSeq = -1L
    val pending = ConcurrentLinkedQueue<TerminalEvent>()
}

private class TerminalBridge(
    private val inputCallback: (String) -> Unit,
    private val resizeCallback: (Int, Int) -> Unit,
    private val copyCallback: (String) -> Unit,
    private val readyCallback: (Int, Int) -> Unit,
    private val scrollCallback: (Boolean) -> Unit,
) {
    @JavascriptInterface
    fun onInput(data: String) {
        inputCallback(data)
    }

    @JavascriptInterface
    fun onResize(cols: Int, rows: Int) {
        resizeCallback(cols, rows)
    }

    @JavascriptInterface
    fun onCopy(text: String) {
        copyCallback(text)
    }

    @JavascriptInterface
    fun onReady(cols: Int, rows: Int) {
        readyCallback(cols, rows)
    }

    @JavascriptInterface
    fun onScrollState(scrolledUp: Boolean) {
        scrollCallback(scrolledUp)
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun TerminalScreen(
    viewModel: TaskAIViewModel,
    taskId: String,
    terminalId: String,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val terminals by viewModel.terminals.collectAsStateWithLifecycle()
    val appSettings by viewModel.settings.collectAsStateWithLifecycle()
    val quickInputs by viewModel.quickInputs.collectAsStateWithLifecycle()
    val localUi by viewModel.localUi.collectAsStateWithLifecycle()
    val reconnectGeneration by viewModel.reconnectGeneration.collectAsStateWithLifecycle()
    val terminal = terminals.firstOrNull { it.taskId == taskId && it.id == terminalId }
    val title = terminal?.alias?.takeIf { it.isNotBlank() }
        ?: terminal?.title?.takeIf { it.isNotBlank() }
        ?: "终端"

    val mainHandler = remember { Handler(Looper.getMainLooper()) }
    val webViewRef = remember { mutableStateOf<WebView?>(null) }
    val feed = remember(taskId, terminalId) { TerminalFeedState() }
    var pageReady by remember { mutableStateOf(false) }
    var statusText by remember { mutableStateOf(if (terminal?.state == "exited") "已退出" else "运行中") }
    var scrolledUp by remember { mutableStateOf(false) }
    var moreMenuOpen by remember { mutableStateOf(false) }
    var showQuickInputs by remember { mutableStateOf(false) }
    var showNotes by remember { mutableStateOf(false) }
    var showAlias by remember { mutableStateOf(false) }
    var showCloseConfirm by remember { mutableStateOf(false) }
    var noteOriginalDraft by remember { mutableStateOf("") }
    var noteDraft by remember { mutableStateOf("") }
    var lastSelection by remember { mutableStateOf("") }
    var quickInputQuery by remember { mutableStateOf("") }

    val noteKey = terminalEventKey(taskId, terminalId)
    val notes = localUi.terminalNotes[noteKey].orEmpty()
    val clearNotesAfterAction = localUi.noteClearAfterAction[noteKey] ?: true

    fun writeOutput(text: String) {
        if (text.isEmpty()) return
        val view = webViewRef.value ?: return
        val literal = AppJson.encodeToString(String.serializer(), text)
        view.evaluateJavascript("window.taskaiTerminal && window.taskaiTerminal.write($literal)", null)
    }

    fun deliverEvent(event: TerminalEvent) {
        if (event.type == "output") {
            writeOutput(event.data.orEmpty())
        } else if (event.type == "exited") {
            statusText = "已退出"
        } else if (event.type == "error" && !event.data.isNullOrBlank()) {
            statusText = event.data
        }
    }

    LaunchedEffect(Unit) {
        viewModel.rememberLastTerminalPage(taskId, terminalId)
        viewModel.selectTerminal(taskId, terminalId)
        viewModel.transferEvents.collect { event ->
            if (event.kind == "terminal" && event.taskId == taskId && event.sessionId == terminalId) {
                onBack()
            }
        }
    }

    DisposableEffect(taskId, terminalId) {
        onDispose {
            viewModel.clearSelectedTerminal()
            webViewRef.value?.let { view ->
                view.removeJavascriptInterface("TaskAITerminal")
                view.stopLoading()
                view.destroy()
            }
            webViewRef.value = null
        }
    }

    LaunchedEffect(pageReady, reconnectGeneration, taskId, terminalId) {
        if (!pageReady) return@LaunchedEffect
        feed.snapshotApplied = false
        feed.snapshotSeq = -1L
        feed.pending.clear()
        coroutineScope {
            val collector = launch {
                viewModel.terminalEvents.collect { event ->
                    if (event.taskId != taskId || event.terminalId != terminalId) return@collect
                    if (event.type == "exited") statusText = "已退出"
                    if (event.type == "error" && !event.data.isNullOrBlank()) statusText = event.data
                    if (event.type != "output") return@collect
                    val seq = event.seq
                    if (feed.snapshotApplied) {
                        if (seq != null && seq <= feed.snapshotSeq) return@collect
                        writeOutput(event.data.orEmpty())
                    } else {
                        feed.pending.add(event)
                    }
                }
            }
            val snapshot = viewModel.terminalSnapshot(taskId, terminalId)
            val view = webViewRef.value
            if (view != null) {
                view.evaluateJavascript("window.taskaiTerminal && window.taskaiTerminal.reset()", null)
            }
            if (snapshot != null) {
                feed.snapshotSeq = snapshot.seq
                statusText = if (snapshot.info.state == "exited") "已退出" else "运行中"
                if (snapshot.output.isNotEmpty()) writeOutput(snapshot.output)
            }
            feed.snapshotApplied = true
            while (true) {
                val pending = feed.pending.poll() ?: break
                val seq = pending.seq
                if (seq != null && seq <= feed.snapshotSeq) continue
                deliverEvent(pending)
            }
            collector.join()
        }
    }

    LaunchedEffect(pageReady, appSettings?.terminalTheme, appSettings?.terminalFontSize, appSettings?.terminalFontFamily) {
        if (!pageReady) return@LaunchedEffect
        val view = webViewRef.value ?: return@LaunchedEffect
        val theme = appSettings?.terminalTheme ?: TerminalTheme()
        val themeJson = AppJson.encodeToString(TerminalTheme.serializer(), theme)
        view.evaluateJavascript("window.taskaiTerminal && window.taskaiTerminal.setTheme($themeJson)", null)
        val fontSize = appSettings?.terminalFontSize?.takeIf { it > 0 } ?: 14
        val family = appSettings?.terminalFontFamily?.takeIf { it.isNotBlank() } ?: "monospace"
        val familyJson = AppJson.encodeToString(String.serializer(), family)
        view.evaluateJavascript("window.taskaiTerminal && window.taskaiTerminal.setFont($fontSize, $familyJson)", null)
    }

    val palette = rememberTerminalUiPalette()
    val terminalTheme = appSettings?.terminalTheme ?: TerminalTheme()
    val terminalBackground = parseTerminalColor(terminalTheme.background)
    val shortcuts = appSettings?.terminalShortcuts.orEmpty()
    val shortcutButtons: List<Pair<String, String>> = if (shortcuts.isNotEmpty()) {
        shortcuts.map { shortcut -> shortcut.shortcut to shortcut.steps.joinToString("") { terminalShortcutData(it) } }
    } else {
        listOf(
            "Esc" to "\u001b",
            "Tab" to "\t",
            "Ctrl+C" to "\u0003",
            "↑" to "\u001b[A",
            "↓" to "\u001b[B",
            "←" to "\u001b[D",
            "→" to "\u001b[C",
        )
    }
    val terminalActive = terminal?.state != "exited" && statusText != "已退出"
    val hasStatusAlert = statusText.isNotBlank() && statusText != "运行中"

    AppScreen(
        title = title,
        onBack = onBack,
        topBarColor = palette.surface,
        actions = {
            TerminalHeaderIconButton(description = "快捷输入", enabled = terminalActive, onClick = {
                quickInputQuery = ""
                showQuickInputs = true
            }) { ClipboardGlyph(palette.ink.copy(alpha = if (terminalActive) 1f else 0.35f)) }
            Box(modifier = Modifier.size(40.dp)) {
                TerminalHeaderIconButton(description = "终端备注（${notes.size} 条）", onClick = {
                    noteOriginalDraft = lastSelection
                    noteDraft = ""
                    showNotes = true
                }) { NotePlusGlyph(palette.ink) }
                if (notes.isNotEmpty()) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = 3.dp, end = 1.dp)
                            .size(16.dp)
                            .background(palette.cobalt, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            notes.size.coerceAtMost(99).toString(),
                            color = palette.onCobalt,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
            Box {
                TerminalHeaderIconButton(description = "更多", onClick = { moreMenuOpen = true }) {
                    Icon(Icons.Default.MoreVert, contentDescription = null, tint = palette.ink, modifier = Modifier.size(20.dp))
                }
                DropdownMenu(expanded = moreMenuOpen, onDismissRequest = { moreMenuOpen = false }) {
                    DropdownMenuItem(text = { Text("粘贴") }, onClick = {
                        moreMenuOpen = false
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        val text = clipboard?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
                        if (text.isNotEmpty()) viewModel.writeTerminal(taskId, terminalId, text)
                    })
                    DropdownMenuItem(text = { Text("重命名别名") }, onClick = {
                        moreMenuOpen = false
                        showAlias = true
                    })
                    DropdownMenuItem(text = { Text("关闭终端", color = palette.error) }, onClick = {
                        moreMenuOpen = false
                        showCloseConfirm = true
                    })
                }
            }
        },
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(terminalBackground),
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { ctx ->
                            val assetLoader = WebViewAssetLoader.Builder()
                                .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(ctx))
                                .build()
                            val webView = WebView(ctx).apply {
                                setBackgroundColor(android.graphics.Color.TRANSPARENT)
                                settings.apply {
                                    javaScriptEnabled = true
                                    domStorageEnabled = false
                                    allowFileAccess = false
                                    allowContentAccess = false
                                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                                    useWideViewPort = true
                                    loadWithOverviewMode = true
                                    builtInZoomControls = false
                                    displayZoomControls = false
                                    setSupportZoom(false)
                                }
                                addJavascriptInterface(
                                    TerminalBridge(
                                        inputCallback = { data ->
                                            mainHandler.post { viewModel.writeTerminal(taskId, terminalId, data) }
                                        },
                                        resizeCallback = { cols, rows ->
                                            mainHandler.post { viewModel.resizeTerminal(taskId, terminalId, cols, rows) }
                                        },
                                        copyCallback = { text ->
                                            mainHandler.post {
                                                lastSelection = text
                                                val clipboard = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                                clipboard?.setPrimaryClip(ClipData.newPlainText("terminal", text))
                                            }
                                        },
                                        readyCallback = { _, _ ->
                                            mainHandler.post { pageReady = true }
                                        },
                                        scrollCallback = { scrolled ->
                                            mainHandler.post { scrolledUp = scrolled }
                                        },
                                    ),
                                    "TaskAITerminal",
                                )
                                webChromeClient = object : WebChromeClient() {
                                    override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                                        Log.d("TaskAI", "terminal console: ${message.message()} @ ${message.sourceId()}:${message.lineNumber()}")
                                        return true
                                    }
                                }
                                webViewClient = object : WebViewClient() {
                                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                                        val url = request.url
                                        if (url.host != "appassets.androidplatform.net") {
                                            Log.w("TaskAI", "terminal blocked request: ${url}")
                                            return blockedResponse()
                                        }
                                        return assetLoader.shouldInterceptRequest(url) ?: blockedResponse()
                                    }

                                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

                                    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                                        if (request.isForMainFrame) {
                                            Log.e("TaskAI", "terminal load error: ${error.description}")
                                            mainHandler.post { statusText = "页面加载失败：${error.description}" }
                                        }
                                    }

                                    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                                        if (request.isForMainFrame) {
                                            Log.e("TaskAI", "terminal http error: ${errorResponse.statusCode}")
                                            mainHandler.post { statusText = "页面加载失败（HTTP ${errorResponse.statusCode}）" }
                                        }
                                    }
                                }
                                webViewRef.value = this
                                loadUrl("https://appassets.androidplatform.net/assets/terminal/index.html")
                            }
                            webView
                        },
                    )
                    if (hasStatusAlert) {
                        val alertColor = if (statusText == "已退出") palette.muted else palette.error
                        Row(
                            modifier = Modifier
                                .align(Alignment.TopCenter)
                                .padding(top = 8.dp)
                                .background(palette.surface.copy(alpha = 0.94f), RoundedCornerShape(50))
                                .border(1.dp, alertColor.copy(alpha = 0.55f), RoundedCornerShape(50))
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Box(modifier = Modifier.size(7.dp).background(alertColor, RoundedCornerShape(50)))
                            Text(statusText, color = alertColor, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                    if (scrolledUp) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .padding(14.dp)
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(palette.surface.copy(alpha = 0.95f))
                                .border(1.dp, palette.cobalt.copy(alpha = 0.65f), CircleShape)
                                .clickable {
                                    webViewRef.value?.evaluateJavascript("window.taskaiTerminal && window.taskaiTerminal.scrollToBottom()", null)
                                    scrolledUp = false
                                }
                                .semantics { contentDescription = "回到底部" },
                            contentAlignment = Alignment.Center,
                        ) {
                            DownGlyph(palette.cobalt)
                        }
                    }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(palette.surface)
                        .drawBehind {
                            drawLine(
                                color = palette.outline,
                                start = Offset(0f, 0f),
                                end = Offset(size.width, 0f),
                                strokeWidth = 1.dp.toPx(),
                            )
                        }
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    shortcutButtons.forEach { (label, data) ->
                        val enabled = terminalActive
                        Box(
                            modifier = Modifier
                                .height(32.dp)
                                .widthIn(min = 38.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (enabled) palette.surface2 else palette.surface2.copy(alpha = 0.35f))
                                .border(1.dp, palette.outline, RoundedCornerShape(8.dp))
                                .clickable(enabled = enabled) { viewModel.writeTerminal(taskId, terminalId, data) }
                                .padding(horizontal = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                label,
                                color = if (enabled) palette.ink else palette.muted.copy(alpha = 0.55f),
                                fontSize = 12.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
    }

    if (showQuickInputs) {
        val filteredQuickInputs = quickInputs.filter { input ->
            quickInputQuery.isBlank() || input.name.contains(quickInputQuery, ignoreCase = true) || input.content.contains(quickInputQuery, ignoreCase = true)
        }
        AlertDialog(
            onDismissRequest = { showQuickInputs = false },
            title = { Text("快捷输入", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = quickInputQuery,
                        onValueChange = { quickInputQuery = it },
                        label = { Text("搜索名称或内容") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Column(modifier = Modifier.fillMaxWidth().heightIn(max = 300.dp).verticalScroll(rememberScrollState()).padding(top = 4.dp)) {
                        if (quickInputs.isEmpty()) {
                            Text("暂无快捷输入", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 10.dp))
                        } else if (filteredQuickInputs.isEmpty()) {
                            Text("没有匹配的快捷输入", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 10.dp))
                        }
                        filteredQuickInputs.forEach { input ->
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        viewModel.writeTerminal(taskId, terminalId, input.content)
                                        showQuickInputs = false
                                    }
                                    .padding(horizontal = 4.dp, vertical = 8.dp),
                            ) {
                                Text(input.name, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                Text(
                                    input.content.replace("\n", " ↵ ").replace("\t", " ⇥ ").take(120),
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showQuickInputs = false }) { Text("关闭") }
            },
        )
    }

    if (showNotes) {
        val template = appSettings?.terminalNoteTemplate
        val formatted = formatTerminalNotes(
            notes,
            template?.originalPrefix ?: "原文：",
            template?.notePrefix ?: "备注：",
            template?.listSuffix.orEmpty(),
        )
        AlertDialog(
            onDismissRequest = { showNotes = false },
            title = { Text("终端备注") },
            text = {
                Column(modifier = Modifier.fillMaxWidth().heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                    if (notes.isEmpty()) {
                        Text("还没有备注", color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                        label = { Text("原文（默认取终端选中内容）") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    )
                    OutlinedTextField(
                        value = noteDraft,
                        onValueChange = { noteDraft = it },
                        label = { Text("备注内容") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
                        androidx.compose.material3.Checkbox(
                            checked = clearNotesAfterAction,
                            onCheckedChange = { viewModel.setNoteClearAfterAction(noteKey, it) },
                        )
                        Text("操作后清空")
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
                        OutlinedButton(
                            onClick = {
                                viewModel.addTerminalNote(taskId, terminalId, noteOriginalDraft, noteDraft)
                                noteDraft = ""
                            },
                            enabled = noteDraft.isNotBlank(),
                        ) { Text("添加备注") }
                        OutlinedButton(
                            onClick = { viewModel.clearTerminalNotes(taskId, terminalId) },
                            enabled = notes.isNotEmpty(),
                        ) { Text("清空") }
                        OutlinedButton(
                            onClick = {
                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                clipboard?.setPrimaryClip(ClipData.newPlainText("terminal-notes", formatted.trimEnd()))
                                if (clearNotesAfterAction) viewModel.clearTerminalNotes(taskId, terminalId)
                            },
                            enabled = notes.isNotEmpty(),
                        ) { Text("复制") }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (notes.isNotEmpty()) {
                            viewModel.writeTerminal(taskId, terminalId, formatted)
                            if (clearNotesAfterAction) viewModel.clearTerminalNotes(taskId, terminalId)
                        }
                        showNotes = false
                    },
                    enabled = notes.isNotEmpty(),
                ) { Text("发送到终端") }
            },
            dismissButton = {
                TextButton(onClick = { showNotes = false }) { Text("关闭") }
            },
        )
    }

    if (showAlias) {
        TextPromptDialog(
            title = "终端别名",
            label = "输入别名（留空恢复默认）",
            initial = terminal?.alias.orEmpty(),
            onConfirm = { value ->
                viewModel.setTerminalAlias(taskId, terminalId, value)
                showAlias = false
            },
            onDismiss = { showAlias = false },
        )
    }

    if (showCloseConfirm) {
        ConfirmDialog(
            title = "关闭终端",
            message = "确认关闭该终端会话？",
            confirmText = "关闭",
            onConfirm = {
                showCloseConfirm = false
                viewModel.closeTerminal(taskId, terminalId)
                onBack()
            },
            onDismiss = { showCloseConfirm = false },
        )
    }
}

private data class TerminalUiPalette(
    val surface: Color,
    val surface2: Color,
    val ink: Color,
    val muted: Color,
    val outline: Color,
    val cobalt: Color,
    val error: Color,
    val onCobalt: Color,
)

@Composable
private fun rememberTerminalUiPalette(): TerminalUiPalette {
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    return remember(dark) {
        if (dark) {
            TerminalUiPalette(
                surface = Color(0xD9161D36),
                surface2 = Color(0x99212A4A),
                ink = Color(0xFFE8ECFF),
                muted = Color(0xFF8A93C2),
                outline = Color(0x2E7C8CD2),
                cobalt = Color(0xFF2DE2E6),
                error = Color(0xFFFF5D73),
                onCobalt = Color(0xFF042126),
            )
        } else {
            TerminalUiPalette(
                surface = Color(0xE6FFFFFF),
                surface2 = Color(0xB8FFFFFF),
                ink = Color(0xFF0E1730),
                muted = Color(0xFF5A6588),
                outline = Color(0x1F14285A),
                cobalt = Color(0xFF0BA5BE),
                error = Color(0xFFE0413E),
                onCobalt = Color.White,
            )
        }
    }
}

@Composable
private fun TerminalHeaderIconButton(description: String, enabled: Boolean = true, onClick: () -> Unit, content: @Composable () -> Unit) {
    IconButton(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.size(40.dp).semantics { contentDescription = description },
    ) { content() }
}

@Composable
private fun ClipboardGlyph(color: Color) {
    Canvas(modifier = Modifier.size(18.dp)) {
        val stroke = 1.5.dp.toPx()
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = color,
            topLeft = Offset(w * 0.18f, h * 0.20f),
            size = Size(w * 0.64f, h * 0.68f),
            cornerRadius = CornerRadius(2.5.dp.toPx(), 2.5.dp.toPx()),
            style = Stroke(stroke),
        )
        drawRoundRect(
            color = color,
            topLeft = Offset(w * 0.34f, h * 0.07f),
            size = Size(w * 0.32f, h * 0.20f),
            cornerRadius = CornerRadius(1.5.dp.toPx(), 1.5.dp.toPx()),
            style = Stroke(stroke),
        )
        drawLine(color, Offset(w * 0.32f, h * 0.50f), Offset(w * 0.68f, h * 0.50f), strokeWidth = stroke, cap = StrokeCap.Round)
        drawLine(color, Offset(w * 0.32f, h * 0.68f), Offset(w * 0.58f, h * 0.68f), strokeWidth = stroke, cap = StrokeCap.Round)
    }
}

@Composable
private fun NotePlusGlyph(color: Color) {
    Canvas(modifier = Modifier.size(18.dp)) {
        val stroke = 1.5.dp.toPx()
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = color,
            topLeft = Offset(w * 0.16f, h * 0.18f),
            size = Size(w * 0.68f, h * 0.68f),
            cornerRadius = CornerRadius(2.5.dp.toPx(), 2.5.dp.toPx()),
            style = Stroke(stroke),
        )
        drawLine(color, Offset(w * 0.50f, h * 0.36f), Offset(w * 0.50f, h * 0.68f), strokeWidth = stroke, cap = StrokeCap.Round)
        drawLine(color, Offset(w * 0.34f, h * 0.52f), Offset(w * 0.66f, h * 0.52f), strokeWidth = stroke, cap = StrokeCap.Round)
    }
}

@Composable
private fun DownGlyph(color: Color) {
    Canvas(modifier = Modifier.size(18.dp)) {
        val stroke = 1.8.dp.toPx()
        val w = size.width
        val h = size.height
        drawLine(color, Offset(w * 0.50f, h * 0.18f), Offset(w * 0.50f, h * 0.80f), strokeWidth = stroke, cap = StrokeCap.Round)
        drawLine(color, Offset(w * 0.24f, h * 0.54f), Offset(w * 0.50f, h * 0.80f), strokeWidth = stroke, cap = StrokeCap.Round)
        drawLine(color, Offset(w * 0.76f, h * 0.54f), Offset(w * 0.50f, h * 0.80f), strokeWidth = stroke, cap = StrokeCap.Round)
    }
}

private fun blockedResponse(): WebResourceResponse =
    WebResourceResponse(
        "text/plain",
        "utf-8",
        403,
        "Forbidden",
        mapOf("Cache-Control" to "no-store"),
        ByteArrayInputStream(ByteArray(0)),
    )
