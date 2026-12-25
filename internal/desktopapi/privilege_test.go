package desktopapi

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/privilege"
	"taskai/internal/task"
)

type capturedPrivilegeEvent struct {
	name string
	data json.RawMessage
}

func waitPrivilegeEvent(t *testing.T, events <-chan capturedPrivilegeEvent, name string) json.RawMessage {
	t.Helper()
	timeout := time.After(5 * time.Second)
	for {
		select {
		case event := <-events:
			if event.name == name {
				return event.data
			}
		case <-timeout:
			t.Fatalf("等待事件 %s 超时", name)
		}
	}
}

func writePrivilegeTestAgent(t *testing.T, directory, envPath string) {
	t.Helper()
	script := "#!/bin/sh\nenv > '" + envPath + "'\n" +
		"printf '%s\\n' '{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"fake-session\",\"slash_commands\":[],\"skills\":[]}'\n" +
		"while IFS= read -r line; do :; done\n"
	path := filepath.Join(directory, "claude")
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("WriteFile(claude) error = %v", err)
	}
	t.Setenv("PATH", directory+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func readPrivilegeTestEnvironment(t *testing.T, path string) map[string]string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		contents, err := os.ReadFile(path)
		if err == nil {
			environment := make(map[string]string)
			for _, line := range strings.Split(string(contents), "\n") {
				key, value, found := strings.Cut(line, "=")
				if found {
					environment[key] = value
				}
			}
			return environment
		}
		if time.Now().After(deadline) {
			t.Fatalf("读取代理环境失败: %v", err)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestPrivilegeBrokerAuthorizesOwnedAgentSession(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	events := make(chan capturedPrivilegeEvent, 128)
	app.eventPublisher = func(name string, payload any) {
		data, err := json.Marshal(payload)
		if err != nil {
			return
		}
		select {
		case events <- capturedPrivilegeEvent{name: name, data: data}:
		default:
		}
	}
	defer app.closePrivilegeBroker()
	created, err := app.CreateTask("授权测试", "", task.DefaultColor)
	if err != nil {
		t.Fatalf("CreateTask() error = %v", err)
	}
	startTaskAndWait(t, app, created.ID)
	agentDirectory := t.TempDir()
	envPath := filepath.Join(agentDirectory, "env.txt")
	writePrivilegeTestAgent(t, agentDirectory, envPath)
	info, err := app.StartAgentChat(created.ID, "claude", "")
	if err != nil {
		t.Fatalf("StartAgentChat() error = %v", err)
	}
	defer func() { _ = app.CloseAgentChat(created.ID, info.ID) }()
	environment := readPrivilegeTestEnvironment(t, envPath)
	socketPath := environment[privilege.EnvSocket]
	token := environment[privilege.EnvToken]
	if socketPath == "" || token == "" {
		t.Fatalf("代理环境缺少授权变量: %#v", environment)
	}
	if environment[privilege.EnvAgentSessionID] != info.ID || environment[privilege.EnvAgentKind] != "claude" {
		t.Fatalf("代理会话环境 = %#v", environment)
	}
	if !strings.Contains(environment["PATH"], filepath.Join(app.dataDirectory, privilege.HelperDirName)) {
		t.Fatalf("代理 PATH 未包含授权命令目录: %q", environment["PATH"])
	}
	for _, name := range []string{privilege.PKExecName, privilege.HelperName} {
		if _, err := os.Lstat(filepath.Join(app.dataDirectory, privilege.HelperDirName, name)); err != nil {
			t.Fatalf("缺少授权命令垫片 %s: %v", name, err)
		}
	}

	responseCh := make(chan privilege.AuthResponse, 1)
	errorCh := make(chan error, 1)
	go func() {
		response, err := privilege.RequestAuthorization(context.Background(), socketPath, token, privilege.AuthRequest{
			TaskID: created.ID, AgentSessionID: info.ID, Agent: "claude", Command: "whoami",
		}, 5*time.Second)
		if err != nil {
			errorCh <- err
			return
		}
		responseCh <- response
	}()
	requestData := waitPrivilegeEvent(t, events, privilege.EventRequested)
	var requestEvent privilege.RequestEvent
	if err := json.Unmarshal(requestData, &requestEvent); err != nil {
		t.Fatalf("解析授权事件失败: %v", err)
	}
	if requestEvent.Command != "whoami" || requestEvent.SessionID != info.ID || requestEvent.RequestID == "" {
		t.Fatalf("授权事件 = %#v", requestEvent)
	}
	if strings.Contains(string(requestData), "pw-test-secret") {
		t.Fatal("授权请求事件不应包含密码")
	}
	if err := app.respondPrivilegeRequestAs("another-device", requestEvent.RequestID, "bad", false); err == nil {
		t.Fatal("非所有者设备不应能响应授权")
	}
	if err := app.RespondPrivilegeRequest(requestEvent.RequestID, "pw-test-secret", false); err != nil {
		t.Fatalf("RespondPrivilegeRequest() error = %v", err)
	}
	select {
	case response := <-responseCh:
		if response.Password != "pw-test-secret" || response.Cancelled {
			t.Fatalf("授权响应 = %#v", response)
		}
	case err := <-errorCh:
		t.Fatalf("RequestAuthorization() error = %v", err)
	case <-time.After(3 * time.Second):
		t.Fatal("等待授权响应超时")
	}
	resolvedData := waitPrivilegeEvent(t, events, privilege.EventResolved)
	if strings.Contains(string(resolvedData), "pw-test-secret") {
		t.Fatal("授权结果事件不应包含密码")
	}
	if snapshot, found := app.agents.Snapshot(created.ID, info.ID); found {
		snapshotData, _ := json.Marshal(snapshot)
		if strings.Contains(string(snapshotData), "pw-test-secret") {
			t.Fatal("代理会话回放不应包含密码")
		}
	}

	cancelResponseCh := make(chan privilege.AuthResponse, 1)
	go func() {
		response, err := privilege.RequestAuthorization(context.Background(), socketPath, token, privilege.AuthRequest{
			TaskID: created.ID, AgentSessionID: info.ID, Agent: "claude", Command: "id",
		}, 5*time.Second)
		if err == nil {
			cancelResponseCh <- response
		}
	}()
	cancelData := waitPrivilegeEvent(t, events, privilege.EventRequested)
	var cancelEvent privilege.RequestEvent
	if err := json.Unmarshal(cancelData, &cancelEvent); err != nil {
		t.Fatalf("解析取消授权事件失败: %v", err)
	}
	if err := app.RespondPrivilegeRequest(cancelEvent.RequestID, "", true); err != nil {
		t.Fatalf("取消授权失败: %v", err)
	}
	select {
	case response := <-cancelResponseCh:
		if !response.Cancelled || response.Password != "" {
			t.Fatalf("取消授权响应 = %#v", response)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("等待取消授权响应超时")
	}
	waitPrivilegeEvent(t, events, privilege.EventResolved)
}

func TestPrivilegeBrokerCancelAndRejectedContext(t *testing.T) {
	app := newAppWithoutActiveTaskTemplate(t, t.TempDir())
	events := make(chan capturedPrivilegeEvent, 64)
	app.eventPublisher = func(name string, payload any) {
		data, _ := json.Marshal(payload)
		select {
		case events <- capturedPrivilegeEvent{name: name, data: data}:
		default:
		}
	}
	defer app.closePrivilegeBroker()
	broker, err := app.ensurePrivilegeBroker()
	if err != nil {
		t.Fatalf("ensurePrivilegeBroker() error = %v", err)
	}
	response, err := privilege.RequestAuthorization(context.Background(), broker.socketPath, broker.token, privilege.AuthRequest{Command: "whoami"}, 2*time.Second)
	if err != nil {
		t.Fatalf("RequestAuthorization() error = %v", err)
	}
	if !strings.Contains(response.Error, "代理聊天会话") {
		t.Fatalf("非会话授权响应 = %#v", response)
	}
	if len(events) != 0 {
		t.Fatalf("缺少会话上下文时不应发送授权事件: %d", len(events))
	}
}
