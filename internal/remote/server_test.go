package remote

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

const testPublicOrigin = "https://taskai.example.com"

type testServerFixture struct {
	store    *Store
	server   *Server
	clock    *time.Time
	token    string
	device   DeviceView
	totpKey  []byte
	lastRPC  Client
	rpcCalls int
}

// newTestServerFixture 准备已配置密码和 TOTP 的远程服务与一个已登录会话。
func newTestServerFixture(t *testing.T) *testServerFixture {
	t.Helper()
	store, err := NewStore(DefaultPath(t.TempDir()))
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}
	now := time.Unix(1_800_000_000, 0)
	clock := &now
	store.now = func() time.Time { return *clock }
	if err := store.SetPassword("test-password"); err != nil {
		t.Fatalf("SetPassword() error = %v", err)
	}
	binding, err := store.BeginTOTPBinding()
	if err != nil {
		t.Fatalf("BeginTOTPBinding() error = %v", err)
	}
	totpSecret, err := decodeTOTPSecret(binding.Secret)
	if err != nil {
		t.Fatalf("decodeTOTPSecret() error = %v", err)
	}
	if err := store.ConfirmTOTPBinding(totpCodeAtStep(totpSecret, totpStepAt(now))); err != nil {
		t.Fatalf("ConfirmTOTPBinding() error = %v", err)
	}
	fixture := &testServerFixture{store: store, clock: clock, totpKey: totpSecret}
	server := NewServer(ServerOptions{
		Store:             store,
		LoginFailureDelay: -1,
		Now:               func() time.Time { return *clock },
		Invoke: func(ctx context.Context, client Client, method string, args json.RawMessage) (any, error) {
			fixture.lastRPC = client
			fixture.rpcCalls++
			switch method {
			case "Echo":
				var values []string
				if err := json.Unmarshal(args, &values); err != nil {
					return nil, err
				}
				return map[string]any{"values": values, "device": client.DeviceID}, nil
			case "MissingTask":
				return nil, NewError(404, "task_not_found", "任务不存在")
			case "BusinessError":
				return nil, NewError(400, "business_error", "标题不能为空")
			case "AddAgentAttachmentData":
				return map[string]any{"accepted": len(args)}, nil
			default:
				return nil, NewError(404, "method_not_found", "接口不存在")
			}
		},
		Assets: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("index"))
		}),
		MediaHandler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("media"))
		}),
	})
	if err := server.SetPublicOrigin(testPublicOrigin); err != nil {
		t.Fatalf("SetPublicOrigin() error = %v", err)
	}
	fixture.server = server
	token, device, err := store.CreateSession("测试手机", "203.0.113.9")
	if err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	fixture.token = token
	fixture.device = device
	return fixture
}

// request 构造带正确 Host 的请求；remoteAddr 默认设为回环代理地址。
func (fixture *testServerFixture) request(method, path string, body string, cookie string, origin string) *http.Request {
	var reader *strings.Reader
	if body != "" {
		reader = strings.NewReader(body)
	} else {
		reader = strings.NewReader("")
	}
	request := httptest.NewRequest(method, path, reader)
	request.Host = "taskai.example.com"
	request.RemoteAddr = "127.0.0.1:54321"
	if method != http.MethodGet && method != http.MethodHead {
		if origin == "" {
			origin = testPublicOrigin
		}
		request.Header.Set("Origin", origin)
	} else if origin != "" {
		request.Header.Set("Origin", origin)
	}
	if cookie != "" {
		request.AddCookie(&http.Cookie{Name: SessionCookieName, Value: cookie})
	}
	return request
}

// serve 执行请求并返回响应记录。
func (fixture *testServerFixture) serve(request *http.Request) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	fixture.server.Handler().ServeHTTP(recorder, request)
	return recorder
}

func TestServerAllowsWildcardPublicOrigin(t *testing.T) {
	fixture := newTestServerFixture(t)
	if err := fixture.server.SetPublicOrigin("https://*.cpolar.cn"); err != nil {
		t.Fatalf("SetPublicOrigin() error = %v", err)
	}
	request := fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":["ok"]}`, fixture.token, "https://abc.cpolar.cn")
	request.Host = "abc.cpolar.cn"
	if recorder := fixture.serve(request); recorder.Code != http.StatusOK {
		t.Fatalf("通配符匹配的 Host/Origin 状态码 = %d，响应 %s", recorder.Code, recorder.Body.String())
	}

	request = fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":["ok"]}`, fixture.token, "https://abc.cpolar.cn")
	request.Host = "evil.example.com"
	if recorder := fixture.serve(request); recorder.Code != http.StatusForbidden {
		t.Fatalf("通配符不匹配的 Host 状态码 = %d，期望 403", recorder.Code)
	}

	request = fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":["ok"]}`, fixture.token, "https://cpolar.cn")
	request.Host = "cpolar.cn"
	if recorder := fixture.serve(request); recorder.Code != http.StatusForbidden {
		t.Fatalf("通配符根域名状态码 = %d，期望 403", recorder.Code)
	}

	if err := fixture.server.SetPublicOrigin("https://*.cpolar.*"); err != nil {
		t.Fatalf("SetPublicOrigin() 前后通配符 error = %v", err)
	}
	request = fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":["ok"]}`, fixture.token, "https://abc.cpolar.top")
	request.Host = "abc.cpolar.top"
	if recorder := fixture.serve(request); recorder.Code != http.StatusOK {
		t.Fatalf("前后通配符匹配的状态码 = %d，响应 %s", recorder.Code, recorder.Body.String())
	}
	request = fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":["ok"]}`, fixture.token, "https://abc.cpolar.evil.com")
	request.Host = "abc.cpolar.evil.com"
	if recorder := fixture.serve(request); recorder.Code != http.StatusForbidden {
		t.Fatalf("前后通配符不匹配多级后缀的状态码 = %d，期望 403", recorder.Code)
	}
}

func TestServerWebSocketAllowsWildcardOrigin(t *testing.T) {
	fixture := newTestServerFixture(t)
	if err := fixture.server.SetPublicOrigin("https://*.cpolar.*"); err != nil {
		t.Fatalf("SetPublicOrigin() error = %v", err)
	}
	httpServer := httptest.NewServer(fixture.server.Handler())
	defer httpServer.Close()
	address := strings.TrimPrefix(httpServer.URL, "http://")
	dialer := websocket.Dialer{
		NetDialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, network, address)
		},
	}
	headers := http.Header{}
	headers.Set("Origin", "https://abc.cpolar.top")
	headers.Set("Cookie", SessionCookieName+"="+fixture.token)
	connection, response, err := dialer.Dial("ws://abc.cpolar.top"+EventPath, headers)
	if err != nil {
		status := 0
		if response != nil {
			status = response.StatusCode
		}
		t.Fatalf("通配符地址下 WebSocket 连接失败: %v (status %d)", err, status)
	}
	_ = connection.Close()
}

func TestServerRejectsWrongHostOriginAndCors(t *testing.T) {
	fixture := newTestServerFixture(t)
	request := fixture.request(http.MethodPost, APIPrefix+"/auth/login", `{"password":"x","totp":"x"}`, "", testPublicOrigin)
	request.Host = "evil.example.com"
	if recorder := fixture.serve(request); recorder.Code != http.StatusForbidden {
		t.Fatalf("错误 Host 状态码 = %d，期望 403", recorder.Code)
	}

	request = fixture.request(http.MethodPost, APIPrefix+"/auth/login", `{"password":"x","totp":"x"}`, "", "https://evil.example.com")
	if recorder := fixture.serve(request); recorder.Code != http.StatusForbidden {
		t.Fatalf("跨站 Origin 状态码 = %d，期望 403", recorder.Code)
	}

	request = fixture.request(http.MethodPost, APIPrefix+"/auth/login", `{"password":"x","totp":"x"}`, "", "")
	request.Header.Del("Origin")
	if recorder := fixture.serve(request); recorder.Code != http.StatusForbidden {
		t.Fatalf("缺少 Origin 的写请求状态码 = %d，期望 403", recorder.Code)
	}

	request = httptest.NewRequest(http.MethodOptions, APIPrefix+"/rpc/Echo", nil)
	request.Host = "taskai.example.com"
	recorder := fixture.serve(request)
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("OPTIONS 状态码 = %d，期望 403", recorder.Code)
	}
	if recorder.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("不应返回允许跨域的响应头")
	}

	request = fixture.request(http.MethodGet, "/", "", "", "")
	recorder = fixture.serve(request)
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), "index") {
		t.Fatalf("静态页面响应 = %d %q", recorder.Code, recorder.Body.String())
	}
	if recorder.Header().Get("X-Content-Type-Options") != "nosniff" || recorder.Header().Get("Content-Security-Policy") == "" {
		t.Fatal("缺少安全响应头")
	}
}

func TestServerUnknownPathMethodAndHeaders(t *testing.T) {
	fixture := newTestServerFixture(t)
	request := fixture.request(http.MethodGet, APIPrefix+"/unknown", "", "", "")
	if recorder := fixture.serve(request); recorder.Code != http.StatusNotFound {
		t.Fatalf("未知接口状态码 = %d，期望 404", recorder.Code)
	}
	request = fixture.request(http.MethodGet, APIPrefix+"/rpc/Echo", "", "", "")
	if recorder := fixture.serve(request); recorder.Code != http.StatusMethodNotAllowed {
		t.Fatalf("错误方法状态码 = %d，期望 405", recorder.Code)
	}
	if strings.Contains(fixture.serve(fixture.request(http.MethodGet, APIPrefix+"/unknown", "", "", "")).Body.String(), "goroutine") {
		t.Fatal("错误响应不应泄露内部信息")
	}
}

func TestClientIPTrustsOnlyLoopbackProxyHeaders(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/", nil)
	request.RemoteAddr = "127.0.0.1:1234"
	request.Header.Set("X-Forwarded-For", "198.51.100.1, 203.0.113.7")
	if got := clientIP(request); got != "203.0.113.7" {
		t.Fatalf("本机代理转发来源 = %q，期望 203.0.113.7", got)
	}
	request.RemoteAddr = "198.51.100.10:1234"
	if got := clientIP(request); got != "198.51.100.10" {
		t.Fatalf("非本机来源应忽略转发头，实际 %q", got)
	}
	request.RemoteAddr = "127.0.0.1:1234"
	request.Header.Del("X-Forwarded-For")
	request.Header.Set("X-Real-IP", "192.0.2.8")
	if got := clientIP(request); got != "192.0.2.8" {
		t.Fatalf("X-Real-IP 来源 = %q", got)
	}
}

func TestServerLoginMeRPCAndLogout(t *testing.T) {
	fixture := newTestServerFixture(t)
	// 前进一个时间窗，避免使用已用于确认绑定的验证码。
	*fixture.clock = fixture.clock.Add(30 * time.Second)
	code := totpCodeAtStep(fixture.totpKey, totpStepAt(*fixture.clock))
	loginBody := `{"password":"test-password","totp":"` + code + `","deviceName":"我的手机"}`
	request := fixture.request(http.MethodPost, APIPrefix+"/auth/login", loginBody, "", testPublicOrigin)
	recorder := fixture.serve(request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("登录状态码 = %d，响应 %s", recorder.Code, recorder.Body.String())
	}
	var loginResult struct {
		Result struct {
			Device DeviceView `json:"device"`
		} `json:"result"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &loginResult); err != nil {
		t.Fatalf("解析登录响应失败: %v", err)
	}
	cookies := recorder.Result().Cookies()
	if len(cookies) == 0 || cookies[0].Name != SessionCookieName {
		t.Fatalf("登录未下发会话 Cookie: %v", cookies)
	}
	cookie := cookies[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode || cookie.MaxAge <= 0 {
		t.Fatalf("会话 Cookie 属性不正确: %+v", cookie)
	}
	if loginResult.Result.Device.Name != "我的手机" {
		t.Fatalf("设备名称 = %q", loginResult.Result.Device.Name)
	}
	audit := fixture.store.ListAudit()
	if len(audit) == 0 || audit[len(audit)-1].Event != "login.success" {
		t.Fatalf("缺少登录成功审计: %+v", audit)
	}

	tokenValue := cookie.Value
	// 未登录调用业务接口。
	if recorder := fixture.serve(fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":["a"]}`, "", testPublicOrigin)); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("未登录 RPC 状态码 = %d，期望 401", recorder.Code)
	}
	// 登录后调用业务接口，并验证转发来源 IP 与设备身份。
	request = fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":["a","b"]}`, tokenValue, testPublicOrigin)
	request.Header.Set("X-Forwarded-For", "203.0.113.55")
	request.RemoteAddr = "127.0.0.1:4444"
	recorder = fixture.serve(request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("RPC 状态码 = %d，响应 %s", recorder.Code, recorder.Body.String())
	}
	if fixture.rpcCalls != 1 || fixture.lastRPC.DeviceName != "我的手机" || fixture.lastRPC.IP != "203.0.113.55" {
		t.Fatalf("RPC 客户端身份不正确: %+v", fixture.lastRPC)
	}

	request = fixture.request(http.MethodGet, APIPrefix+"/auth/me", "", tokenValue, "")
	recorder = fixture.serve(request)
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), loginResult.Result.Device.ID) {
		t.Fatalf("me 响应 = %d %s", recorder.Code, recorder.Body.String())
	}

	request = fixture.request(http.MethodPost, APIPrefix+"/auth/logout", "", tokenValue, testPublicOrigin)
	recorder = fixture.serve(request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("登出状态码 = %d，响应 %s", recorder.Code, recorder.Body.String())
	}
	if recorder := fixture.serve(fixture.request(http.MethodPost, APIPrefix+"/rpc/Echo", `{"args":[]}`, tokenValue, testPublicOrigin)); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("登出后 RPC 状态码 = %d，期望 401", recorder.Code)
	}
}

func TestServerLoginFailureLockoutAndSameErrorMessage(t *testing.T) {
	fixture := newTestServerFixture(t)
	*fixture.clock = fixture.clock.Add(30 * time.Second)
	wrongBody := `{"password":"wrong-password","totp":"000000"}`
	for attempt := 0; attempt < 5; attempt++ {
		recorder := fixture.serve(fixture.request(http.MethodPost, APIPrefix+"/auth/login", wrongBody, "", testPublicOrigin))
		if recorder.Code != http.StatusUnauthorized {
			t.Fatalf("第 %d 次失败状态码 = %d，期望 401", attempt+1, recorder.Code)
		}
		if !strings.Contains(recorder.Body.String(), "账号或验证码错误") {
			t.Fatalf("错误提示应统一: %s", recorder.Body.String())
		}
	}
	// 第 6 次即使提交正确凭证也应被限流。
	code := totpCodeAtStep(fixture.totpKey, totpStepAt(*fixture.clock))
	correctBody := `{"password":"test-password","totp":"` + code + `"}`
	request := fixture.request(http.MethodPost, APIPrefix+"/auth/login", correctBody, "", testPublicOrigin)
	recorder := fixture.serve(request)
	if recorder.Code != http.StatusTooManyRequests {
		t.Fatalf("锁定期间状态码 = %d，期望 429", recorder.Code)
	}
	if recorder.Header().Get("Retry-After") == "" {
		t.Fatal("429 响应缺少 Retry-After")
	}
	// 其它 IP 不受影响。
	request = fixture.request(http.MethodPost, APIPrefix+"/auth/login", correctBody, "", testPublicOrigin)
	request.Header.Set("X-Forwarded-For", "203.0.113.200")
	recorder = fixture.serve(request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("其它 IP 登录状态码 = %d，响应 %s", recorder.Code, recorder.Body.String())
	}
	// 校验失败次数：原 IP 的 5 次失败 + 成功 1 次。
	failures := 0
	for _, entry := range fixture.store.ListAudit() {
		if entry.Event == "login.failed" {
			failures++
		}
	}
	if failures != 5 {
		t.Fatalf("失败审计数量 = %d，期望 5", failures)
	}
}

func TestServerRPCCodedErrorsAndBodyLimits(t *testing.T) {
	fixture := newTestServerFixture(t)
	call := func(method, body string) *httptest.ResponseRecorder {
		return fixture.serve(fixture.request(http.MethodPost, APIPrefix+"/rpc/"+method, body, fixture.token, testPublicOrigin))
	}
	recorder := call("MissingTask", `{"args":[]}`)
	if recorder.Code != http.StatusNotFound || !strings.Contains(recorder.Body.String(), "task_not_found") {
		t.Fatalf("404 映射错误: %d %s", recorder.Code, recorder.Body.String())
	}
	recorder = call("BusinessError", `{"args":[]}`)
	if recorder.Code != http.StatusBadRequest || !strings.Contains(recorder.Body.String(), "标题不能为空") {
		t.Fatalf("业务错误映射错误: %d %s", recorder.Code, recorder.Body.String())
	}
	recorder = call("Echo", `not-json`)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("非法 JSON 状态码 = %d，期望 400", recorder.Code)
	}
	recorder = call("Echo", `{"args":{"a":1}}`)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("非法参数格式状态码 = %d，期望 400", recorder.Code)
	}
	large := `{"args":["` + strings.Repeat("a", defaultMaxBodyBytes+10) + `"]}`
	recorder = call("Echo", large)
	if recorder.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("超大请求状态码 = %d，期望 413", recorder.Code)
	}
	// 附件接口允许更大请求体。
	attachment := `{"args":["` + strings.Repeat("a", defaultMaxBodyBytes+10) + `"]}`
	recorder = call("AddAgentAttachmentData", attachment)
	if recorder.Code != http.StatusOK {
		t.Fatalf("附件接口请求状态码 = %d，期望 200", recorder.Code)
	}
}

func TestServerMediaRequiresSession(t *testing.T) {
	fixture := newTestServerFixture(t)
	if recorder := fixture.serve(fixture.request(http.MethodGet, BackgroundPathPrefix+"x.png", "", "", "")); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("未登录媒体状态码 = %d，期望 401", recorder.Code)
	}
	recorder := fixture.serve(fixture.request(http.MethodGet, BackgroundPathPrefix+"x.png", "", fixture.token, ""))
	if recorder.Code != http.StatusOK || recorder.Body.String() != "media" {
		t.Fatalf("已登录媒体响应 = %d %q", recorder.Code, recorder.Body.String())
	}
}

func TestServerWebSocketAuthOriginBroadcastAndClose(t *testing.T) {
	fixture := newTestServerFixture(t)
	testServer := httptest.NewServer(fixture.server.Handler())
	defer testServer.Close()
	host := strings.TrimPrefix(testServer.URL, "http://")
	if err := fixture.server.SetPublicOrigin("https://" + host); err != nil {
		t.Fatalf("SetPublicOrigin() error = %v", err)
	}
	wsURL := "ws" + strings.TrimPrefix(testServer.URL, "http") + EventPath
	dial := func(origin string, cookie string) (*websocket.Conn, *http.Response, error) {
		headers := http.Header{}
		if origin != "" {
			headers.Set("Origin", origin)
		}
		if cookie != "" {
			headers.Set("Cookie", SessionCookieName+"="+cookie)
		}
		return websocket.DefaultDialer.Dial(wsURL, headers)
	}
	if _, response, err := dial("https://"+host, ""); err == nil || response == nil || response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("未登录 WS 应返回 401: %v", err)
	}
	if _, response, err := dial("https://evil.example.com", fixture.token); err == nil || response == nil || response.StatusCode != http.StatusForbidden {
		t.Fatalf("非法 Origin WS 应返回 403: %v", err)
	}
	connection, response, err := dial("https://"+host, fixture.token)
	if err != nil {
		t.Fatalf("合法 WS 连接失败: %v (status %v)", err, response)
	}
	defer connection.Close()
	_ = connection.SetReadDeadline(time.Now().Add(3 * time.Second))
	fixture.server.SendToClient(fixture.device.ID, "owned:event", map[string]string{"hello": "world"})
	_, message, err := connection.ReadMessage()
	if err != nil {
		t.Fatalf("读取 WS 事件失败: %v", err)
	}
	var frame eventFrame
	if err := json.Unmarshal(message, &frame); err != nil {
		t.Fatalf("解析 WS 事件失败: %v", err)
	}
	if frame.Event != "owned:event" {
		t.Fatalf("WS 事件名 = %q", frame.Event)
	}
	fixture.server.Broadcast("shared:event", map[string]int{"count": 1})
	_, message, err = connection.ReadMessage()
	if err != nil {
		t.Fatalf("读取广播事件失败: %v", err)
	}
	if !bytes.Contains(message, []byte("shared:event")) {
		t.Fatalf("广播事件内容错误: %s", message)
	}
	fixture.server.CloseClient(fixture.device.ID)
	_ = connection.SetReadDeadline(time.Now().Add(2 * time.Second))
	if _, _, err := connection.ReadMessage(); err == nil {
		t.Fatal("CloseClient 后连接应断开")
	}
}

func TestHubQueueOverflowClosesSlowClient(t *testing.T) {
	hub := newHub()
	hub.queueSize = 1
	slow := newWSClient(nil, "device-1", 1)
	fast := newWSClient(nil, "device-2", 1)
	hub.queueSize = 1
	if !hub.register(slow) || !hub.register(fast) {
		t.Fatal("注册连接失败")
	}
	hub.SendToClient("device-1", "event", map[string]int{"n": 1})
	hub.SendToClient("device-1", "event", map[string]int{"n": 2})
	select {
	case <-slow.done:
	default:
		t.Fatal("队列溢出的慢客户端应被关闭")
	}
	select {
	case <-fast.done:
		t.Fatal("其它客户端不应被关闭")
	default:
	}
}

func TestHubConnectionLimit(t *testing.T) {
	hub := newHub()
	hub.maxPerClient = 1
	first := newWSClient(nil, "device-1", 1)
	second := newWSClient(nil, "device-1", 1)
	if !hub.register(first) {
		t.Fatal("第一条连接注册失败")
	}
	if hub.register(second) {
		t.Fatal("超过单设备连接上限时应拒绝")
	}
	hub.maxClients = 1
	other := newWSClient(nil, "device-2", 1)
	if hub.register(other) {
		t.Fatal("超过总连接上限时应拒绝")
	}
}
