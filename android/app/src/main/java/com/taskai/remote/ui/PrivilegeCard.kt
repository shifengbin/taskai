package com.taskai.remote.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.taskai.remote.model.AgentTimelineEntry
import kotlinx.coroutines.launch

/** 聊天流中的管理员授权卡片；密码只保存在卡片局部状态，提交或取消后立即清空。 */
@Composable
fun PrivilegeCard(
    item: AgentTimelineEntry,
    contextLabel: String,
    onRespond: suspend (password: String, cancelled: Boolean) -> Boolean,
) {
    val request = item.privilege ?: return
    var password by remember(item.id) { mutableStateOf("") }
    var submitting by remember(item.id) { mutableStateOf(false) }
    var error by remember(item.id) { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    fun submit(cancelled: Boolean) {
        if (submitting) return
        val value = if (cancelled) "" else password
        password = ""
        error = ""
        submitting = true
        scope.launch {
            val succeeded = onRespond(value, cancelled)
            if (!succeeded) {
                error = "授权提交失败，请重试"
            }
            submitting = false
        }
    }

    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
        border = BorderStroke(2.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)),
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text("需要管理员授权", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
            if (contextLabel.isNotBlank()) {
                Text(
                    contextLabel,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            Text(
                request.message.ifBlank { "请输入系统登录密码以授权执行命令" },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
            Text(
                "将要执行的命令",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp),
            )
            Text(
                request.command,
                fontFamily = FontFamily.Monospace,
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 3.dp)
                    .padding(horizontal = 6.dp, vertical = 4.dp),
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("系统登录密码") },
                singleLine = true,
                enabled = !submitting,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            )
            if (request.error.isNotBlank()) {
                Text(request.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 6.dp))
            }
            if (error.isNotBlank()) {
                Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 6.dp))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                Button(onClick = { submit(false) }, enabled = !submitting && password.isNotEmpty()) {
                    Text(if (submitting) "正在提交…" else "授权")
                }
                TextButton(onClick = { submit(true) }, enabled = !submitting) { Text("取消") }
            }
        }
    }
}

/** 精简样式聊天流中的管理员授权卡片。 */
@Composable
fun CompactPrivilegeCard(
    item: AgentTimelineEntry,
    contextLabel: String,
    palette: CompactPalette,
    onRespond: suspend (password: String, cancelled: Boolean) -> Boolean,
) {
    val request = item.privilege ?: return
    var password by remember(item.id) { mutableStateOf("") }
    var submitting by remember(item.id) { mutableStateOf(false) }
    var error by remember(item.id) { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    fun submit(cancelled: Boolean) {
        if (submitting) return
        val value = if (cancelled) "" else password
        password = ""
        error = ""
        submitting = true
        scope.launch {
            val succeeded = onRespond(value, cancelled)
            if (!succeeded) {
                error = "授权提交失败，请重试"
            }
            submitting = false
        }
    }

    Surface(
        color = palette.bgSurface,
        border = BorderStroke(1.dp, palette.border),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("需要管理员授权", color = palette.textSecondary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
            if (contextLabel.isNotBlank()) {
                Text(contextLabel, color = palette.textMuted, fontSize = 12.sp)
            }
            Text(
                request.message.ifBlank { "请输入系统登录密码以授权执行命令" },
                color = palette.textSecondary,
                fontSize = 13.sp,
            )
            Text("将要执行的命令", color = palette.textMuted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(request.command, color = palette.textPrimary, fontSize = 13.sp, fontFamily = FontFamily.Monospace)
            CompactTextField(
                value = password,
                onValueChange = { password = it },
                placeholder = "系统登录密码",
                palette = palette,
                disabled = submitting,
                secret = true,
            )
            if (request.error.isNotBlank()) {
                Text(request.error, color = palette.dangerText, fontSize = 12.sp)
            }
            if (error.isNotBlank()) {
                Text(error, color = palette.dangerText, fontSize = 12.sp)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(
                    modifier = Modifier
                        .background(palette.accent, RoundedCornerShape(9.dp))
                        .clickable(enabled = !submitting && password.isNotEmpty()) { submit(false) }
                        .padding(horizontal = 12.dp, vertical = 7.dp),
                ) {
                    Text(if (submitting) "正在提交…" else "授权", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }
                TextButton(onClick = { submit(true) }, enabled = !submitting) { Text("取消", color = palette.textSecondary) }
            }
        }
    }
}
