package agent

import (
	"bufio"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

func claudeTitleRequestIDs(output string) []string {
	ids := make([]string, 0)
	for _, line := range strings.Split(strings.TrimSpace(output), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		var message struct {
			RequestID string `json:"request_id"`
			Request   struct {
				Subtype string `json:"subtype"`
			} `json:"request"`
		}
		if json.Unmarshal([]byte(line), &message) == nil && message.Request.Subtype == "generate_session_title" {
			ids = append(ids, message.RequestID)
		}
	}
	return ids
}

func lastTitleEvent(t *testing.T, events []Event) string {
	t.Helper()
	title := ""
	for _, event := range events {
		if event.Type != EventSessionTitle {
			continue
		}
		var data SessionTitleData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		title = data.Title
	}
	return title
}

func TestReadClaudeSessionTitlePrefersCustomTitle(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-777777777777"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"user","uuid":"u1","message":{"role":"user","content":[{"type":"text","text":"你好"}]}}`,
		`{"type":"ai-title","aiTitle":"自动标题","sessionId":"`+sessionRef+`"}`,
		`{"type":"custom-title","customTitle":"手动标题","sessionId":"`+sessionRef+`"}`,
	)
	if title := readClaudeSessionTitle(directory, sessionRef); title != "手动标题" {
		t.Fatalf("读取标题 = %q，期望手动标题", title)
	}
}

func TestReadClaudeSessionTitleUsesAITitle(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-888888888888"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"user","uuid":"u1","message":{"role":"user","content":[{"type":"text","text":"你好"}]}}`,
		`{"type":"ai-title","aiTitle":"自动标题","sessionId":"`+sessionRef+`"}`,
	)
	if title := readClaudeSessionTitle(directory, sessionRef); title != "自动标题" {
		t.Fatalf("读取标题 = %q，期望自动标题", title)
	}
}

func TestClaudeTitleRequestAndEvent(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.firstMessage = "帮我修一下登录接口"
	session.maybeRequestClaudeTitle()

	ids := claudeTitleRequestIDs(buffer.String())
	if len(ids) != 1 {
		t.Fatalf("标题请求 ID = %#v，输出 = %s", ids, buffer.String())
	}
	if !strings.Contains(buffer.String(), `"persist":true`) || !strings.Contains(buffer.String(), `"description":"`+claudeTitleDescription("帮我修一下登录接口")+`"`) {
		t.Fatalf("标题请求内容 = %s", buffer.String())
	}
	if got := claudeTitleDescription("这个项目是干什么的"); got != "用户发送的消息内容：这个项目是干什么的" {
		t.Fatalf("短消息标题描述 = %q", got)
	}

	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[0] + `","response":{"title":"修复登录接口"}}}`))
	if session.title != "修复登录接口" || !session.titleResolved {
		t.Fatalf("标题状态 = %q / %t", session.title, session.titleResolved)
	}
	if title := lastTitleEvent(t, *events); title != "修复登录接口" {
		t.Fatalf("标题事件 = %q", title)
	}

	session.maybeRequestClaudeTitle()
	if got := len(claudeTitleRequestIDs(buffer.String())); got != 1 {
		t.Fatalf("成功后不应再次请求标题，请求数 = %d", got)
	}
}

func TestClaudeSendTriggersTitleImmediately(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.state = StateIdle
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}

	if err := session.Send([]InputPart{{Type: "text", Text: "这个项目是干什么的"}}); err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	ids := claudeTitleRequestIDs(buffer.String())
	if len(ids) != 1 {
		t.Fatalf("发送首条消息后应立即请求标题: %s", buffer.String())
	}
	if !strings.Contains(buffer.String(), `"description":"用户发送的消息内容：这个项目是干什么的"`) {
		t.Fatalf("短消息标题描述未补充前缀: %s", buffer.String())
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[0] + `","response":{"title":"项目用途"}}}`))
	if title := lastTitleEvent(t, *events); title != "项目用途" {
		t.Fatalf("标题事件 = %q", title)
	}
}

func TestClaudeTitleSkipsExistingAndResultTriggersRequest(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.title = "已有标题"
	session.titleResolved = true
	session.maybeRequestClaudeTitle()
	if ids := claudeTitleRequestIDs(buffer.String()); len(ids) != 0 {
		t.Fatalf("已有标题不应请求生成: %#v", ids)
	}

	fresh, _ := newTestSession(AgentClaude)
	freshBuffer := &bufferWriteCloser{}
	fresh.process = &process{stdin: freshBuffer}
	fresh.handleClaudeLine([]byte(`{"type":"result","subtype":"success","is_error":false,"result":"ok"}`))
	ids := claudeTitleRequestIDs(freshBuffer.String())
	if len(ids) != 1 {
		t.Fatalf("首回合结束后应请求标题: %s", freshBuffer.String())
	}
}

func TestClaudeTitleRetriesOnErrorNullAndTimeout(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.maybeRequestClaudeTitle()
	first := claudeTitleRequestIDs(buffer.String())
	if len(first) != 1 {
		t.Fatalf("首次请求 = %#v", first)
	}

	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"error","request_id":"` + first[0] + `","error":"生成失败"}}`))
	if containsString(eventTypes(*events), EventError) {
		t.Fatalf("标题生成失败不应产生错误事件: %#v", eventTypes(*events))
	}
	if session.title != "" || session.titleResolved || session.titleGenerating {
		t.Fatalf("错误后标题状态 = %q / %t / %t", session.title, session.titleResolved, session.titleGenerating)
	}
	session.mu.Lock()
	retries := session.claudeTitleRetries
	session.mu.Unlock()
	if retries != 1 {
		t.Fatalf("标题失败后应安排自动重试，重试次数 = %d", retries)
	}

	session.maybeRequestClaudeTitle()
	ids := claudeTitleRequestIDs(buffer.String())
	if len(ids) != 2 {
		t.Fatalf("错误后应重试，请求 = %#v", ids)
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[1] + `","response":{"title":null}}}`))
	if session.title != "" || session.titleResolved || session.titleGenerating {
		t.Fatalf("空标题后状态 = %q / %t / %t", session.title, session.titleResolved, session.titleGenerating)
	}

	session.maybeRequestClaudeTitle()
	ids = claudeTitleRequestIDs(buffer.String())
	if len(ids) != 3 {
		t.Fatalf("空标题后应重试，请求 = %#v", ids)
	}
	session.mu.Lock()
	session.claudeTitleSentAt = time.Now().Add(-claudeTitleTimeout - time.Second)
	session.mu.Unlock()
	session.maybeRequestClaudeTitle()
	ids = claudeTitleRequestIDs(buffer.String())
	if len(ids) != 4 {
		t.Fatalf("超时后应重试，请求 = %#v", ids)
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[2] + `","response":{"title":"旧标题"}}}`))
	if session.title != "" {
		t.Fatalf("旧请求结果不应覆盖标题: %q", session.title)
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[3] + `","response":{"title":"新标题"}}}`))
	if session.title != "新标题" || !session.titleResolved {
		t.Fatalf("新请求结果 = %q / %t", session.title, session.titleResolved)
	}
}

func TestCodexThreadNameUpdatedNotification(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	session.handleCodexLine([]byte(`{"method":"thread/name/updated","params":{"threadId":"thread-other","threadName":"别的线程"}}`))
	if session.title != "" || lastTitleEvent(t, *events) != "" {
		t.Fatalf("其它线程名称不应更新当前会话: %q", session.title)
	}
	session.handleCodexLine([]byte(`{"method":"thread/name/updated","params":{"threadId":"thread-main","threadName":"Codex 自动标题"}}`))
	if session.title != "Codex 自动标题" || !session.titleResolved {
		t.Fatalf("线程名称状态 = %q / %t", session.title, session.titleResolved)
	}
	if title := lastTitleEvent(t, *events); title != "Codex 自动标题" {
		t.Fatalf("标题事件 = %q", title)
	}
}

func TestListCodexHistoryPrefersThreadName(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "01a24f65-6eb1-7450-9997-1a9a79742741"
	path := filepath.Join(home, "sessions", "2026", "12", "15", "rollout-2026-12-15T15-00-00-"+sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"session_meta","timestamp":"2026-12-15T07:00:00.000Z","payload":{"session_id":"`+sessionRef+`","id":"`+sessionRef+`","cwd":"`+directory+`"}}`,
		`{"type":"response_item","payload":{"type":"message","id":"m1","role":"user","content":[{"type":"input_text","text":"第一条消息"}]}}`,
	)
	writeHistoryFixture(t, filepath.Join(home, "session_index.jsonl"),
		`{"id":"`+sessionRef+`","thread_name":"旧线程名","updated_at":"2026-12-15T07:00:00Z"}`,
		`{"id":"`+sessionRef+`","thread_name":"新线程名","updated_at":"2026-12-15T07:01:00Z"}`,
	)
	summaries, err := ListExternalSessions(directory)
	if err != nil {
		t.Fatalf("ListExternalSessions() error = %v", err)
	}
	if len(summaries) != 1 || summaries[0].Title != "新线程名" {
		t.Fatalf("历史摘要 = %#v", summaries)
	}
}

func newAsyncTitleSession(t *testing.T, agentKind string) (*Session, chan Event) {
	t.Helper()
	events := make(chan Event, 100)
	session := &Session{
		ID: "session-1", TaskID: "task-1", Agent: agentKind,
		Directory: t.TempDir(),
		Mode:      settings.AgentChatPermissionModeBypass, state: StateIdle,
		done:              make(chan struct{}),
		pendingRPC:        make(map[string]chan rpcResponse),
		pendingApprovals:  make(map[string]pendingApproval),
		allowedTools:      make(map[string]bool),
		questionToolUses:  make(map[string]bool),
		pendingSteerUUIDs: make(map[string]bool),
		publish: func(event Event) {
			events <- event
		},
	}
	return session, events
}

func startFakeCodexRequests(t *testing.T, session *Session) chan map[string]any {
	t.Helper()
	reader, writer := io.Pipe()
	session.process = &process{stdin: writer}
	requests := make(chan map[string]any, 32)
	go func() {
		defer close(requests)
		scanner := bufio.NewScanner(reader)
		for scanner.Scan() {
			var message map[string]any
			if json.Unmarshal(scanner.Bytes(), &message) == nil {
				requests <- message
			}
		}
	}()
	t.Cleanup(func() {
		_ = writer.Close()
	})
	return requests
}

func waitFakeCodexRequest(t *testing.T, requests chan map[string]any, method string) map[string]any {
	t.Helper()
	timeout := time.After(3 * time.Second)
	for {
		select {
		case request, ok := <-requests:
			if !ok {
				t.Fatalf("等待请求 %s 时通道关闭", method)
			}
			if request["method"] == method {
				return request
			}
		case <-timeout:
			t.Fatalf("等待请求 %s 超时", method)
		}
	}
}

func respondFakeCodex(session *Session, request map[string]any, result any) {
	payload, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": request["id"], "result": result})
	session.handleCodexLine(payload)
}

func notifyFakeCodex(session *Session, method string, params any) {
	payload, _ := json.Marshal(map[string]any{"method": method, "params": params})
	session.handleCodexLine(payload)
}

func waitFakeCodexNoRequest(t *testing.T, requests chan map[string]any) {
	t.Helper()
	select {
	case request := <-requests:
		t.Fatalf("不应再发起请求，收到 %#v", request)
	case <-time.After(150 * time.Millisecond):
	}
}

func waitSessionTitleDone(t *testing.T, session *Session) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		session.mu.Lock()
		generating := session.titleGenerating
		session.mu.Unlock()
		if !generating {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("等待标题生成结束超时")
}

func collectTitleEvents(events chan Event) (titles []string, leaked []string) {
	for {
		select {
		case event := <-events:
			if event.Type == EventSessionTitle {
				var data SessionTitleData
				if json.Unmarshal(event.Data, &data) == nil {
					titles = append(titles, data.Title)
				}
			}
			if event.Type == EventMessageDelta || event.Type == EventMessageCompleted || event.Type == EventToolStarted {
				leaked = append(leaked, event.Type)
			}
		default:
			return titles, leaked
		}
	}
}

func TestCodexTitleGeneratedAndNotificationsFiltered(t *testing.T) {
	session, events := newAsyncTitleSession(t, AgentCodex)
	session.sessionRef = "thread-main"
	session.model = "test-model"
	requests := startFakeCodexRequests(t, session)

	sendDone := make(chan error, 1)
	go func() {
		sendDone <- session.Send([]InputPart{{Type: "text", Text: "帮我修复登录接口"}})
	}()
	mainTurnRequest := waitFakeCodexRequest(t, requests, "turn/start")
	respondFakeCodex(session, mainTurnRequest, map[string]any{"turn": map[string]any{"id": "turn-main"}})
	if err := <-sendDone; err != nil {
		t.Fatalf("Send() error = %v", err)
	}

	startRequest := waitFakeCodexRequest(t, requests, "thread/start")
	params := startRequest["params"].(map[string]any)
	if params["ephemeral"] != true || params["model"] != "test-model" {
		t.Fatalf("临时线程参数 = %#v", params)
	}
	respondFakeCodex(session, startRequest, map[string]any{"thread": map[string]any{"id": "thread-title"}})

	turnRequest := waitFakeCodexRequest(t, requests, "turn/start")
	turnParams := turnRequest["params"].(map[string]any)
	if turnParams["threadId"] != "thread-title" {
		t.Fatalf("标题回合参数 = %#v", turnParams)
	}
	if turnParams["outputSchema"] == nil {
		t.Fatal("标题回合缺少 outputSchema")
	}
	respondFakeCodex(session, turnRequest, map[string]any{"turn": map[string]any{"id": "turn-title"}})

	notifyFakeCodex(session, "item/agentMessage/delta", map[string]any{
		"threadId": "thread-title", "itemId": "item-title", "delta": "不应泄漏",
	})
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-title",
		"item":     map[string]any{"id": "item-title", "type": "agentMessage", "text": `{"title":"修复登录接口"}`},
	})
	notifyFakeCodex(session, "item/started", map[string]any{
		"threadId": "thread-title",
		"item":     map[string]any{"id": "tool-title", "type": "commandExecution", "command": "ls"},
	})
	notifyFakeCodex(session, "turn/completed", map[string]any{
		"threadId": "thread-title",
		"turn":     map[string]any{"id": "turn-title", "status": "completed"},
	})

	nameRequest := waitFakeCodexRequest(t, requests, "thread/name/set")
	nameParams := nameRequest["params"].(map[string]any)
	if nameParams["threadId"] != "thread-main" || nameParams["name"] != "修复登录接口" {
		t.Fatalf("写入线程名参数 = %#v", nameParams)
	}
	respondFakeCodex(session, nameRequest, map[string]any{})
	unsubscribeRequest := waitFakeCodexRequest(t, requests, "thread/unsubscribe")
	if unsubscribeRequest["params"].(map[string]any)["threadId"] != "thread-title" {
		t.Fatalf("清理临时线程参数 = %#v", unsubscribeRequest["params"])
	}
	respondFakeCodex(session, unsubscribeRequest, map[string]any{})
	waitSessionTitleDone(t, session)

	session.mu.Lock()
	title, resolved := session.title, session.titleResolved
	session.mu.Unlock()
	if title != "修复登录接口" || !resolved {
		t.Fatalf("会话标题状态 = %q / %t", title, resolved)
	}
	titles, leaked := collectTitleEvents(events)
	if len(titles) != 1 || titles[0] != "修复登录接口" {
		t.Fatalf("标题事件 = %#v", titles)
	}
	if len(leaked) != 0 {
		t.Fatalf("临时线程事件泄漏到主会话: %#v", leaked)
	}

	notifyFakeCodex(session, "turn/completed", map[string]any{
		"threadId": "thread-main",
		"turn":     map[string]any{"id": "turn-main-2", "status": "completed"},
	})
	waitFakeCodexNoRequest(t, requests)
}

func TestCodexTitleFailureCleansUpAndRetries(t *testing.T) {
	session, events := newAsyncTitleSession(t, AgentCodex)
	session.sessionRef = "thread-main"
	session.firstMessage = "分析项目结构"
	requests := startFakeCodexRequests(t, session)

	triggerTurn := func() {
		notifyFakeCodex(session, "turn/completed", map[string]any{
			"threadId": "thread-main",
			"turn":     map[string]any{"id": "turn-main", "status": "completed"},
		})
	}

	triggerTurn()
	startRequest := waitFakeCodexRequest(t, requests, "thread/start")
	respondFakeCodex(session, startRequest, map[string]any{"thread": map[string]any{"id": "thread-title-1"}})
	turnRequest := waitFakeCodexRequest(t, requests, "turn/start")
	respondFakeCodex(session, turnRequest, map[string]any{"turn": map[string]any{"id": "turn-title-1"}})
	notifyFakeCodex(session, "turn/completed", map[string]any{
		"threadId": "thread-title-1",
		"turn": map[string]any{
			"id": "turn-title-1", "status": "failed",
			"error": map[string]any{"message": "标题生成失败"},
		},
	})
	unsubscribe := waitFakeCodexRequest(t, requests, "thread/unsubscribe")
	if unsubscribe["params"].(map[string]any)["threadId"] != "thread-title-1" {
		t.Fatalf("失败后清理临时线程参数 = %#v", unsubscribe["params"])
	}
	respondFakeCodex(session, unsubscribe, map[string]any{})
	waitSessionTitleDone(t, session)
	if session.title != "" || session.titleResolved {
		t.Fatalf("失败后不应设置标题: %q / %t", session.title, session.titleResolved)
	}

	triggerTurn()
	startRequest = waitFakeCodexRequest(t, requests, "thread/start")
	respondFakeCodex(session, startRequest, map[string]any{"thread": map[string]any{"id": "thread-title-2"}})
	turnRequest = waitFakeCodexRequest(t, requests, "turn/start")
	respondFakeCodex(session, turnRequest, map[string]any{"turn": map[string]any{"id": "turn-title-2"}})
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-title-2",
		"item":     map[string]any{"id": "item-title-2", "type": "agentMessage", "text": `{"title":"分析项目结构"}`},
	})
	notifyFakeCodex(session, "turn/completed", map[string]any{
		"threadId": "thread-title-2",
		"turn":     map[string]any{"id": "turn-title-2", "status": "completed"},
	})
	nameRequest := waitFakeCodexRequest(t, requests, "thread/name/set")
	if nameRequest["params"].(map[string]any)["name"] != "分析项目结构" {
		t.Fatalf("重试写入线程名参数 = %#v", nameRequest["params"])
	}
	respondFakeCodex(session, nameRequest, map[string]any{})
	unsubscribe = waitFakeCodexRequest(t, requests, "thread/unsubscribe")
	respondFakeCodex(session, unsubscribe, map[string]any{})
	waitSessionTitleDone(t, session)

	if session.title != "分析项目结构" || !session.titleResolved {
		t.Fatalf("重试后标题状态 = %q / %t", session.title, session.titleResolved)
	}
	titles, leaked := collectTitleEvents(events)
	if len(titles) != 1 || titles[0] != "分析项目结构" || len(leaked) != 0 {
		t.Fatalf("标题事件 = %#v，泄漏事件 = %#v", titles, leaked)
	}
}

func TestParseCodexGeneratedTitle(t *testing.T) {
	title, err := parseCodexGeneratedTitle(`{"title":"  \"修复登录接口.\"  "}`)
	if err != nil || title != "修复登录接口" {
		t.Fatalf("解析标题 = %q, %v", title, err)
	}
	if _, err := parseCodexGeneratedTitle(`not json`); err == nil {
		t.Fatal("非 JSON 应返回错误")
	}
}

func TestClaudeTitleRetriesAfterNewMessage(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	session.state = StateIdle
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.maybeRequestClaudeTitle()
	first := claudeTitleRequestIDs(buffer.String())
	if len(first) != 1 {
		t.Fatalf("首次请求 = %#v", first)
	}

	if err := session.Send([]InputPart{{Type: "text", Text: "你好"}}); err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	session.handleClaudeLine([]byte(`{"type":"result","subtype":"success","is_error":false,"result":"ok"}`))
	ids := claudeTitleRequestIDs(buffer.String())
	if len(ids) != 2 {
		t.Fatalf("新消息后应重新请求标题，请求 = %#v", ids)
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[0] + `","response":{"title":"旧请求标题"}}}`))
	if session.title != "" {
		t.Fatalf("已取消请求的结果不应生效: %q", session.title)
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[1] + `","response":{"title":"新请求标题"}}}`))
	if session.title != "新请求标题" || !session.titleResolved {
		t.Fatalf("新请求结果 = %q / %t", session.title, session.titleResolved)
	}
}

func TestClaudeTitleIgnoresLateResultAfterClose(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.maybeRequestClaudeTitle()
	ids := claudeTitleRequestIDs(buffer.String())
	if len(ids) != 1 {
		t.Fatalf("请求 = %#v", ids)
	}
	session.mu.Lock()
	session.closed = true
	session.mu.Unlock()
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + ids[0] + `","response":{"title":"迟到标题"}}}`))
	if session.title != "" || lastTitleEvent(t, *events) != "" {
		t.Fatalf("关闭后不应更新标题: %q / %#v", session.title, eventTypes(*events))
	}
}
