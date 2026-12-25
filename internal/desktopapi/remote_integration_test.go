package desktopapi

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"taskai/internal/remote"
	"taskai/internal/settings"
	"taskai/internal/terminal"
)

// testTOTPCode 按 RFC 6238 计算测试用验证码。
func testTOTPCode(secret []byte, now time.Time) string {
	counter := make([]byte, 8)
	binary.BigEndian.PutUint64(counter, uint64(now.Unix()/30))
	mac := hmac.New(sha1.New, secret)
	_, _ = mac.Write(counter)
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	value := (int(sum[offset])&0x7f)<<24 | int(sum[offset+1])<<16 | int(sum[offset+2])<<8 | int(sum[offset+3])
	return fmt.Sprintf("%06d", value%1000000)
}

// testTOTPSecret 解码测试绑定返回的 Base32 密钥。
func testTOTPSecret(t *testing.T, encoded string) []byte {
	t.Helper()
	secret, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.ToUpper(strings.TrimSpace(encoded)))
	if err != nil {
		t.Fatalf("解码 TOTP 密钥失败: %v", err)
	}
	return secret
}

// remoteHTTPClient 配置一个不自动重定向的测试客户端。
func remoteHTTPClient() *http.Client {
	return &http.Client{Timeout: 5 * time.Second}
}

// postRemoteRPC 通过测试服务器调用远程 RPC 并返回状态码、响应体和响应头。
func postRemoteRPC(t *testing.T, serverURL, origin, token, method string, args any) (int, []byte, *http.Response) {
	t.Helper()
	if args == nil {
		args = []any{}
	}
	body, err := json.Marshal(map[string]any{"args": args})
	if err != nil {
		t.Fatalf("编码 RPC 请求失败: %v", err)
	}
	request, err := http.NewRequest(http.MethodPost, serverURL+remote.APIPrefix+"/rpc/"+method, bytes.NewReader(body))
	if err != nil {
		t.Fatalf("创建 RPC 请求失败: %v", err)
	}
	request.Header.Set("Origin", origin)
	request.Header.Set("Content-Type", "application/json")
	if token != "" {
		request.AddCookie(&http.Cookie{Name: remote.SessionCookieName, Value: token})
	}
	response, err := remoteHTTPClient().Do(request)
	if err != nil {
		t.Fatalf("发送 RPC 请求失败: %v", err)
	}
	contents, err := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if err != nil {
		t.Fatalf("读取 RPC 响应失败: %v", err)
	}
	return response.StatusCode, contents, response
}

// newRemoteTestServer 创建已登录远程会话和 httptest 服务，返回服务器地址、Origin 和会话凭证。
func newRemoteTestServer(t *testing.T, app *App) (*httptest.Server, string, string, remote.DeviceView) {
	t.Helper()
	token, device, err := app.remoteStore.CreateSession("测试手机", "203.0.113.10")
	if err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	server := httptest.NewServer(app.remoteServer.Handler())
	host := strings.TrimPrefix(server.URL, "http://")
	origin := "https://" + host
	if err := app.remoteServer.SetPublicOrigin(origin); err != nil {
		t.Fatalf("SetPublicOrigin() error = %v", err)
	}
	t.Cleanup(server.Close)
	return server, origin, token, device
}

func TestRemoteAccessSettingsLifecycleAndManagement(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	state, err := app.GetRemoteAccessState()
	if err != nil {
		t.Fatalf("GetRemoteAccessState() error = %v", err)
	}
	if state.Enabled || state.PasswordConfigured || state.TOTPBound || len(state.Devices) != 0 {
		t.Fatalf("默认远程访问状态不正确: %+v", state)
	}

	current, err := app.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings() error = %v", err)
	}
	current.RemoteAccessEnabled = true
	current.RemoteAccessPublicOrigin = "https://taskai.example.com"
	current.RemoteAccessPort = availableLoopbackPort(t)
	if _, err := app.SaveSettings(current); err == nil || !strings.Contains(err.Error(), "密码") {
		t.Fatalf("未设置密码不应允许开启远程访问: %v", err)
	}

	if err := app.SetRemoteAccessPassword("short"); err == nil {
		t.Fatal("过短密码应被拒绝")
	}
	if err := app.SetRemoteAccessPassword("test-password"); err != nil {
		t.Fatalf("SetRemoteAccessPassword() error = %v", err)
	}
	binding, err := app.BeginRemoteAccessTOTPBinding()
	if err != nil {
		t.Fatalf("BeginRemoteAccessTOTPBinding() error = %v", err)
	}
	if binding.QRDataURL == "" || !strings.HasPrefix(binding.URI, "otpauth://totp/") {
		t.Fatalf("TOTP 绑定信息不完整: %+v", binding)
	}
	secret := testTOTPSecret(t, binding.Secret)
	if err := app.ConfirmRemoteAccessTOTPBinding("000000"); err == nil {
		t.Fatal("错误验证码不应绑定成功")
	}
	if err := app.ConfirmRemoteAccessTOTPBinding(testTOTPCode(secret, time.Now())); err != nil {
		t.Fatalf("ConfirmRemoteAccessTOTPBinding() error = %v", err)
	}
	state, err = app.GetRemoteAccessState()
	if err != nil {
		t.Fatalf("GetRemoteAccessState() error = %v", err)
	}
	if !state.PasswordConfigured || !state.TOTPBound {
		t.Fatalf("密码或 TOTP 未就绪: %+v", state)
	}
	hasBoundAudit := false
	for _, entry := range state.Audit {
		if entry.Event == "totp.bound" {
			hasBoundAudit = true
		}
	}
	if !hasBoundAudit {
		t.Fatalf("缺少 TOTP 绑定审计: %+v", state.Audit)
	}

	port := availableLoopbackPort(t)
	current, _ = app.GetSettings()
	current.RemoteAccessEnabled = true
	current.RemoteAccessPort = port
	current.RemoteAccessPublicOrigin = "https://taskai.example.com"
	if _, err := app.SaveSettings(current); err != nil {
		t.Fatalf("开启远程访问失败: %v", err)
	}
	connection, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second)
	if err != nil {
		t.Fatalf("远程服务未监听 127.0.0.1:%d: %v", port, err)
	}
	_ = connection.Close()

	// 使用下一个时间窗的 TOTP 验证码完成一次真实 HTTP 登录。
	loginCode := testTOTPCode(secret, time.Now().Add(30*time.Second))
	loginBody := `{"password":"test-password","totp":"` + loginCode + `","deviceName":"远程手机"}`
	loginRequest, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("http://127.0.0.1:%d%s/auth/login", port, remote.APIPrefix), strings.NewReader(loginBody))
	loginRequest.Host = "taskai.example.com"
	loginRequest.Header.Set("Origin", "https://taskai.example.com")
	loginResponse, err := remoteHTTPClient().Do(loginRequest)
	if err != nil {
		t.Fatalf("登录请求失败: %v", err)
	}
	loginContents, _ := io.ReadAll(loginResponse.Body)
	_ = loginResponse.Body.Close()
	if loginResponse.StatusCode != http.StatusOK {
		t.Fatalf("登录状态码 = %d，响应 %s", loginResponse.StatusCode, loginContents)
	}
	cookies := loginResponse.Cookies()
	if len(cookies) == 0 || cookies[0].Name != remote.SessionCookieName {
		t.Fatalf("登录未下发会话 Cookie: %v", cookies)
	}
	cookie := cookies[0]
	state, _ = app.GetRemoteAccessState()
	if len(state.Devices) != 1 || state.Devices[0].Name != "远程手机" {
		t.Fatalf("设备列表 = %+v", state.Devices)
	}
	deviceID := state.Devices[0].ID

	// 通过真实监听端口调用 RPC。
	rpcBody := `{"args":[]}`
	rpcRequest, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("http://127.0.0.1:%d%s/rpc/GetSettings", port, remote.APIPrefix), strings.NewReader(rpcBody))
	rpcRequest.Host = "taskai.example.com"
	rpcRequest.Header.Set("Origin", "https://taskai.example.com")
	rpcRequest.AddCookie(&http.Cookie{Name: remote.SessionCookieName, Value: cookie.Value})
	rpcResponse, err := remoteHTTPClient().Do(rpcRequest)
	if err != nil {
		t.Fatalf("RPC 请求失败: %v", err)
	}
	_, _ = io.Copy(io.Discard, rpcResponse.Body)
	_ = rpcResponse.Body.Close()
	if rpcResponse.StatusCode != http.StatusOK {
		t.Fatalf("登录后 RPC 状态码 = %d", rpcResponse.StatusCode)
	}

	if err := app.RevokeRemoteAccessDevice(deviceID); err != nil {
		t.Fatalf("RevokeRemoteAccessDevice() error = %v", err)
	}
	state, _ = app.GetRemoteAccessState()
	if len(state.Devices) != 0 {
		t.Fatalf("注销后设备列表应为空: %+v", state.Devices)
	}
	revokedRequest, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("http://127.0.0.1:%d%s/rpc/GetSettings", port, remote.APIPrefix), strings.NewReader(rpcBody))
	revokedRequest.Host = "taskai.example.com"
	revokedRequest.Header.Set("Origin", "https://taskai.example.com")
	revokedRequest.AddCookie(&http.Cookie{Name: remote.SessionCookieName, Value: cookie.Value})
	revokedResponse, err := remoteHTTPClient().Do(revokedRequest)
	if err != nil {
		t.Fatalf("注销后请求失败: %v", err)
	}
	_ = revokedResponse.Body.Close()
	if revokedResponse.StatusCode != http.StatusUnauthorized {
		t.Fatalf("注销后设备状态码 = %d，期望 401", revokedResponse.StatusCode)
	}

	// 关闭远程访问后监听停止且设备会话失效。
	if _, _, err := app.remoteStore.CreateSession("另一台设备", "203.0.113.11"); err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	current, _ = app.GetSettings()
	current.RemoteAccessEnabled = false
	if _, err := app.SaveSettings(current); err != nil {
		t.Fatalf("关闭远程访问失败: %v", err)
	}
	if dial, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond); err == nil {
		_ = dial.Close()
		t.Fatal("关闭远程访问后端口仍可连接")
	}
	state, _ = app.GetRemoteAccessState()
	if len(state.Devices) != 0 {
		t.Fatalf("关闭远程访问后设备会话应失效: %+v", state.Devices)
	}
	if err := app.TestRemoteAccessOrigin("http://bad.example.com"); err == nil {
		t.Fatal("TestRemoteAccessOrigin 应拒绝非 https 地址")
	}
	if err := app.TestRemoteAccessOrigin("https://*.cpolar.cn"); err == nil || !strings.Contains(err.Error(), "通配符") {
		t.Fatalf("TestRemoteAccessOrigin 应提示通配符无法直接测试: %v", err)
	}
}

func TestDeleteRemoteAccessTOTPBindingDisablesRemoteAccess(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	if err := app.SetRemoteAccessPassword("test-password"); err != nil {
		t.Fatalf("SetRemoteAccessPassword() error = %v", err)
	}
	binding, err := app.BeginRemoteAccessTOTPBinding()
	if err != nil {
		t.Fatalf("BeginRemoteAccessTOTPBinding() error = %v", err)
	}
	secret := testTOTPSecret(t, binding.Secret)
	if err := app.ConfirmRemoteAccessTOTPBinding(testTOTPCode(secret, time.Now())); err != nil {
		t.Fatalf("ConfirmRemoteAccessTOTPBinding() error = %v", err)
	}
	port := availableLoopbackPort(t)
	current, _ := app.GetSettings()
	current.RemoteAccessEnabled = true
	current.RemoteAccessPort = port
	current.RemoteAccessPublicOrigin = "https://taskai.example.com"
	if _, err := app.SaveSettings(current); err != nil {
		t.Fatalf("开启远程访问失败: %v", err)
	}
	if _, _, err := app.remoteStore.CreateSession("测试手机", "203.0.113.10"); err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	if err := app.DeleteRemoteAccessTOTPBinding(); err != nil {
		t.Fatalf("DeleteRemoteAccessTOTPBinding() error = %v", err)
	}
	state, err := app.GetRemoteAccessState()
	if err != nil {
		t.Fatalf("GetRemoteAccessState() error = %v", err)
	}
	if state.Enabled || state.TOTPBound || len(state.Devices) != 0 {
		t.Fatalf("删除 TOTP 后应关闭远程访问并注销设备: %+v", state)
	}
	if dial, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond); err == nil {
		_ = dial.Close()
		t.Fatal("删除 TOTP 后端口仍可连接")
	}
	hasDeleteAudit := false
	for _, entry := range state.Audit {
		if entry.Event == "totp.deleted" {
			hasDeleteAudit = true
		}
	}
	if !hasDeleteAudit {
		t.Fatalf("缺少删除 TOTP 审计: %+v", state.Audit)
	}
}

func TestRemoteRPCAllowlistSettingsProtectionDirectoryAndMedia(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	server, origin, token, _ := newRemoteTestServer(t, app)

	// 未知方法和桌面专属方法应被拒绝。
	for _, method := range []string{
		"UnknownMethod", "OpenTaskFolder", "StartUpdateDownload", "OpenUpdateReleasePage", "LaunchDownloadedUpdate",
		"SelectAgentAttachments", "SelectAgentChatBackground", "PrepareQuit", "WriteTerminalFilePaths", "GetAgentChatBackgroundBaseURL",
	} {
		status, body, _ := postRemoteRPC(t, server.URL, origin, token, method, []any{})
		if status != http.StatusForbidden && status != http.StatusNotFound {
			t.Fatalf("方法 %s 状态码 = %d，期望 403/404，响应 %s", method, status, body)
		}
	}

	// 允许修改普通设置，但拒绝修改远程访问管理字段。
	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "GetSettings", []any{})
	if status != http.StatusOK {
		t.Fatalf("GetSettings 状态码 = %d，响应 %s", status, body)
	}
	var settingsResult struct {
		Result settings.Settings `json:"result"`
	}
	if err := json.Unmarshal(body, &settingsResult); err != nil {
		t.Fatalf("解析 GetSettings 响应失败: %v", err)
	}
	next := settingsResult.Result
	next.TaskTreeWidth = 420
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SaveSettings", []any{next})
	if status != http.StatusOK {
		t.Fatalf("远程保存普通设置状态码 = %d，响应 %s", status, body)
	}
	saved, _ := app.GetSettings()
	if saved.TaskTreeWidth != 420 {
		t.Fatalf("远程保存设置未生效: %d", saved.TaskTreeWidth)
	}
	protected := next
	protected.RemoteAccessPort = saved.RemoteAccessPort + 1
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SaveSettings", []any{protected})
	if status != http.StatusForbidden || !strings.Contains(string(body), "remote_settings_protected") {
		t.Fatalf("修改远程访问字段应被拒绝: %d %s", status, body)
	}
	after, _ := app.GetSettings()
	if after.RemoteAccessPort != saved.RemoteAccessPort {
		t.Fatal("远程修改的远程访问端口不应保存")
	}

	// 服务器目录浏览只返回目录。
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "beta"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "alpha"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "file.txt"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "ListServerDirectories", []any{root})
	if status != http.StatusOK {
		t.Fatalf("目录浏览状态码 = %d，响应 %s", status, body)
	}
	var directoryResult struct {
		Result ServerDirectoryListing `json:"result"`
	}
	if err := json.Unmarshal(body, &directoryResult); err != nil {
		t.Fatalf("解析目录响应失败: %v", err)
	}
	if len(directoryResult.Result.Directories) != 2 || directoryResult.Result.Directories[0].Name != "alpha" || directoryResult.Result.Directories[1].Name != "beta" {
		t.Fatalf("目录列表应只包含排序后的目录: %+v", directoryResult.Result.Directories)
	}
	status, _, _ = postRemoteRPC(t, server.URL, origin, token, "ListServerDirectories", []any{filepath.Join(root, "file.txt")})
	if status != http.StatusBadRequest {
		t.Fatalf("文件路径目录浏览状态码 = %d，期望 400", status)
	}
	status, _, _ = postRemoteRPC(t, server.URL, origin, token, "ListServerDirectories", []any{filepath.Join(root, "missing")})
	if status != http.StatusNotFound {
		t.Fatalf("不存在目录状态码 = %d，期望 404", status)
	}

	// 附件接口允许超过 1MiB 的请求体，普通接口仍限制 1MiB。
	largeAttachment := `{"args":["task-1","session-1","a.txt","text/plain","` + strings.Repeat("a", 1_200_000) + `"]}`
	request, _ := http.NewRequest(http.MethodPost, server.URL+remote.APIPrefix+"/rpc/AddAgentAttachmentData", strings.NewReader(largeAttachment))
	request.Header.Set("Origin", origin)
	request.AddCookie(&http.Cookie{Name: remote.SessionCookieName, Value: token})
	response, err := remoteHTTPClient().Do(request)
	if err != nil {
		t.Fatalf("附件请求失败: %v", err)
	}
	attachmentBody, _ := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if response.StatusCode == http.StatusRequestEntityTooLarge || response.StatusCode != http.StatusBadRequest || !strings.Contains(string(attachmentBody), "代理会话不存在") {
		t.Fatalf("附件路由请求限制或业务错误不正确: %d %s", response.StatusCode, attachmentBody)
	}
	largeEcho := `{"args":["` + strings.Repeat("a", 1_100_000) + `"]}`
	request, _ = http.NewRequest(http.MethodPost, server.URL+remote.APIPrefix+"/rpc/UnknownMethod", strings.NewReader(largeEcho))
	request.Header.Set("Origin", origin)
	request.AddCookie(&http.Cookie{Name: remote.SessionCookieName, Value: token})
	response, err = remoteHTTPClient().Do(request)
	if err != nil {
		t.Fatalf("大请求失败: %v", err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("普通接口超大请求状态码 = %d，期望 413", response.StatusCode)
	}

	// 远程聊天背景媒体服务已移除，即使背景文件存在也不对外提供。
	backgroundDir := filepath.Join(app.dataDirectory, agentChatBackgroundDir)
	if err := os.MkdirAll(backgroundDir, 0o700); err != nil {
		t.Fatal(err)
	}
	backgroundName := "agent-chat-background-0123456789abcdef.png"
	if err := os.WriteFile(filepath.Join(backgroundDir, backgroundName), []byte("png-data"), 0o600); err != nil {
		t.Fatal(err)
	}
	mediaURL := server.URL + agentChatBackgroundURL + backgroundName
	response, err = remoteHTTPClient().Get(mediaURL)
	if err != nil {
		t.Fatalf("远程背景媒体请求失败: %v", err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("远程背景媒体服务应已移除: 状态码 = %d", response.StatusCode)
	}
}

func TestRemoteTaskEventsAndWebSocketBroadcast(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	app.terminals = terminal.NewManager(activeTerminalBackend{}, app.publishTerminalEvent)
	server, origin, token, _ := newRemoteTestServer(t, app)
	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + remote.EventPath
	headers := http.Header{}
	headers.Set("Origin", origin)
	headers.Set("Cookie", remote.SessionCookieName+"="+token)
	connection, _, err := websocket.DefaultDialer.Dial(wsURL, headers)
	if err != nil {
		t.Fatalf("连接事件 WebSocket 失败: %v", err)
	}
	defer connection.Close()

	// 远程创建任务应广播 task-catalog 事件，并能通过 ListTasks 查询到。
	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "CreateTask", []any{"远程任务", "描述", "#4f46e5"})
	if status != http.StatusOK {
		t.Fatalf("远程创建任务失败: %d %s", status, body)
	}
	var createResult struct {
		Result struct {
			ID string `json:"id"`
		} `json:"result"`
	}
	if err := json.Unmarshal(body, &createResult); err != nil || createResult.Result.ID == "" {
		t.Fatalf("解析创建任务响应失败: %v %s", err, body)
	}
	eventName := readWebSocketEventName(t, connection, 3*time.Second)
	if eventName != "task-catalog:event" {
		t.Fatalf("创建任务广播事件 = %q，期望 task-catalog:event", eventName)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "ListTasks", []any{})
	if status != http.StatusOK || !strings.Contains(string(body), "远程任务") {
		t.Fatalf("远程查询任务失败: %d %s", status, body)
	}

	// 开始任务后创建终端应广播 session-catalog 事件。
	started := startTaskAndWait(t, app, createResult.Result.ID)
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "CreateTerminal", []any{started.ID, 80, 24})
	if status != http.StatusOK {
		t.Fatalf("远程创建终端失败: %d %s", status, body)
	}
	foundCatalog := false
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if readWebSocketEventName(t, connection, time.Until(deadline)) == "session-catalog:event" {
			foundCatalog = true
			break
		}
	}
	if !foundCatalog {
		t.Fatal("创建终端后未收到 session-catalog:event")
	}

	// 生命周期事件广播。
	app.publishLifecycleTask(started)
	if eventName := readWebSocketEventName(t, connection, 3*time.Second); eventName != "task-lifecycle:event" {
		t.Fatalf("生命周期事件 = %q", eventName)
	}
}

// readWebSocketEventName 读取一帧并返回事件名。
func readWebSocketEventName(t *testing.T, connection *websocket.Conn, timeout time.Duration) string {
	t.Helper()
	if timeout <= 0 {
		timeout = 100 * time.Millisecond
	}
	_ = connection.SetReadDeadline(time.Now().Add(timeout))
	_, message, err := connection.ReadMessage()
	if err != nil {
		t.Fatalf("读取 WebSocket 事件失败: %v", err)
	}
	var frame struct {
		Event string `json:"event"`
	}
	if err := json.Unmarshal(message, &frame); err != nil {
		t.Fatalf("解析 WebSocket 事件失败: %v", err)
	}
	return frame.Event
}

func TestRemoteRPCSettingsKeepClientLocalAppearance(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	current, err := app.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings() error = %v", err)
	}
	current.ColorScheme = settings.ColorSchemeDark
	current.AgentChatDisplayStyle = settings.AgentChatDisplayStyleCompact
	current.TerminalFontFamily = "Fira Code"
	current.TerminalFontSize = 18
	current.TerminalTheme.Background = "#112233"
	current.AgentChatBackground = "agent-chat-background-0123456789abcdef.png"
	if _, err := app.SaveSettings(current); err != nil {
		t.Fatalf("保存 PC 外观设置失败: %v", err)
	}
	server, origin, token, _ := newRemoteTestServer(t, app)

	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "GetSettings", []any{})
	if status != http.StatusOK {
		t.Fatalf("GetSettings 状态码 = %d，响应 %s", status, body)
	}
	var getResult struct {
		Result settings.Settings `json:"result"`
	}
	if err := json.Unmarshal(body, &getResult); err != nil {
		t.Fatalf("解析 GetSettings 响应失败: %v", err)
	}
	remoteSettings := getResult.Result
	if remoteSettings.ColorScheme != settings.DefaultColorScheme ||
		remoteSettings.AgentChatDisplayStyle != settings.AgentChatDisplayStyleUnset ||
		remoteSettings.TerminalFontFamily != "" ||
		remoteSettings.TerminalFontSize != settings.DefaultTerminalFontSize ||
		remoteSettings.TerminalTheme != settings.DefaultTerminalTheme() ||
		remoteSettings.AgentChatBackground != "" {
		t.Fatalf("远程 GetSettings 不应返回 PC 外观设置: %#v", remoteSettings)
	}

	next := remoteSettings
	next.ColorScheme = settings.ColorSchemeDark
	next.AgentChatDisplayStyle = settings.AgentChatDisplayStyleCompact
	next.TerminalFontFamily = "Remote Font"
	next.TerminalFontSize = 22
	next.TerminalTheme.Background = "#000000"
	next.AgentChatBackground = "remote.png"
	next.TaskTreeWidth = 420
	next.GitScanDepth = 5
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SaveSettings", []any{next})
	if status != http.StatusOK {
		t.Fatalf("SaveSettings 状态码 = %d，响应 %s", status, body)
	}
	var saveResult struct {
		Result settings.Settings `json:"result"`
	}
	if err := json.Unmarshal(body, &saveResult); err != nil {
		t.Fatalf("解析 SaveSettings 响应失败: %v", err)
	}
	if saveResult.Result.ColorScheme != settings.DefaultColorScheme ||
		saveResult.Result.TerminalFontFamily != "" ||
		saveResult.Result.AgentChatBackground != "" {
		t.Fatalf("远程 SaveSettings 响应不应返回 PC 外观设置: %#v", saveResult.Result)
	}
	saved, _ := app.GetSettings()
	if saved.TaskTreeWidth != 420 || saved.GitScanDepth != 5 {
		t.Fatalf("远程保存共享设置未生效: %#v", saved)
	}
	if saved.ColorScheme != settings.ColorSchemeDark ||
		saved.AgentChatDisplayStyle != settings.AgentChatDisplayStyleCompact ||
		saved.TerminalFontFamily != "Fira Code" ||
		saved.TerminalFontSize != 18 ||
		saved.TerminalTheme.Background != "#112233" ||
		saved.AgentChatBackground != "agent-chat-background-0123456789abcdef.png" {
		t.Fatalf("远程保存不应覆盖 PC 外观和聊天背景: %#v", saved)
	}
}
