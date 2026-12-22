package com.taskai.remote

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.taskai.remote.cpolar.Channel
import com.taskai.remote.cpolar.ChannelProtocol
import com.taskai.remote.cpolar.ChannelStatus
import com.taskai.remote.cpolar.CpolarClient
import com.taskai.remote.cpolar.CpolarException
import com.taskai.remote.cpolar.CpolarSessionExpiredException
import com.taskai.remote.cpolar.SharedPreferencesCpolarSessionStore
import java.util.concurrent.Executors

/**
 * TaskAI 安卓远程客户端外壳：
 * 使用 cpolar 账号登录读取穿透隧道列表，点击连接后通过 WebView 加载远程界面并进入 TaskAI 登录流程。
 */
class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var loginView: ScrollView
    private lateinit var emailInput: EditText
    private lateinit var passwordInput: EditText
    private lateinit var rememberCheck: CheckBox
    private lateinit var rememberPasswordCheck: CheckBox
    private lateinit var loginButton: Button
    private lateinit var loginStatus: TextView
    private lateinit var loginError: TextView

    private lateinit var channelListView: LinearLayout
    private lateinit var channelAccount: TextView
    private lateinit var channelListContainer: LinearLayout
    private lateinit var channelStatusText: TextView
    private lateinit var refreshButton: Button

    private lateinit var manualUrlView: LinearLayout
    private lateinit var urlInput: EditText
    private lateinit var errorView: TextView

    private var webView: WebView? = null
    @Volatile
    private var serverOrigin: String = ""
    @Volatile
    private var currentPageOrigin: String = ""
    private var pageLoadFailed: Boolean = false
    private var webEntry: WebEntry = WebEntry.CHANNELS
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private val requestFileChooser = 1001
    private val ioExecutor = Executors.newSingleThreadExecutor()

    private enum class WebEntry { CHANNELS, MANUAL }

    private lateinit var cpolarSessionStore: SharedPreferencesCpolarSessionStore
    private lateinit var cpolarClient: CpolarClient
    private lateinit var credentialStore: CredentialStore
    private var loadingChannels = false
    private var autoLoginAttempted = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        root.setBackgroundColor(Color.WHITE)
        setContentView(root)
        cpolarSessionStore = SharedPreferencesCpolarSessionStore(prefs())
        cpolarClient = CpolarClient(sessionStore = cpolarSessionStore)
        credentialStore = CredentialStore(SharedPreferencesCredentialStorage(prefs()), AndroidKeystoreCipher())
        buildLoginView()
        buildChannelListView()
        buildManualUrlView()
        restoreCpolarOrShowLogin()
    }

    override fun onDestroy() {
        ioExecutor.shutdownNow()
        webView?.destroy()
        webView = null
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        webView?.resumeTimers()
    }

    override fun onPause() {
        webView?.pauseTimers()
        CookieManager.getInstance().flush()
        Log.i("TaskAI", "cookie flush onPause")
        super.onPause()
    }

    override fun onStop() {
        CookieManager.getInstance().flush()
        Log.i("TaskAI", "cookie flush onStop")
        super.onStop()
    }

    private fun prefs() = getSharedPreferences("taskai", Context.MODE_PRIVATE)

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun label(text: String, size: Float, color: Int = Color.BLACK, bold: Boolean = false): TextView {
        return TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            if (bold) {
                typeface = android.graphics.Typeface.DEFAULT_BOLD
            }
        }
    }

    private fun cardBackground(): GradientDrawable = GradientDrawable().apply {
        setColor(Color.rgb(248, 250, 252))
        setStroke(dp(1), Color.rgb(203, 213, 225))
        cornerRadius = dp(10).toFloat()
    }

    private fun buildLoginView() {
        val scroll = ScrollView(this)
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(48), dp(24), dp(24))
        }
        val title = label("连接 TaskAI", 24f, Color.BLACK, true)
        val subtitle = label("使用 cpolar 账号登录读取穿透隧道，点击隧道“连接”后进入 TaskAI 登录流程。", 14f, Color.DKGRAY).apply {
            setPadding(0, dp(12), 0, dp(24))
        }
        emailInput = EditText(this).apply {
            setHint("cpolar 邮箱地址")
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
            setSingleLine(true)
        }
        passwordInput = EditText(this).apply {
            setHint("cpolar 密码")
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine(true)
        }
        rememberCheck = CheckBox(this).apply {
            text = "保持 cpolar 登录状态"
            isChecked = true
        }
        rememberPasswordCheck = CheckBox(this).apply {
            text = "记住密码（下次自动登录 cpolar）"
            isChecked = false
        }
        loginButton = Button(this).apply {
            text = "登录并读取隧道"
            setOnClickListener { submitCpolarLogin() }
        }
        val manualButton = Button(this).apply {
            text = "手动输入服务器地址"
            setOnClickListener { showManualUrlView() }
        }
        loginStatus = label("", 13f, Color.DKGRAY)
        loginError = label("", 14f, Color.RED).apply {
            setPadding(0, dp(10), 0, 0)
        }
        val params = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(8)
        }
        content.addView(title)
        content.addView(subtitle, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        content.addView(emailInput, params)
        content.addView(passwordInput, params)
        content.addView(rememberCheck, params)
        content.addView(rememberPasswordCheck, params)
        content.addView(loginButton, params)
        content.addView(manualButton, params)
        content.addView(loginStatus, params)
        content.addView(loginError, params)
        scroll.addView(content)
        loginView = scroll
        root.addView(loginView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun buildChannelListView() {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(20), dp(16), dp(16))
        }
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = label("cpolar 穿透隧道", 20f, Color.BLACK, true)
        header.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        refreshButton = Button(this).apply {
            text = "刷新"
            setOnClickListener { loadChannels() }
        }
        val logoutButton = Button(this).apply {
            text = "退出"
            setOnClickListener { logoutCpolar() }
        }
        header.addView(refreshButton)
        header.addView(logoutButton)
        channelAccount = label("", 13f, Color.DKGRAY).apply {
            setPadding(0, dp(6), 0, dp(8))
        }
        channelStatusText = label("", 13f, Color.DKGRAY).apply {
            setPadding(0, dp(10), 0, dp(8))
        }
        val scroll = ScrollView(this)
        channelListContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        scroll.addView(channelListContainer)
        val manualButton = Button(this).apply {
            text = "手动输入服务器地址"
            setOnClickListener { showManualUrlView() }
        }
        container.addView(header)
        container.addView(channelAccount)
        container.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        container.addView(channelStatusText)
        container.addView(manualButton)
        channelListView = container
        channelListView.visibility = View.GONE
        root.addView(channelListView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun buildManualUrlView() {
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(48), dp(24), dp(24))
        }
        val title = label("手动连接服务器", 22f, Color.BLACK, true)
        val hint = label("输入电脑上配置的 HTTPS 对外访问地址", 14f, Color.DKGRAY).apply {
            setPadding(0, dp(12), 0, dp(20))
        }
        urlInput = EditText(this).apply {
            setHint("https://taskai.example.com")
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine(true)
        }
        errorView = label("", 14f, Color.RED).apply {
            setPadding(0, dp(12), 0, dp(8))
        }
        val connect = Button(this).apply {
            text = "连接"
            setOnClickListener { submitManualAddress() }
        }
        val back = Button(this).apply {
            text = "返回 cpolar 登录"
            setOnClickListener { showCpolarLogin() }
        }
        val params = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(8)
        }
        content.addView(title)
        content.addView(hint)
        content.addView(urlInput, params)
        content.addView(connect, params)
        content.addView(back, params)
        content.addView(errorView, params)
        manualUrlView = content
        manualUrlView.visibility = View.GONE
        root.addView(manualUrlView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun hideKeyboard() {
        val manager = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        manager?.hideSoftInputFromWindow(currentFocus?.windowToken, 0)
        currentFocus?.clearFocus()
    }

    private fun restoreCpolarOrShowLogin() {
        val saved = cpolarClient.restoreSession()
        if (saved != null) {
            showChannelListView(saved.email, "正在恢复 cpolar 会话…")
            loadChannels()
            return
        }
        val credentials = credentialStore.loadCpolarCredentials()
        if (shouldAutoLoginCpolar(false, credentials != null, autoLoginAttempted)) {
            autoLoginAttempted = true
            showCpolarLogin()
            submitCpolarLogin()
            return
        }
        showCpolarLogin()
    }

    private fun showCpolarLogin(message: String? = null) {
        loginView.visibility = View.VISIBLE
        channelListView.visibility = View.GONE
        manualUrlView.visibility = View.GONE
        webView?.visibility = View.GONE
        val saved = credentialStore.loadCpolarCredentials()
        if (saved != null) {
            emailInput.setText(saved.email)
            passwordInput.setText(saved.password)
            rememberPasswordCheck.isChecked = true
        } else {
            emailInput.setText(prefs().getString(KEY_CPOLAR_EMAIL, "").orEmpty())
            passwordInput.setText("")
            rememberPasswordCheck.isChecked = false
        }
        loginError.text = message.orEmpty()
        loginStatus.text = ""
        setLoginLoading(false)
    }

    private fun setLoginLoading(loading: Boolean) {
        loginButton.isEnabled = !loading
        emailInput.isEnabled = !loading
        passwordInput.isEnabled = !loading
        rememberCheck.isEnabled = !loading
        rememberPasswordCheck.isEnabled = !loading
        loginButton.text = if (loading) "正在登录…" else "登录并读取隧道"
    }

    private fun submitCpolarLogin() {
        val email = emailInput.text?.toString()?.trim().orEmpty()
        val password = passwordInput.text?.toString().orEmpty()
        if (email.isEmpty()) {
            loginError.text = "请输入 cpolar 邮箱地址"
            return
        }
        if (password.isEmpty()) {
            loginError.text = "请输入 cpolar 密码"
            return
        }
        hideKeyboard()
        loginError.text = ""
        loginStatus.text = "正在登录 cpolar…"
        setLoginLoading(true)
        val remember = rememberCheck.isChecked
        val rememberPassword = rememberPasswordCheck.isChecked
        ioExecutor.execute {
            try {
                cpolarClient.login(email, password, persistSession = remember)
                prefs().edit().putString(KEY_CPOLAR_EMAIL, email).apply()
                if (rememberPassword) {
                    credentialStore.saveCpolarCredentials(email, password)
                } else {
                    credentialStore.clearCpolarCredentials()
                }
                runOnUiThread {
                    setLoginLoading(false)
                    showChannelListView(email, "正在读取 cpolar 穿透隧道…")
                    loadChannels()
                }
            } catch (error: Exception) {
                runOnUiThread {
                    setLoginLoading(false)
                    loginStatus.text = ""
                    loginError.text = cpolarMessage(error)
                }
            }
        }
    }

    private fun showChannelListView(email: String, statusText: String) {
        loginView.visibility = View.GONE
        manualUrlView.visibility = View.GONE
        webView?.visibility = View.GONE
        channelListView.visibility = View.VISIBLE
        channelAccount.text = "cpolar 账号：$email"
        channelStatusText.text = statusText
        channelListContainer.removeAllViews()
    }

    private fun logoutCpolar() {
        cpolarClient.clearSession()
        credentialStore.clearCpolarCredentials()
        channelListContainer.removeAllViews()
        showCpolarLogin("已退出 cpolar 登录")
    }

    private fun loadChannels() {
        if (loadingChannels) return
        loadingChannels = true
        refreshButton.isEnabled = false
        channelStatusText.text = "正在读取 cpolar 穿透隧道…"
        ioExecutor.execute {
            try {
                val channels = cpolarClient.fetchChannels()
                runOnUiThread {
                    loadingChannels = false
                    refreshButton.isEnabled = true
                    renderChannels(channels)
                }
            } catch (error: CpolarSessionExpiredException) {
                runOnUiThread {
                    loadingChannels = false
                    refreshButton.isEnabled = true
                    cpolarClient.clearSession()
                    showCpolarLogin(error.message ?: "cpolar 登录已过期，请重新登录")
                }
            } catch (error: Exception) {
                runOnUiThread {
                    loadingChannels = false
                    refreshButton.isEnabled = true
                    channelStatusText.text = "读取失败：${cpolarMessage(error)}"
                }
            }
        }
    }

    private fun renderChannels(channels: List<Channel>) {
        channelListContainer.removeAllViews()
        if (channels.isEmpty()) {
            channelStatusText.text = "未读取到 cpolar 隧道。请先在 cpolar 创建指向 TaskAI 远程端口（默认 18766）的 HTTP 隧道。"
            return
        }
        channelStatusText.text = "共 ${channels.size} 条隧道，点击“连接”进入 TaskAI 登录页。请确保 PC 端“对外访问地址”与该隧道公网 HTTPS 地址匹配（动态域名可配置为 https://*.cpolar.*）。"
        channels.forEach { channel ->
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = cardBackground()
                setPadding(dp(14), dp(12), dp(14), dp(12))
            }
            val titleRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            val name = label(channel.name.ifBlank { "未命名隧道" }, 16f, Color.BLACK, true)
            val status = label(channelStatusLabel(channel.status), 12f, channelStatusColor(channel.status))
            titleRow.addView(name, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            titleRow.addView(status)
            val protocolLabel = label("协议：${channel.protocol.name}", 13f, Color.DKGRAY)
            val addressLabel = label("公网地址：${channel.displayAddress}", 13f, Color.DKGRAY)
            val localLabel = label("本地地址：${channel.localAddress ?: "-"}${if (isTaskaiPort(channel)) "（TaskAI）" else ""}", 13f, Color.DKGRAY)
            val connectButton = Button(this).apply {
                val connectable = channel.connectableUrl
                if (connectable != null) {
                    text = "连接"
                    setOnClickListener { connectChannel(channel) }
                } else {
                    text = if (channel.protocol == ChannelProtocol.TCP) "TCP 隧道不支持网页连接" else "缺少公网地址"
                    isEnabled = false
                }
            }
            card.addView(titleRow)
            card.addView(protocolLabel)
            card.addView(addressLabel)
            card.addView(localLabel)
            card.addView(connectButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(8)
            })
            val cardParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10)
            }
            channelListContainer.addView(card, cardParams)
        }
    }

    private fun isTaskaiPort(channel: Channel): Boolean {
        val local = channel.localAddress ?: return false
        return local.endsWith(":18766")
    }

    private fun channelStatusLabel(status: ChannelStatus): String = when (status) {
        ChannelStatus.ONLINE -> "在线"
        ChannelStatus.OFFLINE -> "离线"
        ChannelStatus.UNKNOWN -> "状态未知"
    }

    private fun channelStatusColor(status: ChannelStatus): Int = when (status) {
        ChannelStatus.ONLINE -> Color.rgb(22, 163, 74)
        ChannelStatus.OFFLINE -> Color.rgb(220, 38, 38)
        ChannelStatus.UNKNOWN -> Color.GRAY
    }

    private fun connectChannel(channel: Channel) {
        val url = channel.connectableUrl
        if (url == null) {
            Toast.makeText(this, "该隧道不是 HTTP/HTTPS 协议，无法打开 TaskAI 页面", Toast.LENGTH_LONG).show()
            return
        }
        webEntry = WebEntry.CHANNELS
        connectTo(url)
    }

    private fun showManualUrlView() {
        loginView.visibility = View.GONE
        channelListView.visibility = View.GONE
        webView?.visibility = View.GONE
        manualUrlView.visibility = View.VISIBLE
        urlInput.setText(prefs().getString(KEY_SERVER_URL, "").orEmpty())
        errorView.text = ""
    }

    private fun submitManualAddress() {
        val raw = urlInput.text.toString().trim()
        val normalized = normalizeServerURL(raw)
        if (normalized == null) {
            errorView.text = "请输入以 https:// 开头的服务器地址"
            return
        }
        errorView.text = ""
        prefs().edit().putString(KEY_SERVER_URL, normalized).apply()
        webEntry = WebEntry.MANUAL
        connectTo(normalized)
    }

    private fun normalizeServerURL(raw: String): String? {
        if (!raw.startsWith("https://", ignoreCase = true)) {
            return null
        }
        val parsed = Uri.parse(raw)
        if (!parsed.scheme.equals("https", ignoreCase = true) || parsed.host.isNullOrEmpty()) {
            return null
        }
        return raw.trimEnd('/')
    }

    private fun originOf(uri: Uri): String =
        normalizeWebOrigin(uri.scheme, uri.host, uri.port)

    private fun connectTo(url: String) {
        hideKeyboard()
        pageLoadFailed = false
        val uri = Uri.parse(url)
        serverOrigin = originOf(uri)
        currentPageOrigin = ""
        loginView.visibility = View.GONE
        channelListView.visibility = View.GONE
        manualUrlView.visibility = View.GONE
        val existing = webView
        if (existing != null) {
            existing.visibility = View.VISIBLE
            existing.loadUrl(url)
            return
        }
        CookieManager.getInstance().setAcceptCookie(true)
        val view = WebView(this)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = "$userAgentString TaskAIAndroid/1.0"
        }
        view.addJavascriptInterface(AndroidBridge(this), "TaskAIAndroid")
        view.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                currentPageOrigin = url?.let { originOf(Uri.parse(it)) }.orEmpty()
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val target = request.url
                if (originOf(target) == serverOrigin) {
                    return false
                }
                openExternal(target)
                return true
            }

            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: android.net.http.SslError) {
                pageLoadFailed = true
                handler.cancel()
                Toast.makeText(this@MainActivity, "服务器证书无效，已拒绝连接", Toast.LENGTH_LONG).show()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) {
                    pageLoadFailed = true
                    Toast.makeText(this@MainActivity, "无法连接服务器：${error.description}", Toast.LENGTH_LONG).show()
                }
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                if (request.isForMainFrame) {
                    if (errorResponse.statusCode >= 400) {
                        pageLoadFailed = true
                    }
                    if (errorResponse.statusCode == 403) {
                        Toast.makeText(this@MainActivity, "无法访问 TaskAI：请确认 PC 端“对外访问地址”与当前 cpolar 隧道地址匹配（可配置为 https://*.cpolar.*）", Toast.LENGTH_LONG).show()
                    }
                }
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
                return try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, requestFileChooser)
                    true
                } catch (error: Exception) {
                    fileChooserCallback = null
                    false
                }
            }
        }
        webView = view
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        view.loadUrl(url)
    }

    private fun openExternal(uri: Uri) {
        if (uri.scheme == "http" || uri.scheme == "https") {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
            } catch (_: Exception) {
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != requestFileChooser) {
            return
        }
        val callback = fileChooserCallback ?: return
        fileChooserCallback = null
        if (resultCode != RESULT_OK || data == null) {
            callback.onReceiveValue(null)
            return
        }
        val uris = mutableListOf<Uri>()
        val clip: ClipData? = data.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                clip.getItemAt(index)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    override fun onBackPressed() {
        val view = webView
        if (view != null && view.visibility == View.VISIBLE) {
            if (pageLoadFailed) {
                returnFromWebView()
                return
            }
            var handled = false
            val fallbackBack = {
                if (!handled) {
                    handled = true
                    if (pageLoadFailed) {
                        returnFromWebView()
                    } else if (view.canGoBack()) {
                        view.goBack()
                    } else {
                        moveTaskToBack(true)
                    }
                }
            }
            view.evaluateJavascript("(function(){try{return !!(window.__taskaiHandleBack && window.__taskaiHandleBack() === true)}catch(e){return false}})()") { result ->
                if (handled) {
                    return@evaluateJavascript
                }
                handled = true
                if (result == "true") {
                    return@evaluateJavascript
                }
                if (pageLoadFailed) {
                    returnFromWebView()
                } else if (view.canGoBack()) {
                    view.goBack()
                } else {
                    moveTaskToBack(true)
                }
            }
            // 错误页或页面脚本无响应时仍然允许返回，避免停留在错误页无法退出。
            view.postDelayed({ fallbackBack() }, 500)
            return
        }
        if (manualUrlView.visibility == View.VISIBLE) {
            showCpolarLogin()
            return
        }
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    private fun returnFromWebView() {
        webView?.visibility = View.GONE
        loginView.visibility = View.GONE
        if (webEntry == WebEntry.CHANNELS) {
            manualUrlView.visibility = View.GONE
            channelListView.visibility = View.VISIBLE
            channelStatusText.text = "已返回隧道列表"
        } else {
            showManualUrlView()
        }
    }

    private fun cpolarMessage(error: Exception): String {
        return when (error) {
            is CpolarException -> error.message ?: "cpolar 操作失败"
            else -> error.message ?: error.javaClass.simpleName
        }
    }

    /** 判断当前页面来源是否是可保存管理员密码的受信服务器。 */
    private fun isTrustedCredentialPage(): Boolean =
        isTrustedCredentialOrigin(serverOrigin, currentPageOrigin)

    /** 读取已保存的 TaskAI 管理员密码，非受信页面返回空字符串。 */
    internal fun readSavedAdminPassword(): String =
        if (isTrustedCredentialPage()) credentialStore.loadAdminPassword().orEmpty() else ""

    /** 保存 TaskAI 管理员密码，非受信页面或空密码时拒绝。 */
    internal fun storeAdminPassword(password: String): Boolean {
        if (!isTrustedCredentialPage() || password.isEmpty()) {
            return false
        }
        return credentialStore.saveAdminPassword(password)
    }

    /** 清除已保存的 TaskAI 管理员密码，非受信页面时拒绝。 */
    internal fun forgetAdminPassword(): Boolean {
        if (!isTrustedCredentialPage()) {
            return false
        }
        credentialStore.clearAdminPassword()
        return true
    }

    /** 暴露给 WebView 的最小原生接口：文本剪贴板与管理员密码存取。 */
    private class AndroidBridge(private val activity: MainActivity) {
        @JavascriptInterface
        fun copyText(text: String): Boolean {
            return try {
                val manager = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                manager.setPrimaryClip(ClipData.newPlainText("text", text))
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun pasteText(): String {
            return try {
                val manager = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = manager.primaryClip
                if (clip == null || clip.itemCount == 0) "" else clip.getItemAt(0).coerceToText(activity).toString()
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun getSavedAdminPassword(): String = activity.readSavedAdminPassword()

        @JavascriptInterface
        fun saveAdminPassword(password: String): Boolean = activity.storeAdminPassword(password)

        @JavascriptInterface
        fun clearAdminPassword(): Boolean = activity.forgetAdminPassword()
    }

    companion object {
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_CPOLAR_EMAIL = "cpolar_email"
    }
}
