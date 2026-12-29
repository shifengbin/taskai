package desktopapi

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"taskai/internal/agent"
	"taskai/internal/lifecycle"
	"taskai/internal/remote"
	"taskai/internal/task"
	"taskai/internal/terminal"
)

type remoteOwnershipTerminalBackend struct {
	mu       sync.Mutex
	sessions map[string]*remoteOwnershipTerminalSession
}

func (backend *remoteOwnershipTerminalBackend) Start(request terminal.StartRequest) (terminal.Session, error) {
	reader, writer := io.Pipe()
	session := &remoteOwnershipTerminalSession{id: request.ID, reader: reader, writer: writer}
	backend.mu.Lock()
	if backend.sessions == nil {
		backend.sessions = make(map[string]*remoteOwnershipTerminalSession)
	}
	backend.sessions[request.ID] = session
	backend.mu.Unlock()
	return session, nil
}

func (backend *remoteOwnershipTerminalBackend) session(id string) *remoteOwnershipTerminalSession {
	backend.mu.Lock()
	defer backend.mu.Unlock()
	return backend.sessions[id]
}

type remoteOwnershipTerminalSession struct {
	id      string
	reader  *io.PipeReader
	writer  *io.PipeWriter
	mu      sync.Mutex
	writes  string
	closing sync.Once
}

func (session *remoteOwnershipTerminalSession) ID() string { return session.id }

func (session *remoteOwnershipTerminalSession) Read(data []byte) (int, error) {
	return session.reader.Read(data)
}

func (session *remoteOwnershipTerminalSession) Write(data []byte) (int, error) {
	session.mu.Lock()
	session.writes += string(data)
	session.mu.Unlock()
	return len(data), nil
}

func (session *remoteOwnershipTerminalSession) Resize(uint16, uint16) error { return nil }

func (session *remoteOwnershipTerminalSession) Wait() (terminal.ExitResult, error) {
	exitCode := 0
	return terminal.ExitResult{ExitCode: &exitCode}, nil
}

func (session *remoteOwnershipTerminalSession) Close() error {
	session.closing.Do(func() {
		_ = session.writer.Close()
		_ = session.reader.Close()
	})
	return nil
}

func (session *remoteOwnershipTerminalSession) emit(data string) {
	_, _ = session.writer.Write([]byte(data))
}

func (session *remoteOwnershipTerminalSession) written() string {
	session.mu.Lock()
	defer session.mu.Unlock()
	return session.writes
}

// waitCatalogEntry 轮询会话目录直到满足条件。
func waitCatalogEntry(t *testing.T, app *App, match func(SessionCatalogEntry) bool) SessionCatalogEntry {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		entries, err := app.ListSessionCatalog()
		if err != nil {
			t.Fatalf("ListSessionCatalog() error = %v", err)
		}
		for _, entry := range entries {
			if match(entry) {
				return entry
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("等待会话目录条目超时: %+v", entries)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestRemoteSessionOwnershipCatalogTransferAndCleanup(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	backend := &remoteOwnershipTerminalBackend{}
	app.terminals = terminal.NewManager(backend, app.publishTerminalEvent)
	app.tasks = lifecycle.New(app.repository, applicationTaskCloser{agents: app.agents, terminals: app.terminals}, time.Now)
	created, err := app.CreateTask("远程会话任务", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	started := startTaskAndWait(t, app, created.ID)
	server, origin, token, device := newRemoteTestServer(t, app)

	// 手机创建终端，双方目录可见且归属正确。
	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "CreateTerminal", []any{started.ID, 100, 30})
	if status != http.StatusOK {
		t.Fatalf("远程创建终端失败: %d %s", status, body)
	}
	var terminalResult struct {
		Result terminal.Info `json:"result"`
	}
	if err := json.Unmarshal(body, &terminalResult); err != nil {
		t.Fatalf("解析终端响应失败: %v", err)
	}
	terminalID := terminalResult.Result.ID
	localCatalog, _ := app.ListSessionCatalog()
	found := false
	for _, entry := range localCatalog {
		if entry.Kind == "terminal" && entry.SessionID == terminalID {
			found = true
			if entry.OwnerID != device.ID || entry.OwnerLabel != "测试手机" || entry.Owned {
				t.Fatalf("PC 目录中手机终端归属错误: %+v", entry)
			}
		}
	}
	if !found {
		t.Fatalf("PC 未看到手机终端: %+v", localCatalog)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "ListSessionCatalog", []any{})
	if status != http.StatusOK {
		t.Fatalf("远程目录查询失败: %d %s", status, body)
	}
	var remoteCatalog struct {
		Result []SessionCatalogEntry `json:"result"`
	}
	if err := json.Unmarshal(body, &remoteCatalog); err != nil {
		t.Fatalf("解析远程目录失败: %v", err)
	}
	for _, entry := range remoteCatalog.Result {
		if entry.SessionID == terminalID && (!entry.Owned || entry.OwnerID != device.ID) {
			t.Fatalf("手机目录中自己的终端归属错误: %+v", entry)
		}
	}

	// 产生输出并检查快照。
	backend.session(terminalID).emit("hello-remote")
	deadline := time.Now().Add(2 * time.Second)
	for {
		snapshot, ok := app.terminals.Snapshot(started.ID, terminalID)
		if ok && snapshot.Output == "hello-remote" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("等待终端输出进入缓冲超时")
		}
		time.Sleep(5 * time.Millisecond)
	}
	if err := app.WriteTerminal(started.ID, terminalID, "pc-input"); err == nil || !strings.Contains(err.Error(), "转移所有权") {
		t.Fatalf("PC 非所有者写入应被拒绝: %v", err)
	}
	if _, err := app.GetTerminalSnapshot(started.ID, terminalID); err == nil {
		t.Fatal("PC 非所有者不应获得终端快照")
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "GetTerminalSnapshot", []any{started.ID, terminalID})
	if status != http.StatusOK {
		t.Fatalf("手机获取自己的终端快照失败: %d %s", status, body)
	}
	var snapshotResult struct {
		Result terminal.Snapshot `json:"result"`
	}
	if err := json.Unmarshal(body, &snapshotResult); err != nil || snapshotResult.Result.Output != "hello-remote" || snapshotResult.Result.Info.Columns != 100 || snapshotResult.Result.Info.Rows != 30 {
		t.Fatalf("终端快照内容错误: %v %s", err, body)
	}

	// 转移给 PC 后 PC 可操作，手机失去权限。
	if err := app.TransferSessionOwnership("terminal", started.ID, terminalID, device.ID); err != nil {
		t.Fatalf("PC 转移终端所有权失败: %v", err)
	}
	if err := app.WriteTerminal(started.ID, terminalID, "pc-input"); err != nil {
		t.Fatalf("转移后 PC 写入失败: %v", err)
	}
	if got := backend.session(terminalID).written(); got != "pc-input" {
		t.Fatalf("终端未收到 PC 输入: %q", got)
	}
	status, _, _ = postRemoteRPC(t, server.URL, origin, token, "GetTerminalSnapshot", []any{started.ID, terminalID})
	if status != http.StatusForbidden {
		t.Fatalf("转移后手机获取快照状态码 = %d，期望 403", status)
	}
	catalog := waitCatalogEntry(t, app, func(entry SessionCatalogEntry) bool {
		return entry.Kind == "terminal" && entry.SessionID == terminalID
	})
	if catalog.OwnerID != localClientID || !catalog.Owned || catalog.OwnerLabel != "PC" {
		t.Fatalf("转移后目录归属错误: %+v", catalog)
	}

	// 冲突转移检测：过期 expectedOwner 应返回 409。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "TransferSessionOwnership", []any{"terminal", started.ID, terminalID, device.ID})
	if status != http.StatusConflict || !strings.Contains(string(body), "ownership_changed") {
		t.Fatalf("过期 expectedOwner 转移状态码 = %d，响应 %s", status, body)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "TransferSessionOwnership", []any{"terminal", started.ID, terminalID, localClientID})
	if status != http.StatusOK {
		t.Fatalf("手机申请转回终端失败: %d %s", status, body)
	}
	status, _, _ = postRemoteRPC(t, server.URL, origin, token, "CloseTerminal", []any{started.ID, terminalID})
	if status != http.StatusOK {
		t.Fatalf("手机关闭自己的终端失败: %d", status)
	}
	if _, ok := app.terminals.Snapshot(started.ID, terminalID); ok {
		t.Fatal("关闭终端后应无快照")
	}

	// Agent 会话归属、快照、转移与恢复冲突。
	writeFakeClaudeScript(t, t.TempDir())
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "StartAgentChat", []any{started.ID, "claude", ""})
	if status != http.StatusOK {
		t.Fatalf("手机启动代理会话失败: %d %s", status, body)
	}
	var agentResult struct {
		Result agent.SessionInfo `json:"result"`
	}
	if err := json.Unmarshal(body, &agentResult); err != nil {
		t.Fatalf("解析代理会话失败: %v", err)
	}
	agentID := agentResult.Result.ID
	agentEntry := waitCatalogEntry(t, app, func(entry SessionCatalogEntry) bool {
		return entry.Kind == "agent" && entry.SessionID == agentID && entry.SessionRef == "fake-session"
	})
	if agentEntry.OwnerID != device.ID || agentEntry.OwnerLabel != "测试手机" || agentEntry.Owned {
		t.Fatalf("PC 目录中代理会话归属错误: %+v", agentEntry)
	}
	if err := app.SendAgentMessage(started.ID, agentID, []agent.InputPart{{Type: "text", Text: "来自PC"}}); err == nil || !strings.Contains(err.Error(), "转移所有权") {
		t.Fatalf("PC 向手机代理会话发消息应被拒绝: %v", err)
	}
	if _, err := app.PlanAgentTruncate(started.ID, agentID, "msg-1"); err == nil || !strings.Contains(err.Error(), "转移所有权") {
		t.Fatalf("PC 获取手机代理会话截断计划应被拒绝: %v", err)
	}
	if _, err := app.TruncateAgentChat(started.ID, agentID, "msg-1"); err == nil || !strings.Contains(err.Error(), "转移所有权") {
		t.Fatalf("PC 截断手机代理会话应被拒绝: %v", err)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "PlanAgentTruncate", []any{started.ID, agentID, "msg-1"})
	if status == http.StatusForbidden && strings.Contains(string(body), "method_not_allowed") {
		t.Fatalf("手机端 PlanAgentTruncate 未接入远程 RPC: %d %s", status, body)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "SendAgentMessage", []any{started.ID, agentID, []map[string]any{{"type": "text", "text": "来自手机", "messageId": "user-phone-1"}}})
	if status != http.StatusOK {
		t.Fatalf("手机发送代理消息失败: %d %s", status, body)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "GetAgentTimeline", []any{map[string]any{"taskId": started.ID, "sessionId": agentID}, "compact", "", 0})
	if status != http.StatusOK {
		t.Fatalf("手机获取代理会话时间线失败: %d %s", status, body)
	}
	var agentTimeline struct {
		Result agent.TimelinePage `json:"result"`
	}
	if err := json.Unmarshal(body, &agentTimeline); err != nil {
		t.Fatalf("解析代理时间线失败: %v", err)
	}
	foundUserMessage := false
	for _, turn := range agentTimeline.Result.Turns {
		for _, entry := range turn.Entries {
			if entry.Kind == "user" && entry.ID == "user-phone-1" {
				foundUserMessage = true
			}
		}
	}
	if !foundUserMessage || agentTimeline.Result.Seq == 0 {
		t.Fatalf("代理时间线缺少用户消息: %+v", agentTimeline.Result.Turns)
	}
	if err := app.TransferSessionOwnership("agent", started.ID, agentID, device.ID); err != nil {
		t.Fatalf("PC 转移代理会话失败: %v", err)
	}
	if err := app.SteerAgentMessage(started.ID, agentID, []agent.InputPart{{Type: "text", Text: "转移后来自PC"}}); err != nil {
		t.Fatalf("转移后 PC 发送代理消息失败: %v", err)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "ResumeAgentChat", []any{started.ID, "claude", "fake-session", ""})
	if status != http.StatusConflict || !strings.Contains(string(body), "session_running_elsewhere") {
		t.Fatalf("重复恢复他人运行中的会话应冲突: %d %s", status, body)
	}
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "GetAgentTimeline", []any{map[string]any{"taskId": started.ID, "agent": "claude", "sessionRef": "fake-session"}, "compact", "", 0})
	if status != http.StatusForbidden {
		t.Fatalf("非所有者读取运行中会话时间线状态码 = %d，响应 %s", status, body)
	}
	if err := app.CloseAgentChat(started.ID, agentID); err != nil {
		t.Fatalf("关闭代理会话失败: %v", err)
	}

	// 注销设备会关闭其拥有的会话。
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "CreateTerminal", []any{started.ID, 80, 24})
	if status != http.StatusOK {
		t.Fatalf("重新创建手机终端失败: %d %s", status, body)
	}
	var secondTerminal struct {
		Result terminal.Info `json:"result"`
	}
	_ = json.Unmarshal(body, &secondTerminal)
	if err := app.RevokeRemoteAccessDevice(device.ID); err != nil {
		t.Fatalf("RevokeRemoteAccessDevice() error = %v", err)
	}
	if _, ok := app.terminals.Snapshot(started.ID, secondTerminal.Result.ID); ok {
		t.Fatal("注销设备后其终端应被关闭并清理")
	}
	status, _, _ = postRemoteRPC(t, server.URL, origin, token, "ListSessionCatalog", []any{})
	if status != http.StatusUnauthorized {
		t.Fatalf("注销设备后调用状态码 = %d，期望 401", status)
	}

	// 任务结束关闭所有剩余会话（用 PC 本地终端验证共享清理）。
	localTerminal, err := app.CreateTerminal(started.ID, 80, 24)
	if err != nil {
		t.Fatalf("创建本地终端失败: %v", err)
	}
	finished := finishTaskAndWait(t, app, started.ID)
	if finished.Status != task.StatusCompleted {
		t.Fatalf("任务结束状态 = %q", finished.Status)
	}
	snap, ok := app.terminals.Snapshot(started.ID, localTerminal.ID)
	if ok {
		t.Fatalf("任务结束后终端会话应被清理: %+v list=%+v", snap, app.terminals.List())
	}
}

func TestRemoteDisconnectKeepsOwnedSessionsForReattach(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	backend := &remoteOwnershipTerminalBackend{}
	app.terminals = terminal.NewManager(backend, app.publishTerminalEvent)
	app.tasks = lifecycle.New(app.repository, applicationTaskCloser{agents: app.agents, terminals: app.terminals}, time.Now)
	created, _ := app.CreateTask("断线保留任务", "", task.DefaultColor)
	started := startTaskAndWait(t, app, created.ID)
	server, origin, token, _ := newRemoteTestServer(t, app)
	status, body, _ := postRemoteRPC(t, server.URL, origin, token, "CreateTerminal", []any{started.ID, 80, 24})
	if status != http.StatusOK {
		t.Fatalf("创建终端失败: %d %s", status, body)
	}
	var terminalResult struct {
		Result terminal.Info `json:"result"`
	}
	_ = json.Unmarshal(body, &terminalResult)
	backend.session(terminalResult.Result.ID).emit("keep-alive")
	deadline := time.Now().Add(2 * time.Second)
	for {
		snapshot, ok := app.terminals.Snapshot(started.ID, terminalResult.Result.ID)
		if ok && snapshot.Output == "keep-alive" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("等待输出超时")
		}
		time.Sleep(5 * time.Millisecond)
	}
	// 模拟一次前后台切换：连接事件通道后立即断开，会话仍保留且同设备可读取快照。
	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + remote.EventPath
	headers := http.Header{}
	headers.Set("Origin", origin)
	headers.Set("Cookie", remote.SessionCookieName+"="+token)
	connection, _, err := websocket.DefaultDialer.Dial(wsURL, headers)
	if err != nil {
		t.Fatalf("连接 WS 失败: %v", err)
	}
	_ = connection.Close()
	status, body, _ = postRemoteRPC(t, server.URL, origin, token, "GetTerminalSnapshot", []any{started.ID, terminalResult.Result.ID})
	if status != http.StatusOK || !strings.Contains(string(body), "keep-alive") {
		t.Fatalf("断开 WS 后同设备应可接回并读取快照: %d %s", status, body)
	}
}
