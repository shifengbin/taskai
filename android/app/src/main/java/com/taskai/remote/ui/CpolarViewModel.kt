package com.taskai.remote.ui

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.taskai.remote.AndroidKeystoreCipher
import com.taskai.remote.CredentialStore
import com.taskai.remote.SharedPreferencesCredentialStorage
import com.taskai.remote.cpolar.Channel
import com.taskai.remote.cpolar.CpolarClient
import com.taskai.remote.cpolar.CpolarException
import com.taskai.remote.cpolar.CpolarSessionExpiredException
import com.taskai.remote.cpolar.SharedPreferencesCpolarSessionStore
import com.taskai.remote.shouldAutoLoginCpolar
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

enum class CpolarScreen { LOGIN, CHANNELS, MANUAL }

/** cpolar 登录、隧道列表与手动地址入口的状态管理。 */
class CpolarViewModel(application: Application) : AndroidViewModel(application) {
    private val prefs = application.getSharedPreferences("taskai", 0)
    private val cpolarSessionStore = SharedPreferencesCpolarSessionStore(prefs)
    private val cpolarClient = CpolarClient(sessionStore = cpolarSessionStore)
    private val credentialStore = CredentialStore(SharedPreferencesCredentialStorage(prefs), AndroidKeystoreCipher())

    private val _screen = MutableStateFlow(CpolarScreen.LOGIN)
    val screen: StateFlow<CpolarScreen> = _screen

    private val _email = MutableStateFlow("")
    val email: StateFlow<String> = _email

    private val _password = MutableStateFlow("")
    val password: StateFlow<String> = _password

    private val _rememberSession = MutableStateFlow(true)
    val rememberSession: StateFlow<Boolean> = _rememberSession

    private val _rememberPassword = MutableStateFlow(false)
    val rememberPassword: StateFlow<Boolean> = _rememberPassword

    private val _loginBusy = MutableStateFlow(false)
    val loginBusy: StateFlow<Boolean> = _loginBusy

    private val _loginError = MutableStateFlow("")
    val loginError: StateFlow<String> = _loginError

    private val _loginStatus = MutableStateFlow("")
    val loginStatus: StateFlow<String> = _loginStatus

    private val _channels = MutableStateFlow<List<Channel>>(emptyList())
    val channels: StateFlow<List<Channel>> = _channels

    private val _channelEmail = MutableStateFlow("")
    val channelEmail: StateFlow<String> = _channelEmail

    private val _channelStatusText = MutableStateFlow("")
    val channelStatusText: StateFlow<String> = _channelStatusText

    private val _channelsLoading = MutableStateFlow(false)
    val channelsLoading: StateFlow<Boolean> = _channelsLoading

    private val _manualUrl = MutableStateFlow("")
    val manualUrl: StateFlow<String> = _manualUrl

    private val _manualError = MutableStateFlow("")
    val manualError: StateFlow<String> = _manualError

    private val _connections = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val connections = _connections.asSharedFlow()

    private var autoLoginAttempted = false

    init {
        restoreCpolarOrShowLogin()
    }

    fun updateEmail(value: String) { _email.value = value }
    fun updatePassword(value: String) { _password.value = value }
    fun updateRememberSession(value: Boolean) { _rememberSession.value = value }
    fun updateRememberPassword(value: Boolean) { _rememberPassword.value = value }
    fun updateManualUrl(value: String) { _manualUrl.value = value }

    private fun restoreCpolarOrShowLogin() {
        val saved = cpolarClient.restoreSession()
        if (saved != null) {
            _screen.value = CpolarScreen.CHANNELS
            _channelEmail.value = saved.email
            _channelStatusText.value = "正在恢复 cpolar 会话…"
            loadChannels()
            return
        }
        val credentials = credentialStore.loadCpolarCredentials()
        if (shouldAutoLoginCpolar(false, credentials != null, autoLoginAttempted)) {
            autoLoginAttempted = true
            _email.value = credentials!!.email
            _password.value = credentials.password
            _rememberPassword.value = true
            _screen.value = CpolarScreen.LOGIN
            submitCpolarLogin()
            return
        }
        showCpolarLogin()
    }

    fun showCpolarLogin(message: String? = null) {
        _screen.value = CpolarScreen.LOGIN
        val saved = credentialStore.loadCpolarCredentials()
        if (saved != null) {
            _email.value = saved.email
            _password.value = saved.password
            _rememberPassword.value = true
        } else {
            _email.value = prefs.getString(KEY_CPOLAR_EMAIL, "").orEmpty()
            _password.value = ""
            _rememberPassword.value = false
        }
        _loginError.value = message.orEmpty()
        _loginStatus.value = ""
        _loginBusy.value = false
    }

    fun submitCpolarLogin() {
        val email = _email.value.trim()
        val password = _password.value
        if (email.isEmpty()) {
            _loginError.value = "请输入 cpolar 邮箱地址"
            return
        }
        if (password.isEmpty()) {
            _loginError.value = "请输入 cpolar 密码"
            return
        }
        if (_loginBusy.value) return
        _loginError.value = ""
        _loginStatus.value = "正在登录 cpolar…"
        _loginBusy.value = true
        val rememberSession = _rememberSession.value
        val rememberPassword = _rememberPassword.value
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    cpolarClient.login(email, password, persistSession = rememberSession)
                }
                prefs.edit().putString(KEY_CPOLAR_EMAIL, email).apply()
                if (rememberPassword) {
                    credentialStore.saveCpolarCredentials(email, password)
                } else {
                    credentialStore.clearCpolarCredentials()
                }
                _loginBusy.value = false
                _loginStatus.value = ""
                _screen.value = CpolarScreen.CHANNELS
                _channelEmail.value = email
                _channelStatusText.value = "正在读取 cpolar 穿透隧道…"
                _channels.value = emptyList()
                loadChannels()
            } catch (error: Exception) {
                _loginBusy.value = false
                _loginStatus.value = ""
                _loginError.value = cpolarMessage(error)
            }
        }
    }

    fun loadChannels() {
        if (_channelsLoading.value) return
        _channelsLoading.value = true
        _channelStatusText.value = "正在读取 cpolar 穿透隧道…"
        viewModelScope.launch {
            try {
                val list = withContext(Dispatchers.IO) { cpolarClient.fetchChannels() }
                _channelsLoading.value = false
                _channels.value = list
                _channelStatusText.value = if (list.isEmpty()) {
                    "未读取到 cpolar 隧道。请先在 cpolar 创建指向 TaskAI 远程端口（默认 18766）的 HTTP 隧道。"
                } else {
                    "共 ${list.size} 条隧道，点击“连接”进入 TaskAI 登录页。请确保 PC 端“对外访问地址”与该隧道公网 HTTPS 地址匹配（动态域名可配置为 https://*.cpolar.*）。"
                }
            } catch (error: CpolarSessionExpiredException) {
                _channelsLoading.value = false
                cpolarClient.clearSession()
                showCpolarLogin(error.message ?: "cpolar 登录已过期，请重新登录")
            } catch (error: Exception) {
                _channelsLoading.value = false
                _channelStatusText.value = "读取失败：${cpolarMessage(error)}"
            }
        }
    }

    fun logoutCpolar() {
        cpolarClient.clearSession()
        credentialStore.clearCpolarCredentials()
        _channels.value = emptyList()
        showCpolarLogin("已退出 cpolar 登录")
    }

    fun connectChannel(channel: Channel) {
        val url = channel.connectableUrl ?: return
        _connections.tryEmit(url)
    }

    fun showManualUrlView() {
        _screen.value = CpolarScreen.MANUAL
        _manualUrl.value = prefs.getString(KEY_SERVER_URL, "").orEmpty()
        _manualError.value = ""
    }

    fun submitManualAddress() {
        val raw = _manualUrl.value.trim()
        val normalized = normalizeHttpsUrl(raw)
        if (normalized == null) {
            _manualError.value = "请输入以 https:// 开头的服务器地址"
            return
        }
        _manualError.value = ""
        prefs.edit().putString(KEY_SERVER_URL, normalized).apply()
        _connections.tryEmit(normalized)
    }

    private fun normalizeHttpsUrl(raw: String): String? {
        if (!raw.startsWith("https://", ignoreCase = true)) return null
        val parsed = runCatching { Uri.parse(raw) }.getOrNull() ?: return null
        if (!parsed.scheme.equals("https", ignoreCase = true) || parsed.host.isNullOrEmpty()) return null
        return raw.trimEnd('/')
    }

    private fun cpolarMessage(error: Exception): String = when (error) {
        is CpolarException -> error.message ?: "cpolar 操作失败"
        else -> error.message ?: error.javaClass.simpleName
    }

    companion object {
        const val KEY_CPOLAR_EMAIL = "cpolar_email"
        const val KEY_SERVER_URL = "server_url"
    }
}
