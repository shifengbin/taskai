package com.taskai.remote.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** 会话界面样式的单选卡片，用于首次启动选择框和设置页。 */
@Composable
fun AgentChatStyleCards(
    value: String,
    disabled: Boolean = false,
    onSelect: (String) -> Unit,
) {
    val options = listOf(
        "detailed" to ("详细" to "卡片式展示，完整信息"),
        "compact" to ("精简" to "对话式展示，简洁轻量"),
    )
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        options.forEach { (style, info) ->
            val selected = value == style
            val borderColor = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
            val background = if (selected) MaterialTheme.colorScheme.primary.copy(alpha = 0.08f) else MaterialTheme.colorScheme.surface
            Surface(
                color = background,
                border = BorderStroke(2.dp, borderColor),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier
                    .weight(1f)
                    .alpha(if (disabled) 0.6f else 1f)
                    .clickable(enabled = !disabled) { onSelect(style) },
            ) {
                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    AgentChatStylePreview(style)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            info.first,
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            info.second,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

/** 静态缩略示意图，仅用主题变量绘制，不渲染真实聊天组件。 */
@Composable
fun AgentChatStylePreview(style: String) {
    val outline = MaterialTheme.colorScheme.outline
    val surfaceVariant = MaterialTheme.colorScheme.surfaceVariant
    val ink = MaterialTheme.colorScheme.onSurface
    val primary = MaterialTheme.colorScheme.primary
    val violet = Color(0xFF8B5CF6)
    val error = MaterialTheme.colorScheme.error

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .height(138.dp)
            .background(surfaceVariant.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
            .border(1.dp, outline.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
            .padding(8.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        // 顶栏缩略图
        Row(
            modifier = Modifier.fillMaxWidth().padding(bottom = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Box(modifier = Modifier.size(7.dp).background(primary, CircleShape))
            Box(modifier = Modifier.width(46.dp).height(5.dp).background(ink.copy(alpha = 0.3f), RoundedCornerShape(50)))
            Spacer(Modifier.weight(1f))
            Box(modifier = Modifier.width(24.dp).height(6.dp).background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50)))
            Box(modifier = Modifier.width(16.dp).height(6.dp).background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50)))
        }
        if (style == "compact") {
            // 右侧用户气泡
            Column(
                modifier = Modifier
                    .align(Alignment.End)
                    .fillMaxWidth(0.55f)
                    .background(primary.copy(alpha = 0.15f), RoundedCornerShape(12.dp))
                    .padding(horizontal = 8.dp, vertical = 5.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box(modifier = Modifier.fillMaxWidth().height(5.dp).background(primary.copy(alpha = 0.4f), RoundedCornerShape(50)))
                Box(modifier = Modifier.fillMaxWidth(0.65f).height(5.dp).background(primary.copy(alpha = 0.4f), RoundedCornerShape(50)))
            }
            Column(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 2.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box(modifier = Modifier.fillMaxWidth().height(5.dp).background(ink.copy(alpha = 0.18f), RoundedCornerShape(50)))
                Box(modifier = Modifier.fillMaxWidth(0.85f).height(5.dp).background(ink.copy(alpha = 0.18f), RoundedCornerShape(50)))
                Box(modifier = Modifier.fillMaxWidth(0.5f).height(5.dp).background(ink.copy(alpha = 0.18f), RoundedCornerShape(50)))
            }
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(modifier = Modifier.size(6.dp).border(1.dp, outline, CircleShape))
                Box(modifier = Modifier.width(28.dp).height(4.dp).background(ink.copy(alpha = 0.2f), RoundedCornerShape(50)))
                Box(modifier = Modifier.weight(1f).height(4.dp).background(ink.copy(alpha = 0.1f), RoundedCornerShape(50)))
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50))
                    .border(1.dp, outline.copy(alpha = 0.5f), RoundedCornerShape(50))
                    .padding(horizontal = 8.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(modifier = Modifier.weight(1f).height(5.dp).background(ink.copy(alpha = 0.15f), RoundedCornerShape(50)))
                Box(modifier = Modifier.size(9.dp).background(primary, CircleShape))
            }
        } else {
            // 右侧用户消息卡片
            Column(
                modifier = Modifier
                    .align(Alignment.End)
                    .fillMaxWidth(0.66f)
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(8.dp))
                    .border(1.5.dp, outline, RoundedCornerShape(8.dp))
                    .padding(horizontal = 6.dp, vertical = 4.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box(modifier = Modifier.fillMaxWidth().height(5.dp).background(ink.copy(alpha = 0.28f), RoundedCornerShape(50)))
                Box(modifier = Modifier.fillMaxWidth(0.65f).height(5.dp).background(ink.copy(alpha = 0.28f), RoundedCornerShape(50)))
            }
            Column(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box(modifier = Modifier.fillMaxWidth().height(5.dp).background(ink.copy(alpha = 0.15f), RoundedCornerShape(50)))
                Box(modifier = Modifier.fillMaxWidth(0.8f).height(5.dp).background(ink.copy(alpha = 0.15f), RoundedCornerShape(50)))
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(8.dp))
                    .border(1.5.dp, outline, RoundedCornerShape(8.dp))
                    .padding(horizontal = 6.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(modifier = Modifier.size(6.dp).background(violet, CircleShape))
                Box(modifier = Modifier.weight(1f).height(5.dp).background(ink.copy(alpha = 0.2f), RoundedCornerShape(50)))
                Box(modifier = Modifier.width(16.dp).height(5.dp).background(ink.copy(alpha = 0.3f), RoundedCornerShape(50)))
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(8.dp))
                    .border(1.5.dp, outline, RoundedCornerShape(8.dp))
                    .padding(horizontal = 6.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(modifier = Modifier.width(28.dp).height(5.dp).background(primary.copy(alpha = 0.6f), RoundedCornerShape(50)))
                Box(modifier = Modifier.weight(1f).height(5.dp).background(ink.copy(alpha = 0.15f), RoundedCornerShape(50)))
                Box(modifier = Modifier.width(12.dp).height(5.dp).background(error.copy(alpha = 0.5f), RoundedCornerShape(50)))
            }
        }
    }
}
