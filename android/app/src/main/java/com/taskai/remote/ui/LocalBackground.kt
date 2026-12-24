package com.taskai.remote.ui

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.net.Uri
import android.provider.Settings
import android.view.Surface
import android.view.TextureView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 本机背景媒体：静态图片或循环播放的视频，只保存在本机，不参与服务端同步。 */
data class LocalBackgroundMedia(val path: String, val isVideo: Boolean)

/** 构造本机背景媒体，视频优先于图片。 */
fun localBackgroundMedia(imagePath: String?, videoPath: String?): LocalBackgroundMedia? {
    val video = videoPath?.takeIf { it.isNotBlank() }
    if (video != null) return LocalBackgroundMedia(video, isVideo = true)
    val image = imagePath?.takeIf { it.isNotBlank() }
    return if (image != null) LocalBackgroundMedia(image, isVideo = false) else null
}

/** 当前设备的本机背景；只保存在本机，不参与服务端设置同步。 */
val LocalAppBackgroundMedia = staticCompositionLocalOf<LocalBackgroundMedia?> { null }

/** 读取系统“减少动态效果”偏好；开启时不播放视频背景。 */
@Composable
fun rememberReducedMotion(): Boolean {
    val context = LocalContext.current
    return remember {
        runCatching {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        }.getOrDefault(false)
    }
}

/** 从应用私有目录读取本机背景图片，避免在主线程解码大图。 */
@Composable
fun rememberLocalBackgroundBitmap(path: String?): ImageBitmap? {
    var bitmap by remember(path) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(path) {
        bitmap = if (path.isNullOrBlank()) {
            null
        } else {
            withContext(Dispatchers.IO) {
                runCatching { BitmapFactory.decodeFile(path)?.asImageBitmap() }.getOrNull()
            }
        }
    }
    return bitmap
}

/** 读取本地视频首帧作为设置页缩略预览。 */
@Composable
fun rememberVideoFrameBitmap(path: String?): ImageBitmap? {
    var bitmap by remember(path) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(path) {
        bitmap = if (path.isNullOrBlank()) {
            null
        } else {
            withContext(Dispatchers.IO) {
                runCatching {
                    val retriever = MediaMetadataRetriever()
                    try {
                        retriever.setDataSource(path)
                        retriever.getFrameAtTime(0L)?.asImageBitmap()
                    } finally {
                        retriever.release()
                    }
                }.getOrNull()
            }
        }
    }
    return bitmap
}

private class BackgroundVideoController(
    private val context: Context,
    private val path: String,
    private val onError: () -> Unit,
) {
    private var player: MediaPlayer? = null
    private var surface: Surface? = null
    private var textureView: TextureView? = null
    private var viewWidth = 0
    private var viewHeight = 0
    private var videoWidth = 0
    private var videoHeight = 0

    fun attach(view: TextureView) {
        textureView = view
        view.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
                viewWidth = width
                viewHeight = height
                start(surfaceTexture)
            }

            override fun onSurfaceTextureSizeChanged(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
                viewWidth = width
                viewHeight = height
                applyCenterCrop()
            }

            override fun onSurfaceTextureDestroyed(surfaceTexture: SurfaceTexture): Boolean {
                releasePlayer()
                return true
            }

            override fun onSurfaceTextureUpdated(surfaceTexture: SurfaceTexture) {}
        }
        if (view.isAvailable) {
            viewWidth = view.width
            viewHeight = view.height
            view.surfaceTexture?.let { start(it) }
        }
    }

    private fun applyCenterCrop() {
        val view = textureView ?: return
        if (videoWidth <= 0 || videoHeight <= 0 || viewWidth <= 0 || viewHeight <= 0) return
        val scaleX = viewWidth.toFloat() / videoWidth
        val scaleY = viewHeight.toFloat() / videoHeight
        val scale = maxOf(scaleX, scaleY)
        val matrix = Matrix()
        matrix.setScale(scale / scaleX, scale / scaleY, viewWidth / 2f, viewHeight / 2f)
        view.setTransform(matrix)
    }

    private fun start(surfaceTexture: SurfaceTexture) {
        if (player != null) return
        try {
            val outputSurface = Surface(surfaceTexture)
            surface = outputSurface
            val mediaPlayer = MediaPlayer()
            player = mediaPlayer
            mediaPlayer.setDataSource(path)
            mediaPlayer.setSurface(outputSurface)
            mediaPlayer.setVolume(0f, 0f)
            mediaPlayer.isLooping = true
            mediaPlayer.setVideoScalingMode(MediaPlayer.VIDEO_SCALING_MODE_SCALE_TO_FIT_WITH_CROPPING)
            mediaPlayer.setOnPreparedListener { mp -> if (player === mp) mp.start() }
            mediaPlayer.setOnVideoSizeChangedListener { _, width, height ->
                videoWidth = width
                videoHeight = height
                applyCenterCrop()
            }
            mediaPlayer.setOnErrorListener { _, _, _ ->
                onError()
                true
            }
            mediaPlayer.prepareAsync()
        } catch (_: Exception) {
            onError()
        }
    }

    fun release() {
        releasePlayer()
    }

    private fun releasePlayer() {
        runCatching { player?.stop() }
        runCatching { player?.release() }
        player = null
        runCatching { surface?.release() }
        surface = null
    }
}

/** 全屏循环播放本机视频背景，静音且不显示控件。 */
@Composable
fun LocalBackgroundVideo(path: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    var failed by remember(path) { mutableStateOf(false) }
    val controller = remember(path) {
        BackgroundVideoController(context, path) { failed = true }
    }
    DisposableEffect(controller) {
        onDispose { controller.release() }
    }
    if (!failed) {
        AndroidView(
            modifier = modifier,
            factory = { ctx ->
                TextureView(ctx).apply {
                    isOpaque = true
                    controller.attach(this)
                }
            },
        )
    }
}

/** 设置页中的本机背景设置：选择静态图片或视频、清除；仅写入应用私有存储。 */
@Composable
fun LocalBackgroundSection(viewModel: TaskAIViewModel, imagePath: String?, videoPath: String?) {
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            viewModel.setLocalBackgroundFromUri(uri)
        }
    }
    val video = videoPath?.takeIf { it.isNotBlank() }
    val image = imagePath?.takeIf { it.isNotBlank() }
    val imageBitmap = rememberLocalBackgroundBitmap(if (video == null) image else null)
    val videoFrame = rememberVideoFrameBitmap(video)
    val hasBackground = video != null || image != null

    SectionCard(title = "本机背景") {
        Text(
            "背景图片或视频只保存在本机，不会上传或写入服务端，也不会修改 PC 端聊天背景；视频静音循环播放，系统开启减少动态效果时暂停。",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (hasBackground) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(150.dp)
                    .padding(top = 8.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center,
            ) {
                val previewBitmap = if (video != null) videoFrame else imageBitmap
                if (previewBitmap != null) {
                    Image(
                        bitmap = previewBitmap,
                        contentDescription = "本机背景预览",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    Text(
                        if (video != null) "动态视频背景" else "背景文件不存在或无法读取",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (video != null) {
                Text(
                    "当前为动态视频背景 · 循环静音播放",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        } else {
            Text(
                "尚未设置背景，应用使用默认主题背景。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedButton(
                onClick = { picker.launch(arrayOf("image/*", "video/*")) },
                modifier = Modifier.weight(1f),
            ) { Text("选择背景") }
            if (hasBackground) {
                OutlinedButton(
                    onClick = { viewModel.clearLocalBackground() },
                    modifier = Modifier.weight(1f),
                ) { Text("清除背景") }
            }
        }
    }
}
