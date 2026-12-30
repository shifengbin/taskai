package com.taskai.remote.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.taskai.remote.state.TaskAIViewModel
import com.taskai.remote.totp.TOTP_DIGITS

/** 原生 TaskAI 登录页：密码、自动或手动 TOTP、记住密码和本机 TOTP 绑定入口。 */
@Composable
fun LoginScreen(viewModel: TaskAIViewModel, onBackToEntry: () -> Unit) {
    val busy by viewModel.loginBusy.collectAsStateWithLifecycle()
    val error by viewModel.loginError.collectAsStateWithLifecycle()
    val serverUrl by viewModel.serverUrl.collectAsStateWithLifecycle()
    val totpBinding by viewModel.totpBinding.collectAsStateWithLifecycle()
    val savedPassword = remember { viewModel.savedAdminPassword() }
    var password by remember { mutableStateOf(savedPassword) }
    var totp by remember { mutableStateOf("") }
    var manualTOTP by remember { mutableStateOf(false) }
    var rememberPassword by remember { mutableStateOf(savedPassword.isNotEmpty()) }
    var showTotpBindDialog by remember { mutableStateOf(false) }
    val autoTOTP = totpBinding != null && !manualTOTP
    val showTOTPHint = error.isNotBlank() && totpBinding != null &&
        (error.contains("验证码") || error.contains("账号") || error.contains("登录已失效"))

    if (showTotpBindDialog) {
        TotpBindDialog(viewModel) { showTotpBindDialog = false }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 48.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("登录 TaskAI", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(
            if (autoTOTP) "输入管理员密码，应用会自动生成 TOTP 验证码。" else "输入管理员密码和手机验证器中的 6 位验证码。",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(serverUrl, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("管理员密码") },
            singleLine = true,
            enabled = !busy,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = rememberPassword, enabled = !busy, onCheckedChange = { rememberPassword = it })
            Text("记住密码")
        }
        if (autoTOTP) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(
                    "已绑定本机 TOTP，自动生成验证码",
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyMedium,
                )
                TextButton(onClick = { manualTOTP = true }, enabled = !busy) {
                    Text("改用验证码手输")
                }
            }
        } else {
            OutlinedTextField(
                value = totp,
                onValueChange = { value -> totp = value.filter { it.isDigit() }.take(TOTP_DIGITS) },
                label = { Text("TOTP 验证码") },
                singleLine = true,
                enabled = !busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                textStyle = MaterialTheme.typography.titleMedium.copy(textAlign = TextAlign.Center),
                modifier = Modifier.fillMaxWidth(),
            )
            if (totpBinding != null) {
                TextButton(onClick = { manualTOTP = false }, enabled = !busy) {
                    Text("改回自动生成")
                }
            }
        }
        if (totpBinding != null) {
            TextButton(onClick = { showTotpBindDialog = true }, enabled = !busy) {
                Text("管理本机 TOTP 绑定")
            }
        } else {
            TextButton(onClick = { showTotpBindDialog = true }, enabled = !busy) {
                Text("绑定本机 TOTP（扫码 / 粘贴密钥）")
            }
        }
        ErrorBanner(error)
        if (showTOTPHint) {
            Text(
                "如果 PC 重新绑定过 TOTP，请点击“管理本机 TOTP 绑定”重新绑定；若仍提示验证码错误，请检查手机时间，或等待 30 秒后再试。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Button(
            onClick = { viewModel.login(password, if (autoTOTP) "" else totp, rememberPassword) },
            enabled = !busy && password.isNotEmpty() && (autoTOTP || totp.length == TOTP_DIGITS),
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (busy) {
                CircularProgressIndicator(modifier = Modifier.height(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
            }
            Spacer(Modifier.height(0.dp))
            Text(if (busy) "正在登录…" else "登录")
        }
        TextButton(onClick = onBackToEntry, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text("更换服务器地址")
        }
    }
}
