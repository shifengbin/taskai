package agent

import (
	"encoding/json"
	"testing"

	"taskai/internal/settings"
)

// newFakeCodexSession 构造已完成握手、可直接发送回合的 Codex 测试会话。
func newFakeCodexSession(t *testing.T, model string, mode settings.AgentChatPermissionMode) (*Session, chan Event) {
	t.Helper()
	session, events := newAsyncTitleSession(t, AgentCodex)
	session.sessionRef = "thread-main"
	session.model = model
	session.Mode = mode
	session.titleResolved = true
	return session, events
}

// sendFakeCodexTurn 发起一回合发送并响应 turn/start，返回该请求内容。
func sendFakeCodexTurn(t *testing.T, session *Session, requests chan map[string]any, text string) map[string]any {
	t.Helper()
	done := make(chan error, 1)
	go func() {
		done <- session.Send([]InputPart{{Type: "text", Text: text}})
	}()
	request := waitFakeCodexRequest(t, requests, "turn/start")
	respondFakeCodex(session, request, map[string]any{"turn": map[string]any{"id": "turn-1"}})
	if err := <-done; err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	return request
}

// completeFakeCodexTurn 模拟 Codex 通知当前回合结束。
func completeFakeCodexTurn(session *Session) {
	notifyFakeCodex(session, "turn/completed", map[string]any{
		"threadId": "thread-main",
		"turn":     map[string]any{"id": "turn-1", "status": "completed"},
	})
}

// assertCodexTurnParams 校验 turn/start 携带的权限参数和模型字段。
func assertCodexTurnParams(t *testing.T, request map[string]any, approvalPolicy, sandboxType, model string) {
	t.Helper()
	params, ok := request["params"].(map[string]any)
	if !ok {
		t.Fatalf("turn/start 参数格式错误: %#v", request)
	}
	if params["approvalPolicy"] != approvalPolicy {
		t.Fatalf("turn/start approvalPolicy = %#v，期望 %q", params["approvalPolicy"], approvalPolicy)
	}
	policy, ok := params["sandboxPolicy"].(map[string]any)
	if !ok || policy["type"] != sandboxType {
		t.Fatalf("turn/start sandboxPolicy = %#v，期望 type %q", params["sandboxPolicy"], sandboxType)
	}
	if model == "" {
		if _, exists := params["model"]; exists {
			t.Fatalf("模型为空时 turn/start 不应携带 model: %#v", params)
		}
		return
	}
	if params["model"] != model {
		t.Fatalf("turn/start model = %#v，期望 %q", params["model"], model)
	}
}

func TestCodexTurnStartPassesModeAndModel(t *testing.T) {
	for _, testCase := range []struct {
		name           string
		mode           settings.AgentChatPermissionMode
		approvalPolicy string
		sandboxType    string
	}{
		{name: "跳过权限", mode: settings.AgentChatPermissionModeBypass, approvalPolicy: "never", sandboxType: "dangerFullAccess"},
		{name: "需要审批", mode: settings.AgentChatPermissionModeApproval, approvalPolicy: "on-request", sandboxType: "workspaceWrite"},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			session, _ := newFakeCodexSession(t, "model-a", testCase.mode)
			requests := startFakeCodexRequests(t, session)
			request := sendFakeCodexTurn(t, session, requests, "你好")
			assertCodexTurnParams(t, request, testCase.approvalPolicy, testCase.sandboxType, "model-a")
		})
	}
}

func TestCodexTurnStartOmitsEmptyModel(t *testing.T) {
	session, _ := newFakeCodexSession(t, "", settings.AgentChatPermissionModeBypass)
	requests := startFakeCodexRequests(t, session)
	request := sendFakeCodexTurn(t, session, requests, "你好")
	assertCodexTurnParams(t, request, "never", "dangerFullAccess", "")
}

// drainFakeCodexEvents 取出事件通道里已有的全部事件。
func drainFakeCodexEvents(events chan Event) []Event {
	drained := make([]Event, 0)
	for {
		select {
		case event := <-events:
			drained = append(drained, event)
		default:
			return drained
		}
	}
}

func TestCodexSetModeUpdatesNextTurnParameters(t *testing.T) {
	for _, testCase := range []struct {
		name            string
		initialMode     settings.AgentChatPermissionMode
		initialApproval string
		initialSandbox  string
		nextMode        settings.AgentChatPermissionMode
		nextApproval    string
		nextSandbox     string
	}{
		{
			name: "需要审批切换到跳过权限", initialMode: settings.AgentChatPermissionModeApproval,
			initialApproval: "on-request", initialSandbox: "workspaceWrite",
			nextMode: settings.AgentChatPermissionModeBypass, nextApproval: "never", nextSandbox: "dangerFullAccess",
		},
		{
			name: "跳过权限切换到需要审批", initialMode: settings.AgentChatPermissionModeBypass,
			initialApproval: "never", initialSandbox: "dangerFullAccess",
			nextMode: settings.AgentChatPermissionModeApproval, nextApproval: "on-request", nextSandbox: "workspaceWrite",
		},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			session, events := newFakeCodexSession(t, "model-a", testCase.initialMode)
			requests := startFakeCodexRequests(t, session)

			first := sendFakeCodexTurn(t, session, requests, "第一回合")
			assertCodexTurnParams(t, first, testCase.initialApproval, testCase.initialSandbox, "model-a")
			drainFakeCodexEvents(events)

			// 当前回合执行中切换权限，不应打断回合也不应发送协议请求。
			if err := session.SetMode(testCase.nextMode); err != nil {
				t.Fatalf("SetMode() error = %v", err)
			}
			waitFakeCodexNoRequest(t, requests)
			session.mu.Lock()
			working := session.working
			mode := session.Mode
			session.mu.Unlock()
			if !working {
				t.Fatal("切换权限模式不应打断当前回合")
			}
			if mode != testCase.nextMode {
				t.Fatalf("会话模式 = %q，期望 %q", mode, testCase.nextMode)
			}
			emittedMode := ""
			for _, event := range drainFakeCodexEvents(events) {
				if event.Type != EventSessionState {
					continue
				}
				var data SessionStateData
				if json.Unmarshal(event.Data, &data) == nil && data.Mode != "" {
					emittedMode = data.Mode
				}
			}
			if emittedMode != string(testCase.nextMode) {
				t.Fatalf("session.state 事件模式 = %q，期望 %q", emittedMode, testCase.nextMode)
			}

			completeFakeCodexTurn(session)
			second := sendFakeCodexTurn(t, session, requests, "第二回合")
			assertCodexTurnParams(t, second, testCase.nextApproval, testCase.nextSandbox, "model-a")
		})
	}
}

func TestCodexSetModelUpdatesNextTurnModel(t *testing.T) {
	session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
	requests := startFakeCodexRequests(t, session)

	first := sendFakeCodexTurn(t, session, requests, "第一回合")
	assertCodexTurnParams(t, first, "never", "dangerFullAccess", "model-a")
	drainFakeCodexEvents(events)

	if err := session.SetModel("model-b"); err != nil {
		t.Fatalf("SetModel() error = %v", err)
	}
	waitFakeCodexNoRequest(t, requests)
	session.mu.Lock()
	model := session.model
	session.mu.Unlock()
	if model != "model-b" {
		t.Fatalf("会话模型 = %q，期望 model-b", model)
	}
	emittedModel := ""
	for _, event := range drainFakeCodexEvents(events) {
		if event.Type != EventCommandsUpdated {
			continue
		}
		var data CommandsEventData
		if json.Unmarshal(event.Data, &data) == nil && data.Model != "" {
			emittedModel = data.Model
		}
	}
	if emittedModel != "model-b" {
		t.Fatalf("commands.updated 事件模型 = %q，期望 model-b", emittedModel)
	}

	completeFakeCodexTurn(session)
	second := sendFakeCodexTurn(t, session, requests, "第二回合")
	assertCodexTurnParams(t, second, "never", "dangerFullAccess", "model-b")
}
