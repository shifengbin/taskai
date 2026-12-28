package com.taskai.remote.ui

import android.annotation.SuppressLint
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.View
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.taskai.remote.model.AgentAttachment
import com.taskai.remote.model.AgentFileLink
import com.taskai.remote.net.AgentFileHttpResponse
import com.taskai.remote.state.agentFileMimeType
import com.taskai.remote.state.normalizeAgentFileTarget
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.util.concurrent.atomic.AtomicBoolean

/** 安卓端本地文件能力：解析、读取、下载和图片预览回调，由聊天页面提供。 */
class AgentFileUiHandler(
    val taskId: String,
    val baseUrl: () -> String?,
    val resolve: suspend (String) -> AgentFileLink?,
    val loadImage: suspend (AgentFileLink) -> ByteArray?,
    val loadPreview: suspend (String) -> AgentFileHttpResponse?,
    val fetchResource: (String, String) -> AgentFileHttpResponse?,
    val onDownload: (AgentFileLink) -> Unit,
    val onOpenImage: (AgentAttachment) -> Unit,
)

val LocalAgentFileHandler = staticCompositionLocalOf<AgentFileUiHandler?> { null }

private val AgentFileLinkColor = Color(0xFF2563EB)

private sealed interface LocalFileResolveState {
    data object Loading : LocalFileResolveState
    data class Ready(val link: AgentFileLink) : LocalFileResolveState
    data object Failed : LocalFileResolveState
}

@Composable
private fun LocalFileLinkText(text: String, onClick: (() -> Unit)? = null) {
    val modifier = if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier
    Text(
        text,
        color = AgentFileLinkColor,
        textDecoration = TextDecoration.Underline,
        style = MaterialTheme.typography.bodyMedium,
        modifier = modifier,
    )
}

/** 渲染 Markdown 中的本地文件目标：图片内嵌、HTML 预览或其他文件下载。 */
@Composable
fun AgentLocalFileToken(token: MarkdownInlineToken, handler: AgentFileUiHandler, streaming: Boolean) {
    val rawTarget = token.target.orEmpty()
    val target = normalizeAgentFileTarget(rawTarget)
    val fallbackName = rawTarget.replace(Regex("^<|>$"), "").split('/', '\\').lastOrNull { it.isNotBlank() }.orEmpty()
    val label = token.text.ifBlank { fallbackName.ifBlank { target } }
    if (streaming) {
        LocalFileLinkText(label)
        return
    }
    var reloadToken by remember(handler.taskId, target) { mutableStateOf(0) }
    var state by remember(handler.taskId, target) { mutableStateOf<LocalFileResolveState>(LocalFileResolveState.Loading) }
    LaunchedEffect(handler.taskId, target, reloadToken) {
        if (state is LocalFileResolveState.Ready) return@LaunchedEffect
        state = LocalFileResolveState.Loading
        val link = handler.resolve(target)
        state = if (link == null) LocalFileResolveState.Failed else LocalFileResolveState.Ready(link)
    }
    when (val current = state) {
        LocalFileResolveState.Loading -> {
            Text(
                "正在加载文件…",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall,
            )
        }
        LocalFileResolveState.Failed -> LocalFileLinkText(label)
        is LocalFileResolveState.Ready -> {
            val link = current.link
            when (link.kind) {
                "image" -> AgentLocalImage(link, handler, label.ifBlank { link.name })
                "html" -> AgentLocalHtmlPreview(link, handler, label.ifBlank { link.name })
                else -> LocalFileLinkText(label.ifBlank { link.name }, onClick = { handler.onDownload(link) })
            }
        }
    }
}

/** 本地图片内嵌显示：按需读取并解码，点击复用现有图片预览弹层。 */
@Composable
private fun AgentLocalImage(link: AgentFileLink, handler: AgentFileUiHandler, label: String) {
    var bytes by remember(link.url) { mutableStateOf<ByteArray?>(null) }
    var bitmap by remember(link.url) { mutableStateOf<ImageBitmap?>(null) }
    var failed by remember(link.url) { mutableStateOf(false) }
    LaunchedEffect(link.url) {
        val data = handler.loadImage(link)
        if (data == null) {
            failed = true
            return@LaunchedEffect
        }
        bytes = data
        val decoded = withContext(Dispatchers.Default) {
            runCatching { BitmapFactory.decodeByteArray(data, 0, data.size)?.asImageBitmap() }.getOrNull()
        }
        if (decoded == null) {
            failed = true
        } else {
            bitmap = decoded
        }
    }
    if (failed) {
        LocalFileLinkText(label, onClick = { handler.onDownload(link) })
        return
    }
    val image = bitmap
    if (image == null) {
        Text(
            "正在加载图片…",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodySmall,
        )
        return
    }
    Image(
        bitmap = image,
        contentDescription = label,
        contentScale = ContentScale.Fit,
        modifier = Modifier
            .padding(vertical = 4.dp)
            .widthIn(max = 280.dp)
            .heightIn(max = 260.dp)
            .clickable {
                val data = bytes ?: return@clickable
                val mime = agentFileMimeType(link.name).takeIf { it.startsWith("image/") } ?: "image/png"
                val dataUrl = "data:$mime;base64,${Base64.encodeToString(data, Base64.NO_WRAP)}"
                handler.onOpenImage(
                    AgentAttachment(
                        id = link.path.ifBlank { link.name },
                        name = link.name.ifBlank { label },
                        path = link.path,
                        kind = "image",
                        size = link.size,
                        previewDataUrl = dataUrl,
                    ),
                )
            },
    )
}

/** 本地 HTML 隔离预览：内嵌限高 WebView，提供放大全屏入口和失败重试。 */
@Composable
private fun AgentLocalHtmlPreview(link: AgentFileLink, handler: AgentFileUiHandler, label: String) {
    var expanded by remember(link.url) { mutableStateOf(false) }
    val title = label.ifBlank { link.name }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
            .border(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.5f), RoundedCornerShape(8.dp)),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 10.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                title,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = { expanded = true }) { Text("放大") }
        }
        AgentLocalHtmlFrame(link, handler, Modifier.fillMaxWidth().height(220.dp))
    }
    if (expanded) {
        Dialog(
            onDismissRequest = { expanded = false },
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Surface(modifier = Modifier.fillMaxSize()) {
                Column(modifier = Modifier.fillMaxSize()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(title, style = MaterialTheme.typography.titleSmall, maxLines = 1, modifier = Modifier.weight(1f))
                        TextButton(onClick = { expanded = false }) { Text("关闭") }
                    }
                    AgentLocalHtmlFrame(link, handler, Modifier.fillMaxWidth().weight(1f))
                }
            }
        }
    }
}

/** 等 WebView 从窗口分离后，在主线程下一轮消息中销毁，避免在页面返回流程中释放原生绘制资源。 */
private fun destroyWebViewAfterDetach(view: WebView) {
    if (!view.isAttachedToWindow) {
        Handler(Looper.getMainLooper()).post {
            if (!view.isAttachedToWindow) {
                view.removeAllViews()
                view.destroy()
            }
        }
        return
    }
    view.addOnAttachStateChangeListener(object : android.view.View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(v: android.view.View) = Unit

        override fun onViewDetachedFromWindow(v: android.view.View) {
            v.removeOnAttachStateChangeListener(this)
            view.removeAllViews()
            view.destroy()
        }
    })
}

private fun blockedWebResponse(): WebResourceResponse = WebResourceResponse(
    "text/plain",
    "utf-8",
    403,
    "Forbidden",
    mapOf("Cache-Control" to "no-store"),
    ByteArrayInputStream(ByteArray(0)),
)

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun AgentLocalHtmlFrame(link: AgentFileLink, handler: AgentFileUiHandler, modifier: Modifier) {
    val baseUrl = handler.baseUrl().orEmpty()
    val previewUrl = AgentFileWebPolicy.resolvePreviewUrl(link.url, baseUrl)?.toString()
    val scope = rememberCoroutineScope()
    var retryToken by remember(link.url) { mutableStateOf(0) }
    var failed by remember(link.url, retryToken) { mutableStateOf(false) }
    val released = remember(link.url, retryToken, previewUrl) { AtomicBoolean(false) }
    DisposableEffect(link.url, retryToken, previewUrl) {
        onDispose { released.set(true) }
    }
    // 主文档优先通过 WebView 请求拦截带 Cookie 加载；若主文档请求失败，再退回到读取后的 HTML 数据加载。
    if (previewUrl == null || failed) {
        Box(modifier = modifier, contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("页面无法预览", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick = {
                    retryToken += 1
                    failed = false
                }) { Text("重试") }
            }
        }
        return
    }
    key(link.url, retryToken, previewUrl) {
        AndroidView(
            modifier = modifier,
            factory = { ctx ->
                released.set(false)
                var fallbackUsed = false
                val view = WebView(ctx)
                fun useFallback(): Boolean {
                    if (released.get() || fallbackUsed) return false
                    fallbackUsed = true
                    scope.launch {
                        val response = handler.loadPreview(link.url)
                        if (response == null || response.status !in 200..299) {
                            if (!released.get()) failed = true
                            return@launch
                        }
                        val charset = response.encoding?.takeIf { it.isNotBlank() } ?: "utf-8"
                        val html = runCatching { String(response.bytes, java.nio.charset.Charset.forName(charset)) }
                            .getOrElse { String(response.bytes, Charsets.UTF_8) }
                        if (!released.get()) {
                            view.loadDataWithBaseURL(previewUrl, html, "text/html", "utf-8", null)
                        }
                    }
                    return true
                }
                view.apply {
                    // 华为 WebView 在返回移除页面时，硬件加速绘制层可能在 RenderThread 空指针崩溃，改用软件层规避。
                    setLayerType(View.LAYER_TYPE_SOFTWARE, null)
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = false
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    @Suppress("DEPRECATION")
                    settings.allowFileAccessFromFileURLs = false
                    @Suppress("DEPRECATION")
                    settings.allowUniversalAccessFromFileURLs = false
                    settings.javaScriptCanOpenWindowsAutomatically = false
                    settings.setSupportMultipleWindows(false)
                    setBackgroundColor(android.graphics.Color.WHITE)
                    webViewClient = object : WebViewClient() {
                        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                            if (released.get()) return blockedWebResponse()
                            val requestUrl = request.url.toString()
                            if (AgentFileWebPolicy.isExternalResourceRequest(requestUrl, baseUrl)) {
                                // 外部 CDN 或第三方接口交给 WebView 正常联网，避免本地预览页面因外链脚本空白。
                                return null
                            }
                            val mapped = AgentFileWebPolicy.mapResourceRequest(link.url, requestUrl, baseUrl)
                                ?: return blockedWebResponse()
                            val response = handler.fetchResource(mapped, previewUrl) ?: return blockedWebResponse()
                            return WebResourceResponse(
                                response.contentType,
                                response.encoding,
                                response.status,
                                response.reason,
                                emptyMap(),
                                ByteArrayInputStream(response.bytes),
                            )
                        }

                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                            return !AgentFileWebPolicy.isAllowedNavigation(link.url, request.url.toString(), baseUrl)
                        }

                        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                            if (released.get() || !request.isForMainFrame) return
                            if (!useFallback()) failed = true
                        }

                        override fun onReceivedHttpError(
                            view: WebView,
                            request: WebResourceRequest,
                            errorResponse: WebResourceResponse,
                        ) {
                            if (released.get() || !request.isForMainFrame || errorResponse.statusCode < 400) return
                            if (!useFallback()) failed = true
                        }
                    }
                    loadUrl(previewUrl)
                }
                view
            },
            onRelease = { view ->
                released.set(true)
                runCatching { view.stopLoading() }
                runCatching { view.webViewClient = WebViewClient() }
                destroyWebViewAfterDetach(view)
            },
            // 只在切换预览地址或重试时重建 WebView，避免每次重组重新加载页面。
            update = {},
        )
    }
}
