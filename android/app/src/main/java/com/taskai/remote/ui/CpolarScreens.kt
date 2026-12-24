package com.taskai.remote.ui

import androidx.activity.compose.BackHandler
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.taskai.remote.cpolar.Channel
import com.taskai.remote.cpolar.ChannelProtocol
import com.taskai.remote.cpolar.ChannelStatus

/** cpolar 登录、隧道列表和手动地址入口的原生界面。 */
@Composable
fun CpolarFlow(viewModel: CpolarViewModel, onConnected: (String) -> Unit) {
    val screen by viewModel.screen.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) {
        viewModel.connections.collect { url -> onConnected(url) }
    }

    BackHandler(enabled = screen == CpolarScreen.MANUAL) {
        viewModel.showCpolarLogin()
    }

    when (screen) {
        CpolarScreen.LOGIN -> CpolarLoginScreen(viewModel)
        CpolarScreen.CHANNELS -> CpolarChannelsScreen(viewModel)
        CpolarScreen.MANUAL -> ManualUrlScreen(viewModel)
    }
}

@Composable
private fun CpolarLoginScreen(viewModel: CpolarViewModel) {
    val email by viewModel.email.collectAsStateWithLifecycle()
    val password by viewModel.password.collectAsStateWithLifecycle()
    val rememberSession by viewModel.rememberSession.collectAsStateWithLifecycle()
    val rememberPassword by viewModel.rememberPassword.collectAsStateWithLifecycle()
    val busy by viewModel.loginBusy.collectAsStateWithLifecycle()
    val status by viewModel.loginStatus.collectAsStateWithLifecycle()
    val error by viewModel.loginError.collectAsStateWithLifecycle()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 40.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("连接 TaskAI", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        Text(
            "使用 cpolar 账号登录读取穿透隧道，点击隧道“连接”后进入 TaskAI 登录流程。",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = email,
            onValueChange = viewModel::updateEmail,
            label = { Text("cpolar 邮箱地址") },
            singleLine = true,
            enabled = !busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = password,
            onValueChange = viewModel::updatePassword,
            label = { Text("cpolar 密码") },
            singleLine = true,
            enabled = !busy,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = rememberSession, enabled = !busy, onCheckedChange = viewModel::updateRememberSession)
            Text("保持 cpolar 登录状态")
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = rememberPassword, enabled = !busy, onCheckedChange = viewModel::updateRememberPassword)
            Text("记住密码（下次自动登录 cpolar）")
        }
        Button(onClick = viewModel::submitCpolarLogin, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            if (busy) {
                CircularProgressIndicator(modifier = Modifier.height(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                Spacer(Modifier.height(0.dp))
            }
            Text(if (busy) "正在登录…" else "登录并读取隧道")
        }
        OutlinedButton(onClick = viewModel::showManualUrlView, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text("手动输入服务器地址")
        }
        if (status.isNotBlank()) {
            Text(status, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ErrorBanner(error)
    }
}

@Composable
private fun CpolarChannelsScreen(viewModel: CpolarViewModel) {
    val channels by viewModel.channels.collectAsStateWithLifecycle()
    val email by viewModel.channelEmail.collectAsStateWithLifecycle()
    val statusText by viewModel.channelStatusText.collectAsStateWithLifecycle()
    val loading by viewModel.channelsLoading.collectAsStateWithLifecycle()

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("cpolar 穿透隧道", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = viewModel::loadChannels, enabled = !loading) { Text("刷新") }
            TextButton(onClick = viewModel::logoutCpolar) { Text("退出") }
        }
        Text("cpolar 账号：$email", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(statusText, color = MaterialTheme.colorScheme.onSurfaceVariant)
        androidx.compose.foundation.lazy.LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(channels.size) { index ->
                val channel = channels[index]
                ChannelCard(channel) { viewModel.connectChannel(channel) }
            }
        }
        OutlinedButton(onClick = viewModel::showManualUrlView, modifier = Modifier.fillMaxWidth()) {
            Text("手动输入服务器地址")
        }
    }
}

@Composable
private fun ChannelCard(channel: Channel, onConnect: () -> Unit) {
    val connectable = channel.connectableUrl
    SectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                channel.name.ifBlank { "未命名隧道" },
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
            Text(
                channelStatusLabel(channel.status),
                color = channelStatusColor(channel.status),
                style = MaterialTheme.typography.labelMedium,
            )
        }
        Spacer(Modifier.height(4.dp))
        Text("协议：${channel.protocol.name}", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text("公网地址：${channel.displayAddress}", color = MaterialTheme.colorScheme.onSurfaceVariant)
        val taskaiTag = if (isTaskaiPort(channel)) "（TaskAI）" else ""
        Text("本地地址：${channel.localAddress ?: "-"}$taskaiTag", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(8.dp))
        if (connectable != null) {
            Button(onClick = onConnect, modifier = Modifier.fillMaxWidth()) { Text("连接") }
        } else {
            OutlinedButton(onClick = {}, enabled = false, modifier = Modifier.fillMaxWidth()) {
                Text(if (channel.protocol == ChannelProtocol.TCP) "TCP 隧道不支持网页连接" else "缺少公网地址")
            }
        }
    }
}

private fun isTaskaiPort(channel: Channel): Boolean = channel.localAddress?.endsWith(":18766") == true

private fun channelStatusLabel(status: ChannelStatus): String = when (status) {
    ChannelStatus.ONLINE -> "在线"
    ChannelStatus.OFFLINE -> "离线"
    ChannelStatus.UNKNOWN -> "状态未知"
}

private fun channelStatusColor(status: ChannelStatus): Color = when (status) {
    ChannelStatus.ONLINE -> Color(0xFF16A34A)
    ChannelStatus.OFFLINE -> Color(0xFFDC2626)
    ChannelStatus.UNKNOWN -> Color.Gray
}

@Composable
private fun ManualUrlScreen(viewModel: CpolarViewModel) {
    val url by viewModel.manualUrl.collectAsStateWithLifecycle()
    val error by viewModel.manualError.collectAsStateWithLifecycle()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 40.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("手动连接服务器", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text("输入电脑上配置的 HTTPS 对外访问地址", color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(
            value = url,
            onValueChange = viewModel::updateManualUrl,
            label = { Text("https://taskai.example.com") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth(),
        )
        Button(onClick = viewModel::submitManualAddress, modifier = Modifier.fillMaxWidth()) { Text("连接") }
        OutlinedButton(onClick = { viewModel.showCpolarLogin() }, modifier = Modifier.fillMaxWidth()) {
            Text("返回 cpolar 登录")
        }
        ErrorBanner(error)
    }
}
