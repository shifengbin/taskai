package com.taskai.remote

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.taskai.remote.model.normalizeAgentChatDisplayStyle
import com.taskai.remote.state.SessionGate
import com.taskai.remote.state.TaskAIViewModel
import com.taskai.remote.ui.AgentChatStyleCards
import com.taskai.remote.ui.CpolarFlow
import com.taskai.remote.ui.CpolarViewModel
import com.taskai.remote.ui.FullScreenLoading
import com.taskai.remote.ui.LocalAppBackgroundMedia
import com.taskai.remote.ui.localBackgroundMedia
import com.taskai.remote.ui.LoginScreen
import com.taskai.remote.ui.MainNav
import com.taskai.remote.ui.TaskAITheme
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

@Composable
fun TaskAIApp(viewModel: TaskAIViewModel) {
    val serverUrl by viewModel.serverUrl.collectAsStateWithLifecycle()
    val gate by viewModel.sessionGate.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val localBackground by remember(viewModel) {
        viewModel.localUi.map {
            localBackgroundMedia(it.localBackgroundImagePath, it.localBackgroundVideoPath)
        }.distinctUntilChanged()
    }.collectAsStateWithLifecycle(
        initialValue = localBackgroundMedia(
            viewModel.localUi.value.localBackgroundImagePath,
            viewModel.localUi.value.localBackgroundVideoPath,
        ),
    )
    val darkTheme = settings?.colorScheme == "dark"
    var showEntry by rememberSaveable { mutableStateOf(false) }
    var styleSaving by remember { mutableStateOf(false) }
    var styleError by remember { mutableStateOf("") }
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val displayStyle = normalizeAgentChatDisplayStyle(settings?.agentChatDisplayStyle)
    val showStyleChoice = gate == SessionGate.AUTHENTICATED &&
        settings != null &&
        displayStyle.isEmpty() &&
        !showEntry &&
        serverUrl.isNotBlank()

    LaunchedEffect(viewModel) {
        viewModel.messages.collect { message ->
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(message.text)
        }
    }

    TaskAITheme(darkTheme = darkTheme) {
        CompositionLocalProvider(LocalAppBackgroundMedia provides localBackground) {
        Box(modifier = Modifier.fillMaxSize().imePadding()) {
        val entryVisible = showEntry || serverUrl.isBlank()
        when {
            entryVisible -> {
                val cpolarViewModel: CpolarViewModel = viewModel()
                CpolarFlow(cpolarViewModel) { url ->
                    showEntry = false
                    viewModel.connectToServer(url)
                }
            }
            gate == SessionGate.CHECKING -> FullScreenLoading("正在检查登录状态…")
            gate == SessionGate.UNAUTHENTICATED -> LoginScreen(viewModel) { showEntry = true }
            else -> MainNav(viewModel)
        }
        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier.align(Alignment.BottomCenter).padding(12.dp),
        )
        if (showStyleChoice) {
            AlertDialog(
                onDismissRequest = {},
                properties = DialogProperties(
                    dismissOnBackPress = false,
                    dismissOnClickOutside = false,
                ),
                title = { Text("选择会话界面样式", fontWeight = FontWeight.Bold) },
                text = {
                    Column(modifier = Modifier.fillMaxWidth()) {
                        Text(
                            "选择 agent 聊天界面的展示样式，之后可以在设置中随时修改。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(bottom = 10.dp),
                        )
                        AgentChatStyleCards(
                            value = displayStyle,
                            disabled = styleSaving,
                            onSelect = { style ->
                                if (!styleSaving) {
                                    scope.launch {
                                        styleSaving = true
                                        styleError = ""
                                        val saved = viewModel.saveAgentChatDisplayStyle(style)
                                        if (!saved) styleError = "样式保存失败，请检查网络后重试"
                                        styleSaving = false
                                    }
                                }
                            },
                        )
                        if (styleSaving) {
                            Text(
                                "正在保存样式…",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 8.dp),
                            )
                        }
                        if (styleError.isNotBlank()) {
                            Text(
                                styleError,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.error,
                                modifier = Modifier.padding(top = 8.dp),
                            )
                        }
                    }
                },
                confirmButton = {},
            )
        }
        }
        }
    }
}
