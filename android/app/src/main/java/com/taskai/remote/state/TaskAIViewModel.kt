package com.taskai.remote.state

import android.Manifest
import android.app.Application
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.taskai.remote.AndroidKeystoreCipher
import com.taskai.remote.CredentialStore
import com.taskai.remote.SharedPreferencesCredentialStorage
import com.taskai.remote.StoredTOTPBinding
import com.taskai.remote.shouldAutoLoginTaskAI
import com.taskai.remote.model.AgentCatalog
import com.taskai.remote.model.AgentDetailPage
import com.taskai.remote.model.AgentEvent
import com.taskai.remote.model.AgentFileLink
import com.taskai.remote.model.AgentHistorySummary
import com.taskai.remote.model.AgentInputPart
import com.taskai.remote.model.AgentMCPServer
import com.taskai.remote.model.AgentQuestionAnswer
import com.taskai.remote.model.AgentReviewTarget
import com.taskai.remote.model.AgentRewindFilesResult
import com.taskai.remote.model.AgentSessionInfo
import com.taskai.remote.model.AgentSessionReadyData
import com.taskai.remote.model.AgentSideQuestionEntry
import com.taskai.remote.model.AgentSideQuestionTurn
import com.taskai.remote.model.AgentStepListPage
import com.taskai.remote.model.AgentTimelineEntry
import com.taskai.remote.model.AgentTimelineFileChangesEventData
import com.taskai.remote.model.AgentTimelinePage
import com.taskai.remote.model.AgentTimelineStepDetail
import com.taskai.remote.model.AgentTimelineTarget
import com.taskai.remote.model.AgentTimelineTurnEventData
import com.taskai.remote.model.AgentTruncatePlan
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.agentSupports
import com.taskai.remote.model.setAgentCatalogCache
import com.taskai.remote.model.ExtraInfo
import com.taskai.remote.model.ExtraInfoTemplate
import com.taskai.remote.model.GitLabConnectionDefaults
import com.taskai.remote.model.GitLabImportResult
import com.taskai.remote.model.GitLabProjectListResult
import com.taskai.remote.model.GitRepositoryRecord
import com.taskai.remote.model.LifecycleCommand
import com.taskai.remote.model.LifecycleCommandChain
import com.taskai.remote.model.LifecyclePreset
import com.taskai.remote.model.PrivilegeRequestData
import com.taskai.remote.model.PrivilegeResolvedData
import com.taskai.remote.model.QuickInput
import com.taskai.remote.model.applyLocalAppearance
import com.taskai.remote.model.localAppearanceFromSettings
import com.taskai.remote.model.normalizeAgentChatDisplayStyle
import com.taskai.remote.model.normalizeLocalAppearance
import com.taskai.remote.model.normalizeSettingsRecord
import com.taskai.remote.model.RealtimeStatusEvent
import com.taskai.remote.model.ServerDirectoryListing
import com.taskai.remote.model.SessionCatalogEntry
import com.taskai.remote.model.SessionTransferredEvent
import com.taskai.remote.model.SettingsRecord
import com.taskai.remote.model.TaskExtraInfo
import com.taskai.remote.model.TaskMenuCommandResult
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.TaskTemplate
import com.taskai.remote.model.TerminalEvent
import com.taskai.remote.model.TerminalFontCandidate
import com.taskai.remote.model.TerminalInfo
import com.taskai.remote.model.TerminalSnapshot
import com.taskai.remote.net.AgentFileHttpResponse
import com.taskai.remote.net.ConnectionState
import com.taskai.remote.net.call
import com.taskai.remote.net.RemoteApiClient
import com.taskai.remote.net.RemoteEventSocket
import com.taskai.remote.net.RemoteException
import com.taskai.remote.net.SessionStore
import com.taskai.remote.totp.decodeTotpSecret
import com.taskai.remote.totp.loginTOTPStep
import com.taskai.remote.totp.totpCodeAtStep
import com.taskai.remote.totp.totpStepAt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import kotlin.math.roundToInt
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

enum class SessionGate { CHECKING, UNAUTHENTICATED, AUTHENTICATED }

data class UiMessage(
    val text: String,
    val isError: Boolean = false,
    val id: Long = System.nanoTime(),
)

private sealed interface TerminalOp {
    data class Write(val taskId: String, val terminalId: String, val data: String) : TerminalOp
    data class Resize(val taskId: String, val terminalId: String, val columns: Int, val rows: Int) : TerminalOp
}

private data class LoginTOTPResult(val code: String, val step: Long? = null)

/** 应用级状态容器：远程接口、事件连接、共享数据与本端界面状态。 */
class TaskAIViewModel(application: Application) : AndroidViewModel(application) {
    private val prefs = application.getSharedPreferences("taskai", 0)
    private val localStore = LocalUiStore(prefs)
    private val credentialStorage = SharedPreferencesCredentialStorage(prefs)
    private val credentialStore = CredentialStore(credentialStorage, AndroidKeystoreCipher())
    private val sessionStore = SessionStore(credentialStorage, AndroidKeystoreCipher("taskai.session.v1"))

    private val _serverUrl = MutableStateFlow(prefs.getString(KEY_SERVER_URL, "").orEmpty())
    val serverUrl: StateFlow<String> = _serverUrl

    private val api = RemoteApiClient(baseUrlProvider = { _serverUrl.value }, sessionStore = sessionStore)
    private val agentFileCache = AgentFileCache()

    private val _sessionGate = MutableStateFlow(SessionGate.CHECKING)
    val sessionGate: StateFlow<SessionGate> = _sessionGate

    private val _loginBusy = MutableStateFlow(false)
    val loginBusy: StateFlow<Boolean> = _loginBusy

    private val _loginError = MutableStateFlow("")
    val loginError: StateFlow<String> = _loginError

    private val _totpBinding = MutableStateFlow<StoredTOTPBinding?>(null)
    val totpBinding: StateFlow<StoredTOTPBinding?> = _totpBinding

    private val _connectionState = MutableStateFlow(ConnectionState.DISCONNECTED)
    val connectionState: StateFlow<String> = _connectionState

    private val _initialLoading = MutableStateFlow(false)
    val initialLoading: StateFlow<Boolean> = _initialLoading

    private val _initialDataLoaded = MutableStateFlow(false)
    val initialDataLoaded: StateFlow<Boolean> = _initialDataLoaded

    private val _tasks = MutableStateFlow<List<TaskRecord>>(emptyList())
    val tasks: StateFlow<List<TaskRecord>> = _tasks

    private val _settings = MutableStateFlow<SettingsRecord?>(null)
    val settings: StateFlow<SettingsRecord?> = _settings

    private val _shells = MutableStateFlow<List<String>>(emptyList())
    val shells: StateFlow<List<String>> = _shells

    private val _terminalFonts = MutableStateFlow<List<TerminalFontCandidate>>(emptyList())
    val terminalFonts: StateFlow<List<TerminalFontCandidate>> = _terminalFonts

    private val _extraInfoTemplates = MutableStateFlow<List<ExtraInfoTemplate>>(emptyList())
    val extraInfoTemplates: StateFlow<List<ExtraInfoTemplate>> = _extraInfoTemplates

    private val _extraInfos = MutableStateFlow<List<ExtraInfo>>(emptyList())
    val extraInfos: StateFlow<List<ExtraInfo>> = _extraInfos

    private val _quickInputs = MutableStateFlow<List<QuickInput>>(emptyList())
    val quickInputs: StateFlow<List<QuickInput>> = _quickInputs

    private val _lifecycleCommands = MutableStateFlow<List<LifecycleCommand>>(emptyList())
    val lifecycleCommands: StateFlow<List<LifecycleCommand>> = _lifecycleCommands

    private val _lifecycleChains = MutableStateFlow<List<LifecycleCommandChain>>(emptyList())
    val lifecycleChains: StateFlow<List<LifecycleCommandChain>> = _lifecycleChains

    private val _lifecyclePresets = MutableStateFlow<List<LifecyclePreset>>(emptyList())
    val lifecyclePresets: StateFlow<List<LifecyclePreset>> = _lifecyclePresets

    private val _sessionCatalog = MutableStateFlow<List<SessionCatalogEntry>>(emptyList())
    val sessionCatalog: StateFlow<List<SessionCatalogEntry>> = _sessionCatalog

    private val _terminals = MutableStateFlow<List<TerminalRecord>>(emptyList())
    val terminals: StateFlow<List<TerminalRecord>> = _terminals

    private val _agentSessions = MutableStateFlow<List<AgentSessionRecord>>(emptyList())
    val agentSessions: StateFlow<List<AgentSessionRecord>> = _agentSessions

    private val _agentCatalog = MutableStateFlow<AgentCatalog?>(null)
    val agentCatalog: StateFlow<AgentCatalog?> = _agentCatalog

    private val _agentTimelineStates = MutableStateFlow<Map<String, AgentTimelineState>>(emptyMap())
    val agentTimelineStates: StateFlow<Map<String, AgentTimelineState>> = _agentTimelineStates

    private val _agentQueues = MutableStateFlow<Map<String, List<QueuedAgentMessage>>>(emptyMap())
    val agentQueues: StateFlow<Map<String, List<QueuedAgentMessage>>> = _agentQueues

    private val _agentSideQuestions = MutableStateFlow<Map<String, List<AgentSideQuestionEntry>>>(emptyMap())
    val agentSideQuestions: StateFlow<Map<String, List<AgentSideQuestionEntry>>> = _agentSideQuestions

    private val _privilegeRequests = MutableStateFlow<List<PrivilegeRequestData>>(emptyList())
    val privilegeRequests: StateFlow<List<PrivilegeRequestData>> = _privilegeRequests

    private val _startFeedbackEvents = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val startFeedbackEvents = _startFeedbackEvents.asSharedFlow()

    private val _startFeedback = MutableStateFlow<TaskStartFeedback?>(null)
    val startFeedback: StateFlow<TaskStartFeedback?> = _startFeedback
    private var startFeedbackSequence = 0L

    private val _localUi = MutableStateFlow(localStore.load())
    val localUi: StateFlow<LocalUiState> = _localUi

    private val _messages = MutableSharedFlow<UiMessage>(extraBufferCapacity = 32)
    val messages = _messages.asSharedFlow()

    private val _terminalEvents = MutableSharedFlow<TerminalEvent>(extraBufferCapacity = 1024)
    val terminalEvents = _terminalEvents.asSharedFlow()

    private val _transferEvents = MutableSharedFlow<SessionTransferredEvent>(extraBufferCapacity = 8)
    val transferEvents = _transferEvents.asSharedFlow()

    private val _openTerminalRequests = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val openTerminalRequests = _openTerminalRequests.asSharedFlow()

    private val _reconnectGeneration = MutableStateFlow(0)
    val reconnectGeneration: StateFlow<Int> = _reconnectGeneration

    private val titleParsers = ConcurrentHashMap<String, TerminalTitleParser>()
    private val reportedTitles = ConcurrentHashMap<String, String>()
    private val agentSnapshotSeq = ConcurrentHashMap<String, Long>()
    private val hydratedAgentSessions = ConcurrentHashMap.newKeySet<String>()
    private val hydratingAgentSessions = ConcurrentHashMap.newKeySet<String>()
    private val pendingAgentEvents = ConcurrentHashMap<String, java.util.concurrent.ConcurrentLinkedQueue<AgentEvent>>()
    private val resyncingSessions = ConcurrentHashMap.newKeySet<String>()
    private var firstConnectionHandled = false
    private val sessionCatalogSequence = AtomicLong()
    private val refreshMutex = Mutex()
    private val terminalOps = Channel<TerminalOp>(Channel.UNLIMITED)
    private val autoSteeringSessions = ConcurrentHashMap.newKeySet<String>()
    private val lastVisualReportAt = ConcurrentHashMap<String, Long>()
    private val pendingStartFeedback = ConcurrentHashMap.newKeySet<String>()
    private val stepsRefreshSignatures = ConcurrentHashMap<String, String>()

    /** 触发开始任务反馈：StateFlow 保证离开详情返回列表时仍能收到最新一次反馈令牌。 */
    private fun requestStartFeedback(taskId: String) {
        startFeedbackSequence += 1
        _startFeedback.value = TaskStartFeedback(taskId, startFeedbackSequence)
        _startFeedbackEvents.tryEmit(taskId)
    }

    /** 列表消费完一次开始反馈后清除令牌，避免再次进入列表时重复定位与闪烁。 */
    fun consumeStartFeedback(sequence: Long) {
        _startFeedback.update { current -> if (current?.sequence == sequence) null else current }
    }

    private val eventSocket = RemoteEventSocket(
        api = api,
        client = RemoteApiClient.defaultClient(),
        scope = viewModelScope,
        onEvent = { event, data -> handleSocketEvent(event, data) },
        onConnectionState = { state -> _connectionState.value = state },
        onAuthFailure = { onAuthFailure() },
        onReconnected = { onSocketReconnected() },
    )

    private var lastTaskRefreshAt = 0L
    private var autoLoginAttempted = false
    private var suppressAutoLogin = false
    private var totpBindingDialogOpen = false
    private var pendingAuthFailure = false
    private var logoutInProgress = false

    init {
        api.onAuthFailure = { onAuthFailure() }
        launchTerminalOpProcessor()
        refreshTOTPBinding()
        checkSession()
    }

    private fun launchTerminalOpProcessor() {
        viewModelScope.launch {
            for (op in terminalOps) {
                try {
                    when (op) {
                        is TerminalOp.Write -> api.callVoid("WriteTerminal", s(op.taskId), s(op.terminalId), s(op.data))
                        is TerminalOp.Resize -> api.callVoid("ResizeTerminal", s(op.taskId), s(op.terminalId), JsonPrimitive(op.columns), JsonPrimitive(op.rows))
                    }
                } catch (error: Exception) {
                    if ((error as? RemoteException)?.status != 401) showError(error)
                }
            }
        }
    }

    override fun onCleared() {
        eventSocket.disconnect()
        super.onCleared()
    }

    // ------------------------- 服务器地址与登录 -------------------------

    fun connectToServer(url: String) {
        val normalized = url.trim().trimEnd('/')
        if (!normalized.startsWith("https://", ignoreCase = true)) {
            _loginError.value = "请输入以 https:// 开头的服务器地址"
            return
        }
        prefs.edit().putString(KEY_SERVER_URL, normalized).apply()
        _serverUrl.value = normalized
        autoLoginAttempted = false
        suppressAutoLogin = false
        refreshTOTPBinding()
        resetRemoteState()
        checkSession()
    }

    fun clearServer() {
        eventSocket.disconnect()
        prefs.edit().remove(KEY_SERVER_URL).apply()
        _serverUrl.value = ""
        autoLoginAttempted = false
        suppressAutoLogin = false
        refreshTOTPBinding()
        resetRemoteState()
        _sessionGate.value = SessionGate.CHECKING
        _loginError.value = ""
    }

    fun savedAdminPassword(): String = credentialStore.loadAdminPassword().orEmpty()

    fun hasSavedCpolarCredentials(): Boolean = credentialStore.loadCpolarCredentials() != null

    /** 刷新当前服务器对应的本机 TOTP 绑定状态。 */
    private fun refreshTOTPBinding() {
        _totpBinding.value = credentialStore.loadTOTPBinding(_serverUrl.value)
    }

    /** 保存本机 TOTP 绑定并刷新状态；未配置服务器或加密失败时返回 false。 */
    fun saveTOTPBinding(secret: String, confirmStep: Long): Boolean {
        val saved = credentialStore.saveTOTPBinding(_serverUrl.value, secret, confirmStep)
        if (saved) {
            autoLoginAttempted = false
            refreshTOTPBinding()
        }
        return saved
    }

    /** 移除本机 TOTP 绑定并刷新状态。 */
    fun removeTOTPBinding() {
        credentialStore.clearTOTPBinding()
        refreshTOTPBinding()
    }

    /** 记录本机 TOTP 绑定对话框是否打开；重新绑定会注销当前会话，关闭对话框时再补处理期间收到的 401。 */
    @Synchronized
    fun setTotpBindingDialogOpen(open: Boolean) {
        totpBindingDialogOpen = open
        if (!open && pendingAuthFailure) {
            pendingAuthFailure = false
            checkSession()
        }
    }

    private fun resetRemoteState() {
        _tasks.value = emptyList()
        _settings.value = null
        _sessionCatalog.value = emptyList()
        _terminals.value = emptyList()
        _agentSessions.value = emptyList()
        _agentCatalog.value = null
        setAgentCatalogCache(null)
        _agentTimelineStates.value = emptyMap()
        _agentQueues.value = emptyMap()
        _privilegeRequests.value = emptyList()
        _extraInfoTemplates.value = emptyList()
        _extraInfos.value = emptyList()
        _quickInputs.value = emptyList()
        _lifecycleCommands.value = emptyList()
        _lifecycleChains.value = emptyList()
        _lifecyclePresets.value = emptyList()
        _shells.value = emptyList()
        titleParsers.clear()
        reportedTitles.clear()
        agentSnapshotSeq.clear()
        hydratedAgentSessions.clear()
        hydratingAgentSessions.clear()
        pendingAgentEvents.clear()
        resyncingSessions.clear()
        autoSteeringSessions.clear()
        lastVisualReportAt.clear()
        pendingStartFeedback.clear()
        stepsRefreshSignatures.clear()
        agentFileCache.clear()
        _startFeedback.value = null
        _initialDataLoaded.value = false
        firstConnectionHandled = false
    }

    private fun checkSession() {
        if (_serverUrl.value.isBlank()) {
            _sessionGate.value = SessionGate.UNAUTHENTICATED
            return
        }
        viewModelScope.launch {
            _sessionGate.value = SessionGate.CHECKING
            _loginError.value = ""
            try {
                if (api.authStatus()) {
                    autoLoginAttempted = false
                    _sessionGate.value = SessionGate.AUTHENTICATED
                    connectEvents()
                    loadInitialData()
                } else if (!maybeAutoLogin()) {
                    _sessionGate.value = SessionGate.UNAUTHENTICATED
                }
            } catch (error: Exception) {
                _sessionGate.value = SessionGate.UNAUTHENTICATED
                _loginError.value = errorMessage(error)
            }
        }
    }

    fun login(password: String, totp: String, rememberPassword: Boolean) {
        autoLoginAttempted = false
        submitLogin(password, totp, rememberPassword, autoAttempt = false)
    }

    /** 提交登录；验证码为空时使用当前服务器的本机 TOTP 绑定现算验证码。 */
    private fun submitLogin(password: String, totpInput: String, rememberPassword: Boolean, autoAttempt: Boolean) {
        if (_loginBusy.value) return
        _loginBusy.value = true
        viewModelScope.launch {
            _loginError.value = ""
            try {
                val deviceName = listOf(Build.MANUFACTURER, Build.MODEL)
                    .map { it?.trim().orEmpty() }
                    .filter { it.isNotEmpty() }
                    .joinToString(" ")
                    .ifEmpty { "Android 手机" }
                val totp = resolveLoginTOTPCode(totpInput)
                api.login(password, totp.code, deviceName)
                if (totp.step != null) {
                    credentialStore.updateTOTPBindingUsedStep(_serverUrl.value, totp.step)
                    refreshTOTPBinding()
                }
                if (rememberPassword) {
                    credentialStore.saveAdminPassword(password)
                } else {
                    credentialStore.clearAdminPassword()
                }
                autoLoginAttempted = false
                suppressAutoLogin = false
                _sessionGate.value = SessionGate.AUTHENTICATED
                connectEvents()
                loadInitialData()
            } catch (error: Exception) {
                _loginError.value = errorMessage(error)
                if (autoAttempt || _sessionGate.value == SessionGate.CHECKING) {
                    _sessionGate.value = SessionGate.UNAUTHENTICATED
                }
            } finally {
                _loginBusy.value = false
            }
        }
    }

    /** 手动输入优先；否则按当前时间步现算验证码，并避开 PC 确认绑定或上次登录已消耗的时间步。 */
    private fun resolveLoginTOTPCode(totpInput: String): LoginTOTPResult {
        val manual = totpInput.trim()
        if (manual.isNotEmpty()) return LoginTOTPResult(manual)
        val binding = credentialStore.loadTOTPBinding(_serverUrl.value)
            ?: throw IllegalStateException("请先绑定本机 TOTP 或输入验证码")
        val secret = decodeTotpSecret(binding.secret)
            ?: throw IllegalStateException("本机 TOTP 密钥无效，请重新绑定")
        val nowStep = totpStepAt(System.currentTimeMillis() / 1000L)
        val step = loginTOTPStep(nowStep, binding.confirmStep)
        return LoginTOTPResult(totpCodeAtStep(secret, step), step)
    }

    /** 满足“已保存密码 + 已绑定本机 TOTP + 本轮未尝试 + 未被退出登录抑制”时自动登录一次。 */
    @Synchronized
    private fun maybeAutoLogin(): Boolean {
        if (_loginBusy.value || logoutInProgress) return false
        refreshTOTPBinding()
        val password = credentialStore.loadAdminPassword().orEmpty()
        val eligible = shouldAutoLoginTaskAI(
            hasSavedPassword = password.isNotEmpty(),
            hasBoundTOTP = _totpBinding.value != null,
            attempted = autoLoginAttempted,
            suppressed = suppressAutoLogin,
        )
        if (!eligible) return false
        autoLoginAttempted = true
        submitLogin(password, totpInput = "", rememberPassword = true, autoAttempt = true)
        return true
    }

    fun logout() {
        if (logoutInProgress) return
        logoutInProgress = true
        val previousSuppress = suppressAutoLogin
        val previousAttempted = autoLoginAttempted
        suppressAutoLogin = true
        autoLoginAttempted = true
        viewModelScope.launch {
            try {
                api.logout()
            } catch (error: Exception) {
                logoutInProgress = false
                suppressAutoLogin = previousSuppress
                autoLoginAttempted = previousAttempted
                showError(error)
                return@launch
            }
            credentialStore.clearAdminPassword()
            suppressAutoLogin = true
            autoLoginAttempted = true
            sessionStore.clear()
            eventSocket.disconnect()
            resetRemoteState()
            _sessionGate.value = SessionGate.UNAUTHENTICATED
            logoutInProgress = false
            showMessage("已退出登录")
        }
    }

    @Synchronized
    private fun onAuthFailure() {
        if (_loginBusy.value || logoutInProgress) return
        if (totpBindingDialogOpen) {
            pendingAuthFailure = true
            sessionStore.clear()
            eventSocket.disconnect()
            return
        }
        sessionStore.clear()
        eventSocket.disconnect()
        resetRemoteState()
        _sessionGate.value = SessionGate.CHECKING
        if (!maybeAutoLogin()) {
            _sessionGate.value = SessionGate.UNAUTHENTICATED
            _loginError.value = "登录已失效，请重新登录"
            showError(RemoteException(401, "unauthorized", "登录已失效，请重新登录"))
        }
    }

    private fun connectEvents() {
        firstConnectionHandled = false
        eventSocket.connect()
    }

    private fun onSocketReconnected() {
        if (!firstConnectionHandled) {
            firstConnectionHandled = true
            return
        }
        viewModelScope.launch {
            runCatching {
                refreshSharedData()
                refreshSessionCatalog()
                loadAgentCatalog(silent = true)
            }
            _reconnectGeneration.value += 1
            val openSessions = _agentSessions.value
            for (session in openSessions) {
                hydratedAgentSessions.remove(session.id)
                launch { hydrateAgentSession(session) }
            }
        }
    }

    private fun onLifecycleStart() {
        if (_sessionGate.value == SessionGate.AUTHENTICATED) {
            eventSocket.connect()
        }
    }

    private fun onLifecycleStop() {
        eventSocket.disconnect()
    }

    private var appInForeground = true

    /** 由 Activity 生命周期调用，控制前后台断开和恢复连接。 */
    fun setAppForeground(foreground: Boolean) {
        if (appInForeground == foreground) return
        appInForeground = foreground
        if (foreground) onLifecycleStart() else onLifecycleStop()
    }

    // ------------------------- 初始数据与刷新 -------------------------

    private fun loadInitialData() {
        viewModelScope.launch {
            _initialLoading.value = true
            var catalogLoaded = false
            try {
                supervisorScope {
                    val tasksDeferred = async { runCatching { api.call<List<TaskRecord>>("ListTasks") } }
                    val settingsDeferred = async { runCatching { api.call<SettingsRecord>("GetSettings") } }
                    val shellsDeferred = async { runCatching { api.call<List<String>>("DetectShells") } }
                    val fontsDeferred = async { runCatching { api.call<List<TerminalFontCandidate>>("ListTerminalFonts") } }
                    val templatesDeferred = async { runCatching { api.call<List<ExtraInfoTemplate>>("ListExtraInfoTemplates") } }
                    val infosDeferred = async { runCatching { api.call<List<ExtraInfo>>("ListExtraInfos") } }
                    val quickDeferred = async { runCatching { api.call<List<QuickInput>>("ListQuickInputs") } }
                    val catalogDeferred = async { runCatching { api.call<List<SessionCatalogEntry>>("ListSessionCatalog") } }
                    val agentCatalogDeferred = async { runCatching { api.getAgentCatalog() } }
                    val commandsDeferred = async { runCatching { api.call<List<LifecycleCommand>>("ListLifecycleCommands") } }
                    val chainsDeferred = async { runCatching { api.call<List<LifecycleCommandChain>>("ListLifecycleCommandChains") } }
                    val presetsDeferred = async { runCatching { api.call<List<LifecyclePreset>>("ListLifecyclePresets") } }
                    val tasksResult = tasksDeferred.await()
                    val settingsResult = settingsDeferred.await()
                    val shellsResult = shellsDeferred.await()
                    val fontsResult = fontsDeferred.await()
                    val templatesResult = templatesDeferred.await()
                    val infosResult = infosDeferred.await()
                    val quickResult = quickDeferred.await()
                    val catalogResult = catalogDeferred.await()
                    val agentCatalogResult = agentCatalogDeferred.await()
                    val commandsResult = commandsDeferred.await()
                    val chainsResult = chainsDeferred.await()
                    val presetsResult = presetsDeferred.await()
                    tasksResult.getOrNull()?.let { _tasks.value = it }
                    settingsResult.getOrNull()?.let { _settings.value = mergeLocalAppearance(it) }
                    shellsResult.getOrNull()?.let { _shells.value = it }
                    fontsResult.getOrNull()?.let { _terminalFonts.value = it }
                    templatesResult.getOrNull()?.let { _extraInfoTemplates.value = it }
                    infosResult.getOrNull()?.let { _extraInfos.value = it }
                    quickResult.getOrNull()?.let { _quickInputs.value = it }
                    catalogResult.getOrNull()?.let {
                        _sessionCatalog.value = it
                        catalogLoaded = true
                    }
                    agentCatalogResult.getOrNull()?.let { applyAgentCatalog(it) }
                    commandsResult.getOrNull()?.let { _lifecycleCommands.value = it }
                    chainsResult.getOrNull()?.let { _lifecycleChains.value = it }
                    presetsResult.getOrNull()?.let { _lifecyclePresets.value = it }
                    val errors = listOf(
                        tasksResult, settingsResult, shellsResult, fontsResult, templatesResult, infosResult,
                        quickResult, catalogResult, agentCatalogResult, commandsResult, chainsResult, presetsResult,
                    ).mapNotNull { it.exceptionOrNull() }
                        .filter { (it as? RemoteException)?.status != 401 }
                    errors.firstOrNull()?.let { showError(it) }
                }
                restoreOpenSessions(catalogLoaded)
            } catch (error: Exception) {
                showError(error)
            } finally {
                _initialLoading.value = false
                _initialDataLoaded.value = true
            }
        }
    }

    private suspend fun refreshSharedData() {
        refreshMutex.withLock {
            runCatching { api.call<List<TaskRecord>>("ListTasks") }.onSuccess { _tasks.value = it }
            runCatching { api.call<SettingsRecord>("GetSettings") }.onSuccess { _settings.value = mergeLocalAppearance(it) }
            runCatching { api.call<List<SessionCatalogEntry>>("ListSessionCatalog") }.onSuccess { _sessionCatalog.value = it }
            runCatching { api.getAgentCatalog() }.onSuccess { applyAgentCatalog(it) }
        }
    }

    /** 刷新代理能力目录；失败时显示明确错误且保持未声明能力关闭。 */
    suspend fun loadAgentCatalog(silent: Boolean = false): Boolean {
        return try {
            applyAgentCatalog(api.getAgentCatalog())
            true
        } catch (error: Exception) {
            if (!silent && (error as? RemoteException)?.status != 401) showError(error)
            false
        }
    }

    private fun applyAgentCatalog(catalog: AgentCatalog) {
        _agentCatalog.value = catalog
        setAgentCatalogCache(catalog)
    }

    private suspend fun refreshTasks() {
        try {
            _tasks.value = api.call<List<TaskRecord>>("ListTasks")
        } catch (error: Exception) {
            if ((error as? RemoteException)?.status == 401) return else showError(error)
        }
    }

    private suspend fun refreshSessionCatalog(): List<SessionCatalogEntry> {
        val requestId = sessionCatalogSequence.incrementAndGet()
        return try {
            val catalog = api.call<List<SessionCatalogEntry>>("ListSessionCatalog")
            // 所有权转移期间可能并发刷新目录，忽略比后续请求更早发出的过期响应。
            if (sessionCatalogSequence.get() != requestId) return _sessionCatalog.value
            _sessionCatalog.value = catalog
            reconcileAgentSessionOwnership(catalog)
            catalog
        } catch (error: Exception) {
            if (sessionCatalogSequence.get() == requestId && (error as? RemoteException)?.status != 401) {
                showError(error)
            }
            _sessionCatalog.value.ifEmpty { emptyList() }
        }
    }

    /** 会话目录显示归属其它设备时，清理本端失效的会话记录和回放缓存，避免打开时误显示为空会话。 */
    private fun reconcileAgentSessionOwnership(catalog: List<SessionCatalogEntry>) {
        val local = _agentSessions.value
        val lostIds = lostOwnershipAgentSessionIds(local.map { it.id }.toSet(), catalog)
        if (lostIds.isEmpty()) return
        local.filter { it.id in lostIds }.forEach { forgetAgentSessionRuntime(it, clearRecord = true) }
    }

    /** 清理单条代理会话在 Android 本端的缓存、聊天状态和本地打开记录。 */
    private fun forgetAgentSessionRuntime(session: AgentSessionRecord, clearRecord: Boolean) {
        hydratedAgentSessions.remove(session.id)
        hydratingAgentSessions.remove(session.id)
        pendingAgentEvents.remove(session.id)
        resyncingSessions.remove(session.id)
        agentSnapshotSeq.remove(session.id)
        if (clearRecord) {
            _agentSessions.update { current -> current.filterNot { it.id == session.id } }
            _agentTimelineStates.update { it - session.id }
            _agentQueues.update { it - session.id }
        }
        removeOpenSession("agent", session.taskId, session.id, session.info.sessionRef, session.info.agent)
    }

    private fun restoreOpenSessions(catalogLoaded: Boolean) {
        val local = _localUi.value
        val catalog = _sessionCatalog.value
        val restoredTerminals = mutableListOf<TerminalRecord>()
        for (open in local.openTerminals) {
            val entry = catalog.firstOrNull {
                it.kind == "terminal" && it.taskId == open.taskId && it.sessionId == open.terminalId && it.owned
            } ?: continue
            val key = terminalEventKey(open.taskId, open.terminalId)
            restoredTerminals += TerminalRecord(
                id = open.terminalId,
                taskId = open.taskId,
                state = "active",
                title = entry.name,
                alias = local.terminalAliases[key] ?: open.alias,
                command = entry.command,
            )
        }
        if (restoredTerminals.isNotEmpty()) {
            _terminals.update { current ->
                val restoredIds = restoredTerminals.map { it.id }.toSet()
                current.filterNot { it.id in restoredIds } + restoredTerminals
            }
        }
        val taskStatuses = _tasks.value.associate { it.id to it.status }
        val completedTaskIds = taskStatuses.filterValues { it == "completed" }.keys
        val savedOpenAgents = normalizedOpenAgents(completedTaskIds)
        val catalogAgents = catalog.filter { it.kind == "agent" }
        val scheduledLiveIds = mutableSetOf<String>()
        val scheduledResumeKeys = mutableSetOf<String>()
        for (open in savedOpenAgents) {
            if (taskStatuses[open.taskId] == "completed") continue
            val savedAlias = local.agentAliases[open.sessionId] ?: open.alias
            val matches = catalogAgents.filter { entry ->
                entry.taskId == open.taskId &&
                    (entry.agent.isNullOrBlank() || open.agent.isBlank() || entry.agent == open.agent) &&
                    ((open.sessionId.isNotBlank() && entry.sessionId == open.sessionId) ||
                        (!open.sessionRef.isNullOrBlank() && entry.sessionRef == open.sessionRef))
            }
            val liveOwned = matches.firstOrNull { it.owned }
            if (liveOwned != null) {
                if (scheduledLiveIds.add(liveOwned.sessionId)) {
                    restoreLiveAgentSession(liveOwned, savedAlias, open)
                }
                continue
            }
            if (catalogLoaded && matches.any { !it.owned }) {
                // 会话已归属其它设备，移出本地打开列表，由会话目录按对方会话展示。
                removeOpenSession("agent", open.taskId, open.sessionId, open.sessionRef, open.agent)
                continue
            }
            val ref = open.sessionRef?.trim().orEmpty()
            if (ref.isEmpty()) {
                if (!catalogLoaded) {
                    restoreAgentById(open, savedAlias)
                }
                continue
            }
            val resumeKey = "${open.taskId}\u0000${open.agent}\u0000$ref"
            if (!scheduledResumeKeys.add(resumeKey)) continue
            restoreAgentFromHistory(open, savedAlias)
        }
        // 服务端仍归属本机但本地记录缺失或过期的活动会话直接接回，避免刚打开的会话重启后不显示。
        for (entry in catalogAgents) {
            if (!entry.owned || taskStatuses[entry.taskId] == "completed") continue
            if (entry.sessionId in scheduledLiveIds) continue
            val existing = _agentSessions.value.firstOrNull { session ->
                session.id == entry.sessionId ||
                    (!entry.sessionRef.isNullOrBlank() && session.taskId == entry.taskId &&
                        session.info.agent == entry.agent && session.info.sessionRef == entry.sessionRef)
            }
            if (existing != null && existing.id == entry.sessionId) continue
            if (!scheduledLiveIds.add(entry.sessionId)) continue
            restoreLiveAgentSession(entry, null, null)
        }
    }

    /** 合并重复的打开会话记录并清理已完成任务，避免旧记录反复恢复。 */
    private fun normalizedOpenAgents(completedTaskIds: Set<String>): List<OpenAgentState> {
        val current = _localUi.value.openAgents
        val normalized = normalizeOpenAgents(current, completedTaskIds)
        if (normalized != current) {
            _localUi.update { local ->
                val next = local.copy(openAgents = normalized)
                localStore.save(next, immediate = true)
                next
            }
        }
        return normalized
    }

    /** 判断本地打开列表是否仍保留该会话，用户关闭后不再恢复。 */
    private fun isOpenAgentSaved(taskId: String, agent: String, sessionId: String?, sessionRef: String?): Boolean =
        _localUi.value.openAgents.any { open ->
            matchesOpenAgent(open, taskId, sessionId, sessionRef, agent)
        }

    /** 直接接回服务端仍在运行的会话，不启动新的代理进程。 */
    private fun restoreLiveAgentSession(entry: SessionCatalogEntry, savedAlias: String?, open: OpenAgentState?) {
        viewModelScope.launch {
            try {
                val info = api.call<AgentSessionInfo>("GetAgentSession", s(entry.taskId), s(entry.sessionId))
                if (open != null && !isOpenAgentSaved(open.taskId, open.agent, open.sessionId, open.sessionRef)) return@launch
                val registered = registerAgentSession(info)
                val record = if (savedAlias == null) registered else registered.copy(alias = savedAlias)
                syncOpenAgentState(record)
                hydrateAgentSession(record)
            } catch (_: Exception) {
                // 会话可能在恢复期间刚结束，跳过本次恢复。
            }
        }
    }

    /** 没有活动进程时按保存的原生会话 ID 恢复；恢复成功后通过统一时间线加载历史。 */
    private fun restoreAgentFromHistory(open: OpenAgentState, savedAlias: String?) {
        val ref = open.sessionRef?.trim().orEmpty()
        if (ref.isEmpty()) return
        viewModelScope.launch {
            try {
                val info = api.call<AgentSessionInfo>(
                    "ResumeAgentChat",
                    s(open.taskId), s(open.agent), s(ref), s(open.command.orEmpty()),
                )
                if (!isOpenAgentSaved(open.taskId, open.agent, open.sessionId, open.sessionRef)) return@launch
                val registered = registerAgentSession(info)
                val record = if (savedAlias == null) registered else registered.copy(alias = savedAlias)
                syncOpenAgentState(record)
                hydrateAgentSession(record)
            } catch (error: Exception) {
                if ((error as? RemoteException)?.code == "session_running_elsewhere") {
                    removeOpenSession("agent", open.taskId, open.sessionId, open.sessionRef, open.agent)
                }
            }
        }
    }

    /** 旧版本记录缺少原生会话 ID 时按运行时会话 ID 尝试接回。 */
    private fun restoreAgentById(open: OpenAgentState, savedAlias: String?) {
        viewModelScope.launch {
            try {
                val info = api.call<AgentSessionInfo>("GetAgentSession", s(open.taskId), s(open.sessionId))
                if (!isOpenAgentSaved(open.taskId, open.agent, open.sessionId, open.sessionRef)) return@launch
                val registered = registerAgentSession(info)
                val record = if (savedAlias == null) registered else registered.copy(alias = savedAlias)
                syncOpenAgentState(record)
                hydrateAgentSession(record)
            } catch (_: Exception) {
            }
        }
    }

    // ------------------------- 事件分发 -------------------------

    private fun handleSocketEvent(event: String, data: JsonElement?) {
        when (event) {
            "task-catalog:event" -> {
                val now = System.currentTimeMillis()
                if (now - lastTaskRefreshAt < 100) return
                lastTaskRefreshAt = now
                viewModelScope.launch { refreshTasks() }
            }
            "session-catalog:event" -> viewModelScope.launch { refreshSessionCatalog() }
            "task-lifecycle:event" -> decodeEvent<TaskRecord>(data)?.let { incoming ->
                _tasks.update { current -> mergeLifecycleTask(current, incoming) }
                if (incoming.status == "running" && pendingStartFeedback.remove(incoming.id)) {
                    requestStartFeedback(incoming.id)
                }
            }
            "task-realtime-status:event" -> decodeEvent<RealtimeStatusEvent>(data)?.let { status ->
                _tasks.update { applyRealtimeStatusToTasks(it, status) }
                _terminals.update { applyRealtimeStatusToTerminals(it, status) }
            }
            "task-terminal:event" -> decodeEvent<TerminalEvent>(data)?.let { handleTerminalEvent(it) }
            "task-agent:event" -> decodeEvent<AgentEvent>(data)?.let { handleAgentEvent(it) }
            "task-privilege:requested" -> decodeEvent<PrivilegeRequestData>(data)?.let { request ->
                if (request.requestId.isNotBlank()) {
                    _privilegeRequests.update { current ->
                        if (current.any { it.requestId == request.requestId }) current else current + request
                    }
                    if (request.sessionId.isNotBlank()) {
                        _agentTimelineStates.update { current ->
                            val state = current[request.sessionId]
                                ?: createEmptyTimelineState(timelineDefaultView())
                            current + (request.sessionId to appendPrivilegeEntry(state, request))
                        }
                    }
                }
            }
            "task-privilege:resolved" -> decodeEvent<PrivilegeResolvedData>(data)?.let { resolved ->
                if (resolved.requestId.isNotBlank()) {
                    _privilegeRequests.update { current -> current.filterNot { it.requestId == resolved.requestId } }
                    _agentTimelineStates.update { current ->
                        if (resolved.sessionId.isNotBlank()) {
                            val state = current[resolved.sessionId] ?: return@update current
                            current + (resolved.sessionId to resolvePrivilegeEntry(state, resolved.requestId))
                        } else {
                            current.mapValues { (_, state) -> resolvePrivilegeEntry(state, resolved.requestId) }
                        }
                    }
                }
            }
            "session-transferred:event" -> decodeEvent<SessionTransferredEvent>(data)?.let { handleSessionTransferred(it) }
            "task-script:error" -> data?.let { showErrorText(it.toString().trim('"')) }
        }
    }

    private inline fun <reified T> decodeEvent(data: JsonElement?): T? {
        if (data == null || data is JsonNull) return null
        return try {
            AppJson.decodeFromJsonElement<T>(data)
        } catch (_: Exception) {
            null
        }
    }

    private fun mergeLifecycleTask(tasks: List<TaskRecord>, incoming: TaskRecord): List<TaskRecord> {
        return tasks.map { current ->
            if (current.id != incoming.id) current
            else {
                val currentExec = current.lifecycleExecution
                val incomingExec = incoming.lifecycleExecution
                if (currentExec?.runId != null && incomingExec?.runId == currentExec.runId &&
                    incomingExec.revision < currentExec.revision) {
                    current
                } else {
                    incoming.copy(realtimeStatus = current.realtimeStatus)
                }
            }
        }
    }

    private fun handleSessionTransferred(event: SessionTransferredEvent) {
        val transferredAgent = if (event.kind == "agent") {
            _agentSessions.value.firstOrNull { it.id == event.sessionId && it.taskId == event.taskId }
        } else null
        if (event.kind == "terminal") {
            _terminals.update { current ->
                current.filterNot { it.taskId == event.taskId && it.id == event.sessionId }
            }
        } else if (event.kind == "agent") {
            if (transferredAgent != null) {
                forgetAgentSessionRuntime(transferredAgent, clearRecord = true)
            } else {
                hydratedAgentSessions.remove(event.sessionId)
                hydratingAgentSessions.remove(event.sessionId)
                pendingAgentEvents.remove(event.sessionId)
                resyncingSessions.remove(event.sessionId)
                agentSnapshotSeq.remove(event.sessionId)
                _agentSessions.update { current -> current.filterNot { it.id == event.sessionId } }
                _agentTimelineStates.update { it - event.sessionId }
                _agentQueues.update { it - event.sessionId }
            }
        }
        if (event.kind != "agent" || transferredAgent == null) {
            removeOpenSession(
                event.kind,
                event.taskId,
                event.sessionId,
                transferredAgent?.info?.sessionRef,
                transferredAgent?.info?.agent,
            )
        }
        showMessage("会话所有权已转移给 ${event.ownerLabel.ifBlank { "其他设备" }}")
        _transferEvents.tryEmit(event)
    }

    private fun handleTerminalEvent(event: TerminalEvent) {
        val key = terminalEventKey(event.taskId, event.terminalId)
        val title = when (event.type) {
            "output" -> {
                val parser = titleParsers.getOrPut(key) { TerminalTitleParser() }
                parser.feed(event.data.orEmpty())
            }
            "exited" -> {
                titleParsers.remove(key)
                null
            }
            else -> null
        }
        _terminals.update { applyTerminalEvent(it, event, title) }
        val statusMode = _settings.value?.statusManagementMode ?: "title-change"
        if (statusMode == "title-change" && title != null && reportedTitles[key] != title) {
            reportedTitles[key] = title
            viewModelScope.launch {
                try {
                    api.callVoid("ReportTerminalTitleActivity", s(event.taskId), s(event.terminalId))
                } catch (_: Exception) {
                }
            }
        }
        if (statusMode == "output-change" && event.type == "output" && !event.data.isNullOrEmpty()) {
            val now = System.currentTimeMillis()
            val last = lastVisualReportAt[key] ?: 0L
            if (now - last >= 800L) {
                lastVisualReportAt[key] = now
                viewModelScope.launch {
                    try {
                        api.callVoid("ReportTerminalVisualActivity", s(event.taskId), s(event.terminalId))
                    } catch (_: Exception) {
                    }
                }
            }
        }
        if (event.type == "error" && !event.data.isNullOrBlank()) {
            showErrorText(event.data)
        }
        if (event.type == "exited") {
            reportedTitles.remove(key)
            lastVisualReportAt.remove(key)
            if (terminalExitRemovesRecord(event.exitReason)) {
                removeOpenSession("terminal", event.taskId, event.terminalId)
                clearTerminalNotes(key)
            }
        }
        _terminalEvents.tryEmit(event)
    }

    private fun handleAgentEvent(event: AgentEvent) {
        val sessionId = event.sessionId
        if (sessionId.isBlank()) return
        val seq = event.seq
        if (seq > 0) {
            val lastSeq = agentSnapshotSeq[sessionId]
            if (lastSeq != null && seq <= lastSeq) {
                return
            }
            if (lastSeq != null && seq > lastSeq + 1) {
                scheduleTimelineResync(sessionId)
            }
            agentSnapshotSeq[sessionId] = seq
        }
        val previousSession = _agentSessions.value.firstOrNull { it.id == sessionId }
        var updatedSession: AgentSessionRecord? = null
        _agentSessions.update { current ->
            val next = applyAgentSessionEventToSessions(current, event, selectedAgentSessionId)
            updatedSession = next.firstOrNull { it.id == sessionId }
            next
        }
        if (event.type == "session.ready") {
            updatedSession?.let { session ->
                viewModelScope.launch { syncOpenAgentState(session) }
                val newRef = decodeEvent<AgentSessionReadyData>(event.data)?.sessionRef?.trim().orEmpty()
                val oldRef = previousSession?.info?.sessionRef.orEmpty()
                if (newRef.isNotEmpty() && newRef != oldRef && sessionId !in hydratingAgentSessions) {
                    viewModelScope.launch { reloadSessionTimeline(session) }
                }
            }
        }
        if (sessionId in hydratingAgentSessions) {
            pendingAgentEvents.getOrPut(sessionId) { java.util.concurrent.ConcurrentLinkedQueue() }.add(event)
            return
        }
        applyAgentEventToTimeline(sessionId, event)
        if (event.type == "timeline.turn") {
            val status = decodeEvent<AgentTimelineTurnEventData>(event.data)?.status
            if (status == "completed" || status == "failed" || status == "interrupted") {
                drainQueuedMessage(sessionId)
            }
        } else if (event.type == "timeline.summary") {
            drainQueuedMessage(sessionId)
            refreshExpandedTurnSteps(sessionId)
        }
    }

    /** 已展开轮次的步数或最新步骤变化时重新拉取第一页，避免继续显示旧缓存。 */
    private fun refreshExpandedTurnSteps(sessionId: String) {
        val session = _agentSessions.value.firstOrNull { it.id == sessionId } ?: return
        val state = _agentTimelineStates.value[sessionId] ?: return
        for (turn in state.turns) {
            if (turn.id !in state.expandedTurnSteps) continue
            val summary = turn.stepsSummary ?: continue
            val stepsState = state.turnSteps[turn.id] ?: continue
            if (stepsState.loading) continue
            val latestStepId = summary.latestStep?.stepId.orEmpty()
            val staleCount = summary.stepCount > stepsState.steps.size && !stepsState.hasMore
            val staleLatest = latestStepId.isNotBlank() && stepsState.steps.isNotEmpty() && stepsState.steps.last().id != latestStepId
            if (!staleCount && !staleLatest) continue
            val signature = "${summary.stepCount}:$latestStepId"
            val key = "$sessionId:${turn.id}"
            if (stepsRefreshSignatures[key] == signature) continue
            stepsRefreshSignatures[key] = signature
            viewModelScope.launch { loadTurnStepsInternal(session, turn.id, "") }
        }
    }

    private fun applyAgentEventToTimeline(sessionId: String, event: AgentEvent) {
        _agentTimelineStates.update { current ->
            val state = current[sessionId] ?: createEmptyTimelineState(timelineDefaultView())
            val next = applyTimelineEvent(state, event, state.view)
            if (next == state) current else current + (sessionId to next)
        }
    }

    private fun scheduleTimelineResync(sessionId: String) {
        if (!resyncingSessions.add(sessionId)) return
        val session = _agentSessions.value.firstOrNull { it.id == sessionId } ?: run {
            resyncingSessions.remove(sessionId)
            return
        }
        if (session.readOnly) {
            resyncingSessions.remove(sessionId)
            return
        }
        viewModelScope.launch {
            try {
                hydratedAgentSessions.remove(sessionId)
                hydrateAgentSession(session, silent = true)
            } finally {
                resyncingSessions.remove(sessionId)
            }
        }
    }

    /** 重新拉取指定会话的时间线并重新登记展开订阅。 */
    private suspend fun reloadSessionTimeline(session: AgentSessionRecord, view: String? = null) {
        hydratedAgentSessions.remove(session.id)
        _agentTimelineStates.update { current ->
            val state = current[session.id] ?: createEmptyTimelineState(view ?: timelineDefaultView())
            current + (session.id to state.copy(view = view ?: state.view, loaded = false))
        }
        hydrateAgentSession(session, viewOverride = view)
    }

    @Volatile
    var selectedAgentSessionId: String? = null

    // ------------------------- 任务操作 -------------------------

    fun refreshAll() {
        loadInitialData()
    }

    /** 转移会话所有权，成功后会刷新会话目录。 */
    suspend fun transferSessionOwnership(entry: SessionCatalogEntry): Boolean {
        return try {
            api.callVoid(
                "TransferSessionOwnership",
                s(entry.kind), s(entry.taskId), s(entry.sessionId), s(entry.ownerId),
            )
            refreshSessionCatalog()
            true
        } catch (error: Exception) {
            showError(error)
            refreshSessionCatalog()
            false
        }
    }

    /** 终端所有权转移后接回快照并加入本地终端列表。 */
    suspend fun attachTransferredTerminal(entry: SessionCatalogEntry): TerminalRecord? {
        return try {
            val snapshot = api.call<TerminalSnapshot>("GetTerminalSnapshot", s(entry.taskId), s(entry.sessionId))
            val record = TerminalRecord(
                id = entry.sessionId,
                taskId = entry.taskId,
                state = if (snapshot.info.state == "exited") "exited" else "active",
                title = entry.name,
                alias = _localUi.value.terminalAliases[terminalEventKey(entry.taskId, entry.sessionId)],
                command = snapshot.info.command ?: entry.command,
            )
            _terminals.update { current ->
                current.filterNot { it.taskId == entry.taskId && it.id == entry.sessionId } + record
            }
            _localUi.update { local ->
                val next = local.copy(
                    openTerminals = local.openTerminals.filterNot { it.taskId == entry.taskId && it.terminalId == entry.sessionId } +
                        OpenTerminalState(taskId = entry.taskId, terminalId = entry.sessionId, alias = record.alias),
                )
                localStore.save(next)
                next
            }
            record
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    /** 代理会话所有权转移后获取会话信息并接回历史与回放。 */
    suspend fun attachTransferredAgent(entry: SessionCatalogEntry): AgentSessionRecord? {
        return try {
            val info = api.call<AgentSessionInfo>("GetAgentSession", s(entry.taskId), s(entry.sessionId))
            val record = registerAgentSession(info)
            // 所有权变化后强制重新拉取时间线，避免复用之前失败或过期的聊天状态。
            hydratedAgentSessions.remove(record.id)
            hydratingAgentSessions.remove(record.id)
            pendingAgentEvents.remove(record.id)
            resyncingSessions.remove(record.id)
            agentSnapshotSeq.remove(record.id)
            _agentTimelineStates.update { it - record.id }
            hydrateAgentSession(record)
            record
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    private fun upsertTask(task: TaskRecord) {
        _tasks.update { current ->
            if (current.any { it.id == task.id }) current.map { if (it.id == task.id) task else it }
            else current + task
        }
    }

    suspend fun createTask(
        title: String,
        description: String,
        color: String,
        extraInfo: List<TaskExtraInfo>,
        templateFields: Map<String, JsonElement>,
        lifecycleChains: Map<String, String>,
    ): TaskRecord? {
        return try {
            val rpc = TaskRpcPayloads.createTask(title, description, color, extraInfo, templateFields, lifecycleChains)
            val task = api.call<TaskRecord>(rpc.method, *rpc.args.toTypedArray())
            upsertTask(task)
            task
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun updateTask(
        taskId: String,
        title: String,
        description: String,
        color: String,
        extraInfo: List<TaskExtraInfo>,
        templateFields: Map<String, JsonElement>,
        lifecycleChains: Map<String, String>,
    ): TaskRecord? {
        return try {
            val rpc = TaskRpcPayloads.updateTask(taskId, title, description, color, extraInfo, templateFields, lifecycleChains)
            val task = api.call<TaskRecord>(rpc.method, *rpc.args.toTypedArray())
            upsertTask(task)
            task
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    fun deleteTasks(taskIds: List<String>) {
        if (taskIds.isEmpty()) return
        viewModelScope.launch {
            try {
                val deleted = api.call<List<TaskRecord>>("DeleteTasks", encodeStrings(taskIds))
                _tasks.value = deleted
                val idSet = taskIds.toSet()
                val removedAgentIds = _agentSessions.value.filter { it.taskId in idSet }.map { it.id }.toSet()
                _terminals.update { current -> current.filterNot { it.taskId in idSet } }
                _agentSessions.update { current -> current.filterNot { it.taskId in idSet } }
                _agentTimelineStates.update { states -> states - removedAgentIds }
                _agentQueues.update { queues -> queues - removedAgentIds }
                _localUi.update { local ->
                    val notes = local.terminalNotes.filterKeys { key -> key.substringBefore('\u0000') !in idSet }
                    val next = local.copy(
                        openTerminals = local.openTerminals.filterNot { it.taskId in idSet },
                        openAgents = local.openAgents.filterNot { it.taskId in idSet },
                        terminalNotes = notes,
                        lastPage = local.lastPage?.takeIf { it.taskId !in idSet },
                    )
                    localStore.save(next)
                    next
                }
                titleParsers.keys.removeAll { key -> key.substringBefore('\u0000') in idSet }
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun reorderTasks(status: String, taskIds: List<String>) {
        viewModelScope.launch {
            try {
                _tasks.value = api.call<List<TaskRecord>>("ReorderTasks", s(status), encodeStrings(taskIds))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun setTaskShelved(taskId: String, shelved: Boolean) {
        viewModelScope.launch {
            try {
                _tasks.value = api.call<List<TaskRecord>>("SetTaskShelved", s(taskId), JsonPrimitive(shelved))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun startTask(taskId: String, onResult: ((Boolean) -> Unit)? = null) {
        pendingStartFeedback.add(taskId)
        viewModelScope.launch {
            try {
                val task = api.call<TaskRecord>("StartTask", s(taskId))
                upsertTask(task)
                if (task.status == "running" && pendingStartFeedback.remove(taskId)) {
                    requestStartFeedback(taskId)
                }
                onResult?.invoke(true)
            } catch (error: Exception) {
                pendingStartFeedback.remove(taskId)
                showError(error)
                onResult?.invoke(false)
            }
        }
    }

    fun finishTask(taskId: String) {
        viewModelScope.launch {
            try {
                upsertTask(api.call<TaskRecord>("FinishTask", s(taskId)))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun retryLifecycle(taskId: String) {
        viewModelScope.launch {
            try {
                upsertTask(api.call<TaskRecord>("RetryTaskLifecycleCommandChain", s(taskId)))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    suspend fun getLifecycleCommandInput(taskId: String): String? {
        return try {
            api.call<String>("GetLifecycleCommandInput", s(taskId))
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    fun runTaskCommand(taskId: String, command: String, arguments: List<String>) {
        viewModelScope.launch {
            try {
                api.callVoid("RunTaskCommand", s(taskId), s(command), encodeStrings(arguments))
                showMessage("命令已执行")
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    // ------------------------- Git 操作 -------------------------

    suspend fun hasTaskGitWorkspace(taskId: String): Boolean {
        return try {
            api.call<Boolean>("HasTaskGitWorkspace", s(taskId))
        } catch (_: Exception) {
            false
        }
    }

    suspend fun listTaskGitRepositories(taskId: String, onError: ((String) -> Unit)? = null): List<GitRepositoryRecord>? {
        return try {
            api.call<List<GitRepositoryRecord>>("ListTaskGitRepositories", s(taskId))
        } catch (error: Exception) {
            onError?.invoke(error.message ?: "读取 Git 仓库失败")
            showError(error)
            null
        }
    }

    suspend fun commitTaskGitRepository(taskId: String, repositoryPath: String, message: String, onError: ((String) -> Unit)? = null): GitRepositoryRecord? {
        return try {
            api.call<GitRepositoryRecord>("CommitTaskGitRepository", s(taskId), s(repositoryPath), s(message))
        } catch (error: Exception) {
            onError?.invoke(error.message ?: "提交失败")
            showError(error)
            null
        }
    }

    suspend fun publishTaskGitRepository(taskId: String, repositoryPath: String, onError: ((String) -> Unit)? = null): GitRepositoryRecord? {
        return try {
            api.call<GitRepositoryRecord>("PublishTaskGitRepository", s(taskId), s(repositoryPath))
        } catch (error: Exception) {
            onError?.invoke(error.message ?: "发布失败")
            showError(error)
            null
        }
    }

    suspend fun syncTaskGitRepository(taskId: String, repositoryPath: String, onError: ((String) -> Unit)? = null): GitRepositoryRecord? {
        return try {
            api.call<GitRepositoryRecord>("SyncTaskGitRepository", s(taskId), s(repositoryPath))
        } catch (error: Exception) {
            onError?.invoke(error.message ?: "同步失败")
            showError(error)
            null
        }
    }

    // ------------------------- 终端 -------------------------

    suspend fun createTerminal(taskId: String, columns: Int = 100, rows: Int = 30): TerminalRecord? {
        return try {
            val info = api.call<TerminalInfo>("CreateTerminal", s(taskId), JsonPrimitive(columns), JsonPrimitive(rows))
            registerTerminal(info)
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun createCommandTerminal(
        taskId: String,
        command: String,
        arguments: List<String>,
        columns: Int = 100,
        rows: Int = 30,
    ): TerminalRecord? {
        return try {
            val info = api.call<TerminalInfo>(
                "CreateCommandTerminal",
                s(taskId), s(command), encodeStrings(arguments), JsonPrimitive(columns), JsonPrimitive(rows),
            )
            registerTerminal(info)
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun executeTaskMenuCommand(taskId: String, itemId: String, columns: Int = 100, rows: Int = 30): TerminalRecord? {
        return try {
            val result = api.call<TaskMenuCommandResult>(
                "ExecuteTaskMenuCommand",
                s(taskId), s(itemId), JsonPrimitive(columns), JsonPrimitive(rows),
            )
            result.terminal?.let { registerTerminal(it) }
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    private fun registerTerminal(info: TerminalInfo): TerminalRecord {
        val key = terminalEventKey(info.taskId, info.id)
        val alias = _localUi.value.terminalAliases[key]
        val record = TerminalRecord(
            id = info.id,
            taskId = info.taskId,
            state = if (info.state == "exited") "exited" else "active",
            command = info.command,
            alias = alias,
        )
        _terminals.update { current ->
            if (current.any { it.id == record.id && it.taskId == record.taskId }) {
                current.map { if (it.id == record.id && it.taskId == record.taskId) record.copy(title = it.title, realtimeStatus = it.realtimeStatus) else it }
            } else current + record
        }
        _localUi.update { local ->
            val next = local.copy(
                openTerminals = local.openTerminals.filterNot { it.taskId == info.taskId && it.terminalId == info.id } +
                    OpenTerminalState(taskId = info.taskId, terminalId = info.id, alias = alias),
            )
            localStore.save(next)
            next
        }
        return record
    }

    suspend fun terminalSnapshot(taskId: String, terminalId: String): TerminalSnapshot? {
        return try {
            api.call<TerminalSnapshot>("GetTerminalSnapshot", s(taskId), s(terminalId))
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    fun writeTerminal(taskId: String, terminalId: String, data: String) {
        if (data.isEmpty()) return
        terminalOps.trySend(TerminalOp.Write(taskId, terminalId, data))
    }

    fun resizeTerminal(taskId: String, terminalId: String, columns: Int, rows: Int) {
        terminalOps.trySend(TerminalOp.Resize(taskId, terminalId, columns, rows))
    }

    fun selectTerminal(taskId: String, terminalId: String) {
        viewModelScope.launch {
            try {
                api.callVoid("SelectTerminal", s(taskId), s(terminalId))
            } catch (_: Exception) {
            }
        }
    }

    fun clearSelectedTerminal() {
        viewModelScope.launch {
            try {
                api.callVoid("ClearSelectedTerminal")
            } catch (_: Exception) {
            }
        }
    }

    fun closeTerminal(taskId: String, terminalId: String) {
        viewModelScope.launch {
            try {
                api.callVoid("CloseTerminal", s(taskId), s(terminalId))
                _terminals.update { current ->
                    current.filterNot { it.taskId == taskId && it.id == terminalId }
                }
                val key = terminalEventKey(taskId, terminalId)
                removeOpenSession("terminal", taskId, terminalId)
                clearTerminalNotes(key)
                titleParsers.remove(key)
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun setTerminalAlias(taskId: String, terminalId: String, alias: String?) {
        val key = terminalEventKey(taskId, terminalId)
        val trimmed = alias?.trim().orEmpty()
        _terminals.update { current ->
            current.map { terminal ->
                if (terminal.taskId == taskId && terminal.id == terminalId) {
                    terminal.copy(alias = trimmed.ifEmpty { null })
                } else terminal
            }
        }
        _localUi.update { local ->
            val aliases = local.terminalAliases.toMutableMap()
            if (trimmed.isEmpty()) aliases.remove(key) else aliases[key] = trimmed
            val next = local.copy(
                terminalAliases = aliases,
                openTerminals = local.openTerminals.map { open ->
                    if (open.taskId == taskId && open.terminalId == terminalId) {
                        open.copy(alias = trimmed.ifEmpty { null })
                    } else open
                },
            )
            localStore.save(next)
            next
        }
    }

    fun terminalAlias(taskId: String, terminalId: String): String? =
        _localUi.value.terminalAliases[terminalEventKey(taskId, terminalId)]

    fun terminalNotes(taskId: String, terminalId: String): List<TerminalNoteEntry> =
        notesForKey(terminalEventKey(taskId, terminalId))

    fun notesForKey(key: String): List<TerminalNoteEntry> =
        _localUi.value.terminalNotes[key].orEmpty()

    fun addTerminalNote(taskId: String, terminalId: String, original: String, note: String) {
        addNoteForKey(terminalEventKey(taskId, terminalId), original, note)
    }

    fun addNoteForKey(key: String, original: String, note: String) {
        val trimmedNote = note.trim()
        if (trimmedNote.isEmpty()) return
        _localUi.update { local ->
            val notes = local.terminalNotes.toMutableMap()
            notes[key] = notes[key].orEmpty() + TerminalNoteEntry(original = original.trim(), note = trimmedNote)
            val next = local.copy(terminalNotes = notes)
            localStore.save(next)
            next
        }
    }

    fun clearTerminalNotes(taskId: String, terminalId: String) {
        clearNotesForKey(terminalEventKey(taskId, terminalId))
    }

    fun clearNotesForKey(key: String) {
        _localUi.update { local ->
            if (!local.terminalNotes.containsKey(key)) local
            else {
                val notes = local.terminalNotes.toMutableMap()
                notes.remove(key)
                val next = local.copy(terminalNotes = notes)
                localStore.save(next)
                next
            }
        }
    }

    private fun clearTerminalNotes(key: String) {
        clearNotesForKey(key)
    }

    fun noteClearAfterAction(key: String): Boolean = _localUi.value.noteClearAfterAction[key] ?: true

    fun setNoteClearAfterAction(key: String, clear: Boolean) {
        _localUi.update { local ->
            val next = local.copy(noteClearAfterAction = local.noteClearAfterAction + (key to clear))
            localStore.save(next)
            next
        }
    }

    // ------------------------- Agent 会话 -------------------------

    suspend fun startAgentChat(taskId: String, agent: String, command: String = ""): AgentSessionRecord? {
        return try {
            val info = api.call<AgentSessionInfo>("StartAgentChat", s(taskId), s(agent), s(command))
            registerAgentSession(info)
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun resumeAgentChat(taskId: String, agent: String, sessionRef: String, command: String = ""): AgentSessionRecord? {
        return try {
            val info = api.call<AgentSessionInfo>("ResumeAgentChat", s(taskId), s(agent), s(sessionRef), s(command))
            val record = registerAgentSession(info)
            hydrateAgentSession(record)
            record
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun forkAgentChat(session: AgentSessionRecord, prompt: String = ""): AgentSessionRecord? {
        return try {
            val info = api.call<AgentSessionInfo>("ForkAgentChat", s(session.taskId), s(session.id))
            val record = registerAgentSession(info)
            hydrateAgentSession(record)
            if (prompt.isNotBlank()) {
                sendAgentMessage(record, listOf(AgentInputPart(type = "text", text = prompt)), prompt, emptyList())
            }
            record
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    /** 清空本地时间线视图；服务端 /clear 会推送新的会话引用并触发时间线重新加载。 */
    fun clearAgentChat(session: AgentSessionRecord) {
        val view = _agentTimelineStates.value[session.id]?.view ?: timelineDefaultView()
        val fresh = createEmptyTimelineState(view).copy(
            info = _agentTimelineStates.value[session.id]?.info ?: session.info,
            loaded = true,
        )
        _agentTimelineStates.update { it + (session.id to fresh) }
        hydratedAgentSessions.add(session.id)
    }

    suspend fun restartAgentChat(session: AgentSessionRecord): AgentSessionRecord? {
        closeAgentChat(session)
        return startAgentChat(session.taskId, session.info.agent, session.info.command.orEmpty())
    }

    suspend fun retryReadOnlyAgentSession(session: AgentSessionRecord): AgentSessionRecord? {
        val ref = session.info.sessionRef?.takeIf { it.isNotBlank() } ?: return null
        return try {
            val info = api.call<AgentSessionInfo>(
                "ResumeAgentChat",
                s(session.taskId), s(session.info.agent), s(ref), s(session.info.command.orEmpty()),
            )
            _agentSessions.update { current -> current.filterNot { it.id == session.id } }
            _agentTimelineStates.update { it - session.id }
            _agentQueues.update { it - session.id }
            hydratedAgentSessions.remove(session.id)
            removeOpenSession("agent", session.taskId, session.id, session.info.sessionRef, session.info.agent)
            val record = registerAgentSession(info).copy(alias = session.alias)
            hydrateAgentSession(record)
            record
        } catch (error: Exception) {
            showError(error)
            _agentSessions.update { current ->
                current.map { if (it.id == session.id) it.copy(error = errorMessage(error)) else it }
            }
            null
        }
    }

    private fun registerAgentSession(info: AgentSessionInfo): AgentSessionRecord {
        val existing = _agentSessions.value.firstOrNull { session ->
            session.id == info.id ||
                (!info.sessionRef.isNullOrBlank() && session.taskId == info.taskId &&
                    session.info.agent == info.agent && session.info.sessionRef == info.sessionRef)
        }
        val alias = _localUi.value.agentAliases[info.id] ?: existing?.alias
        val record = createAgentSessionRecord(info).copy(alias = alias)
        _agentSessions.update { current ->
            val filtered = current.filterNot { session ->
                session.id == record.id ||
                    (!info.sessionRef.isNullOrBlank() && session.taskId == info.taskId &&
                        session.info.agent == info.agent && session.info.sessionRef == info.sessionRef)
            }
            filtered + record
        }
        _localUi.update { local ->
            val filtered = local.openAgents.filterNot { open ->
                matchesOpenAgent(open, info.taskId, info.id, info.sessionRef, info.agent)
            }
            val next = local.copy(
                openAgents = filtered +
                    OpenAgentState(taskId = info.taskId, sessionId = info.id, agent = info.agent, sessionRef = info.sessionRef, alias = alias, command = info.command),
            )
            localStore.save(next, immediate = true)
            next
        }
        return record
    }

    /** 把会话最新的运行时标识和别名写回本地打开记录，避免重启后保存过期的会话 ID。 */
    private fun syncOpenAgentState(record: AgentSessionRecord) {
        if (record.readOnly) return
        _localUi.update { local ->
            val index = local.openAgents.indexOfFirst { open ->
                matchesOpenAgent(open, record.taskId, record.id, record.info.sessionRef, record.info.agent)
            }
            if (index < 0) return@update local
            val current = local.openAgents[index]
            val updated = current.copy(
                taskId = record.taskId,
                agent = record.info.agent,
                sessionRef = record.info.sessionRef?.takeIf { it.isNotBlank() } ?: current.sessionRef,
                alias = record.alias ?: current.alias,
                command = record.info.command ?: current.command,
            )
            if (updated == current) return@update local
            val openAgents = mutableListOf<OpenAgentState>()
            local.openAgents.forEachIndexed { i, open ->
                if (i == index) openAgents.add(updated)
                else if (!sameOpenAgent(open, updated)) openAgents.add(open)
            }
            val next = local.copy(openAgents = openAgents)
            localStore.save(next, immediate = true)
            next
        }
    }

    private fun timelineDefaultView(): String {
        val style = normalizeAgentChatDisplayStyle(_settings.value?.agentChatDisplayStyle)
        return if (style == "compact") AGENT_TIMELINE_VIEW_COMPACT else AGENT_TIMELINE_VIEW_DETAILED
    }

    private fun timelineViewForSession(sessionId: String): String =
        _agentTimelineStates.value[sessionId]?.view ?: timelineDefaultView()

    /** 从统一时间线接口拉取快照并替换本地视图，保留展开状态并重新登记订阅。 */
    suspend fun hydrateAgentSession(session: AgentSessionRecord, viewOverride: String? = null, silent: Boolean = false) {
        if (viewOverride == null && !hydratedAgentSessions.add(session.id)) return
        hydratedAgentSessions.add(session.id)
        if (!hydratingAgentSessions.add(session.id)) return
        pendingAgentEvents.remove(session.id)
        val view = viewOverride ?: _agentTimelineStates.value[session.id]?.view ?: timelineDefaultView()
        var timelineSeq = 0L
        var applied = false
        try {
            val page = api.getAgentTimeline(agentTimelineTarget(session), view, "", 0)
            timelineSeq = page.seq
            agentSnapshotSeq[session.id] = maxOf(agentSnapshotSeq[session.id] ?: 0L, page.seq)
            applyTimelineSnapshot(session, page, view)
            applied = true
            val state = _agentTimelineStates.value[session.id]
            if (state != null) registerTimelineWatch(session, state)
        } catch (error: Exception) {
            hydratedAgentSessions.remove(session.id)
            pendingAgentEvents.remove(session.id)
            if (!silent && selectedAgentSessionId == session.id && (error as? RemoteException)?.code != "session_not_owned") {
                showError(error)
            }
        } finally {
            hydratingAgentSessions.remove(session.id)
            val remaining = pendingAgentEvents.remove(session.id)
            if (applied && remaining != null) {
                while (true) {
                    val event = remaining.poll() ?: break
                    if (event.seq > 0 && event.seq <= timelineSeq) continue
                    applyAgentEventToTimeline(session.id, event)
                }
            }
        }
    }

    private fun applyTimelineSnapshot(session: AgentSessionRecord, page: AgentTimelinePage, view: String) {
        var updatedRecord: AgentSessionRecord? = null
        _agentSessions.update { current ->
            current.map { record ->
                if (record.id != session.id) record
                else applyTimelinePageToSessionRecord(record, page).also { updatedRecord = it }
            }
        }
        updatedRecord?.let { syncOpenAgentState(it) }
        _agentTimelineStates.update { current ->
            val existing = current[session.id] ?: createEmptyTimelineState(view)
            val next = applyTimelinePage(existing.copy(view = view), page, view)
            current + (session.id to next)
        }
    }

    /** 切换会话的显示视图（compact/detailed）时重新拉取对应时间线。 */
    fun switchAgentTimelineView(session: AgentSessionRecord, view: String) {
        val normalized = if (view == AGENT_TIMELINE_VIEW_COMPACT) AGENT_TIMELINE_VIEW_COMPACT else AGENT_TIMELINE_VIEW_DETAILED
        val current = _agentTimelineStates.value[session.id]
        if (current != null && current.view == normalized && current.loaded) return
        hydratedAgentSessions.remove(session.id)
        _agentTimelineStates.update { states ->
            val state = states[session.id] ?: createEmptyTimelineState(normalized)
            states + (session.id to state.copy(view = normalized, loading = true, error = null))
        }
        viewModelScope.launch { hydrateAgentSession(session, viewOverride = normalized, silent = true) }
    }

    suspend fun listAgentSessionHistory(taskId: String): List<AgentHistorySummary>? {
        return try {
            api.call<List<AgentHistorySummary>>("ListAgentSessionHistory", s(taskId))
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    /** 按时间线游标加载更早轮次并前置合并。 */
    suspend fun loadOlderAgentTimeline(session: AgentSessionRecord): Boolean {
        val state = _agentTimelineStates.value[session.id] ?: return false
        if (state.loadingOlder || !state.hasMore || state.nextCursor.isBlank()) return false
        _agentTimelineStates.update { current ->
            val latest = current[session.id] ?: return@update current
            current + (session.id to latest.copy(loadingOlder = true))
        }
        return try {
            val page = api.getAgentTimeline(agentTimelineTarget(session), state.view, state.nextCursor, 0)
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: createEmptyTimelineState(state.view)
                current + (session.id to applyTimelinePage(latest, page, state.view, prepend = true))
            }
            true
        } catch (error: Exception) {
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: return@update current
                current + (session.id to latest.copy(loadingOlder = false, error = errorMessage(error)))
            }
            showError(error)
            if ((error as? RemoteException)?.code == "invalid_cursor") {
                viewModelScope.launch { reloadSessionTimeline(session) }
            }
            false
        }
    }

    /** 展开或收起精简视图某轮的总步骤；展开时总是重新拉取第一页并登记订阅。 */
    fun toggleTurnSteps(session: AgentSessionRecord, turnId: String) {
        val state = _agentTimelineStates.value[session.id] ?: createEmptyTimelineState(timelineDefaultView())
        val expanded = turnId in state.expandedTurnSteps
        val nextExpanded = if (expanded) state.expandedTurnSteps - turnId else state.expandedTurnSteps + turnId
        var nextState = state.copy(
            expandedTurnSteps = nextExpanded,
            // 同一轮只展开一个汇总面板：打开步骤时收起文件更改。
            expandedFileTurns = if (expanded) state.expandedFileTurns else state.expandedFileTurns - turnId,
        )
        if (expanded) {
            val stepIds = state.turnSteps[turnId]?.steps?.map { it.id }.orEmpty().toSet()
            nextState = nextState.copy(expandedSteps = nextState.expandedSteps - stepIds)
            commitTimelineState(session, nextState)
            return
        }
        val stepsState = state.turnSteps[turnId] ?: AgentTurnStepsState()
        nextState = nextState.copy(
            turnSteps = state.turnSteps + (turnId to stepsState.copy(loading = true, error = null)),
        )
        commitTimelineState(session, nextState)
        viewModelScope.launch { loadTurnSteps(session, turnId, "") }
    }

    /** 加载或重试某轮步骤列表；cursor 非空时追加下一页。 */
    fun loadTurnSteps(session: AgentSessionRecord, turnId: String, cursor: String = "") {
        viewModelScope.launch { loadTurnStepsInternal(session, turnId, cursor) }
    }

    private suspend fun loadTurnStepsInternal(session: AgentSessionRecord, turnId: String, cursor: String) {
        val state = _agentTimelineStates.value[session.id] ?: createEmptyTimelineState(timelineDefaultView())
        val previous = state.turnSteps[turnId] ?: AgentTurnStepsState()
        updateTimelineState(session, state.copy(
            turnSteps = state.turnSteps + (turnId to previous.copy(loading = true, error = null)),
        ))
        try {
            val page: AgentStepListPage = api.getAgentTurnSteps(agentTimelineTarget(session), turnId, cursor, 0)
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: return@update current
                val prev = latest.turnSteps[turnId] ?: AgentTurnStepsState()
                val applied = applyStepListPage(prev, page, cursor)
                current + (session.id to latest.copy(turnSteps = latest.turnSteps + (turnId to applied)))
            }
        } catch (error: Exception) {
            if (handleDetailExpired(session, error) {
                    val stepIds = it.turnSteps[turnId]?.steps?.map { step -> step.id }?.toSet().orEmpty()
                    it.copy(
                        expandedTurnSteps = it.expandedTurnSteps - turnId,
                        expandedSteps = it.expandedSteps - stepIds,
                        turnSteps = it.turnSteps - turnId,
                    )
                }
            ) return
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: return@update current
                val prev = latest.turnSteps[turnId] ?: AgentTurnStepsState()
                current + (session.id to latest.copy(
                    turnSteps = latest.turnSteps + (turnId to prev.copy(loading = false, error = errorMessage(error))),
                ))
            }
        }
    }

    /** 展开或收起单个步骤；展开时按需加载详情并登记订阅。 */
    fun toggleStep(session: AgentSessionRecord, turnId: String, stepId: String) {
        if (stepId.isBlank()) return
        val state = _agentTimelineStates.value[session.id] ?: createEmptyTimelineState(timelineDefaultView())
        val expanded = stepId in state.expandedSteps
        val nextExpanded = if (expanded) state.expandedSteps - stepId else state.expandedSteps + stepId
        var nextState = state.copy(expandedSteps = nextExpanded)
        val detailState = state.stepDetails[stepId]
        if (!expanded && (detailState?.detail == null || detailState.error != null)) {
            nextState = nextState.copy(
                stepDetails = state.stepDetails + (stepId to (detailState ?: AgentStepDetailState()).copy(loading = true, error = null)),
            )
        }
        commitTimelineState(session, nextState)
        if (!expanded) {
            viewModelScope.launch { loadStepDetailInternal(session, stepId, turnId, "") }
        }
    }

    private suspend fun loadStepDetailInternal(session: AgentSessionRecord, stepId: String, turnId: String, cursor: String) {
        val state = _agentTimelineStates.value[session.id] ?: createEmptyTimelineState(timelineDefaultView())
        val previous = state.stepDetails[stepId] ?: AgentStepDetailState()
        updateTimelineState(session, state.copy(
            stepDetails = state.stepDetails + (stepId to previous.copy(
                loading = cursor.isBlank(),
                loadingMore = cursor.isNotBlank(),
                error = null,
            )),
        ))
        try {
            val page: AgentDetailPage = api.getAgentStepDetail(agentTimelineTarget(session), stepId, cursor, 0)
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: return@update current
                val prev = latest.stepDetails[stepId] ?: AgentStepDetailState()
                val mergedDetail = appendStepDetailPage(prev.detail, page, cursor).let { merged ->
                    if (merged.turnId.isBlank() && turnId.isNotBlank()) merged.copy(turnId = turnId) else merged
                }
                val nextDetailState = prev.copy(
                    detail = mergedDetail,
                    nextCursor = page.nextCursor,
                    hasMore = page.hasMore,
                    truncated = page.truncated,
                    loading = false,
                    loadingMore = false,
                    error = null,
                )
                current + (session.id to latest.copy(stepDetails = latest.stepDetails + (stepId to nextDetailState)))
            }
        } catch (error: Exception) {
            if (handleDetailExpired(session, error) { it.copy(
                expandedSteps = it.expandedSteps - stepId,
                expandedGroups = it.expandedGroups.filterTo(linkedSetOf()) { group ->
                    val entry = findTimelineEntry(it, group)
                    entry != null && stepId !in timelineGroupStepIds(entry)
                },
                stepDetails = it.stepDetails - stepId,
            ) }) return
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: return@update current
                val prev = latest.stepDetails[stepId] ?: AgentStepDetailState()
                current + (session.id to latest.copy(
                    stepDetails = latest.stepDetails + (stepId to prev.copy(
                        loading = false,
                        loadingMore = false,
                        error = errorMessage(error),
                    )),
                ))
            }
        }
    }

    /** 继续加载被截断的步骤详情。 */
    fun loadMoreStepDetail(session: AgentSessionRecord, stepId: String) {
        val state = _agentTimelineStates.value[session.id] ?: return
        val detailState = state.stepDetails[stepId] ?: return
        val cursor = detailState.nextCursor
        if (cursor.isBlank() || detailState.loadingMore) return
        val turnId = detailState.detail?.turnId.orEmpty()
        viewModelScope.launch { loadStepDetailInternal(session, stepId, turnId, cursor) }
    }

    /** 重试加载步骤详情。 */
    fun retryStepDetail(session: AgentSessionRecord, stepId: String, turnId: String) {
        viewModelScope.launch { loadStepDetailInternal(session, stepId, turnId, "") }
    }

    /** 展开或收起详细视图中的分组条目（思考与工具组等），展开时批量加载子步骤详情。 */
    fun toggleDetailedGroup(session: AgentSessionRecord, turnId: String, entry: AgentTimelineEntry) {
        val groupId = entry.id
        if (groupId.isBlank()) return
        val state = _agentTimelineStates.value[session.id] ?: createEmptyTimelineState(timelineDefaultView())
        val expanded = groupId in state.expandedGroups
        val nextGroups = if (expanded) state.expandedGroups - groupId else state.expandedGroups + groupId
        val stepIds = timelineGroupStepIds(entry)
        var nextState = state.copy(expandedGroups = nextGroups)
        if (expanded) {
            nextState = nextState.copy(expandedSteps = nextState.expandedSteps - stepIds.toSet())
        } else {
            val nextSteps = nextState.expandedSteps + stepIds
            val nextDetails = nextState.stepDetails.toMutableMap()
            val toLoad = mutableListOf<String>()
            for (stepId in stepIds) {
                val currentDetail = nextDetails[stepId]
                if (currentDetail == null || currentDetail.detail == null || currentDetail.error != null) {
                    nextDetails[stepId] = (currentDetail ?: AgentStepDetailState()).copy(loading = true, error = null)
                    toLoad += stepId
                }
            }
            nextState = nextState.copy(expandedSteps = nextSteps, stepDetails = nextDetails)
            commitTimelineState(session, nextState)
            if (toLoad.isNotEmpty()) {
                viewModelScope.launch {
                    coroutineScope {
                        for (stepId in toLoad) {
                            launch { loadStepDetailInternal(session, stepId, turnId, "") }
                        }
                    }
                }
            }
            return
        }
        commitTimelineState(session, nextState)
    }

    /** 展开或收起某轮文件更改；展开时按需加载文件列表并登记订阅。 */
    fun toggleFileChanges(session: AgentSessionRecord, turnId: String) {
        val state = _agentTimelineStates.value[session.id] ?: createEmptyTimelineState(timelineDefaultView())
        val expanded = turnId in state.expandedFileTurns
        val nextExpanded = if (expanded) state.expandedFileTurns - turnId else state.expandedFileTurns + turnId
        var nextState = state.copy(
            expandedFileTurns = nextExpanded,
            // 同一轮只展开一个汇总面板：打开文件更改时收起步骤。
            expandedTurnSteps = if (expanded) state.expandedTurnSteps else state.expandedTurnSteps - turnId,
        )
        val fileState = state.fileChanges[turnId]
        if (!expanded && (fileState == null || fileState.error != null)) {
            nextState = nextState.copy(
                fileChanges = state.fileChanges + (turnId to (fileState ?: AgentFileChangesState()).copy(loading = true, error = null)),
            )
        }
        commitTimelineState(session, nextState)
        if (!expanded && (fileState == null || fileState.error != null)) {
            viewModelScope.launch { loadTurnFileChangesInternal(session, turnId) }
        }
    }

    /** 加载或重试某轮文件更改列表。 */
    fun loadTurnFileChanges(session: AgentSessionRecord, turnId: String) {
        viewModelScope.launch { loadTurnFileChangesInternal(session, turnId) }
    }

    private suspend fun loadTurnFileChangesInternal(session: AgentSessionRecord, turnId: String) {
        val state = _agentTimelineStates.value[session.id] ?: createEmptyTimelineState(timelineDefaultView())
        val previous = state.fileChanges[turnId] ?: AgentFileChangesState()
        updateTimelineState(session, state.copy(
            fileChanges = state.fileChanges + (turnId to previous.copy(loading = true, error = null)),
        ))
        try {
            val page = api.getAgentTurnFileChanges(agentTimelineTarget(session), turnId)
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: return@update current
                val turns = latest.turns.map { turn ->
                    if (turn.id == turnId) turn.copy(fileChanges = page.summary) else turn
                }
                current + (session.id to latest.copy(
                    turns = turns,
                    fileChanges = latest.fileChanges + (turnId to AgentFileChangesState(
                        files = page.files,
                        loading = false,
                        error = null,
                    )),
                ))
            }
        } catch (error: Exception) {
            if (handleDetailExpired(session, error) { it.copy(
                expandedFileTurns = it.expandedFileTurns - turnId,
                fileChanges = it.fileChanges - turnId,
            ) }) return
            _agentTimelineStates.update { current ->
                val latest = current[session.id] ?: return@update current
                val prev = latest.fileChanges[turnId] ?: AgentFileChangesState()
                current + (session.id to latest.copy(
                    fileChanges = latest.fileChanges + (turnId to prev.copy(loading = false, error = errorMessage(error))),
                ))
            }
        }
    }

    private fun updateTimelineState(session: AgentSessionRecord, next: AgentTimelineState) {
        _agentTimelineStates.update { it + (session.id to next) }
    }

    private fun commitTimelineState(session: AgentSessionRecord, next: AgentTimelineState) {
        updateTimelineState(session, next)
        registerTimelineWatch(session, next)
    }

    /** 向服务端登记当前展开的轮次、步骤和文件更改，收起时同步取消。 */
    private fun registerTimelineWatch(session: AgentSessionRecord, state: AgentTimelineState) {
        if (session.readOnly) return
        val watch = collectTimelineWatch(state)
        viewModelScope.launch {
            runCatching { api.setAgentDetailWatch(session.taskId, session.id, watch) }
        }
    }

    private fun findTimelineEntry(state: AgentTimelineState, entryId: String): AgentTimelineEntry? {
        for (turn in state.turns) {
            val entry = turn.entries.firstOrNull { it.id == entryId }
            if (entry != null) return entry
        }
        return null
    }

    /** 详情失效时收起对应展开并刷新时间线；普通错误返回 false 由调用方展示重试。 */
    private fun handleDetailExpired(
        session: AgentSessionRecord,
        error: Exception,
        collapse: (AgentTimelineState) -> AgentTimelineState,
    ): Boolean {
        val code = (error as? RemoteException)?.code
        if (code != "detail_expired" && code != "turn_not_found" && code != "step_not_found") return false
        _agentTimelineStates.update { current ->
            val state = current[session.id] ?: return@update current
            current + (session.id to collapse(state))
        }
        _agentTimelineStates.value[session.id]?.let { registerTimelineWatch(session, it) }
        viewModelScope.launch { reloadSessionTimeline(session) }
        return true
    }

    suspend fun sendAgentMessage(
        session: AgentSessionRecord,
        parts: List<AgentInputPart>,
        text: String,
        attachments: List<com.taskai.remote.model.AgentAttachment> = emptyList(),
    ): Boolean {
        val messageId = newMessageId()
        _agentTimelineStates.update { current ->
            val state = current[session.id] ?: createEmptyTimelineState(timelineDefaultView())
            current + (session.id to appendOptimisticUserMessage(state, messageId, text, attachments))
        }
        return try {
            api.callVoid("SendAgentMessage", s(session.taskId), s(session.id), encodeParts(withMessageId(parts, messageId)))
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun steerAgentMessage(session: AgentSessionRecord, queued: QueuedAgentMessage): Boolean {
        val messageId = newMessageId()
        return try {
            api.callVoid("SteerAgentMessage", s(session.taskId), s(session.id), encodeParts(withMessageId(queued.parts, messageId)))
            removeQueuedMessage(session.id, queued.id)
            _agentTimelineStates.update { current ->
                val state = current[session.id] ?: createEmptyTimelineState(timelineDefaultView())
                val already = state.turns.any { turn -> turn.entries.any { it.id == messageId && it.kind == "user" } }
                if (already) current
                else current + (session.id to appendOptimisticUserMessage(state, messageId, queued.text.ifBlank { "（附件）" }, queued.attachments))
            }
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    fun enqueueAgentMessage(
        sessionId: String,
        parts: List<AgentInputPart>,
        text: String,
        attachments: List<com.taskai.remote.model.AgentAttachment> = emptyList(),
    ) {
        val message = QueuedAgentMessage(
            id = "queued-${UUID.randomUUID()}",
            text = text,
            parts = parts,
            attachments = attachments,
        )
        _agentQueues.update { current ->
            current + (sessionId to (current[sessionId].orEmpty() + message))
        }
    }

    fun editQueuedMessage(sessionId: String, messageId: String, text: String) {
        val trimmed = text.trim()
        _agentQueues.update { current ->
            val updated = current[sessionId].orEmpty().map { queued ->
                if (queued.id != messageId) queued
                else {
                    val hasText = queued.parts.any { it.type == "text" }
                    val parts = if (hasText) {
                        var replaced = false
                        queued.parts.mapNotNull { part ->
                            if (part.type != "text") part
                            else if (!replaced) {
                                replaced = true
                                if (trimmed.isEmpty()) null else part.copy(text = trimmed)
                            } else null
                        }.let { filtered ->
                            if (filtered.none { it.type == "text" } && trimmed.isNotEmpty()) {
                                filtered + AgentInputPart(type = "text", text = trimmed)
                            } else filtered
                        }
                    } else if (trimmed.isNotEmpty()) {
                        listOf(AgentInputPart(type = "text", text = trimmed)) + queued.parts
                    } else queued.parts
                    queued.copy(text = trimmed, parts = parts)
                }
            }
            current + (sessionId to updated)
        }
    }

    fun removeQueuedMessage(sessionId: String, messageId: String) {
        _agentQueues.update { current ->
            current + (sessionId to current[sessionId].orEmpty().filterNot { it.id == messageId })
        }
    }

    private fun drainQueuedMessage(sessionId: String) {
        val session = _agentSessions.value.firstOrNull { it.id == sessionId } ?: return
        if (session.status == "question") return
        val queue = _agentQueues.value[sessionId].orEmpty()
        val next = queue.firstOrNull() ?: return
        if (session.state == "working") {
            if (!autoSteeringSessions.add(sessionId)) return
            viewModelScope.launch {
                try {
                    val current = _agentSessions.value.firstOrNull { it.id == sessionId }
                    if (current != null && current.state == "working") {
                        val sent = steerAgentMessage(current, next)
                        if (sent) {
                            val after = _agentSessions.value.firstOrNull { it.id == sessionId }
                            if (after?.state == "idle") {
                                autoSteeringSessions.remove(sessionId)
                                drainQueuedMessage(sessionId)
                                return@launch
                            }
                        }
                    }
                } finally {
                    autoSteeringSessions.remove(sessionId)
                }
            }
            return
        }
        if (session.state == "idle") {
            removeQueuedMessage(sessionId, next.id)
            viewModelScope.launch {
                sendAgentMessage(session, next.parts, next.text.ifBlank { "（附件）" }, next.attachments)
            }
        }
    }

    fun respondAgentApproval(session: AgentSessionRecord, requestId: String, decision: String) {
        _agentTimelineStates.update { current ->
            val state = current[session.id] ?: return@update current
            current + (session.id to resolveTimelineApproval(state, requestId, decision))
        }
        _agentSessions.update { current ->
            current.map { if (it.id == session.id && it.status == "question") it.copy(status = if (it.state == "working") "working" else "idle") else it }
        }
        viewModelScope.launch {
            try {
                api.respondAgentApproval(session.taskId, session.id, requestId, decision)
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun answerAgentQuestion(session: AgentSessionRecord, requestId: String, answers: List<AgentQuestionAnswer>) {
        _agentTimelineStates.update { current ->
            val state = current[session.id] ?: return@update current
            current + (session.id to resolveTimelineQuestion(state, requestId))
        }
        viewModelScope.launch {
            try {
                api.callVoid(
                    "AnswerAgentQuestion",
                    s(session.taskId), s(session.id), s(requestId),
                    AppJson.encodeToJsonElement(ListSerializer(AgentQuestionAnswer.serializer()), answers),
                )
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun interruptAgentTurn(session: AgentSessionRecord) {
        viewModelScope.launch {
            try {
                api.callVoid("InterruptAgentTurn", s(session.taskId), s(session.id))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun setAgentPermissionMode(session: AgentSessionRecord, mode: String) {
        val previous = session.info.mode
        _agentSessions.update { current ->
            current.map { if (it.id == session.id) it.copy(info = it.info.copy(mode = mode)) else it }
        }
        viewModelScope.launch {
            try {
                api.setAgentPermissionMode(session.taskId, session.id, mode)
                if (agentSupports(session.info.agent) { it.modeNextTurn }) {
                    showMessage("权限模式切换从下一个回合开始生效")
                }
            } catch (error: Exception) {
                // 请求被拒绝时恢复原模式，避免选择器停留在未生效的模式。
                _agentSessions.update { current ->
                    current.map {
                        if (it.id == session.id && it.info.mode == mode) it.copy(info = it.info.copy(mode = previous)) else it
                    }
                }
                showError(error)
            }
        }
    }

    fun setAgentModel(session: AgentSessionRecord, model: String) {
        viewModelScope.launch {
            try {
                api.callVoid("SetAgentModel", s(session.taskId), s(session.id), s(model))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun setAgentEffort(session: AgentSessionRecord, effort: String) {
        viewModelScope.launch {
            try {
                api.callVoid("SetAgentEffort", s(session.taskId), s(session.id), s(effort))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun closeAgentChat(session: AgentSessionRecord) {
        _agentSessions.update { current -> current.filterNot { it.id == session.id } }
        _agentTimelineStates.update { it - session.id }
        _agentQueues.update { it - session.id }
        hydratedAgentSessions.remove(session.id)
        hydratingAgentSessions.remove(session.id)
        pendingAgentEvents.remove(session.id)
        agentSnapshotSeq.remove(session.id)
        removeOpenSession("agent", session.taskId, session.id, session.info.sessionRef, session.info.agent)
        viewModelScope.launch {
            try {
                api.callVoid("CloseAgentChat", s(session.taskId), s(session.id))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun compactAgentChat(session: AgentSessionRecord, instruction: String = "") {
        viewModelScope.launch {
            try {
                api.compactAgentChat(session.taskId, session.id, instruction)
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    /** 还原 Claude 文件改动；失败时显示错误并返回 null，调用方应中止截断。 */
    suspend fun rewindAgentChatFiles(session: AgentSessionRecord, messageId: String): AgentRewindFilesResult? {
        return try {
            api.rewindAgentChatFiles(session.taskId, session.id, messageId)
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    /** 刷新 MCP 状态；失败时保留旧列表并显示错误。 */
    suspend fun refreshAgentChatMCP(session: AgentSessionRecord): List<AgentMCPServer>? {
        return try {
            val servers = api.refreshAgentChatMCP(session.taskId, session.id)
            _agentSessions.update { current ->
                current.map { if (it.id == session.id) it.copy(mcpServers = servers) else it }
            }
            servers
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    /** 响应 MCP 授权请求，成功后更新卡片状态并清除待处理标记。 */
    suspend fun respondAgentElicitation(
        session: AgentSessionRecord,
        requestId: String,
        action: String,
        content: Map<String, Any?>? = null,
    ): Boolean {
        return try {
            api.respondAgentChatElicitation(session.taskId, session.id, requestId, action, content)
            _agentTimelineStates.update { current ->
                val state = current[session.id] ?: return@update current
                current + (session.id to resolveTimelineElicitation(state, requestId, action))
            }
            _agentSessions.update { current ->
                current.map {
                    if (it.id == session.id && it.status == "question") {
                        it.copy(status = if (it.state == "working") "working" else "idle")
                    } else {
                        it
                    }
                }
            }
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun startAgentChatReview(session: AgentSessionRecord, target: AgentReviewTarget): Boolean {
        return try {
            api.startAgentChatReview(session.taskId, session.id, target)
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun renameAgentChat(session: AgentSessionRecord, name: String): Boolean {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return false
        return try {
            api.renameAgentChat(session.taskId, session.id, trimmed)
            _agentSessions.update { current ->
                current.map { if (it.id == session.id) it.copy(info = it.info.copy(title = trimmed)) else it }
            }
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    private fun detachAgentSession(session: AgentSessionRecord) {
        _agentSessions.update { current -> current.filterNot { it.id == session.id } }
        _agentTimelineStates.update { it - session.id }
        _agentQueues.update { it - session.id }
        hydratedAgentSessions.remove(session.id)
        hydratingAgentSessions.remove(session.id)
        pendingAgentEvents.remove(session.id)
        agentSnapshotSeq.remove(session.id)
        removeOpenSession("agent", session.taskId, session.id, session.info.sessionRef, session.info.agent)
    }

    suspend fun archiveAgentChat(session: AgentSessionRecord): Boolean {
        return try {
            api.archiveAgentChat(session.taskId, session.id)
            detachAgentSession(session)
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun deleteAgentChat(session: AgentSessionRecord): Boolean {
        return try {
            api.deleteAgentChat(session.taskId, session.id)
            detachAgentSession(session)
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun setAgentChatGoal(session: AgentSessionRecord, objective: String): Boolean {
        return try {
            api.setAgentChatGoal(session.taskId, session.id, objective)
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun clearAgentChatGoal(session: AgentSessionRecord): Boolean {
        return try {
            api.clearAgentChatGoal(session.taskId, session.id)
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun refreshAgentChatSkills(session: AgentSessionRecord): Boolean {
        return try {
            api.refreshAgentChatSkills(session.taskId, session.id)
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    // ------------------------- 本地文件链接与下载 -------------------------

    fun remoteBaseUrl(): String? = api.baseUrl()

    /** 解析代理消息中的本地文件目标；解析结果按任务和路径缓存。 */
    suspend fun resolveAgentFileLink(taskId: String, target: String): AgentFileLink? {
        return try {
            agentFileCache.resolve(taskId, target) { normalized ->
                api.resolveAgentFileLink(taskId, normalized)
            }
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    /** 读取本地图片字节并缓存，解码交给界面层在后台线程完成。 */
    suspend fun loadAgentFileImage(link: AgentFileLink): ByteArray? {
        return try {
            agentFileCache.image(link.url) { api.readAgentFile(link.url).bytes }
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    /** 读取 HTML 预览页面，失败时由预览组件显示重试入口。 */
    suspend fun loadAgentFilePreview(url: String): AgentFileHttpResponse? {
        return try {
            api.readAgentFile(url)
        } catch (error: Exception) {
            if ((error as? RemoteException)?.status == 401) onAuthFailure()
            null
        }
    }

    /** WebView 请求拦截线程同步读取同目录资源并自动附带登录 Cookie。 */
    fun fetchAgentFileResource(url: String, referer: String): AgentFileHttpResponse? {
        return api.fetchAgentFileSync(url, referer)
    }

    /** 下载本地文件到手机“下载”目录，失败只提示消息不影响会话内容。 */
    fun downloadAgentFile(link: AgentFileLink) {
        viewModelScope.launch {
            try {
                val savedName = saveAgentFileToDownloads(link)
                showMessage("已保存到下载目录：$savedName")
            } catch (_: SecurityException) {
                showErrorText("需要存储权限才能保存到下载目录")
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    /** 按系统版本保存到 MediaStore 下载目录或公共 Downloads 目录，重名自动加序号。 */
    private suspend fun saveAgentFileToDownloads(link: AgentFileLink): String = withContext(Dispatchers.IO) {
        val app = getApplication<Application>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = app.contentResolver
            val existing = queryDownloadFileNames(resolver)
            val fileName = uniqueDownloadFileName(link.name, existing)
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, agentFileMimeType(fileName))
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
            val uri = resolver.insert(collection, values) ?: throw IllegalStateException("无法创建下载文件")
            try {
                val output = resolver.openOutputStream(uri) ?: throw IllegalStateException("无法写入下载文件")
                output.use { api.downloadAgentFile(link.url, it) }
                val completed = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
                resolver.update(uri, completed, null, null)
            } catch (error: Exception) {
                runCatching { resolver.delete(uri, null, null) }
                throw error
            }
            fileName
        } else {
            if (app.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                throw SecurityException("缺少存储权限")
            }
            @Suppress("DEPRECATION")
            val directory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            if (!directory.exists() && !directory.mkdirs()) {
                throw IllegalStateException("无法创建下载目录")
            }
            val existing = directory.listFiles()?.map { it.name }?.toSet().orEmpty()
            val fileName = uniqueDownloadFileName(link.name, existing)
            val file = File(directory, fileName)
            try {
                FileOutputStream(file).use { output -> api.downloadAgentFile(link.url, output) }
            } catch (error: Exception) {
                runCatching { file.delete() }
                throw error
            }
            android.media.MediaScannerConnection.scanFile(
                app,
                arrayOf(file.absolutePath),
                arrayOf(agentFileMimeType(fileName)),
                null,
            )
            fileName
        }
    }

    private fun queryDownloadFileNames(resolver: android.content.ContentResolver): Set<String> {
        val names = mutableSetOf<String>()
        runCatching {
            resolver.query(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                arrayOf(MediaStore.Downloads.DISPLAY_NAME),
                null,
                null,
                null,
            )?.use { cursor ->
                while (cursor.moveToNext()) {
                    cursor.getString(0)?.takeIf { it.isNotBlank() }?.let { names.add(it) }
                }
            }
        }
        return names
    }

    fun stopAgentBackgroundTask(session: AgentSessionRecord, backgroundTaskId: String) {
        viewModelScope.launch {
            try {
                api.callVoid("StopAgentChatBackgroundTask", s(session.taskId), s(session.id), s(backgroundTaskId))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    suspend fun askAgentSideQuestion(
        session: AgentSessionRecord,
        question: String,
        history: List<AgentSideQuestionTurn>,
    ): String? {
        return try {
            api.call<String>(
                "AskAgentSideQuestion",
                s(session.taskId), s(session.id), s(question),
                AppJson.encodeToJsonElement(ListSerializer(AgentSideQuestionTurn.serializer()), history),
            )
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    fun askAgentSideQuestionEntry(session: AgentSessionRecord, question: String) {
        val trimmed = question.trim()
        if (trimmed.isEmpty()) return
        val existing = _agentSideQuestions.value[session.id].orEmpty()
        if (existing.any { it.pending }) {
            showErrorText("当前会话已有旁问正在等待答案，请稍后再试")
            return
        }
        val entry = AgentSideQuestionEntry(id = "side-${System.currentTimeMillis()}-${java.util.UUID.randomUUID().toString().take(6)}", question = trimmed, pending = true)
        _agentSideQuestions.update { it + (session.id to (it[session.id].orEmpty() + entry)) }
        val history = existing.filter { !it.pending && it.error == null && !it.answer.isNullOrBlank() }
            .map { AgentSideQuestionTurn(question = it.question, response = it.answer.orEmpty()) }
        viewModelScope.launch {
            val answer = askAgentSideQuestion(session, trimmed, history)
            _agentSideQuestions.update { current ->
                current + (session.id to current[session.id].orEmpty().map { item ->
                    if (item.id == entry.id) item.copy(pending = false, answer = answer, error = if (answer == null) "旁问请求失败" else null) else item
                })
            }
        }
    }

    fun deleteAgentSideQuestion(sessionId: String, entryId: String) {
        _agentSideQuestions.update { current ->
            val entries = current[sessionId].orEmpty()
            current + (sessionId to entries.filterNot { it.id == entryId })
        }
    }

    fun clearAgentSideQuestions(sessionId: String) {
        _agentSideQuestions.update { it + (sessionId to emptyList()) }
    }

    suspend fun confirmAgentSideQuestion(session: AgentSessionRecord, entry: AgentSideQuestionEntry): AgentSessionRecord? {
        val lines = mutableListOf("请使用工具读取相关文件确认这个旁问：${entry.question}")
        entry.answer?.takeIf { it.isNotBlank() }?.let { lines.add("之前的初步回答：$it") }
        return forkAgentChat(session, lines.joinToString("\n"))
    }

    suspend fun planAgentTruncate(session: AgentSessionRecord, messageId: String): AgentTruncatePlan? {
        return try {
            api.call<AgentTruncatePlan>("PlanAgentTruncate", s(session.taskId), s(session.id), s(messageId))
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun truncateAgentChat(session: AgentSessionRecord, messageId: String): Boolean {
        return try {
            val page = api.truncateAgentChat(session.taskId, session.id, messageId)
            val view = _agentTimelineStates.value[session.id]?.view ?: timelineDefaultView()
            var updatedRecord: AgentSessionRecord? = null
            _agentSessions.update { current ->
                current.map { item ->
                    if (item.id != session.id) item else {
                        val fromPage = applyTimelinePageToSessionRecord(item, page)
                        val state = if (fromPage.state == "working" || fromPage.state == "starting") "idle" else fromPage.state
                        val status = if (fromPage.status == "question" || fromPage.status == "working") "idle" else fromPage.status
                        fromPage.copy(info = fromPage.info.copy(state = state), status = status).also { updatedRecord = it }
                    }
                }
            }
            updatedRecord?.let { syncOpenAgentState(it) }
            _agentTimelineStates.update { current ->
                val existing = current[session.id] ?: createEmptyTimelineState(view)
                val reset = applyTimelinePage(existing.copy(view = view), page, view).copy(
                    expandedTurnSteps = emptySet(),
                    expandedSteps = emptySet(),
                    expandedGroups = emptySet(),
                    expandedFileTurns = emptySet(),
                    turnSteps = emptyMap(),
                    stepDetails = emptyMap(),
                    fileChanges = emptyMap(),
                )
                current + (session.id to reset)
            }
            _agentQueues.update { it + (session.id to emptyList()) }
            if (page.view.isNotBlank() && page.view != view) {
                viewModelScope.launch { reloadSessionTimeline(session, view) }
            }
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun validateAgentMessageAttachments(session: AgentSessionRecord, attachmentIds: List<String>): Boolean {
        if (attachmentIds.isEmpty()) return true
        return try {
            api.callVoid("ValidateAgentMessageAttachments", s(session.taskId), s(session.id), encodeStrings(attachmentIds))
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun addAgentAttachmentData(session: AgentSessionRecord, name: String, mediaType: String, data: String): List<com.taskai.remote.model.AgentAttachment>? {
        return try {
            api.call<List<com.taskai.remote.model.AgentAttachment>>(
                "AddAgentAttachmentData",
                s(session.taskId), s(session.id), s(name), s(mediaType), s(data),
            )
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    fun removeAgentAttachment(session: AgentSessionRecord, attachmentId: String) {
        viewModelScope.launch {
            try {
                api.callVoid("RemoveAgentAttachment", s(session.taskId), s(session.id), s(attachmentId))
            } catch (error: Exception) {
                showError(error)
            }
        }
    }

    fun setAgentAlias(sessionId: String, alias: String?) {
        val trimmed = alias?.trim().orEmpty()
        _agentSessions.update { current ->
            current.map { if (it.id == sessionId) it.copy(alias = trimmed.ifEmpty { null }) else it }
        }
        _localUi.update { local ->
            val aliases = local.agentAliases.toMutableMap()
            if (trimmed.isEmpty()) aliases.remove(sessionId) else aliases[sessionId] = trimmed
            val next = local.copy(
                agentAliases = aliases,
                openAgents = local.openAgents.map { open ->
                    if (open.sessionId == sessionId) open.copy(alias = trimmed.ifEmpty { null }) else open
                },
            )
            localStore.save(next)
            next
        }
    }

    fun selectAgentSession(session: AgentSessionRecord?) {
        selectedAgentSessionId = session?.id
    }

    // ------------------------- 设置与辅助数据 -------------------------

    suspend fun saveSettings(next: SettingsRecord): SettingsRecord? {
        val normalized = normalizeSettingsRecord(next)
        val appearance = localAppearanceFromSettings(normalized)
        val localNext = _localUi.value.copy(appearance = appearance)
        _localUi.value = localNext
        localStore.save(localNext)
        return try {
            val payload = buildSettingsPayload(normalized)
            val saved = api.callWith("SaveSettings", SettingsRecord.serializer(), payload)
            val merged = mergeLocalAppearance(saved)
            _settings.value = merged
            showMessage("设置已保存")
            merged
        } catch (error: Exception) {
            _settings.value = applyLocalAppearance(normalizeSettingsRecord(_settings.value ?: normalized), appearance)
            showError(error)
            null
        }
    }

    /** 首次选择会话界面样式时只保存到本机，不弹成功提示，失败保持选择框打开。 */
    suspend fun saveAgentChatDisplayStyle(style: String): Boolean {
        val current = _settings.value ?: return false
        val normalized = normalizeAgentChatDisplayStyle(style)
        if (normalized.isEmpty()) return false
        return try {
            val appearance = normalizeLocalAppearance(_localUi.value.appearance.copy(agentChatDisplayStyle = normalized))
            val localNext = _localUi.value.copy(appearance = appearance)
            _localUi.value = localNext
            localStore.save(localNext)
            _settings.value = applyLocalAppearance(current, appearance)
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    /** 提交管理员授权密码；密码不写入任何持久化状态或聊天记录。 */
    suspend fun respondPrivilegeRequest(requestId: String, password: String, cancelled: Boolean): Boolean {
        return try {
            api.callVoid(
                "RespondPrivilegeRequest",
                s(requestId),
                s(password),
                JsonPrimitive(cancelled),
            )
            _privilegeRequests.update { current -> current.filterNot { it.requestId == requestId } }
            _agentTimelineStates.update { current ->
                current.mapValues { (_, state) -> resolvePrivilegeEntry(state, requestId) }
            }
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    /** 合并服务端共享设置和安卓本机外观，供界面统一读取。 */
    private fun mergeLocalAppearance(settings: SettingsRecord): SettingsRecord =
        applyLocalAppearance(normalizeSettingsRecord(settings), _localUi.value.appearance)

    private fun buildSettingsPayload(next: SettingsRecord): JsonObject =
        TaskRpcPayloads.settingsPayload(next, _settings.value)

    suspend fun refreshExtraInfoData() {
        try {
            coroutineScope {
                val templates = async { api.call<List<ExtraInfoTemplate>>("ListExtraInfoTemplates") }
                val infos = async { api.call<List<ExtraInfo>>("ListExtraInfos") }
                _extraInfoTemplates.value = templates.await()
                _extraInfos.value = infos.await()
            }
        } catch (error: Exception) {
            showError(error)
        }
    }

    suspend fun saveExtraInfo(info: ExtraInfo): ExtraInfo? {
        return try {
            val saved = api.call<ExtraInfo>("SaveExtraInfo", AppJson.encodeToJsonElement(ExtraInfo.serializer(), info))
            refreshExtraInfoData()
            saved
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun deleteExtraInfo(infoId: String): Boolean {
        return try {
            api.callVoid("DeleteExtraInfo", s(infoId))
            refreshExtraInfoData()
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun saveExtraInfoTemplate(template: ExtraInfoTemplate): ExtraInfoTemplate? {
        return try {
            val saved = api.call<ExtraInfoTemplate>("SaveExtraInfoTemplate", AppJson.encodeToJsonElement(ExtraInfoTemplate.serializer(), template))
            refreshExtraInfoData()
            saved
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun deleteExtraInfoTemplate(templateId: String): Boolean {
        return try {
            api.callVoid("DeleteExtraInfoTemplate", s(templateId))
            refreshExtraInfoData()
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun saveExtraInfoCatalogue(name: String): String? {
        return try {
            val saved = api.call<String>("SaveExtraInfoCatalogue", s(name))
            refreshExtraInfoData()
            saved
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun deleteExtraInfoCatalogue(name: String): Boolean {
        return try {
            api.callVoid("DeleteExtraInfoCatalogue", s(name))
            refreshExtraInfoData()
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun listServerDirectories(path: String): ServerDirectoryListing? {
        return try {
            api.call<ServerDirectoryListing>("ListServerDirectories", s(path))
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun saveQuickInput(input: QuickInput): QuickInput? {
        return try {
            val saved = api.call<QuickInput>("SaveQuickInput", AppJson.encodeToJsonElement(QuickInput.serializer(), input))
            _quickInputs.value = api.call<List<QuickInput>>("ListQuickInputs")
            saved
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun deleteQuickInput(inputId: String): Boolean {
        return try {
            api.callVoid("DeleteQuickInput", s(inputId))
            _quickInputs.value = api.call<List<QuickInput>>("ListQuickInputs")
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun reorderQuickInputs(ids: List<String>): Boolean {
        return try {
            _quickInputs.value = api.call<List<QuickInput>>("ReorderQuickInputs", encodeStrings(ids))
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun refreshLifecycleData() {
        try {
            coroutineScope {
                val commands = async { api.call<List<LifecycleCommand>>("ListLifecycleCommands") }
                val chains = async { api.call<List<LifecycleCommandChain>>("ListLifecycleCommandChains") }
                val presets = async { api.call<List<LifecyclePreset>>("ListLifecyclePresets") }
                _lifecycleCommands.value = commands.await()
                _lifecycleChains.value = chains.await()
                _lifecyclePresets.value = presets.await()
            }
        } catch (error: Exception) {
            showError(error)
        }
    }

    suspend fun saveLifecycleCommand(command: LifecycleCommand): LifecycleCommand? {
        return try {
            val saved = api.call<LifecycleCommand>("SaveLifecycleCommand", AppJson.encodeToJsonElement(LifecycleCommand.serializer(), command))
            refreshLifecycleData()
            saved
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun deleteLifecycleCommand(id: String): Boolean {
        return try {
            api.callVoid("DeleteLifecycleCommand", s(id))
            refreshLifecycleData()
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun saveLifecycleChain(chain: LifecycleCommandChain): LifecycleCommandChain? {
        return try {
            val saved = api.call<LifecycleCommandChain>("SaveLifecycleCommandChain", AppJson.encodeToJsonElement(LifecycleCommandChain.serializer(), chain))
            refreshLifecycleData()
            saved
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun copyLifecycleChain(chainId: String): LifecycleCommandChain? {
        return try {
            val copied = api.call<LifecycleCommandChain>("CopyLifecycleCommandChain", s(chainId))
            refreshLifecycleData()
            copied
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun deleteLifecycleChain(id: String): Boolean {
        return try {
            api.callVoid("DeleteLifecycleCommandChain", s(id))
            refreshLifecycleData()
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun saveLifecyclePreset(preset: LifecyclePreset): LifecyclePreset? {
        return try {
            val saved = api.call<LifecyclePreset>("SaveLifecyclePreset", AppJson.encodeToJsonElement(LifecyclePreset.serializer(), preset))
            refreshLifecycleData()
            saved
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun copyLifecyclePreset(presetId: String): LifecyclePreset? {
        return try {
            val copied = api.call<LifecyclePreset>("CopyLifecyclePreset", s(presetId))
            refreshLifecycleData()
            copied
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun deleteLifecyclePreset(id: String): Boolean {
        return try {
            api.callVoid("DeleteLifecyclePreset", s(id))
            refreshLifecycleData()
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun saveDefaultLifecyclePreset(presetId: String): Boolean {
        return try {
            _settings.value = mergeLocalAppearance(api.call<SettingsRecord>("SaveDefaultLifecyclePreset", s(presetId)))
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun getGitLabImportDefaults(): GitLabConnectionDefaults? {
        return try {
            api.call<GitLabConnectionDefaults>("GetGitLabImportDefaults")
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun saveGitLabImportDefaults(address: String, username: String, token: String): Boolean {
        return try {
            api.callVoid("SaveGitLabImportDefaults", s(address), s(username), s(token))
            true
        } catch (error: Exception) {
            showError(error)
            false
        }
    }

    suspend fun listGitLabProjects(address: String, username: String, token: String): GitLabProjectListResult? {
        return try {
            api.call<GitLabProjectListResult>("ListGitLabProjects", s(address), s(username), s(token))
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    suspend fun importGitLabProjects(
        projects: List<com.taskai.remote.model.GitLabProject>,
        mode: String,
    ): GitLabImportResult? {
        return try {
            api.call<GitLabImportResult>(
                "ImportGitLabProjects",
                AppJson.encodeToJsonElement(ListSerializer(com.taskai.remote.model.GitLabProject.serializer()), projects),
                s(mode),
            ).also {
                refreshTasks()
                refreshExtraInfoData()
            }
        } catch (error: Exception) {
            showError(error)
            null
        }
    }

    // ------------------------- 本端状态辅助 -------------------------

    private fun removeOpenSession(
        kind: String,
        taskId: String,
        sessionId: String,
        sessionRef: String? = null,
        agent: String? = null,
    ) {
        _localUi.update { local ->
            val next = when (kind) {
                "terminal" -> local.copy(
                    openTerminals = local.openTerminals.filterNot { it.taskId == taskId && it.terminalId == sessionId },
                    lastPage = local.lastPage?.let { page ->
                        if (page.kind == "terminal" && page.taskId == taskId && page.terminalId == sessionId) {
                            LastPageState(kind = "task", taskId = taskId, listAware = true)
                        } else page
                    },
                )
                "agent" -> local.copy(
                    openAgents = local.openAgents.filterNot { open ->
                        matchesOpenAgent(open, taskId, sessionId, sessionRef, agent)
                    },
                    lastPage = local.lastPage?.let { page ->
                        if (matchesOpenAgentPage(page, taskId, sessionId, sessionRef, agent)) {
                            LastPageState(kind = "task", taskId = taskId, listAware = true)
                        } else page
                    },
                )
                else -> local
            }
            localStore.save(next, immediate = kind == "agent")
            next
        }
    }

    /** 将用户选择的图片缩放或视频复制到应用私有目录，仅作为本机背景，不上传服务端。 */
    fun setLocalBackgroundFromUri(uri: Uri) {
        viewModelScope.launch {
            val context = getApplication<Application>()
            val mime = runCatching { context.contentResolver.getType(uri) }.getOrNull().orEmpty().lowercase()
            val displayName = queryDisplayName(context, uri)
            val extension = displayName.substringAfterLast('.', "").lowercase()
            val isVideo = mime.startsWith("video/") ||
                extension in setOf("mp4", "webm", "mkv", "mov", "m4v", "3gp", "avi")
            val result = withContext(Dispatchers.IO) {
                try {
                    val dir = File(context.filesDir, "app-background").apply { mkdirs() }
                    if (isVideo) {
                        val targetExtension = when {
                            mime.contains("webm") || extension == "webm" -> "webm"
                            mime.contains("quicktime") || extension == "mov" -> "mov"
                            mime.contains("matroska") || extension == "mkv" -> "mkv"
                            else -> "mp4"
                        }
                        val target = File(dir, "video-${System.currentTimeMillis()}.$targetExtension")
                        val copiedBytes = context.contentResolver.openInputStream(uri)?.use { input ->
                            FileOutputStream(target).use { output -> input.copyTo(output) }
                        } ?: 0L
                        if (copiedBytes <= 0L || target.length() <= 0L) {
                            target.delete()
                            return@withContext null
                        }
                        val playable = runCatching {
                            val retriever = MediaMetadataRetriever()
                            try {
                                retriever.setDataSource(target.absolutePath)
                                retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes" ||
                                    (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) > 0L
                            } finally {
                                retriever.release()
                            }
                        }.getOrDefault(false)
                        if (!playable) {
                            target.delete()
                            return@withContext null
                        }
                        dir.listFiles()?.forEach { file -> if (file.absolutePath != target.absolutePath) file.delete() }
                        target.absolutePath
                    } else {
                        val bitmap = context.contentResolver.openInputStream(uri)?.use { input ->
                            BitmapFactory.decodeStream(input)
                        } ?: return@withContext null
                        val maxSide = 1600
                        val scale = minOf(1f, maxSide.toFloat() / maxOf(bitmap.width, bitmap.height))
                        val scaled = if (scale < 1f) {
                            Bitmap.createScaledBitmap(
                                bitmap,
                                (bitmap.width * scale).roundToInt().coerceAtLeast(1),
                                (bitmap.height * scale).roundToInt().coerceAtLeast(1),
                                true,
                            )
                        } else bitmap
                        val target = File(dir, "background-${System.currentTimeMillis()}.jpg")
                        val written = FileOutputStream(target).use { output ->
                            scaled.compress(Bitmap.CompressFormat.JPEG, 88, output)
                        }
                        if (scaled !== bitmap) scaled.recycle()
                        bitmap.recycle()
                        if (!written) {
                            target.delete()
                            return@withContext null
                        }
                        dir.listFiles()?.forEach { file -> if (file.absolutePath != target.absolutePath) file.delete() }
                        target.absolutePath
                    }
                } catch (_: Exception) {
                    null
                }
            }
            if (result == null) {
                showErrorText(if (isVideo) "读取背景视频失败，请确认视频格式受支持" else "读取背景图片失败，请重试")
                return@launch
            }
            _localUi.update { local ->
                val updated = if (isVideo) {
                    local.copy(localBackgroundVideoPath = result, localBackgroundImagePath = null)
                } else {
                    local.copy(localBackgroundImagePath = result, localBackgroundVideoPath = null)
                }
                localStore.save(updated)
                updated
            }
        }
    }

    /** 清除本机背景图片或视频并删除应用私有目录中的文件。 */
    fun clearLocalBackground() {
        val previousImage = _localUi.value.localBackgroundImagePath
        val previousVideo = _localUi.value.localBackgroundVideoPath
        _localUi.update { local ->
            val updated = local.copy(localBackgroundImagePath = null, localBackgroundVideoPath = null)
            localStore.save(updated)
            updated
        }
        listOfNotNull(previousImage, previousVideo).forEach { path ->
            runCatching { File(path).delete() }
        }
    }

    private fun queryDisplayName(context: Application, uri: Uri): String {
        return runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (index >= 0) cursor.getString(index) else null
                } else null
            }
        }.getOrNull()?.takeIf { it.isNotBlank() }
            ?: uri.lastPathSegment?.substringAfterLast('/').orEmpty()
    }

    /** 记录用户回到任务列表页；保留 taskId 让列表继续高亮上次任务。 */
    fun rememberLastListPage() {
        _localUi.update { local ->
            val next = LastPageState(kind = "list", taskId = local.lastPage?.taskId.orEmpty(), listAware = true)
            if (local.lastPage == next) return@update local
            val updated = local.copy(lastPage = next)
            localStore.save(updated)
            updated
        }
    }

    /** 记录用户最近停留的任务详情页面。 */
    fun rememberLastTaskPage(taskId: String) {
        val next = LastPageState(kind = "task", taskId = taskId, listAware = true)
        _localUi.update { local ->
            if (local.lastPage == next) return@update local
            val updated = local.copy(lastPage = next)
            localStore.save(updated)
            updated
        }
    }

    /** 记录用户最近停留的终端页面。 */
    fun rememberLastTerminalPage(taskId: String, terminalId: String) {
        val next = LastPageState(kind = "terminal", taskId = taskId, terminalId = terminalId, listAware = true)
        _localUi.update { local ->
            if (local.lastPage == next) return@update local
            val updated = local.copy(lastPage = next)
            localStore.save(updated)
            updated
        }
    }

    /** 记录用户最近停留的代理聊天页面，使用会话引用便于重启后重新匹配。 */
    fun rememberLastAgentPage(session: AgentSessionRecord) {
        val next = LastPageState(
            kind = "agent",
            taskId = session.taskId,
            agentSessionId = session.id,
            agent = session.info.agent,
            sessionRef = session.info.sessionRef.orEmpty(),
            listAware = true,
        )
        _localUi.update { local ->
            if (local.lastPage == next) return@update local
            val updated = local.copy(lastPage = next)
            localStore.save(updated)
            updated
        }
    }

    fun setAgentDraft(sessionId: String, text: String) {
        if (_localUi.value.agentDrafts[sessionId].orEmpty() == text) return
        _localUi.update { local ->
            val drafts = local.agentDrafts.toMutableMap()
            if (text.isBlank()) drafts.remove(sessionId) else drafts[sessionId] = text
            val next = local.copy(agentDrafts = drafts)
            localStore.save(next)
            next
        }
    }

    fun agentDraft(sessionId: String): String = _localUi.value.agentDrafts[sessionId].orEmpty()

    fun setTaskCollapsed(taskId: String, collapsed: Boolean) {
        _localUi.update { local ->
            val ids = local.collapsedTaskIds.toMutableSet()
            if (collapsed) ids.add(taskId) else ids.remove(taskId)
            val next = local.copy(collapsedTaskIds = ids.toList())
            localStore.save(next)
            next
        }
    }

    fun setTasksCollapsed(taskIds: Collection<String>, collapsed: Boolean) {
        if (taskIds.isEmpty()) return
        _localUi.update { local ->
            val ids = local.collapsedTaskIds.toMutableSet()
            if (collapsed) ids.addAll(taskIds) else ids.removeAll(taskIds.toSet())
            val next = local.copy(collapsedTaskIds = ids.toList())
            localStore.save(next)
            next
        }
    }

    fun setSelectedTaskStatus(status: String) {
        _localUi.update { local ->
            val next = local.copy(selectedTaskStatus = status)
            localStore.save(next)
            next
        }
    }

    // ------------------------- 错误处理与工具 -------------------------

    fun showError(error: Throwable) {
        val message = errorMessage(error)
        if (message.isNotBlank()) {
            _messages.tryEmit(UiMessage(message, isError = true, id = System.nanoTime()))
        }
        if (error is RemoteException && (error.status == 404 || error.status == 409)) {
            viewModelScope.launch {
                runCatching { refreshTasks() }
                runCatching { refreshSessionCatalog() }
            }
        }
    }

    fun showErrorText(message: String) {
        if (message.isNotBlank()) {
            _messages.tryEmit(UiMessage(message, isError = true, id = System.nanoTime()))
        }
    }

    fun showMessage(message: String) {
        if (message.isNotBlank()) {
            _messages.tryEmit(UiMessage(message, isError = false, id = System.nanoTime()))
        }
    }

    fun errorMessage(error: Throwable): String {
        return when (error) {
            is RemoteException -> error.message.ifBlank { if (error.status == 0) "网络请求失败" else "请求失败 (${error.status})" }
            else -> error.message ?: error.javaClass.simpleName
        }
    }

    private fun newMessageId(): String = "user-${System.currentTimeMillis()}-${UUID.randomUUID().toString().take(6)}"

    private fun withMessageId(parts: List<AgentInputPart>, messageId: String): List<AgentInputPart> =
        TaskRpcPayloads.withAgentMessageId(parts, messageId)

    private fun encodeExtraInfos(list: List<TaskExtraInfo>): JsonElement =
        AppJson.encodeToJsonElement(ListSerializer(TaskExtraInfo.serializer()), list)

    private fun encodeTemplateFields(map: Map<String, JsonElement>): JsonElement =
        AppJson.encodeToJsonElement(MapSerializer(String.serializer(), JsonElement.serializer()), map)

    private fun encodeStringMap(map: Map<String, String>): JsonElement =
        AppJson.encodeToJsonElement(MapSerializer(String.serializer(), String.serializer()), map)

    private fun encodeStrings(list: List<String>): JsonElement =
        AppJson.encodeToJsonElement(ListSerializer(String.serializer()), list)

    private fun encodeParts(list: List<AgentInputPart>): JsonElement =
        AppJson.encodeToJsonElement(ListSerializer(AgentInputPart.serializer()), list)

    private fun s(value: String): JsonElement = JsonPrimitive(value)

    companion object {
        const val KEY_SERVER_URL = "server_url"
    }
}
