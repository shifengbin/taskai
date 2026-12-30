package com.taskai.remote.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.taskai.remote.state.TaskAIViewModel
import com.taskai.remote.totp.TOTP_PERIOD_SECONDS
import com.taskai.remote.totp.decodeTotpSecret
import com.taskai.remote.totp.parseTotpBindingInput
import com.taskai.remote.totp.totpCodeAtStep
import com.taskai.remote.totp.totpStepAt
import kotlinx.coroutines.delay

/** 本机 TOTP 绑定对话框：扫码或粘贴密钥、展示验证码供 PC 确认、保存或移除绑定。 */
@Composable
fun TotpBindDialog(viewModel: TaskAIViewModel, onDismiss: () -> Unit) {
    val binding by viewModel.totpBinding.collectAsStateWithLifecycle()
    val serverUrl by viewModel.serverUrl.collectAsStateWithLifecycle()
    var rebinding by remember { mutableStateOf(false) }
    var pendingSecret by remember { mutableStateOf<String?>(null) }
    var pasteText by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var confirmRemove by remember { mutableStateOf(false) }
    var nowSeconds by remember { mutableStateOf(System.currentTimeMillis() / 1000L) }

    val showBound = binding != null && !rebinding

    DisposableEffect(viewModel) {
        viewModel.setTotpBindingDialogOpen(true)
        onDispose { viewModel.setTotpBindingDialogOpen(false) }
    }

    LaunchedEffect(pendingSecret) {
        if (pendingSecret == null) return@LaunchedEffect
        while (true) {
            nowSeconds = System.currentTimeMillis() / 1000L
            delay(1000)
        }
    }

    val scanLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val contents = result.contents
        if (contents.isNullOrBlank()) return@rememberLauncherForActivityResult
        try {
            pendingSecret = parseTotpBindingInput(contents).secret
            pasteText = ""
            error = ""
        } catch (parseError: IllegalArgumentException) {
            pendingSecret = null
            error = parseError.message ?: "不是有效的 TOTP 二维码"
        }
    }

    fun startScan() {
        error = ""
        val options = ScanOptions()
            .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt("扫描 PC 设置页的 TOTP 二维码")
            .setBeepEnabled(false)
            .setOrientationLocked(true)
            .setBarcodeImageEnabled(false)
        scanLauncher.launch(options)
    }

    fun applyInput(raw: String) {
        try {
            pendingSecret = parseTotpBindingInput(raw).secret
            error = ""
        } catch (parseError: IllegalArgumentException) {
            pendingSecret = null
            error = parseError.message ?: "TOTP 密钥格式不正确"
        }
    }

    val pendingCode = pendingSecret?.let { secret ->
        decodeTotpSecret(secret)?.let { bytes ->
            totpCodeAtStep(bytes, totpStepAt(nowSeconds))
        }
    }
    val remainingSeconds = (TOTP_PERIOD_SECONDS - nowSeconds % TOTP_PERIOD_SECONDS)
        .coerceIn(1L, TOTP_PERIOD_SECONDS)

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("本机 TOTP 绑定", fontWeight = FontWeight.Bold) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                when {
                    showBound -> {
                        Text("已绑定本机 TOTP，登录时将自动生成验证码。")
                        Text(
                            "服务器：$serverUrl",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            "密钥使用 Android Keystore 加密保存在本机，退出登录后仍保留。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        TextButton(onClick = { confirmRemove = true }) {
                            Text("移除本机 TOTP 绑定", color = MaterialTheme.colorScheme.error)
                        }
                    }
                    pendingSecret != null -> {
                        Text(
                            "请在 PC 的“确认绑定”框输入以下 6 位验证码：",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            pendingCode ?: "------",
                            style = MaterialTheme.typography.headlineMedium,
                            fontWeight = FontWeight.Bold,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Text(
                            "${remainingSeconds} 秒后刷新",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Text(
                            "PC 点“确认绑定”成功后，再点击下方“我已确认，完成绑定”。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    else -> {
                        Text(
                            "在 PC 设置页点击“生成 TOTP 二维码”，用下面的按钮扫描，或粘贴二维码下方的 otpauth 链接/手动密钥。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Button(onClick = { startScan() }, modifier = Modifier.fillMaxWidth()) {
                            Text("扫描 PC 上的二维码")
                        }
                        OutlinedTextField(
                            value = pasteText,
                            onValueChange = { pasteText = it },
                            label = { Text("otpauth 链接或手动密钥") },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Button(
                            onClick = { applyInput(pasteText) },
                            enabled = pasteText.isNotBlank(),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("解析密钥")
                        }
                    }
                }
                ErrorBanner(error)
            }
        },
        confirmButton = {
            when {
                showBound -> TextButton(onClick = onDismiss) { Text("关闭") }
                pendingSecret != null -> Button(onClick = {
                    val secret = pendingSecret ?: return@Button
                    val saved = viewModel.saveTOTPBinding(secret, totpStepAt(nowSeconds))
                    if (saved) {
                        pendingSecret = null
                        rebinding = false
                        pasteText = ""
                        error = ""
                    } else {
                        error = "保存失败，请重试"
                    }
                }) { Text("我已确认，完成绑定") }
                else -> TextButton(onClick = onDismiss) { Text("取消") }
            }
        },
        dismissButton = {
            when {
                showBound -> TextButton(
                    onClick = {
                        rebinding = true
                        pendingSecret = null
                        pasteText = ""
                        error = ""
                    },
                ) { Text("重新绑定") }
                pendingSecret != null -> TextButton(
                    onClick = {
                        pendingSecret = null
                        error = ""
                    },
                ) { Text("取消") }
                else -> {}
            }
        },
    )

    if (confirmRemove) {
        ConfirmDialog(
            title = "移除本机 TOTP 绑定",
            message = "移除后登录时需要手动输入 TOTP 验证码，确定移除吗？",
            confirmText = "移除",
            destructive = true,
            onConfirm = {
                viewModel.removeTOTPBinding()
                confirmRemove = false
                rebinding = false
                error = ""
            },
            onDismiss = { confirmRemove = false },
        )
    }
}
