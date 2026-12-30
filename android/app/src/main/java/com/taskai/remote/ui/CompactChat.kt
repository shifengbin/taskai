package com.taskai.remote.ui

import android.content.Context
import android.graphics.Bitmap
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.imePadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.TextButton
import com.taskai.remote.model.AgentApproval
import com.taskai.remote.model.AgentAttachment
import com.taskai.remote.model.AgentElicitationData
import com.taskai.remote.model.AgentElicitationField
import com.taskai.remote.model.AgentFileChange
import com.taskai.remote.model.AgentFileChangesSummary
import com.taskai.remote.model.AgentNoticeData
import com.taskai.remote.model.AgentQuestion
import com.taskai.remote.model.AgentQuestionAnswer
import com.taskai.remote.model.AgentStepsSummary
import com.taskai.remote.model.AgentTaskEntry
import com.taskai.remote.model.AgentTimelineEntry
import com.taskai.remote.model.AgentTimelineStep
import com.taskai.remote.model.AgentTimelineStepDetail
import com.taskai.remote.model.AgentTimelineTurn
import com.taskai.remote.model.agentApprovalActions
import com.taskai.remote.model.agentApprovalDetails
import com.taskai.remote.model.agentDecisionLabel
import com.taskai.remote.model.agentDisplayName
import com.taskai.remote.model.agentPermissionModeLabel
import com.taskai.remote.model.agentPermissionModeOptions
import com.taskai.remote.model.agentSupports
import com.taskai.remote.model.buildElicitationContent
import com.taskai.remote.state.AgentFileChangesState
import com.taskai.remote.state.AgentSessionRecord
import com.taskai.remote.state.AgentStepDetailState
import com.taskai.remote.state.AgentTimelineState
import com.taskai.remote.state.AgentTurnStepsState
import com.taskai.remote.state.QueuedAgentMessage
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/** 网页端“精简”会话样式的配色，取值为 compact-chat.css 的亮/暗主题变量。 */
data class CompactPalette(
    val isDark: Boolean,
    val bgCanvas: Color,
    val composerBg: Color,
    val agentBubbleBg: Color,
    val userBubbleBg: Color,
    val userBubbleBorder: Color,
    val bgSurface: Color,
    val bgSurfaceRaised: Color,
    val insetBg: Color,
    val border: Color,
    val borderStrong: Color,
    val hover: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val textDim: Color,
    val accent: Color,
    val accentText: Color,
    val accentSoft: Color,
    val accentStrong: Color,
    val successText: Color,
    val successSoft: Color,
    val warningText: Color,
    val danger: Color,
    val dangerText: Color,
    val dangerSoft: Color,
    val dangerBorder: Color,
    val hunkBg: Color,
    val hunkText: Color,
) {
    companion object {
        val Light = CompactPalette(
            isDark = false,
            bgCanvas = Color(0xFFF5F5F6),
            composerBg = Color(0x9EFFFFFF),
            agentBubbleBg = Color(0x9EFFFFFF),
            userBubbleBg = Color(0xFFD6EBFF),
            userBubbleBorder = Color(0x52007CF7),
            bgSurface = Color(0xB8FFFFFF),
            bgSurfaceRaised = Color(0xA8FCFCFC),
            insetBg = Color(0x0D141414),
            border = Color(0x12141414),
            borderStrong = Color(0x1A141414),
            hover = Color(0x0D141414),
            textPrimary = Color(0xFF141414),
            textSecondary = Color(0xFF3A3A3C),
            textMuted = Color(0xFF6B6B70),
            textDim = Color(0xFF8E8E93),
            accent = Color(0xFF007CF7),
            accentText = Color(0xFF0064C8),
            accentSoft = Color(0x1F007CF7),
            accentStrong = Color(0x42007CF7),
            successText = Color(0xFF187A41),
            successSoft = Color(0x1F1FA85A),
            warningText = Color(0xFF9C5200),
            danger = Color(0xFFE8222D),
            dangerText = Color(0xFFC0141D),
            dangerSoft = Color(0x1FE8222D),
            dangerBorder = Color(0x59E8222D),
            hunkBg = Color(0x1F54AEFF),
            hunkText = Color(0xFF57606A),
        )

        val Dark = CompactPalette(
            isDark = true,
            bgCanvas = Color(0xFF1A1A1A),
            composerBg = Color(0x9E212121),
            agentBubbleBg = Color(0x9E212121),
            userBubbleBg = Color(0xFF1B3A57),
            userBubbleBorder = Color(0x73007CF7),
            bgSurface = Color(0xAD212121),
            bgSurfaceRaised = Color(0xA3242424),
            insetBg = Color(0x12FFFFFF),
            border = Color(0x0DFFFFFF),
            borderStrong = Color(0x17FFFFFF),
            hover = Color(0x0FFFFFFF),
            textPrimary = Color(0xFFFFFFFF),
            textSecondary = Color(0xFFDCDCDC),
            textMuted = Color(0xFF979797),
            textDim = Color(0xFF6A6A6A),
            accent = Color(0xFF007CF7),
            accentText = Color(0xFF42A0FF),
            accentSoft = Color(0x29007CF7),
            accentStrong = Color(0x57007CF7),
            successText = Color(0xFF31CF76),
            successSoft = Color(0x2931CF76),
            warningText = Color(0xFFFF9412),
            danger = Color(0xFFFF6069),
            dangerText = Color(0xFFFF6069),
            dangerSoft = Color(0x1FFF6069),
            dangerBorder = Color(0x59FF6069),
            hunkBg = Color(0x29568BFD),
            hunkText = Color(0xFF8B949E),
        )

        fun of(isDark: Boolean): CompactPalette = if (isDark) Dark else Light
    }
}

// ------------------------- 会话头部与状态 -------------------------

fun agentSessionStatusLabel(session: AgentSessionRecord): String {
    return when {
        session.state == "starting" -> "正在启动"
        session.state == "exited" -> "已退出"
        session.state == "working" -> "正在执行"
        !session.info.sessionRef.isNullOrBlank() -> "会话 ${session.info.sessionRef!!.take(8)}…"
        else -> "空闲"
    }
}

fun compactAvatarMood(session: AgentSessionRecord): String = when {
    session.status == "question" -> "waiting"
    session.state == "working" -> "working"
    session.state == "starting" -> "thinking"
    session.state == "exited" || !session.error.isNullOrBlank() -> "failed"
    else -> "idle"
}

fun compactAvatarSeed(session: AgentSessionRecord): String = "${session.info.agent}:${session.id}"

// ------------------------- 时间线步骤展示辅助 -------------------------

/** 渲染差异文本时按行区分新增、删除、上下文与 hunk。 */
data class CompactDiffLine(val kind: String, val text: String)

fun compactDiffLines(diff: String): List<CompactDiffLine> {
    return diff.split('\n').map { text ->
        when {
            text.startsWith("+++") || text.startsWith("---") -> CompactDiffLine("header", text)
            text.startsWith("@@") -> CompactDiffLine("hunk", text)
            text.startsWith("+") -> CompactDiffLine("add", text)
            text.startsWith("-") -> CompactDiffLine("del", text)
            else -> CompactDiffLine("context", text)
        }
    }
}

fun formatCompactDuration(ms: Long): String {
    val totalSeconds = maxOf(0L, Math.round(ms / 1000.0))
    if (totalSeconds < 60) return "$totalSeconds 秒"
    return "${totalSeconds / 60} 分 ${String.format("%02d", totalSeconds % 60)} 秒"
}

private fun compactStepLabel(step: AgentTimelineStep): String = when {
    step.kind == "reasoning" -> "思考"
    step.name == "file-change" || step.fileChange -> "文件修改"
    else -> "工具"
}

private fun compactStepTitle(step: AgentTimelineStep): String =
    step.summary?.takeIf { it.isNotBlank() }
        ?: step.title?.takeIf { it.isNotBlank() }
        ?: step.name?.takeIf { it.isNotBlank() }
        ?: step.kind

private fun compactStepFailed(status: String?): Boolean =
    status == "error" || status == "failed" || status == "declined"

private fun compactStepRunning(status: String?): Boolean =
    status == "running" || status == "inProgress"

private fun compactStepFailed(step: AgentTimelineStep): Boolean = compactStepFailed(step.status)

/** 精简样式运行中轮次的活动文案：展示最新步骤的截断摘要，不显示“共 N 步”。 */
fun compactActivityText(summary: AgentStepsSummary?): String {
    val latest = summary?.latestStep ?: return "思考中…"
    val title = latest.title.trim()
    return when (latest.kind) {
        "reasoning" -> title.ifEmpty { "思考中…" }
        "tool" -> when {
            compactStepRunning(latest.status) -> if (title.isNotEmpty()) "正在执行：$title" else "正在执行…"
            compactStepFailed(latest.status) -> "一个工具步骤失败；正在查看结果并决定下一步尝试什么…"
            else -> "正在分析刚才的工具结果…"
        }
        else -> title.ifEmpty { "思考中…" }
    }
}

// ------------------------- 精简头像 -------------------------

private data class CompactAvatarProfile(
    val shape: String,
    val colorHex: String,
    val expression: String,
    val phaseMs: Int,
)

private object CompactAvatars {
    private val SHAPES = listOf("cercle", "galet", "squircle", "capsule", "triangle", "hexagone", "nuage", "carre", "losange", "pentagone")
    private val COLORS = listOf("#ef6c6c", "#f59e4b", "#f0c44d", "#5cc978", "#3fc6b8", "#5b9ff0", "#6470e8", "#9d7bf0", "#ef78a8", "#9ed158")
    private val EXPRESSIONS = listOf("calm", "smile", "curious", "wink")
    private val cache = ConcurrentHashMap<String, ImageBitmap?>()

    fun profile(seed: String): CompactAvatarProfile {
        val value = seed.ifBlank { "agent" }
        return CompactAvatarProfile(
            shape = SHAPES[(hashSeed("$value:shape") % SHAPES.size).toInt()],
            colorHex = COLORS[(hashSeed("$value:color") % COLORS.size).toInt()],
            expression = EXPRESSIONS[(hashSeed("$value:expression") % EXPRESSIONS.size).toInt()],
            phaseMs = (hashSeed("$value:phase") % 3200).toInt(),
        )
    }

    fun tintBitmap(context: Context, shape: String, colorHex: String): ImageBitmap? {
        val key = "$shape|$colorHex"
        if (cache.containsKey(key)) return cache[key]
        val bitmap = try {
            val raw = context.assets.open("openbot_avatar/forme-$shape.webp").use { BitmapFactory.decodeStream(it) }
            val scaled = Bitmap.createScaledBitmap(raw, 256, 256, true)
            val mutable = scaled.copy(Bitmap.Config.ARGB_8888, true)
            val ramp = buildTintRamp(colorHex)
            val pixels = IntArray(256 * 256)
            mutable.getPixels(pixels, 0, 256, 0, 0, 256, 256)
            for (index in pixels.indices) {
                val pixel = pixels[index]
                val alpha = pixel ushr 24 and 0xFF
                val level = (pixel shr 16) and 0xFF
                val offset = level * 3
                val red = ramp[offset]
                val green = ramp[offset + 1]
                val blue = ramp[offset + 2]
                pixels[index] = (alpha shl 24) or (red shl 16) or (green shl 8) or blue
            }
            mutable.setPixels(pixels, 0, 256, 0, 0, 256, 256)
            mutable.asImageBitmap()
        } catch (_: Exception) {
            null
        }
        cache[key] = bitmap
        return bitmap
    }

    private fun buildTintRamp(hex: String): IntArray {
        val value = hex.removePrefix("#").toLongOrNull(16) ?: return IntArray(768) { 255 }
        val r = srgbToLinear(((value shr 16) and 255) / 255.0)
        val g = srgbToLinear(((value shr 8) and 255) / 255.0)
        val b = srgbToLinear((value and 255) / 255.0)
        val base = srgbToLinear(0.55)
        val ramp = IntArray(768)
        for (level in 0..255) {
            val normalized = level / 255.0
            val factor = Math.pow(srgbToLinear(normalized) / base, 0.6)
            val sheen = 0.08 * Math.pow(maxOf(0.0, (normalized - 0.55) / 0.45), 2.0)
            val channels = listOf(r, g, b)
            for (channel in 0..2) {
                val tinted = min(1.0, channels[channel] * factor)
                ramp[level * 3 + channel] = (linearToSrgb(tinted + (1 - tinted) * sheen) * 255).roundToInt().coerceIn(0, 255)
            }
        }
        return ramp
    }

    private fun srgbToLinear(value: Double): Double =
        if (value <= 0.04045) value / 12.92 else Math.pow((value + 0.055) / 1.055, 2.4)

    private fun linearToSrgb(value: Double): Double =
        if (value <= 0.0031308) value * 12.92 else 1.055 * Math.pow(value, 1.0 / 2.4) - 0.055

    private fun hashSeed(value: String): Long {
        var hash = 0x811C9DC5L
        for (ch in value) {
            hash = hash xor ch.code.toLong()
            hash = (hash * 0x01000193L) and 0xFFFFFFFFL
        }
        return hash
    }
}

private fun resolveAvatarExpression(base: String, mood: String): String = when (mood) {
    "happy", "failed", "thinking", "working", "waiting" -> mood
    else -> base
}

@Composable
fun CompactAvatar(seed: String, mood: String, size: Dp, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val profile = remember(seed) { CompactAvatars.profile(seed) }
    val image = remember(profile.shape, profile.colorHex, context) {
        CompactAvatars.tintBitmap(context, profile.shape, profile.colorHex)
    }
    val transition = rememberInfiniteTransition(label = "compact-avatar")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2200, easing = LinearEasing), RepeatMode.Reverse),
        label = "avatar-phase",
    )
    val expression = resolveAvatarExpression(profile.expression, mood)
    val eyeColor = Color(0xFFFFFDF8)
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val breath = if (mood == "working") 1f + phase * 0.045f else 1f
        val offsetY = when (mood) {
            "thinking" -> -phase * width * 0.02f
            "waiting" -> -phase * width * 0.028f
            else -> 0f
        }
        scale(breath, breath, pivot = Offset(width / 2f, height / 2f)) {
            translate(0f, offsetY) {
                if (image != null) {
                    val body = width * 1.28f
                    val margin = (width - body) / 2f
                    drawImage(
                        image = image,
                        dstOffset = IntOffset(margin.roundToInt(), margin.roundToInt()),
                        dstSize = IntSize(body.roundToInt(), body.roundToInt()),
                    )
                }
                val unit = width / 100f
                val lookX = when (mood) {
                    "thinking" -> -1.5f * unit
                    "working" -> (phase * 3.6f - 1.8f) * unit
                    else -> 0f
                }
                val lookY = when (mood) {
                    "thinking" -> -2f * unit
                    else -> 0f
                }
                translate(lookX, lookY) {
                    drawAvatarFace(expression, eyeColor, unit)
                }
            }
        }
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawAvatarFace(expression: String, eyeColor: Color, unit: Float) {
    if (expression == "failed") {
        rotate(18f, pivot = Offset(37 * unit, 49 * unit)) {
            drawOval(eyeColor, topLeft = Offset((37 - 4.4f) * unit, (49 - 7f) * unit), size = Size(8.8f * unit, 14f * unit))
        }
        rotate(-18f, pivot = Offset(63 * unit, 49 * unit)) {
            drawOval(eyeColor, topLeft = Offset((63 - 4.4f) * unit, (49 - 7f) * unit), size = Size(8.8f * unit, 14f * unit))
        }
        return
    }
    if (expression == "happy" || expression == "smile") {
        val stroke = Stroke(width = 4.6f * unit, cap = StrokeCap.Round)
        val left = Path().apply {
            moveTo(28 * unit, 50 * unit)
            quadraticBezierTo(35.5f * unit, 41.5f * unit, 43 * unit, 50 * unit)
        }
        val right = Path().apply {
            moveTo(57 * unit, 50 * unit)
            quadraticBezierTo(64.5f * unit, 41.5f * unit, 72 * unit, 50 * unit)
        }
        drawPath(left, eyeColor, style = stroke)
        drawPath(right, eyeColor, style = stroke)
        return
    }
    val waiting = expression == "waiting" || expression == "curious"
    val rx = when {
        waiting -> 5.6f
        expression == "working" -> 5.1f
        else -> 5f
    }
    val ry = when {
        waiting -> 9f
        expression == "working" -> 7.4f
        else -> 8f
    }
    val cy = if (waiting) 47.5f else 48.5f
    drawOval(
        eyeColor,
        topLeft = Offset((37 - rx) * unit, (cy - ry) * unit),
        size = Size(rx * 2 * unit, ry * 2 * unit),
    )
    if (expression == "wink") {
        val path = Path().apply {
            moveTo(57 * unit, 49 * unit)
            quadraticBezierTo(64 * unit, 42 * unit, 71 * unit, 49 * unit)
        }
        drawPath(path, eyeColor, style = Stroke(width = 4.4f * unit, cap = StrokeCap.Round))
    } else {
        drawOval(
            eyeColor,
            topLeft = Offset((63 - rx) * unit, (cy - ry) * unit),
            size = Size(rx * 2 * unit, ry * 2 * unit),
        )
    }
}

// ------------------------- 精简消息渲染 -------------------------

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CompactUserBubble(
    item: AgentTimelineEntry,
    selected: Boolean,
    canEdit: Boolean,
    canDelete: Boolean,
    palette: CompactPalette,
    onToggleSelect: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onOpenImage: (AgentAttachment) -> Unit,
    onLongPress: () -> Unit = {},
) {
    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
        Column(horizontalAlignment = Alignment.End) {
            Column(
                modifier = Modifier
                    .widthIn(max = 340.dp)
                    .background(palette.userBubbleBg, RoundedCornerShape(22.dp))
                    .border(1.dp, palette.userBubbleBorder, RoundedCornerShape(22.dp))
                    .combinedClickable(onClick = onToggleSelect, onLongClick = onLongPress)
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                MarkdownText(item.text.orEmpty(), fillWidth = false, streaming = item.streaming)
                if (item.attachments.isNotEmpty()) {
                    CompactAttachmentList(item.attachments, palette, onOpenImage)
                }
            }
            if (selected && (canEdit || canDelete)) {
                Row(
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .background(palette.bgSurface, CircleShape)
                        .border(1.dp, palette.border, CircleShape)
                        .padding(horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (canEdit) {
                        IconButton(onClick = onEdit, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Default.Edit, contentDescription = "编辑消息", tint = palette.accentText, modifier = Modifier.size(16.dp))
                        }
                    }
                    if (canDelete) {
                        IconButton(onClick = onDelete, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Default.Delete, contentDescription = "删除消息", tint = palette.dangerText, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CompactAssistantBubble(item: AgentTimelineEntry, palette: CompactPalette, onLongPress: () -> Unit = {}) {
    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
        Column(
            modifier = Modifier
                .widthIn(max = 360.dp)
                .background(palette.agentBubbleBg, RoundedCornerShape(22.dp))
                .border(1.dp, palette.border, RoundedCornerShape(22.dp))
                .combinedClickable(onClick = {}, onLongClick = onLongPress)
                .padding(horizontal = 12.dp, vertical = 8.dp),
        ) {
            MarkdownText(item.text.orEmpty(), fillWidth = false, streaming = item.streaming)
            if (item.streaming) {
                Text("▍", color = palette.accent, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
fun CompactErrorCard(item: AgentTimelineEntry, palette: CompactPalette, onRetryLastMessage: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(palette.dangerSoft, RoundedCornerShape(14.dp))
            .border(1.dp, palette.dangerBorder, RoundedCornerShape(14.dp))
            .padding(horizontal = 14.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("!", color = palette.dangerText, fontWeight = FontWeight.Bold)
        Column(modifier = Modifier.weight(1f)) {
            Text(item.text.orEmpty(), color = palette.dangerText, fontSize = 13.sp)
            Text(
                "重试上一条消息",
                color = palette.dangerText,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .padding(top = 6.dp)
                    .clickable { onRetryLastMessage() },
            )
        }
    }
}

@Composable
fun CompactAttachmentList(
    attachments: List<AgentAttachment>,
    palette: CompactPalette,
    onOpenImage: (AgentAttachment) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(top = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        attachments.forEach { attachment ->
            val isImage = attachment.kind == "image" || attachment.previewDataUrl?.startsWith("data:image/") == true
            val bitmap = rememberPreviewBitmap(attachment.previewDataUrl)
            Row(
                modifier = Modifier
                    .background(palette.bgSurfaceRaised, RoundedCornerShape(10.dp))
                    .border(1.dp, palette.border, RoundedCornerShape(10.dp))
                    .clickable(enabled = isImage && bitmap != null) { onOpenImage(attachment) }
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (isImage && bitmap != null) {
                    Image(
                        bitmap = bitmap,
                        contentDescription = "放大查看图片 ${attachment.name}",
                        modifier = Modifier.size(40.dp),
                    )
                } else {
                    Text(if (isImage) "🖼" else "📄", fontSize = 12.sp)
                }
                Text(attachment.name, color = palette.textMuted, fontSize = 12.sp, maxLines = 1)
            }
        }
    }
}

@Composable
fun rememberPreviewBitmap(dataUrl: String?): ImageBitmap? {
    var bitmap by remember(dataUrl) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(dataUrl) {
        if (dataUrl?.startsWith("data:image/") == true) {
            val comma = dataUrl.indexOf(',')
            if (comma > 0) {
                val decoded = withContext(Dispatchers.Default) {
                    runCatching {
                        val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    }.getOrNull()
                }
                if (decoded != null) bitmap = decoded.asImageBitmap()
            }
        }
    }
    return bitmap
}

// ------------------------- 聚合活动指示器 -------------------------

@Composable
private fun ShineLabel(text: String, palette: CompactPalette, animated: Boolean = true) {
    if (!animated) {
        Text(text, color = palette.textMuted, fontSize = 13.sp, maxLines = 1, fontWeight = FontWeight.Medium, overflow = TextOverflow.Ellipsis)
        return
    }
    val transition = rememberInfiniteTransition(label = "shine")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2250, easing = LinearEasing), RepeatMode.Restart),
        label = "shine-phase",
    )
    val amplitude = abs(sin(phase * PI)).toFloat()
    val color = Color(
        red = palette.textMuted.red + (palette.textPrimary.red - palette.textMuted.red) * (0.35f + amplitude * 0.65f),
        green = palette.textMuted.green + (palette.textPrimary.green - palette.textMuted.green) * (0.35f + amplitude * 0.65f),
        blue = palette.textMuted.blue + (palette.textPrimary.blue - palette.textMuted.blue) * (0.35f + amplitude * 0.65f),
        alpha = 1f,
    )
    Text(text, color = color, fontSize = 13.sp, maxLines = 1, fontWeight = FontWeight.Medium, overflow = TextOverflow.Ellipsis)
}

/** 判断执行中轮次是否显示带头像的活动行；没有步骤且没有用户消息的空卡片轮次不显示。 */
fun compactShowRunningActivity(turn: AgentTimelineTurn, sessionWorking: Boolean): Boolean {
    if (turn.status != "running") return false
    val stepCount = turn.stepsSummary?.stepCount ?: 0
    val hasUserEntry = turn.entries.any { it.kind == "user" }
    return stepCount > 0 || (hasUserEntry && sessionWorking)
}

/** 判断已完成轮次是否显示无头像的合并汇总行；没有步骤也没有文件更改时不显示。 */
fun compactShowCompletedSummary(turn: AgentTimelineTurn): Boolean {
    if (turn.status == "running") return false
    val stepCount = turn.stepsSummary?.stepCount ?: 0
    val hasFiles = (turn.fileChanges?.fileCount ?: 0) > 0
    return stepCount > 0 || hasFiles
}

/**
 * 精简样式的总步骤汇总行：默认收起，点击展开本轮步骤列表并按需加载单步详情。
 * 文案与统计全部来自服务端 stepsSummary，客户端不重新计算步骤或失败数。
 */
@Composable
fun CompactStepsSummaryRow(
    turn: AgentTimelineTurn,
    stepsState: AgentTurnStepsState?,
    stepDetails: Map<String, AgentStepDetailState>,
    expandedSteps: Set<String>,
    expanded: Boolean,
    avatarSeed: String,
    palette: CompactPalette,
    reducedMotion: Boolean,
    onToggle: () -> Unit,
    onToggleStep: (String) -> Unit,
    onRetrySteps: () -> Unit,
    onLoadMoreSteps: () -> Unit,
    onRetryStepDetail: (String) -> Unit,
    onLoadMoreStepDetail: (String) -> Unit,
) {
    val running = turn.status == "running"
    val summary = turn.stepsSummary
    val stepCount = summary?.stepCount ?: 0
    val failedCount = summary?.failedCount ?: 0
    var now by remember(turn.id) { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(turn.status) {
        now = System.currentTimeMillis()
        if (running) {
            while (true) {
                delay(500)
                now = System.currentTimeMillis()
            }
        }
    }
    val durationMs = if (running && turn.startedAt > 0) {
        maxOf(summary?.durationMs ?: 0L, turn.durationMs ?: 0L, maxOf(0L, now - turn.startedAt))
    } else {
        summary?.durationMs ?: turn.durationMs
    }
    val durationLabel = durationMs?.let { formatCompactDuration(it) }
    val summaryText = if (running) {
        compactActivityText(summary)
    } else if (durationLabel != null) {
        "共 $stepCount 步 · $durationLabel"
    } else {
        "共 $stepCount 步"
    }
    val mood = when {
        running && stepCount == 0 -> "thinking"
        running -> "working"
        failedCount > 0 -> "failed"
        else -> "idle"
    }
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onToggle)
                .padding(vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            // 只有正在执行的活动行显示头像，已完成轮次由 CompactCompletedSummaryRow 渲染。
            if (running) {
                CompactAvatar(seed = avatarSeed, mood = mood, size = 36.dp)
            }
            Row(
                modifier = Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (running) {
                    ShineLabel(summaryText, palette, animated = !reducedMotion)
                } else {
                    Text(summaryText, color = palette.textMuted, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                }
                if (failedCount > 0) {
                    Text("失败 $failedCount 个", color = palette.dangerText, fontSize = 12.sp)
                }
                Text(if (expanded) "▾" else "▸", color = palette.textMuted, fontSize = 12.sp)
            }
        }
        if (expanded) {
            CompactStepsPanel(
                stepsState = stepsState,
                stepDetails = stepDetails,
                expandedSteps = expandedSteps,
                palette = palette,
                startPadding = if (running) 44.dp else 4.dp,
                onToggleStep = onToggleStep,
                onRetrySteps = onRetrySteps,
                onLoadMoreSteps = onLoadMoreSteps,
                onRetryStepDetail = onRetryStepDetail,
                onLoadMoreStepDetail = onLoadMoreStepDetail,
            )
        }
    }
}

/** 精简样式已完成轮次的合并汇总行：无头像，总步骤与文件更改同一行，点击哪项只展开哪项。 */
@Composable
fun CompactCompletedSummaryRow(
    turn: AgentTimelineTurn,
    stepsState: AgentTurnStepsState?,
    filesState: AgentFileChangesState?,
    stepDetails: Map<String, AgentStepDetailState>,
    expandedSteps: Set<String>,
    stepsExpanded: Boolean,
    filesExpanded: Boolean,
    palette: CompactPalette,
    onToggleSteps: () -> Unit,
    onToggleFiles: () -> Unit,
    onToggleStep: (String) -> Unit,
    onRetrySteps: () -> Unit,
    onLoadMoreSteps: () -> Unit,
    onRetryStepDetail: (String) -> Unit,
    onLoadMoreStepDetail: (String) -> Unit,
    onRetryFiles: () -> Unit,
) {
    val summary = turn.stepsSummary
    val stepCount = summary?.stepCount ?: 0
    val failedCount = summary?.failedCount ?: 0
    val fileSummary = turn.fileChanges
    val hasFiles = fileSummary != null && fileSummary.fileCount > 0
    if (stepCount <= 0 && !hasFiles) return
    val durationMs = summary?.durationMs ?: turn.durationMs
    val durationLabel = durationMs?.let { formatCompactDuration(it) }
    val stepsText = when {
        stepCount <= 0 -> ""
        durationLabel != null -> "共 $stepCount 步 · $durationLabel"
        else -> "共 $stepCount 步"
    }
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 3.dp, horizontal = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (stepCount > 0) {
                Row(
                    modifier = Modifier.clickable(onClick = onToggleSteps),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(stepsText, color = palette.textMuted, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                    if (failedCount > 0) {
                        Text("失败 $failedCount 个", color = palette.dangerText, fontSize = 12.sp)
                    }
                    Text(if (stepsExpanded) "▾" else "▸", color = palette.textMuted, fontSize = 12.sp)
                }
            }
            if (hasFiles && fileSummary != null) {
                Row(
                    modifier = Modifier.clickable(onClick = onToggleFiles),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text("${fileSummary.fileCount} 个文件 ·", color = palette.textMuted, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                    Text("+${fileSummary.additions}", color = palette.successText, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    Text("-${fileSummary.deletions}", color = palette.dangerText, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    Text(if (filesExpanded) "▾" else "▸", color = palette.textMuted, fontSize = 12.sp)
                }
            }
        }
        if (stepsExpanded && stepCount > 0) {
            CompactStepsPanel(
                stepsState = stepsState,
                stepDetails = stepDetails,
                expandedSteps = expandedSteps,
                palette = palette,
                startPadding = 4.dp,
                onToggleStep = onToggleStep,
                onRetrySteps = onRetrySteps,
                onLoadMoreSteps = onLoadMoreSteps,
                onRetryStepDetail = onRetryStepDetail,
                onLoadMoreStepDetail = onLoadMoreStepDetail,
            )
        } else if (filesExpanded && hasFiles) {
            CompactFilesPanel(
                filesState = filesState,
                palette = palette,
                startPadding = 4.dp,
                onRetry = onRetryFiles,
            )
        }
    }
}

@Composable
private fun CompactStepsPanel(
    stepsState: AgentTurnStepsState?,
    stepDetails: Map<String, AgentStepDetailState>,
    expandedSteps: Set<String>,
    palette: CompactPalette,
    startPadding: Dp,
    onToggleStep: (String) -> Unit,
    onRetrySteps: () -> Unit,
    onLoadMoreSteps: () -> Unit,
    onRetryStepDetail: (String) -> Unit,
    onLoadMoreStepDetail: (String) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = startPadding, top = 2.dp, bottom = 6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val loading = stepsState?.loading == true
        val steps = stepsState?.steps.orEmpty()
        if (loading && steps.isEmpty()) {
            Text("正在加载步骤…", color = palette.textMuted, fontSize = 12.sp)
        }
        stepsState?.error?.takeIf { it.isNotBlank() }?.let { message ->
            CompactInlineError(message, palette, onRetrySteps)
        }
        steps.forEach { step ->
            val stepExpanded = step.id in expandedSteps
            val detailState = stepDetails[step.id]
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onToggleStep(step.id) }
                        .padding(vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(if (stepExpanded) "▾" else "▸", color = palette.textMuted, fontSize = 12.sp)
                    Text(
                        if (step.kind == "reasoning") "✦" else "◆",
                        color = palette.textMuted,
                        fontSize = 11.sp,
                    )
                    Text(compactStepLabel(step), color = palette.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    Text(
                        compactStepTitle(step),
                        color = palette.textMuted,
                        fontSize = 12.sp,
                        maxLines = 1,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        compactToolStatusLabel(step.status),
                        color = when {
                            compactStepFailed(step) -> palette.dangerText
                            compactStepRunning(step.status) -> palette.accentText
                            else -> palette.textMuted
                        },
                        fontSize = 11.sp,
                    )
                    if (detailState?.loading == true) {
                        Text("加载中…", color = palette.textMuted, fontSize = 11.sp)
                    }
                }
                if (stepExpanded) {
                    CompactStepDetailPanel(
                        step = step,
                        detailState = detailState,
                        palette = palette,
                        onRetry = { onRetryStepDetail(step.id) },
                        onLoadMore = { onLoadMoreStepDetail(step.id) },
                    )
                }
            }
        }
        if (stepsState?.hasMore == true) {
            Text(
                "加载更多步骤",
                color = palette.accentText,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .clickable(enabled = !loading, onClick = onLoadMoreSteps)
                    .padding(vertical = 4.dp),
            )
        }
    }
}

@Composable
private fun CompactInlineError(message: String, palette: CompactPalette, onRetry: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(message, color = palette.dangerText, fontSize = 12.sp, modifier = Modifier.weight(1f))
        Text(
            "重试",
            color = palette.dangerText,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.clickable(onClick = onRetry),
        )
    }
}

@Composable
private fun CompactStepDetailPanel(
    step: AgentTimelineStep,
    detailState: AgentStepDetailState?,
    palette: CompactPalette,
    onRetry: () -> Unit,
    onLoadMore: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 2.dp, bottom = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        val loading = detailState?.loading == true || detailState?.loadingMore == true
        val detail = detailState?.detail
        if (detailState?.error?.takeIf { it.isNotBlank() } != null) {
            CompactInlineError(detailState.error ?: "", palette, onRetry)
        }
        if (loading && detail == null) {
            Text("正在加载详情…", color = palette.textMuted, fontSize = 12.sp)
        }
        if (detail != null) {
            CompactStepDetailContent(detail, palette)
        } else if (!loading && detailState?.error.isNullOrBlank() && !step.preview.isNullOrBlank()) {
            Text(step.preview ?: "", color = palette.textMuted, fontSize = 12.sp)
        }
        if (detailState?.hasMore == true) {
            Text(
                if (loading) "正在加载更多…" else "加载更多",
                color = palette.accentText,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clickable(enabled = !loading, onClick = onLoadMore),
            )
        }
    }
}

@Composable
private fun CompactStepDetailContent(detail: AgentTimelineStepDetail, palette: CompactPalette) {
    if (detail.kind == "reasoning") {
        Text(
            detail.text?.takeIf { it.isNotBlank() } ?: "（无内容）",
            color = palette.textMuted,
            fontSize = 13.sp,
            lineHeight = 18.sp,
            fontStyle = FontStyle.Italic,
        )
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        detail.input?.let { input ->
            Text(input.toString(), color = palette.textSecondary, fontFamily = FontFamily.Monospace, fontSize = 12.sp)
        }
        if (!detail.filePath.isNullOrBlank() || detail.additions != null || detail.deletions != null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    detail.filePath?.takeIf { it.isNotBlank() } ?: "文件变更",
                    color = palette.textPrimary,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 12.sp,
                    modifier = Modifier.weight(1f),
                )
                detail.additions?.let { Text("+$it", color = palette.successText, fontSize = 12.sp) }
                detail.deletions?.let { Text("-$it", color = palette.dangerText, fontSize = 12.sp) }
            }
        }
        if (!detail.diff.isNullOrBlank()) {
            CompactDiffLinesBlock(detail.diff, palette)
        }
        if (!detail.output.isNullOrBlank()) {
            Text(detail.output, color = palette.textSecondary, fontFamily = FontFamily.Monospace, fontSize = 12.sp)
        }
        if (!detail.error.isNullOrBlank()) {
            Text(detail.error, color = palette.dangerText, fontFamily = FontFamily.Monospace, fontSize = 12.sp)
        }
        if (!detail.summary.isNullOrBlank() && detail.output.isNullOrBlank() && detail.diff.isNullOrBlank() && detail.text.isNullOrBlank()) {
            Text(detail.summary, color = palette.textMuted, fontSize = 12.sp)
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
                            modifier = Modifier.size(72.dp).border(1.dp, palette.border, RoundedCornerShape(6.dp)),
                        )
                    } else {
                        Text(
                            image.name ?: "图片",
                            color = palette.textMuted,
                            fontSize = 11.sp,
                            modifier = Modifier
                                .border(1.dp, palette.border, RoundedCornerShape(6.dp))
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                        )
                    }
                }
            }
        }
        if (detail.imagesOmitted > 0) {
            Text("另有 ${detail.imagesOmitted} 张图片未显示", color = palette.textMuted, fontSize = 11.sp)
        }
        detail.children.forEach { child ->
            CompactChildStepDetail(child, palette, depth = 1)
        }
        detail.subEntries.forEach { subEntry ->
            val text = subEntry.text?.takeIf { it.isNotBlank() }
                ?: subEntry.notice?.text?.takeIf { it.isNotBlank() }
                ?: subEntry.title?.takeIf { it.isNotBlank() }
            if (!text.isNullOrBlank()) {
                Text(text, color = palette.textSecondary, fontSize = 12.sp)
            }
        }
    }
}

@Composable
private fun CompactChildStepDetail(detail: AgentTimelineStepDetail, palette: CompactPalette, depth: Int) {
    if (depth > 3) return
    val title = detail.title?.takeIf { it.isNotBlank() }
        ?: detail.name?.takeIf { it.isNotBlank() }
        ?: detail.kind.ifBlank { "子步骤" }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 8.dp * depth, top = 3.dp)
            .border(1.dp, palette.border, RoundedCornerShape(6.dp))
            .padding(horizontal = 6.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text(title, color = palette.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        if (!detail.text.isNullOrBlank()) {
            Text(detail.text, color = palette.textSecondary, fontSize = 12.sp)
        }
        if (!detail.output.isNullOrBlank()) {
            Text(detail.output, color = palette.textSecondary, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
        }
        if (!detail.diff.isNullOrBlank()) {
            Text(detail.diff, color = palette.textSecondary, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
        }
        if (!detail.error.isNullOrBlank()) {
            Text(detail.error, color = palette.dangerText, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
        }
        detail.children.forEach { child -> CompactChildStepDetail(child, palette, depth + 1) }
    }
}

@Composable
private fun CompactDiffLinesBlock(diff: String, palette: CompactPalette) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(palette.insetBg, RoundedCornerShape(8.dp))
            .border(1.dp, palette.border, RoundedCornerShape(8.dp))
            .padding(6.dp),
    ) {
        compactDiffLines(diff).forEach { line ->
            val background = when (line.kind) {
                "add" -> palette.successSoft
                "del" -> palette.dangerSoft
                "hunk" -> palette.hunkBg
                else -> Color.Transparent
            }
            val color = when (line.kind) {
                "add" -> palette.successText
                "del" -> palette.dangerText
                "hunk" -> palette.hunkText
                else -> palette.textSecondary
            }
            Text(
                line.text.ifEmpty { " " },
                color = color,
                fontFamily = FontFamily.Monospace,
                fontSize = 11.sp,
                modifier = Modifier.fillMaxWidth().background(background),
            )
        }
    }
}

/** 精简样式的文件更改汇总行：默认收起，展开后显示后端按路径合并后的文件列表。 */
@Composable
fun CompactFilesSummaryRow(
    turnId: String,
    summary: AgentFileChangesSummary,
    filesState: AgentFileChangesState?,
    expanded: Boolean,
    palette: CompactPalette,
    onToggle: () -> Unit,
    onRetry: () -> Unit,
) {
    if (summary.fileCount <= 0) return
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onToggle)
                .padding(vertical = 3.dp, horizontal = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text("${summary.fileCount} 个文件 ·", color = palette.textMuted, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1)
            Text("+${summary.additions}", color = palette.successText, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            Text("-${summary.deletions}", color = palette.dangerText, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            Text(if (expanded) "▾" else "▸", color = palette.textMuted, fontSize = 12.sp)
        }
        if (expanded) {
            CompactFilesPanel(
                filesState = filesState,
                palette = palette,
                startPadding = 44.dp,
                onRetry = onRetry,
            )
        }
    }
}

@Composable
private fun CompactFilesPanel(
    filesState: AgentFileChangesState?,
    palette: CompactPalette,
    startPadding: Dp,
    onRetry: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = startPadding, top = 2.dp, bottom = 6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        val loading = filesState?.loading == true
        val files: List<AgentFileChange> = filesState?.files.orEmpty()
        if (loading && files.isEmpty()) {
            Text("正在加载文件更改…", color = palette.textMuted, fontSize = 12.sp)
        }
        filesState?.error?.takeIf { it.isNotBlank() }?.let { message ->
            CompactInlineError(message, palette, onRetry)
        }
        files.forEach { file ->
            // 文件路径与增删行数放在同一段文本里，行数紧跟路径显示并随路径一起换行。
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(fontFamily = FontFamily.Monospace, color = palette.textPrimary)) {
                        append(file.path)
                    }
                    append("  ")
                    withStyle(SpanStyle(color = palette.successText)) { append("+${file.additions}") }
                    append(" ")
                    withStyle(SpanStyle(color = palette.dangerText)) { append("-${file.deletions}") }
                },
                fontSize = 12.sp,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

private fun compactToolStatusLabel(status: String?): String = when (status) {
    "running", "inProgress" -> "执行中"
    "success", "completed" -> "完成"
    "error", "failed" -> "失败"
    "declined" -> "已拒绝"
    null, "" -> "状态未知"
    else -> status
}

// ------------------------- 精简交互卡片 -------------------------

@Composable
fun CompactApprovalCard(
    item: AgentTimelineEntry,
    approval: AgentApproval,
    palette: CompactPalette,
    onRespond: (String) -> Unit,
) {
    val actions = agentApprovalActions(approval)
    val details = agentApprovalDetails(approval)
    val isPlan = approval.kind == "plan"
    val planText = approval.plan?.trim().orEmpty()
    Surface(
        color = palette.bgSurface,
        border = BorderStroke(1.dp, palette.border),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(approval.title, color = palette.textSecondary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
            if (!approval.description.isNullOrBlank()) {
                Text(approval.description, color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
            }
            if (isPlan) {
                if (planText.isNotEmpty()) {
                    SelectionContainer {
                        Column(
                            modifier = Modifier
                                .padding(top = 8.dp)
                                .fillMaxWidth()
                                .heightIn(max = 260.dp)
                                .verticalScroll(rememberScrollState()),
                        ) {
                            MarkdownText(planText, fillWidth = false)
                        }
                    }
                } else {
                    Text("未提供计划正文，以下为原始输入。", color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
                }
            }
            if (details.isNotEmpty()) {
                Column(
                    modifier = Modifier
                        .padding(top = 8.dp)
                        .fillMaxWidth()
                        .background(palette.insetBg, RoundedCornerShape(10.dp))
                        .border(1.dp, palette.border, RoundedCornerShape(10.dp))
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    details.forEach { (label, text) ->
                        Column {
                            Text(label, color = palette.textMuted, fontSize = 11.sp)
                            SelectionContainer { Text(text, color = palette.textSecondary, fontSize = 12.sp) }
                        }
                    }
                }
            }
            if ((!isPlan || planText.isEmpty()) && approval.input != null) {
                Text(
                    approval.input.toString(),
                    color = palette.textSecondary,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 12.sp,
                    modifier = Modifier
                        .padding(top = 8.dp)
                        .fillMaxWidth()
                        .background(palette.insetBg, RoundedCornerShape(10.dp))
                        .border(1.dp, palette.border, RoundedCornerShape(10.dp))
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                )
            }
            val resolved = item.decision
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                actions.forEach { action ->
                    val primary = action.primary
                    val danger = action.danger
                    val background = when {
                        primary -> palette.accent
                        danger -> palette.dangerSoft
                        else -> palette.bgSurface
                    }
                    val contentColor = when {
                        primary -> Color.White
                        danger -> palette.dangerText
                        else -> palette.textPrimary
                    }
                    Box(
                        modifier = Modifier
                            .background(background, RoundedCornerShape(9.dp))
                            .border(1.dp, if (danger) palette.dangerBorder else if (primary) palette.accent else palette.borderStrong, RoundedCornerShape(9.dp))
                            .alpha(if (resolved != null) 0.5f else 1f)
                            .clickable(enabled = resolved == null) { onRespond(action.value) }
                            .padding(horizontal = 12.dp, vertical = 7.dp),
                    ) {
                        Text(action.label, color = contentColor, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    }
                }
            }
            if (resolved != null) {
                Text("已处理：${agentDecisionLabel(resolved)}", color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
            }
        }
    }
}

@Composable
fun CompactElicitationCard(
    item: AgentTimelineEntry,
    elicitation: AgentElicitationData,
    palette: CompactPalette,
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
            if (ok) localResolved = action else error = "提交失败，请重试"
        }
    }

    Surface(
        color = palette.bgSurface,
        border = BorderStroke(1.dp, palette.border),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("MCP 授权请求", color = palette.textPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                elicitation.serverName?.takeIf { it.isNotBlank() }?.let {
                    Text(it, color = palette.textMuted, fontSize = 12.sp)
                }
            }
            elicitation.message?.takeIf { it.isNotBlank() }?.let {
                Text(it, color = palette.textSecondary, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
            }
            if (elicitation.mode == "form") {
                fields.forEach { field ->
                    val label = field.title?.trim().orEmpty().ifBlank { field.name }
                    val title = label + if (field.required) " *" else ""
                    when (field.type) {
                        "boolean" -> Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().clickable(enabled = resolved.isNullOrEmpty() && !submitting) {
                                values[field.name] = !(values[field.name] == true)
                            }.padding(top = 6.dp),
                        ) {
                            Text(if (values[field.name] == true) "☑" else "☐", color = palette.accentText, fontSize = 15.sp)
                            Text(title, color = palette.textSecondary, fontSize = 13.sp, modifier = Modifier.padding(start = 6.dp))
                        }
                        "enum", "multiSelect" -> Column(modifier = Modifier.padding(top = 6.dp)) {
                            Text(title, color = palette.textMuted, fontSize = 12.sp)
                            field.options.orEmpty().forEach { option ->
                                val current = values[field.name]
                                val checked = if (field.type == "multiSelect") {
                                    (current as? List<*>)?.contains(option.value) == true
                                } else {
                                    current == option.value
                                }
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.fillMaxWidth().clickable(enabled = resolved.isNullOrEmpty() && !submitting) {
                                        if (field.type == "multiSelect") {
                                            val selected = (values[field.name] as? List<*>)?.filterIsInstance<String>().orEmpty().toMutableList()
                                            if (checked) selected.remove(option.value) else if (!selected.contains(option.value)) selected.add(option.value)
                                            values[field.name] = selected
                                        } else {
                                            values[field.name] = if (checked) "" else option.value
                                        }
                                    }.padding(vertical = 2.dp),
                                ) {
                                    Text(if (checked) "☑" else "☐", color = palette.accentText, fontSize = 14.sp)
                                    Text(option.label, color = palette.textSecondary, fontSize = 13.sp, modifier = Modifier.padding(start = 6.dp))
                                }
                            }
                        }
                        else -> Column(modifier = Modifier.padding(top = 6.dp)) {
                            Text(title, color = palette.textMuted, fontSize = 12.sp)
                            BasicTextField(
                                value = values[field.name]?.toString().orEmpty(),
                                onValueChange = { values[field.name] = it },
                                enabled = resolved.isNullOrEmpty() && !submitting,
                                textStyle = TextStyle(color = palette.textPrimary, fontSize = 13.sp),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 3.dp)
                                    .background(palette.insetBg, RoundedCornerShape(8.dp))
                                    .border(1.dp, palette.border, RoundedCornerShape(8.dp))
                                    .padding(horizontal = 8.dp, vertical = 6.dp),
                            )
                        }
                    }
                }
            }
            if (elicitation.mode == "url") {
                elicitation.url?.takeIf { it.isNotBlank() }?.let { url ->
                    Text(url, color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                    Text(
                        "打开链接",
                        color = palette.accentText,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(top = 4.dp).clickable {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                        },
                    )
                }
            }
            if (elicitation.mode == "unsupported") {
                Text("当前授权表单格式不受支持，只能拒绝或取消。", color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
            }
            error?.let { Text(it, color = palette.dangerText, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp)) }
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                listOf("接受" to "accept", "拒绝" to "decline", "取消" to "cancel").forEach { (label, action) ->
                    if (elicitation.mode == "unsupported" && action == "accept") return@forEach
                    val primary = action == "accept"
                    Box(
                        modifier = Modifier
                            .background(if (primary) palette.accent else palette.bgSurface, RoundedCornerShape(9.dp))
                            .border(1.dp, if (primary) palette.accent else palette.borderStrong, RoundedCornerShape(9.dp))
                            .alpha(if (!resolved.isNullOrEmpty() || submitting) 0.5f else 1f)
                            .clickable(enabled = resolved.isNullOrEmpty() && !submitting) { submit(action) }
                            .padding(horizontal = 12.dp, vertical = 7.dp),
                    ) {
                        Text(label, color = if (primary) Color.White else palette.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    }
                }
            }
            resolved?.takeIf { it.isNotBlank() }?.let {
                val label = when (it) { "accept" -> "接受"; "decline" -> "拒绝"; "cancel" -> "取消"; else -> it }
                Text("已提交：$label", color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
            }
        }
    }
}

@Composable
fun CompactNoticeCard(notice: AgentNoticeData, palette: CompactPalette) {
    val isError = notice.level == "error"
    val textColor = if (isError) palette.dangerText else palette.textPrimary
    Surface(
        color = if (isError) palette.dangerSoft else palette.bgSurface,
        border = BorderStroke(1.dp, if (isError) palette.dangerBorder else palette.border),
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
            Text(notice.text, color = textColor, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            if (!notice.details.isNullOrBlank()) {
                Text(notice.details, color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }
}

@Composable
fun CompactQuestionCard(
    item: AgentTimelineEntry,
    palette: CompactPalette,
    onAnswer: (List<AgentQuestionAnswer>) -> Unit,
) {
    val values = remember(item.id) { mutableStateMapOf<String, String>() }
    val submitted = item.submitted
    Surface(
        color = palette.bgSurface,
        border = BorderStroke(1.dp, palette.border),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text("需要你的回答", color = palette.textSecondary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
            item.questions.forEach { question ->
                CompactQuestionBlock(question, values, submitted, palette)
            }
            Box(
                modifier = Modifier
                    .padding(top = 10.dp)
                    .background(palette.accent, RoundedCornerShape(9.dp))
                    .alpha(if (submitted) 0.4f else 1f)
                    .clickable(enabled = !submitted) {
                        val answers = item.questions.map { question ->
                            val value = values[question.id].orEmpty().trim()
                            AgentQuestionAnswer(questionId = question.id, answers = if (value.isEmpty()) emptyList() else listOf(value))
                        }
                        onAnswer(answers)
                    }
                    .padding(horizontal = 12.dp, vertical = 7.dp),
            ) {
                Text("提交回答", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            }
            if (submitted) {
                Text("已提交", color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
            }
        }
    }
}

@Composable
private fun CompactQuestionBlock(
    question: AgentQuestion,
    values: MutableMap<String, String>,
    disabled: Boolean,
    palette: CompactPalette,
) {
    Column(modifier = Modifier.fillMaxWidth().padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (!question.header.isNullOrBlank()) {
            Text(question.header, color = palette.textMuted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        }
        Text(question.question, color = palette.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        val options = question.options.orEmpty()
        val current = values[question.id].orEmpty()
        val selected = current.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        options.forEachIndexed { index, option ->
            val isSelected = option in selected
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(if (isSelected) palette.accentSoft else Color.Transparent, RoundedCornerShape(10.dp))
                    .border(1.dp, if (isSelected) palette.accentStrong else palette.border, RoundedCornerShape(10.dp))
                    .alpha(if (disabled) 0.5f else 1f)
                    .clickable(enabled = !disabled) {
                        values[question.id] = if (question.multiSelect) {
                            val next = if (isSelected) selected - option else selected + option
                            next.joinToString(", ")
                        } else {
                            if (isSelected) "" else option
                        }
                    }
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(option, color = if (isSelected) palette.accentText else palette.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                val description = question.optionDescriptions?.getOrNull(index).orEmpty()
                if (description.isNotBlank()) {
                    Text(description, color = palette.textMuted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                }
            }
        }
        CompactTextField(
            value = current,
            onValueChange = { values[question.id] = it },
            placeholder = if (options.isEmpty()) "回答" else "或输入回答",
            palette = palette,
            disabled = disabled,
            secret = question.secret,
        )
    }
}

// ------------------------- 精简输入区 -------------------------

@Composable
fun CompactComposer(
    palette: CompactPalette,
    session: AgentSessionRecord,
    input: String,
    onInputChange: (String) -> Unit,
    attachments: List<AgentAttachment>,
    uploading: Boolean,
    onAddAttachment: () -> Unit,
    onRemoveAttachment: (AgentAttachment) -> Unit,
    queuedMessages: List<QueuedAgentMessage>,
    onSend: () -> Unit,
    onEnqueue: () -> Unit,
    onStop: () -> Unit,
    onSteer: (QueuedAgentMessage) -> Unit,
    onEditQueued: (QueuedAgentMessage, String) -> Unit,
    onRemoveQueued: (String) -> Unit,
    quotedSelection: String? = null,
    onClearQuote: () -> Unit = {},
    readOnly: Boolean = false,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(palette.bgCanvas)
            .imePadding()
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (compactStyleQuoteVisible(quotedSelection)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(palette.bgSurfaceRaised, RoundedCornerShape(12.dp))
                    .border(1.dp, palette.border, RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("引用", color = palette.textMuted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    Text(quotedSelection.orEmpty(), color = palette.textSecondary, fontSize = 13.sp, maxLines = 2)
                }
                Text("×", color = palette.textMuted, fontSize = 15.sp, modifier = Modifier.clickable { onClearQuote() }.padding(2.dp))
            }
        }
        if (queuedMessages.isNotEmpty()) {
            CompactQueueList(queuedMessages, palette, onSteer, onEditQueued, onRemoveQueued)
        }
        if (attachments.isNotEmpty()) {
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                attachments.forEach { attachment ->
                    val bitmap = rememberPreviewBitmap(attachment.previewDataUrl)
                    Row(
                        modifier = Modifier
                            .background(palette.bgSurfaceRaised, RoundedCornerShape(10.dp))
                            .border(1.dp, palette.border, RoundedCornerShape(10.dp))
                            .padding(start = 8.dp, end = 2.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        if (bitmap != null) {
                            Image(bitmap = bitmap, contentDescription = attachment.name, modifier = Modifier.size(24.dp))
                        } else {
                            Text("📎", fontSize = 12.sp)
                        }
                        Text(attachment.name, color = palette.textMuted, fontSize = 12.sp, maxLines = 1)
                        Text(
                            "×",
                            color = palette.textMuted,
                            fontSize = 14.sp,
                            modifier = Modifier.clickable { onRemoveAttachment(attachment) }.padding(horizontal = 4.dp),
                        )
                    }
                }
            }
        }
        if (uploading) {
            Text("正在上传附件…", color = palette.textMuted, fontSize = 12.sp)
        }
        val editable = !readOnly && session.state != "starting" && session.state != "exited"
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(palette.composerBg, RoundedCornerShape(14.dp))
                .border(1.dp, palette.borderStrong, RoundedCornerShape(14.dp))
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            CompactRoundButton(
                label = "＋",
                contentDescription = "添加附件",
                palette = palette,
                background = Color.Transparent,
                contentColor = palette.textMuted,
                enabled = !uploading && editable,
                size = 28.dp,
                fontSize = 17,
                onClick = onAddAttachment,
            )
            Box(modifier = Modifier.weight(1f)) {
                CompactTextField(
                    value = input,
                    onValueChange = onInputChange,
                    placeholder = when {
                        readOnly -> "当前为只读会话，无法发送消息"
                        session.state == "starting" -> "会话正在启动…"
                        session.state == "working" -> "代理执行中，回车加入队列"
                        else -> "输入消息，/ 打开命令面板"
                    },
                    palette = palette,
                    disabled = !editable,
                    singleLineLike = false,
                    multiLineMaxLines = 2,
                    backgroundColor = Color.Transparent,
                    borderColor = Color.Transparent,
                    contentPadding = 4.dp,
                    fontSize = 14,
                )
            }
            val canSend = editable && (input.isNotBlank() || attachments.isNotEmpty())
            if (session.state == "working") {
                CompactRoundButton(
                    label = "☰",
                    contentDescription = "加入队列",
                    palette = palette,
                    background = palette.accentSoft,
                    contentColor = palette.accentText,
                    enabled = canSend,
                    size = 28.dp,
                    fontSize = 12,
                    onClick = onEnqueue,
                )
                CompactRoundButton(
                    label = "■",
                    contentDescription = "停止代理回合",
                    palette = palette,
                    background = palette.hover,
                    contentColor = palette.textPrimary,
                    enabled = true,
                    size = 28.dp,
                    fontSize = 12,
                    onClick = onStop,
                )
            } else {
                CompactRoundButton(
                    label = "↑",
                    contentDescription = "发送代理消息",
                    palette = palette,
                    background = palette.accent,
                    contentColor = Color.White,
                    enabled = canSend && session.state == "idle",
                    size = 28.dp,
                    fontSize = 14,
                    onClick = onSend,
                )
            }
        }
    }
}

private fun compactStyleQuoteVisible(quote: String?): Boolean = !quote.isNullOrBlank()

@Composable
private fun CompactQueueList(
    messages: List<QueuedAgentMessage>,
    palette: CompactPalette,
    onSteer: (QueuedAgentMessage) -> Unit,
    onEditQueued: (QueuedAgentMessage, String) -> Unit,
    onRemoveQueued: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        messages.forEach { message ->
            var editing by remember(message.id) { mutableStateOf(false) }
            var draft by remember(message.id) { mutableStateOf(message.text) }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.Transparent, RoundedCornerShape(10.dp))
                    .border(1.dp, palette.border, RoundedCornerShape(10.dp))
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                if (editing) {
                    CompactTextField(
                        value = draft,
                        onValueChange = { draft = it },
                        placeholder = "编辑排队消息",
                        palette = palette,
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        Text(
                            "取消",
                            color = palette.textMuted,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.clickable { draft = message.text; editing = false }.padding(6.dp),
                        )
                        Text(
                            "保存",
                            color = palette.accentText,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .alpha(if (draft.isBlank()) 0.4f else 1f)
                                .clickable(enabled = draft.isNotBlank()) {
                                    onEditQueued(message, draft.trim())
                                    editing = false
                                }
                                .padding(6.dp),
                        )
                    }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(message.text.ifBlank { "（附件）" }, color = palette.textPrimary, fontSize = 12.sp)
                            if (message.attachments.isNotEmpty()) {
                                Text("附件：${message.attachments.joinToString("、") { it.name }}", color = palette.textMuted, fontSize = 11.sp)
                            }
                        }
                        Text("立即发送", color = palette.accentText, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable { onSteer(message) })
                        Text("编辑", color = palette.accentText, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable { draft = message.text; editing = true })
                        Text("×", color = palette.textMuted, fontSize = 14.sp, modifier = Modifier.clickable { onRemoveQueued(message.id) })
                    }
                }
            }
        }
    }
}

@Composable
fun CompactRoundButton(
    label: String,
    contentDescription: String,
    palette: CompactPalette,
    background: Color,
    contentColor: Color,
    enabled: Boolean,
    size: Dp = 32.dp,
    fontSize: Int = 15,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .size(size)
            .background(background, CircleShape)
            .alpha(if (enabled) 1f else 0.4f)
            .clickable(enabled = enabled) { onClick() },
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = contentColor, fontSize = fontSize.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
fun CompactTextField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    palette: CompactPalette,
    disabled: Boolean = false,
    secret: Boolean = false,
    singleLineLike: Boolean = true,
    backgroundColor: Color = palette.insetBg,
    borderColor: Color = palette.borderStrong,
    contentPadding: Dp = 8.dp,
    fontSize: Int = 14,
    multiLineMaxLines: Int = 8,
) {
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = !disabled,
        singleLine = singleLineLike,
        maxLines = if (singleLineLike) 1 else multiLineMaxLines,
        textStyle = TextStyle(color = palette.textPrimary, fontSize = fontSize.sp, lineHeight = (fontSize + 5).sp),
        cursorBrush = SolidColor(palette.accent),
        visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = if (secret) KeyboardOptions(keyboardType = KeyboardType.Password) else KeyboardOptions.Default,
        modifier = Modifier.fillMaxWidth(),
        decorationBox = { innerTextField ->
            val shape = RoundedCornerShape(if (backgroundColor == Color.Transparent) 0.dp else 9.dp)
            var boxModifier = Modifier.fillMaxWidth().background(backgroundColor, shape)
            if (borderColor != Color.Transparent) {
                boxModifier = boxModifier.border(1.dp, borderColor, shape)
            }
            Box(modifier = boxModifier.padding(contentPadding)) {
                if (value.isEmpty()) {
                    Text(placeholder, color = palette.textDim, fontSize = fontSize.sp)
                }
                innerTextField()
            }
        },
    )
}

// ------------------------- 精简顶部控制条 -------------------------

@Composable
fun CompactControlBar(viewModel: TaskAIViewModel, session: AgentSessionRecord, palette: CompactPalette) {
    var modelMenu by remember { mutableStateOf(false) }
    var permissionMenu by remember { mutableStateOf(false) }
    val models = session.info.models.orEmpty()
    val currentModel = models.firstOrNull { it.value == session.info.model || it.resolvedModel == session.info.model }
    val efforts = currentModel?.effortLevels.orEmpty()
    val effortLabel = efforts.firstOrNull { it.value == session.info.effort }?.value?.takeIf { it.isNotBlank() } ?: "默认"
    val modelLabel = currentModel?.displayName ?: session.info.model?.takeIf { it.isNotBlank() } ?: "默认模型"
    val mood = compactAvatarMood(session)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(palette.bgCanvas)
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        CompactAvatar(seed = compactAvatarSeed(session), mood = mood, size = 28.dp)
        Text(agentSessionStatusLabel(session), color = palette.textMuted, fontSize = 12.sp, maxLines = 1, modifier = Modifier.weight(1f))
        Box {
            Text(
                if (efforts.isNotEmpty()) "$modelLabel · $effortLabel" else modelLabel,
                color = palette.textMuted,
                fontSize = 12.sp,
                maxLines = 1,
                modifier = Modifier
                    .clickable(enabled = models.isNotEmpty() && session.state == "idle" && !session.readOnly) { modelMenu = true }
                    .padding(horizontal = 8.dp, vertical = 5.dp),
            )
            DropdownMenu(
                expanded = modelMenu,
                onDismissRequest = { modelMenu = false }) {
                models.forEach { model ->
                    DropdownMenuItem(
                        text = {
                            Column {
                                Text(
                                    model.displayName.ifBlank { model.value },
                                    color = if (model.value == currentModel?.value) palette.accentText else palette.textPrimary,
                                    fontWeight = if (model.value == currentModel?.value) FontWeight.Bold else FontWeight.Normal,
                                )
                                if (!model.description.isNullOrBlank()) {
                                    Text(model.description, color = palette.textMuted, fontSize = 11.sp)
                                }
                            }
                        },
                        onClick = {
                            modelMenu = false
                            viewModel.setAgentModel(session, model.value)
                        },
                    )
                }
                if (efforts.isNotEmpty()) {
                    DropdownMenuItem(text = { Text("思考等级", color = palette.textMuted, fontSize = 12.sp) }, onClick = {}, enabled = false)
                    efforts.forEach { level ->
                        DropdownMenuItem(
                            text = {
                                Text(
                                    level.value.ifBlank { "默认" },
                                    color = if (level.value == session.info.effort) palette.accentText else palette.textPrimary,
                                )
                            },
                            onClick = {
                                modelMenu = false
                                viewModel.setAgentEffort(session, level.value)
                            },
                        )
                    }
                }
            }
        }
        val permissionModes = agentPermissionModeOptions(session.info.agent)
        if (permissionModes.isNotEmpty()) {
            Box {
                Text(
                    agentPermissionModeLabel(session.info.agent, session.info.mode),
                    color = palette.textMuted,
                    fontSize = 12.sp,
                    modifier = Modifier
                        .clickable(enabled = !session.readOnly) { permissionMenu = true }
                        .padding(horizontal = 8.dp, vertical = 5.dp),
                )
                DropdownMenu(expanded = permissionMenu, onDismissRequest = { permissionMenu = false }) {
                    permissionModes.forEach { option ->
                        DropdownMenuItem(
                            text = {
                                Column {
                                    Text((if (session.info.mode == option.value) "✓ " else "") + option.label, color = palette.textPrimary)
                                    if (option.description.isNotBlank()) {
                                        Text(option.description, color = palette.textMuted, fontSize = 11.sp)
                                    }
                                }
                            },
                            onClick = {
                                permissionMenu = false
                                viewModel.setAgentPermissionMode(session, option.value)
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun CompactImagePreviewDialog(attachment: AgentAttachment?, onDismiss: () -> Unit) {
    if (attachment == null) return
    val bitmap = rememberPreviewBitmap(attachment.previewDataUrl)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(attachment.name) },
        text = {
            if (bitmap != null) {
                Image(bitmap = bitmap, contentDescription = attachment.name, modifier = Modifier.fillMaxWidth())
            } else {
                Text("图片无法预览")
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
    )
}


@Composable
fun AgentTaskPanel(tasks: List<AgentTaskEntry>, palette: CompactPalette?, canStop: Boolean = false, onStop: (String) -> Unit) {
    if (tasks.isEmpty()) return
    var collapsed by remember { mutableStateOf(false) }
    val running = tasks.count { it.status == "pending" || it.status == "running" || it.status == "stopping" }
    val completed = tasks.count { it.status == "completed" }
    val background = palette?.bgSurface ?: MaterialTheme.colorScheme.surface
    val textPrimary = palette?.textPrimary ?: MaterialTheme.colorScheme.onSurface
    val textMuted = palette?.textMuted ?: MaterialTheme.colorScheme.onSurfaceVariant
    val border = palette?.border ?: MaterialTheme.colorScheme.outline
    val dangerText = palette?.dangerText ?: MaterialTheme.colorScheme.error
    Column(modifier = Modifier.fillMaxWidth().background(background).padding(horizontal = 12.dp, vertical = 4.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().clickable { collapsed = !collapsed },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(if (collapsed) "▶" else "▼", color = textMuted, fontSize = 11.sp)
            Text("后台任务", color = textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 4.dp))
            Text("运行中 $running", color = textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 8.dp))
            Text("完成 $completed", color = textMuted, fontSize = 12.sp, modifier = Modifier.padding(start = 6.dp))
        }
        if (!collapsed) {
            val task = tasks.last()
            Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.padding(top = 4.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().border(1.dp, border, RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            task.description?.takeIf { it.isNotBlank() } ?: task.id,
                            color = textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                        )
                        val details = buildList {
                            task.subagentType?.takeIf { it.isNotBlank() }?.let { add(it) }
                            add(agentTaskStatusLabel(task.status))
                            task.summary?.takeIf { it.isNotBlank() }?.let { add(it) }
                            task.error?.takeIf { it.isNotBlank() }?.let { add(it) }
                            task.lastToolName?.takeIf { it.isNotBlank() }?.let { add("最近：$it") }
                            task.durationMs?.let { add("${it / 1000} 秒") }
                        }.joinToString(" · ")
                        if (details.isNotBlank()) {
                            Text(details, color = if (task.status == "failed") dangerText else textMuted, fontSize = 11.sp, maxLines = 2)
                        }
                    }
                    if (canStop && task.stoppable && (task.status == "running" || task.status == "pending" || task.status == "stopping")) {
                        TextButton(onClick = { onStop(task.id) }, enabled = task.status != "stopping") {
                            Text(if (task.status == "stopping") "停止中…" else "停止", fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }
}

private fun agentTaskStatusLabel(status: String?): String = when (status) {
    "pending" -> "等待中"
    "running" -> "运行中"
    "stopping" -> "停止中"
    "completed" -> "已完成"
    "failed" -> "失败"
    "stopped" -> "已停止"
    else -> status ?: "运行中"
}
