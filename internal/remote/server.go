package remote

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"taskai/internal/publicorigin"
)

const (
	// SessionCookieName 是保存远程登录会话凭证的 Cookie 名。
	SessionCookieName = "taskai_remote_session"
	// APIPrefix 是远程接口的路径前缀。
	APIPrefix = "/api/remote/v1"
	// EventPath 是 WebSocket 事件推送路径。
	EventPath = APIPrefix + "/events"
	// BackgroundPathPrefix 是聊天背景媒体路径前缀。
	BackgroundPathPrefix = "/agent-chat-background/"

	defaultMaxBodyBytes  = 1 << 20
	attachmentBodyBytes  = 32 << 20
	attachmentRPCMethod  = "AddAgentAttachmentData"
	loginBodyBytes       = 16 << 10
	loginFailedMessage   = "账号或验证码错误"
	internalErrorMessage = "服务器内部错误"
)

// Client 是已认证远程请求对应的设备身份。
type Client struct {
	DeviceID   string
	DeviceName string
	IP         string
}

// RPCInvoker 把白名单远程方法调用转交给业务编排层。
type RPCInvoker func(ctx context.Context, client Client, method string, args json.RawMessage) (any, error)

// ServerOptions 配置远程 HTTP 服务。
type ServerOptions struct {
	Store             *Store
	Invoke            RPCInvoker
	Assets            http.Handler
	MediaHandler      http.Handler
	LoginFailureDelay time.Duration // 0 使用默认 300ms，负数表示不延迟（测试用）
	Now               func() time.Time
}

// Server 提供远程访问的 HTTPS（由反向代理终结）接口、静态资源和 WebSocket 事件推送。
type Server struct {
	store   *Store
	options ServerOptions
	hub     *Hub
	limiter *loginLimiter
	now     func() time.Time

	mu         sync.Mutex
	listener   net.Listener
	httpServer *http.Server
	origin     string
	originHost string
}

// NewServer 创建远程访问服务，尚未开始监听。
func NewServer(options ServerOptions) *Server {
	now := options.Now
	if now == nil {
		now = time.Now
	}
	limiter := newLoginLimiter()
	limiter.now = now
	limitDelay := options.LoginFailureDelay
	if limitDelay == 0 {
		limitDelay = defaultLoginDelay
	} else if limitDelay < 0 {
		limitDelay = 0
	}
	limiter.failureDelay = limitDelay
	server := &Server{
		store:   options.Store,
		options: options,
		hub:     newHub(),
		limiter: limiter,
		now:     now,
	}
	if options.Store != nil {
		options.Store.SetOnInvalidate(server.CloseClient)
	}
	return server
}

// SetPublicOrigin 设置并校验对外访问地址。
func (server *Server) SetPublicOrigin(origin string) error {
	normalized, host, err := normalizePublicOrigin(origin)
	if err != nil {
		return err
	}
	if normalized == "" {
		return fmt.Errorf("远程访问对外地址不能为空")
	}
	server.mu.Lock()
	server.origin = normalized
	server.originHost = host
	server.mu.Unlock()
	return nil
}

// Configure 在指定本地端口启动远程服务；只绑定 127.0.0.1。
func (server *Server) Configure(port int, origin string) error {
	if port < 1 || port > 65535 {
		return fmt.Errorf("远程访问端口必须在 1 到 65535 之间")
	}
	normalized, host, err := normalizePublicOrigin(origin)
	if err != nil {
		return err
	}
	if normalized == "" {
		return fmt.Errorf("开启远程访问需要配置对外访问地址")
	}
	server.mu.Lock()
	if server.listener != nil {
		if address, ok := server.listener.Addr().(*net.TCPAddr); ok && address.Port == port {
			server.origin = normalized
			server.originHost = host
			server.mu.Unlock()
			return nil
		}
	}
	server.mu.Unlock()

	listener, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if err != nil {
		return fmt.Errorf("监听远程访问端口: %w", err)
	}
	httpServer := &http.Server{
		Handler:           server.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
	server.mu.Lock()
	previous := server.httpServer
	server.listener = listener
	server.httpServer = httpServer
	server.origin = normalized
	server.originHost = host
	server.mu.Unlock()
	go func() {
		_ = httpServer.Serve(listener)
	}()
	if previous != nil {
		_ = previous.Close()
	}
	return nil
}

// Close 停止监听并断开所有远程 WebSocket 连接。
func (server *Server) Close() error {
	server.mu.Lock()
	current := server.httpServer
	server.httpServer = nil
	server.listener = nil
	server.mu.Unlock()
	var closeErr error
	if current != nil {
		closeErr = current.Close()
	}
	server.hub.CloseAll()
	return closeErr
}

// Handler 返回远程服务的 HTTP 处理入口，供监听器和测试使用。
func (server *Server) Handler() http.Handler {
	return http.HandlerFunc(server.serveHTTP)
}

// Broadcast 向所有已认证远程连接广播事件。
func (server *Server) Broadcast(event string, data any) {
	server.hub.Broadcast(event, data)
}

// SendToClient 向指定设备的远程连接发送事件。
func (server *Server) SendToClient(deviceID, event string, data any) {
	server.hub.SendToClient(deviceID, event, data)
}

// CloseClient 断开指定设备的全部远程连接。
func (server *Server) CloseClient(deviceID string) {
	server.hub.CloseClient(deviceID)
}

// originConfig 返回当前对外访问地址与允许的 Host。
func (server *Server) originConfig() (string, string) {
	server.mu.Lock()
	defer server.mu.Unlock()
	return server.origin, server.originHost
}

// ValidatePublicOrigin 校验并规范化对外访问地址。
func ValidatePublicOrigin(origin string) (string, error) {
	normalized, _, err := normalizePublicOrigin(origin)
	return normalized, err
}

// normalizePublicOrigin 校验并规范化对外访问地址。
func normalizePublicOrigin(origin string) (string, string, error) {
	return publicorigin.Normalize(origin)
}

// serveHTTP 统一处理安全响应头、来源校验和路由分发。
func (server *Server) serveHTTP(writer http.ResponseWriter, request *http.Request) {
	setSecurityHeaders(writer)
	defer func() {
		if recovered := recover(); recovered != nil {
			writeJSONError(writer, http.StatusInternalServerError, "internal_error", internalErrorMessage)
		}
	}()
	origin, originHost := server.originConfig()
	if origin == "" || originHost == "" {
		writeJSONError(writer, http.StatusServiceUnavailable, "service_unavailable", "远程访问尚未完成配置")
		return
	}
	if !publicorigin.MatchesHost(originHost, request.Host) {
		writeJSONError(writer, http.StatusForbidden, "host_not_allowed", "请求域名不在允许范围内")
		return
	}
	if request.Method == http.MethodOptions {
		writeJSONError(writer, http.StatusForbidden, "cors_not_allowed", "不允许跨站请求")
		return
	}
	requiresOrigin := (request.Method != http.MethodGet && request.Method != http.MethodHead) || isWebSocketUpgrade(request)
	if requiresOrigin && !publicorigin.MatchesOrigin(origin, originHost, request.Header.Get("Origin")) {
		writeJSONError(writer, http.StatusForbidden, "origin_not_allowed", "请求来源不在允许范围内")
		return
	}

	path := request.URL.Path
	switch {
	case path == APIPrefix+"/auth/login":
		if request.Method != http.MethodPost {
			writeMethodNotAllowed(writer)
			return
		}
		server.handleLogin(writer, request)
	case path == APIPrefix+"/auth/logout":
		if request.Method != http.MethodPost {
			writeMethodNotAllowed(writer)
			return
		}
		server.handleLogout(writer, request)
	case path == APIPrefix+"/auth/me":
		if request.Method != http.MethodGet {
			writeMethodNotAllowed(writer)
			return
		}
		server.handleMe(writer, request)
	case strings.HasPrefix(path, APIPrefix+"/rpc/"):
		if request.Method != http.MethodPost {
			writeMethodNotAllowed(writer)
			return
		}
		server.handleRPC(writer, request)
	case path == EventPath:
		if request.Method != http.MethodGet {
			writeMethodNotAllowed(writer)
			return
		}
		server.handleEvents(writer, request)
	case strings.HasPrefix(path, BackgroundPathPrefix):
		if request.Method != http.MethodGet && request.Method != http.MethodHead {
			writeMethodNotAllowed(writer)
			return
		}
		server.handleMedia(writer, request)
	case strings.HasPrefix(path, APIPrefix):
		writeJSONError(writer, http.StatusNotFound, "not_found", "接口不存在")
	default:
		if request.Method != http.MethodGet && request.Method != http.MethodHead {
			writeMethodNotAllowed(writer)
			return
		}
		if server.options.Assets == nil {
			writeJSONError(writer, http.StatusNotFound, "not_found", "页面不存在")
			return
		}
		server.options.Assets.ServeHTTP(writer, request)
	}
}

// setSecurityHeaders 设置基础安全响应头。
func setSecurityHeaders(writer http.ResponseWriter) {
	header := writer.Header()
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("X-Frame-Options", "DENY")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:; font-src 'self' data:")
}

// isWebSocketUpgrade 判断请求是否为 WebSocket 升级请求。
func isWebSocketUpgrade(request *http.Request) bool {
	return strings.EqualFold(strings.TrimSpace(request.Header.Get("Upgrade")), "websocket")
}

// authContext 保存已认证请求的客户端身份与凭证。
type authContext struct {
	client    Client
	token     string
	expiresAt time.Time
	view      DeviceView
}

// authenticate 校验 Cookie 中的会话凭证并返回客户端身份。
func (server *Server) authenticate(request *http.Request) (authContext, *Error) {
	cookie, err := request.Cookie(SessionCookieName)
	if err != nil || strings.TrimSpace(cookie.Value) == "" {
		return authContext{}, unauthorizedError()
	}
	view, err := server.store.LookupSession(cookie.Value)
	if err != nil {
		return authContext{}, AsError(err)
	}
	return authContext{
		client:    Client{DeviceID: view.ID, DeviceName: view.Name, IP: clientIP(request)},
		token:     cookie.Value,
		expiresAt: view.ExpiresAt,
		view:      view,
	}, nil
}

// requireAuth 校验登录状态，失败时写出 401 响应。
func (server *Server) requireAuth(writer http.ResponseWriter, request *http.Request) (authContext, bool) {
	auth, authErr := server.authenticate(request)
	if authErr != nil {
		writeError(writer, authErr)
		return authContext{}, false
	}
	setSessionCookie(writer, auth.token, auth.expiresAt)
	return auth, true
}

// handleLogin 校验密码和 TOTP，成功后创建远程会话并写入 Cookie。
func (server *Server) handleLogin(writer http.ResponseWriter, request *http.Request) {
	var payload struct {
		Password   string `json:"password"`
		TOTP       string `json:"totp"`
		DeviceName string `json:"deviceName"`
	}
	if !decodeJSONBody(writer, request, loginBodyBytes, &payload) {
		return
	}
	ip := clientIP(request)
	if locked, remaining := server.limiter.locked(ip); locked {
		retryAfter := int(math.Ceil(remaining.Seconds()))
		if retryAfter < 1 {
			retryAfter = 1
		}
		writer.Header().Set("Retry-After", strconv.Itoa(retryAfter))
		writeJSONError(writer, http.StatusTooManyRequests, "too_many_attempts", "登录失败次数过多，请稍后再试")
		return
	}
	authenticated := false
	if server.store != nil && server.store.PasswordConfigured() && server.store.TOTPBound() && server.store.VerifyPassword(payload.Password) {
		if err := server.store.VerifyTOTP(payload.TOTP); err == nil {
			authenticated = true
		}
	}
	if !authenticated {
		server.limiter.recordFailure(ip)
		server.limiter.sleepDelay()
		if server.store != nil {
			_ = server.store.RecordAudit("login.failed", ip, "", "失败")
		}
		writeJSONError(writer, http.StatusUnauthorized, "invalid_credentials", loginFailedMessage)
		return
	}
	server.limiter.recordSuccess(ip)
	deviceName := strings.TrimSpace(payload.DeviceName)
	if deviceName == "" {
		deviceName = deviceNameFromUserAgent(request.UserAgent())
	}
	token, device, err := server.store.CreateSession(deviceName, ip)
	if err != nil {
		writeError(writer, AsError(err))
		return
	}
	_ = server.store.RecordAudit("login.success", ip, device.Name, "成功")
	setSessionCookie(writer, token, device.ExpiresAt)
	writeJSON(writer, http.StatusOK, map[string]any{"result": map[string]any{"device": device}})
}

// handleLogout 注销当前设备会话并清除 Cookie。
func (server *Server) handleLogout(writer http.ResponseWriter, request *http.Request) {
	auth, ok := server.requireAuth(writer, request)
	if !ok {
		return
	}
	if err := server.store.RevokeDevice(auth.client.DeviceID); err != nil {
		if remoteErr, matched := err.(*Error); !matched || remoteErr.Status != http.StatusNotFound {
			writeError(writer, AsError(err))
			return
		}
	}
	_ = server.store.RecordAudit("logout", auth.client.IP, auth.client.DeviceName, "成功")
	clearSessionCookie(writer)
	writeJSON(writer, http.StatusOK, map[string]any{"result": true})
}

// handleMe 返回当前登录设备信息。
func (server *Server) handleMe(writer http.ResponseWriter, request *http.Request) {
	auth, ok := server.requireAuth(writer, request)
	if !ok {
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"result": map[string]any{"device": auth.view}})
}

// handleRPC 校验会话后把业务方法调用交给白名单调度器。
func (server *Server) handleRPC(writer http.ResponseWriter, request *http.Request) {
	auth, ok := server.requireAuth(writer, request)
	if !ok {
		return
	}
	method := strings.TrimPrefix(request.URL.Path, APIPrefix+"/rpc/")
	if method == "" || strings.Contains(method, "/") {
		writeJSONError(writer, http.StatusNotFound, "not_found", "接口不存在")
		return
	}
	limit := int64(defaultMaxBodyBytes)
	if method == attachmentRPCMethod {
		limit = attachmentBodyBytes
	}
	var payload struct {
		Args json.RawMessage `json:"args"`
	}
	if !decodeJSONBody(writer, request, limit, &payload) {
		return
	}
	if len(payload.Args) == 0 {
		payload.Args = json.RawMessage("[]")
	}
	if strings.TrimSpace(string(payload.Args)) == "" || strings.TrimSpace(string(payload.Args))[0] != '[' || !json.Valid(payload.Args) {
		writeJSONError(writer, http.StatusBadRequest, "invalid_arguments", "请求参数格式不正确")
		return
	}
	if server.options.Invoke == nil {
		writeJSONError(writer, http.StatusInternalServerError, "internal_error", internalErrorMessage)
		return
	}
	result, err := server.options.Invoke(request.Context(), auth.client, method, payload.Args)
	if err != nil {
		writeError(writer, AsError(err))
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"result": result})
}

// handleMedia 校验会话后返回聊天背景媒体。
func (server *Server) handleMedia(writer http.ResponseWriter, request *http.Request) {
	if _, ok := server.requireAuth(writer, request); !ok {
		return
	}
	if server.options.MediaHandler == nil {
		writeJSONError(writer, http.StatusNotFound, "not_found", "媒体不存在")
		return
	}
	server.options.MediaHandler.ServeHTTP(writer, request)
}

// handleEvents 校验会话与来源后升级为 WebSocket 并接入事件推送中心。
func (server *Server) handleEvents(writer http.ResponseWriter, request *http.Request) {
	auth, ok := server.requireAuth(writer, request)
	if !ok {
		return
	}
	if !isWebSocketUpgrade(request) {
		writeJSONError(writer, http.StatusBadRequest, "upgrade_required", "需要 WebSocket 升级请求")
		return
	}
	upgrader := websocket.Upgrader{
		ReadBufferSize:  4096,
		WriteBufferSize: 4096,
		CheckOrigin: func(req *http.Request) bool {
			origin, originHost := server.originConfig()
			return publicorigin.MatchesOrigin(origin, originHost, req.Header.Get("Origin"))
		},
	}
	connection, err := upgrader.Upgrade(writer, request, nil)
	if err != nil {
		return
	}
	_ = connection.UnderlyingConn().SetDeadline(time.Time{})
	client := newWSClient(connection, auth.client.DeviceID, server.hub.queueSize)
	if !server.hub.register(client) {
		_ = connection.WriteMessage(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.ClosePolicyViolation, "too many connections"))
		client.close()
		return
	}
	go client.writePump()
	go func() {
		client.readPump()
		server.hub.unregister(client)
	}()
}

// decodeJSONBody 按大小上限解析请求体 JSON，并写出统一错误响应。
func decodeJSONBody(writer http.ResponseWriter, request *http.Request, limit int64, target any) bool {
	request.Body = http.MaxBytesReader(writer, request.Body, limit)
	decoder := json.NewDecoder(request.Body)
	if err := decoder.Decode(target); err != nil {
		writeBodyError(writer, err)
		return false
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		if err == nil {
			writeJSONError(writer, http.StatusBadRequest, "invalid_request", "请求格式不正确")
		} else {
			writeBodyError(writer, err)
		}
		return false
	}
	return true
}

// writeBodyError 把请求体解析错误映射为 400 或 413。
func writeBodyError(writer http.ResponseWriter, err error) {
	var maxBytesErr *http.MaxBytesError
	if errors.As(err, &maxBytesErr) {
		writeJSONError(writer, http.StatusRequestEntityTooLarge, "payload_too_large", "请求内容过大")
		return
	}
	writeJSONError(writer, http.StatusBadRequest, "invalid_request", "请求格式不正确")
}

// writeJSON 写出 JSON 响应。
func writeJSON(writer http.ResponseWriter, status int, payload any) {
	writer.Header().Set("Content-Type", "application/json; charset=utf-8")
	writer.Header().Set("Cache-Control", "no-store")
	writer.WriteHeader(status)
	_ = json.NewEncoder(writer).Encode(payload)
}

// writeJSONError 写出统一错误 JSON 响应。
func writeJSONError(writer http.ResponseWriter, status int, code, message string) {
	writeJSON(writer, status, map[string]any{"error": map[string]string{"code": code, "message": message}})
}

// writeError 根据远程错误写出对应状态码。
func writeError(writer http.ResponseWriter, remoteErr *Error) {
	if remoteErr == nil {
		remoteErr = NewError(500, "internal_error", internalErrorMessage)
	}
	status := remoteErr.Status
	if status == 0 {
		status = http.StatusBadRequest
	}
	message := remoteErr.Message
	code := remoteErr.Code
	if status >= http.StatusInternalServerError && code == "internal_error" {
		message = internalErrorMessage
	}
	writeJSONError(writer, status, code, message)
}

// writeMethodNotAllowed 写出 405 响应。
func writeMethodNotAllowed(writer http.ResponseWriter) {
	writeJSONError(writer, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求方法")
}

// setSessionCookie 写入带安全属性的会话 Cookie。
func setSessionCookie(writer http.ResponseWriter, token string, expiresAt time.Time) {
	http.SetCookie(writer, &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		Path:     "/",
		Expires:  expiresAt,
		MaxAge:   int(defaultSessionTTL / time.Second),
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteStrictMode,
	})
}

// clearSessionCookie 清除会话 Cookie。
func clearSessionCookie(writer http.ResponseWriter) {
	http.SetCookie(writer, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(1, 0),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteStrictMode,
	})
}

// clientIP 返回请求来源 IP；仅当连接来自本机回环代理时采信转发头。
func clientIP(request *http.Request) string {
	host, _, err := net.SplitHostPort(strings.TrimSpace(request.RemoteAddr))
	if err != nil {
		host = strings.TrimSpace(request.RemoteAddr)
	}
	remoteIP := net.ParseIP(host)
	if remoteIP != nil && remoteIP.IsLoopback() {
		if forwarded := request.Header.Get("X-Forwarded-For"); forwarded != "" {
			parts := strings.Split(forwarded, ",")
			last := strings.TrimSpace(parts[len(parts)-1])
			if parsed := net.ParseIP(last); parsed != nil {
				return parsed.String()
			}
		}
		if realIP := net.ParseIP(strings.TrimSpace(request.Header.Get("X-Real-IP"))); realIP != nil {
			return realIP.String()
		}
	}
	if remoteIP != nil {
		return remoteIP.String()
	}
	return host
}

// deviceNameFromUserAgent 根据 User-Agent 推导默认设备名称。
func deviceNameFromUserAgent(userAgent string) string {
	lower := strings.ToLower(userAgent)
	switch {
	case strings.Contains(lower, "android"):
		return "Android 手机"
	case strings.Contains(lower, "iphone"):
		return "iPhone"
	case strings.Contains(lower, "ipad"):
		return "iPad"
	case strings.Contains(lower, "windows"):
		return "Windows 电脑"
	case strings.Contains(lower, "macintosh") || strings.Contains(lower, "mac os"):
		return "Mac 电脑"
	case strings.Contains(lower, "linux"):
		return "Linux 电脑"
	default:
		return "远程设备"
	}
}
