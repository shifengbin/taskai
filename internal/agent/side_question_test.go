package agent

import (
	"bytes"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"
)

type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (buffer *lockedBuffer) Write(p []byte) (int, error) {
	buffer.mu.Lock()
	defer buffer.mu.Unlock()
	return buffer.buf.Write(p)
}

func (buffer *lockedBuffer) Close() error { return nil }

func (buffer *lockedBuffer) String() string {
	buffer.mu.Lock()
	defer buffer.mu.Unlock()
	return buffer.buf.String()
}

func waitSideQuestionRequest(t *testing.T, writer *lockedBuffer) (string, map[string]any) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		for _, line := range strings.Split(strings.TrimSpace(writer.String()), "\n") {
			if strings.TrimSpace(line) == "" {
				continue
			}
			var message struct {
				RequestID string         `json:"request_id"`
				Request   map[string]any `json:"request"`
			}
			if json.Unmarshal([]byte(line), &message) == nil && message.Request["subtype"] == "side_question" {
				return message.RequestID, message.Request
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("等待旁问请求超时: %s", writer.String())
	return "", nil
}

func TestClaudeSideQuestionReturnsAnswerWithHistory(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	writer := &lockedBuffer{}
	session.process = &process{stdin: writer}

	resultCh := make(chan sideQuestionResult, 1)
	go func() {
		answer, err := session.AskSideQuestion("刚才的配置文件叫什么？", []SideQuestionTurn{{Question: "前一个问题", Response: "前一个答案"}})
		resultCh <- sideQuestionResult{answer: answer, err: err}
	}()
	requestID, request := waitSideQuestionRequest(t, writer)
	if request["question"] != "刚才的配置文件叫什么？" {
		t.Fatalf("旁问请求 = %#v", request)
	}
	history, ok := request["history"].([]any)
	if !ok || len(history) != 1 {
		t.Fatalf("旁问历史 = %#v", request["history"])
	}
	entry, _ := history[0].(map[string]any)
	if entry["question"] != "前一个问题" || entry["response"] != "前一个答案" {
		t.Fatalf("旁问历史条目 = %#v", entry)
	}

	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + requestID + `","response":{"response":"config.yaml","synthetic":false}}}`))
	select {
	case result := <-resultCh:
		if result.err != nil || result.answer != "config.yaml" {
			t.Fatalf("旁问结果 = %q / %v", result.answer, result.err)
		}
	case <-time.After(time.Second):
		t.Fatal("等待旁问结果超时")
	}
	if len(*events) != 0 {
		t.Fatalf("旁问不应产生主会话事件: %#v", eventTypes(*events))
	}
}

func TestClaudeSideQuestionWhileWorkingKeepsTurn(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.working = true
	session.state = StateWorking
	writer := &lockedBuffer{}
	session.process = &process{stdin: writer}

	resultCh := make(chan sideQuestionResult, 1)
	go func() {
		answer, err := session.AskSideQuestion("当前在做什么？", nil)
		resultCh <- sideQuestionResult{answer: answer, err: err}
	}()
	requestID, _ := waitSideQuestionRequest(t, writer)
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + requestID + `","response":{"response":"正在分析目录"}}}`))
	select {
	case result := <-resultCh:
		if result.err != nil || result.answer != "正在分析目录" {
			t.Fatalf("旁问结果 = %q / %v", result.answer, result.err)
		}
	case <-time.After(time.Second):
		t.Fatal("等待旁问结果超时")
	}
	session.mu.Lock()
	working, state := session.working, session.state
	session.mu.Unlock()
	if !working || state != StateWorking {
		t.Fatalf("旁问不应改变执行状态: working=%t state=%q", working, state)
	}
	if len(*events) != 0 {
		t.Fatalf("旁问不应产生主会话事件: %#v", eventTypes(*events))
	}
}

func TestClaudeSideQuestionErrorDoesNotEmitMainError(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	writer := &lockedBuffer{}
	session.process = &process{stdin: writer}

	resultCh := make(chan sideQuestionResult, 1)
	go func() {
		answer, err := session.AskSideQuestion("会失败的问题", nil)
		resultCh <- sideQuestionResult{answer: answer, err: err}
	}()
	requestID, _ := waitSideQuestionRequest(t, writer)
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"error","request_id":"` + requestID + `","error":"side_question_cancelled"}}`))
	select {
	case result := <-resultCh:
		if result.err == nil || !strings.Contains(result.err.Error(), "side_question_cancelled") {
			t.Fatalf("旁问错误 = %v", result.err)
		}
	case <-time.After(time.Second):
		t.Fatal("等待旁问结果超时")
	}
	if containsString(eventTypes(*events), EventError) {
		t.Fatalf("旁问失败不应产生主会话错误事件: %#v", eventTypes(*events))
	}
}

func TestClaudeSideQuestionTimeoutIgnoresLateResponse(t *testing.T) {
	previous := claudeSideQuestionTimeout
	claudeSideQuestionTimeout = 50 * time.Millisecond
	defer func() { claudeSideQuestionTimeout = previous }()

	session, events := newTestSession(AgentClaude)
	writer := &lockedBuffer{}
	session.process = &process{stdin: writer}

	resultCh := make(chan sideQuestionResult, 1)
	go func() {
		answer, err := session.AskSideQuestion("超时的问题", nil)
		resultCh <- sideQuestionResult{answer: answer, err: err}
	}()
	requestID, _ := waitSideQuestionRequest(t, writer)
	select {
	case result := <-resultCh:
		if result.err == nil || !strings.Contains(result.err.Error(), "超时") {
			t.Fatalf("旁问超时错误 = %v", result.err)
		}
	case <-time.After(time.Second):
		t.Fatal("等待旁问超时失败")
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"error","request_id":"` + requestID + `","error":"side_question_cancelled"}}`))
	if containsString(eventTypes(*events), EventError) {
		t.Fatalf("迟到响应不应产生主会话错误事件: %#v", eventTypes(*events))
	}
}

func TestClaudeSideQuestionRejectsClosedSession(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	session.closed = true
	if _, err := session.AskSideQuestion("还能问吗", nil); err == nil {
		t.Fatal("关闭的会话不应接受旁问")
	}
}

func waitSideQuestionRequests(t *testing.T, writer *lockedBuffer, count int) map[string]string {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		requests := make(map[string]string)
		for _, line := range strings.Split(strings.TrimSpace(writer.String()), "\n") {
			var message struct {
				RequestID string         `json:"request_id"`
				Request   map[string]any `json:"request"`
			}
			if json.Unmarshal([]byte(line), &message) != nil || message.Request["subtype"] != "side_question" {
				continue
			}
			question, _ := message.Request["question"].(string)
			requests[question] = message.RequestID
		}
		if len(requests) >= count {
			return requests
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("等待 %d 个旁问请求超时: %s", count, writer.String())
	return nil
}

func TestClaudeSideQuestionConcurrentRequestsAreIsolated(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	writer := &lockedBuffer{}
	session.process = &process{stdin: writer}

	results := make(chan struct {
		question string
		answer   string
		err      error
	}, 2)
	for _, question := range []string{"问题一", "问题二"} {
		go func(question string) {
			answer, err := session.AskSideQuestion(question, nil)
			results <- struct {
				question string
				answer   string
				err      error
			}{question: question, answer: answer, err: err}
		}(question)
	}
	requests := waitSideQuestionRequests(t, writer, 2)
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + requests["问题二"] + `","response":{"response":"答案二"}}}`))
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + requests["问题一"] + `","response":{"response":"答案一"}}}`))
	for range 2 {
		select {
		case result := <-results:
			want := map[string]string{"问题一": "答案一", "问题二": "答案二"}[result.question]
			if result.err != nil || result.answer != want {
				t.Fatalf("并发旁问结果 = %q %q %v，期望 %q", result.question, result.answer, result.err, want)
			}
		case <-time.After(time.Second):
			t.Fatal("等待并发旁问结果超时")
		}
	}
	if len(*events) != 0 {
		t.Fatalf("旁问不应产生主会话事件: %#v", eventTypes(*events))
	}
}

func TestManagerSideQuestionValidation(t *testing.T) {
	manager := NewManager(func(Event) {})
	codexSession, _ := newTestSession(AgentCodex)
	codexSession.ID = "codex-1"
	codexSession.TaskID = "task-1"
	manager.sessions["codex-1"] = codexSession
	if _, err := manager.AskSideQuestion("task-1", "codex-1", "问题", nil); err == nil || !strings.Contains(err.Error(), "暂不支持") {
		t.Fatalf("Codex 旁问 error = %v", err)
	}
	if _, err := manager.AskSideQuestion("task-1", "missing", "问题", nil); err == nil {
		t.Fatal("不存在的会话应返回错误")
	}
}
