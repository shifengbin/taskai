package desktopapi

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"taskai/internal/privilege"
	"taskai/internal/remote"
)

type privilegeBroker struct {
	app        *App
	listener   net.Listener
	socketPath string
	socketDir  string
	token      string
	timeout    time.Duration
	mu         sync.Mutex
	pending    map[string]*pendingPrivilegeRequest
	closed     chan struct{}
	closeOnce  sync.Once
}

type pendingPrivilegeRequest struct {
	owner    string
	response chan privilege.AuthResponse
	resolved bool
}

type privilegeTarget struct {
	owner     string
	sessionID string
}

// ensurePrivilegeBroker 启动本机 Unix socket 授权服务并准备 PATH 中的 pkexec 包装命令。
func (app *App) ensurePrivilegeBroker() (*privilegeBroker, error) {
	if runtime.GOOS == "windows" {
		return nil, errors.New("当前系统不支持该授权方式")
	}
	app.privilegeMu.Lock()
	defer app.privilegeMu.Unlock()
	if app.privilegeBroker != nil {
		return app.privilegeBroker, nil
	}
	if err := app.preparePrivilegeHelperLinks(); err != nil {
		return nil, err
	}
	socketDir, err := os.MkdirTemp("", "taskai-privilege-")
	if err != nil {
		return nil, fmt.Errorf("创建授权服务目录失败: %w", err)
	}
	socketPath := filepath.Join(socketDir, "privilege.sock")
	listener, err := net.Listen("unix", socketPath)
	if err != nil {
		_ = os.RemoveAll(socketDir)
		return nil, fmt.Errorf("启动授权服务失败: %w", err)
	}
	if err := os.Chmod(socketPath, 0o600); err != nil {
		_ = listener.Close()
		_ = os.RemoveAll(socketDir)
		return nil, fmt.Errorf("设置授权服务权限失败: %w", err)
	}
	token, err := randomPrivilegeToken()
	if err != nil {
		_ = listener.Close()
		_ = os.RemoveAll(socketDir)
		return nil, err
	}
	broker := &privilegeBroker{
		app: app, listener: listener, socketPath: socketPath, socketDir: socketDir,
		token: token, timeout: privilege.DefaultPromptTimeout,
		pending: make(map[string]*pendingPrivilegeRequest), closed: make(chan struct{}),
	}
	app.privilegeBroker = broker
	go broker.serve()
	return broker, nil
}

// preparePrivilegeHelperLinks 在应用数据目录创建 pkexec 和 taskai-pkexec 软链接。
func (app *App) preparePrivilegeHelperLinks() error {
	executable, err := os.Executable()
	if err != nil {
		return fmt.Errorf("解析应用可执行文件失败: %w", err)
	}
	binDir := filepath.Join(app.dataDirectory, privilege.HelperDirName)
	if err := os.MkdirAll(binDir, 0o700); err != nil {
		return fmt.Errorf("创建授权命令目录失败: %w", err)
	}
	for _, name := range []string{privilege.PKExecName, privilege.HelperName} {
		linkPath := filepath.Join(binDir, name)
		if info, err := os.Lstat(linkPath); err == nil {
			if info.Mode()&os.ModeSymlink != 0 {
				if target, readErr := os.Readlink(linkPath); readErr == nil && target == executable {
					continue
				}
			}
			if err := os.Remove(linkPath); err != nil {
				return fmt.Errorf("更新授权命令失败: %w", err)
			}
		} else if !os.IsNotExist(err) {
			return err
		}
		if err := os.Symlink(executable, linkPath); err != nil {
			return fmt.Errorf("创建授权命令失败: %w", err)
		}
	}
	return nil
}

// privilegeProcessEnvironment 返回注入代理进程的授权服务环境变量和 PATH 垫片。
func (app *App) privilegeProcessEnvironment(taskID, sessionID, agentKind string) []string {
	broker, err := app.ensurePrivilegeBroker()
	if err != nil {
		return nil
	}
	binDir := filepath.Join(app.dataDirectory, privilege.HelperDirName)
	pathValue := binDir
	if current := os.Getenv("PATH"); current != "" {
		pathValue += string(os.PathListSeparator) + current
	}
	environment := []string{
		"PATH=" + pathValue,
		privilege.EnvSocket + "=" + broker.socketPath,
		privilege.EnvToken + "=" + broker.token,
	}
	if taskID != "" {
		environment = append(environment, privilege.EnvTaskID+"="+taskID)
	}
	if sessionID != "" {
		environment = append(environment, privilege.EnvAgentSessionID+"="+sessionID)
	}
	if agentKind != "" {
		environment = append(environment, privilege.EnvAgentKind+"="+agentKind)
	}
	return environment
}

// serve 接受授权命令的本机连接。
func (broker *privilegeBroker) serve() {
	for {
		connection, err := broker.listener.Accept()
		if err != nil {
			select {
			case <-broker.closed:
				return
			default:
			}
			if errors.Is(err, net.ErrClosed) {
				return
			}
			continue
		}
		go broker.handleConnection(connection)
	}
}

// handleConnection 处理一次授权请求，等待客户端响应后把结果写回授权命令。
func (broker *privilegeBroker) handleConnection(connection net.Conn) {
	defer connection.Close()
	_ = connection.SetReadDeadline(time.Now().Add(15 * time.Second))
	var request privilege.AuthRequest
	if err := privilege.ReadJSONLine(connection, &request); err != nil {
		_ = privilege.WriteJSONLine(connection, privilege.AuthResponse{Error: "授权请求格式不正确"})
		return
	}
	if subtle.ConstantTimeCompare([]byte(request.Token), []byte(broker.token)) != 1 {
		_ = privilege.WriteJSONLine(connection, privilege.AuthResponse{Error: "授权令牌无效"})
		return
	}
	target, ok := broker.resolveTarget(request)
	if !ok {
		_ = privilege.WriteJSONLine(connection, privilege.AuthResponse{Error: "授权命令只能在 TaskAI 代理聊天会话中使用"})
		return
	}
	requestID, err := randomPrivilegeToken()
	if err != nil {
		_ = privilege.WriteJSONLine(connection, privilege.AuthResponse{Error: "创建授权请求失败"})
		return
	}
	pending := &pendingPrivilegeRequest{owner: target.owner, response: make(chan privilege.AuthResponse, 1)}
	broker.mu.Lock()
	select {
	case <-broker.closed:
		broker.mu.Unlock()
		_ = privilege.WriteJSONLine(connection, privilege.AuthResponse{Cancelled: true, Error: "TaskAI 正在退出"})
		return
	default:
	}
	broker.pending[requestID] = pending
	broker.mu.Unlock()
	defer broker.removePending(requestID)

	broker.app.publishPrivilegeEvent(target.owner, privilege.EventRequested, privilege.RequestEvent{
		RequestID: requestID,
		Command:   request.Command,
		Message:   privilege.DefaultPromptMessage,
		Error:     request.Error,
		TaskID:    request.TaskID,
		SessionID: target.sessionID,
		Agent:     request.Agent,
	})
	timer := time.NewTimer(broker.timeout)
	defer timer.Stop()
	select {
	case response := <-pending.response:
		broker.app.publishPrivilegeEvent(target.owner, privilege.EventResolved, privilege.ResolvedEvent{
			RequestID: requestID, Cancelled: response.Cancelled,
			TaskID: request.TaskID, SessionID: target.sessionID, Agent: request.Agent,
		})
		_ = connection.SetWriteDeadline(time.Now().Add(10 * time.Second))
		_ = privilege.WriteJSONLine(connection, response)
	case <-timer.C:
		broker.app.publishPrivilegeEvent(target.owner, privilege.EventResolved, privilege.ResolvedEvent{
			RequestID: requestID, Cancelled: true, Error: "授权超时",
			TaskID: request.TaskID, SessionID: target.sessionID, Agent: request.Agent,
		})
		_ = privilege.WriteJSONLine(connection, privilege.AuthResponse{Cancelled: true, Error: "授权超时"})
	case <-broker.closed:
		broker.app.publishPrivilegeEvent(target.owner, privilege.EventResolved, privilege.ResolvedEvent{
			RequestID: requestID, Cancelled: true, Error: "TaskAI 正在退出",
			TaskID: request.TaskID, SessionID: target.sessionID, Agent: request.Agent,
		})
		_ = privilege.WriteJSONLine(connection, privilege.AuthResponse{Cancelled: true, Error: "TaskAI 正在退出"})
	}
}

// resolveTarget 根据授权命令携带的 Agent 会话标识解析所有者客户端。
func (broker *privilegeBroker) resolveTarget(request privilege.AuthRequest) (privilegeTarget, bool) {
	taskID := strings.TrimSpace(request.TaskID)
	sessionID := strings.TrimSpace(request.AgentSessionID)
	if taskID == "" || sessionID == "" || broker.app.agents == nil {
		return privilegeTarget{}, false
	}
	if _, found := broker.app.agents.Get(taskID, sessionID); !found {
		return privilegeTarget{}, false
	}
	owner, found := broker.app.sessionOwner("agent", taskID, sessionID)
	if !found || owner == "" {
		owner = localClientID
	}
	return privilegeTarget{owner: owner, sessionID: sessionID}, true
}

// publishPrivilegeEvent 把授权事件发送给请求所属客户端。
func (app *App) publishPrivilegeEvent(owner, name string, payload any) {
	if owner == "" {
		app.broadcastEvent(name, payload)
		return
	}
	app.publishOwnedEvent(owner, name, payload)
}

// respond 校验响应客户端并唤醒等待中的授权命令。
func (broker *privilegeBroker) respond(clientID, requestID, password string, cancelled bool) error {
	clientID = ownedClientID(clientID)
	broker.mu.Lock()
	pending, found := broker.pending[requestID]
	if !found || pending.resolved {
		broker.mu.Unlock()
		return fmt.Errorf("授权请求不存在或已结束")
	}
	if pending.owner != "" && pending.owner != clientID {
		broker.mu.Unlock()
		return remote.NewError(403, "privilege_not_owner", "当前设备无权响应此授权请求")
	}
	pending.resolved = true
	broker.mu.Unlock()
	response := privilege.AuthResponse{Password: password, Cancelled: cancelled}
	if cancelled {
		response.Password = ""
	}
	select {
	case pending.response <- response:
	default:
	}
	return nil
}

// removePending 移除已结束的授权请求。
func (broker *privilegeBroker) removePending(requestID string) {
	broker.mu.Lock()
	delete(broker.pending, requestID)
	broker.mu.Unlock()
}

// close 关闭授权服务并取消所有等待中的请求。
func (broker *privilegeBroker) close() {
	if broker == nil {
		return
	}
	broker.closeOnce.Do(func() {
		close(broker.closed)
		_ = broker.listener.Close()
		broker.mu.Lock()
		for _, pending := range broker.pending {
			if pending.resolved {
				continue
			}
			pending.resolved = true
			select {
			case pending.response <- privilege.AuthResponse{Cancelled: true, Error: "TaskAI 正在退出"}:
			default:
			}
		}
		broker.pending = make(map[string]*pendingPrivilegeRequest)
		broker.mu.Unlock()
		_ = os.Remove(broker.socketPath)
		_ = os.RemoveAll(broker.socketDir)
	})
}

// closePrivilegeBroker 停止并清理本应用的授权服务。
func (app *App) closePrivilegeBroker() {
	app.privilegeMu.Lock()
	broker := app.privilegeBroker
	app.privilegeBroker = nil
	app.privilegeMu.Unlock()
	if broker != nil {
		broker.close()
	}
}

// RespondPrivilegeRequest 提交 PC 本机界面输入的授权结果；密码只在本次调用内转发给本机授权命令。
func (app *App) RespondPrivilegeRequest(requestID, password string, cancelled bool) error {
	return app.respondPrivilegeRequestAs(localClientID, requestID, password, cancelled)
}

// respondPrivilegeRequestAs 校验响应客户端身份后提交授权结果。
func (app *App) respondPrivilegeRequestAs(clientID, requestID, password string, cancelled bool) error {
	app.privilegeMu.Lock()
	broker := app.privilegeBroker
	app.privilegeMu.Unlock()
	if broker == nil {
		return fmt.Errorf("当前没有等待中的授权请求")
	}
	return broker.respond(clientID, strings.TrimSpace(requestID), password, cancelled)
}

// randomPrivilegeToken 生成授权令牌或请求标识。
func randomPrivilegeToken() (string, error) {
	value := make([]byte, 16)
	if _, err := rand.Read(value); err != nil {
		return "", fmt.Errorf("生成授权标识失败: %w", err)
	}
	return hex.EncodeToString(value), nil
}
