package agent

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"testing"
)

type memoryWriteCloser struct{ bytes.Buffer }

func (w *memoryWriteCloser) Close() error { return nil }

type failingWriteCloser struct{}

func (failingWriteCloser) Write([]byte) (int, error) { return 0, errors.New("写入失败") }
func (failingWriteCloser) Close() error              { return nil }

func TestClaudeSteerWhileIdleSendsNormally(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	session.state = StateIdle
	session.working = false
	writer := &memoryWriteCloser{}
	session.process = &process{stdin: writer}

	if err := session.Steer([]InputPart{{Type: "text", Text: "你好"}}); err != nil {
		t.Fatalf("Steer() error = %v", err)
	}
	if session.state != StateWorking || !session.working {
		t.Fatalf("空闲附加后状态 = %q, working = %t", session.state, session.working)
	}
	var message map[string]any
	firstLine := bytes.SplitN(bytes.TrimSpace(writer.Bytes()), []byte("\n"), 2)[0]
	if err := json.Unmarshal(firstLine, &message); err != nil {
		t.Fatalf("解析写入的 Claude 消息失败: %v", err)
	}
	if message["priority"] != nil || message["origin"] != nil {
		t.Fatalf("空闲发送不应带回合中附加字段: %#v", message)
	}
}

func TestClaudeSteerRollsBackPendingOnWriteFailure(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	session.working = true
	session.process = &process{stdin: failingWriteCloser{}}

	if err := session.steerClaude([]InputPart{{Type: "text", Text: "你好"}}); err == nil {
		t.Fatal("写入失败时 steerClaude() 应返回错误")
	}
	if session.pendingSteers != 0 || len(session.pendingSteerUUIDs) != 0 {
		t.Fatalf("写入失败后待处理计数 = %d, UUID 集合 = %#v", session.pendingSteers, session.pendingSteerUUIDs)
	}
}

func TestCodexSteerRequiresActiveTurn(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	session.working = true
	session.sessionRef = "thread-1"
	session.currentTurnID = ""

	if err := session.steerCodex([]InputPart{{Type: "text", Text: "你好"}}); err == nil {
		t.Fatal("没有活动回合时 steerCodex() 应返回错误")
	}
}

func TestClaudeInterruptResultIsTreatedAsNormalStop(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.working = true
	session.process = &process{stdin: &memoryWriteCloser{}}

	if err := session.Interrupt(); err != nil {
		t.Fatalf("Interrupt() error = %v", err)
	}
	session.handleClaudeLine([]byte(`{"type":"result","subtype":"error_during_execution","is_error":true,"result":"None","queued_turn_count":0}`))

	if session.state != StateIdle || session.working {
		t.Fatalf("停止后状态 = %q, working = %t", session.state, session.working)
	}
	if session.interruptRequested {
		t.Fatal("停止结果处理后应清除中断标记")
	}
	for _, event := range *events {
		if event.Type == EventError {
			t.Fatalf("用户停止后不应出现错误事件: %s", string(event.Data))
		}
		if event.Type == EventTurnCompleted {
			var data TurnEventData
			if err := json.Unmarshal(event.Data, &data); err != nil {
				t.Fatalf("解析回合完成事件失败: %v", err)
			}
			if data.Error != "" {
				t.Fatalf("用户停止后回合错误 = %q", data.Error)
			}
		}
	}
}

func TestClaudeErrorWithoutInterruptIsReported(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.working = true

	session.handleClaudeLine([]byte(`{"type":"result","subtype":"error_during_execution","is_error":true,"result":"boom","queued_turn_count":0}`))

	if !containsString(eventTypes(*events), EventError) {
		t.Fatalf("非用户停止的错误应产生错误事件: %#v", eventTypes(*events))
	}
}

func TestClaudeSteerWritesMidTurnMessageAndKeepsWorking(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.working = true
	writer := &memoryWriteCloser{}
	session.process = &process{stdin: writer}

	if err := session.steerClaude([]InputPart{{Type: "text", Text: "先跳过集成测试"}}); err != nil {
		t.Fatalf("steerClaude() error = %v", err)
	}

	var message struct {
		Type            string  `json:"type"`
		UUID            string  `json:"uuid"`
		Priority        string  `json:"priority"`
		ParentToolUseID *string `json:"parent_tool_use_id"`
		Origin          struct {
			Kind string `json:"kind"`
		} `json:"origin"`
		Message struct {
			Role    string `json:"role"`
			Content []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
		} `json:"message"`
	}
	if err := json.Unmarshal(bytes.TrimSpace(writer.Bytes()), &message); err != nil {
		t.Fatalf("解析写入的 Claude 消息失败: %v", err)
	}
	if message.Type != "user" || message.UUID == "" || message.Priority != "next" || message.Origin.Kind != "human" || message.ParentToolUseID != nil {
		t.Fatalf("Claude 立即附加消息 = %#v", message)
	}
	if message.Message.Role != "user" || len(message.Message.Content) != 1 || message.Message.Content[0].Text != "先跳过集成测试" {
		t.Fatalf("Claude 立即附加内容 = %#v", message.Message)
	}
	if session.pendingSteers != 1 || !session.pendingSteerUUIDs[message.UUID] {
		t.Fatalf("待处理计数 = %d, UUID 集合 = %#v", session.pendingSteers, session.pendingSteerUUIDs)
	}

	session.handleClaudeLine([]byte(`{"type":"result","subtype":"success","queued_turn_count":1}`))
	if session.state != StateWorking || !session.working {
		t.Fatalf("还有排队消息时状态 = %q, working = %t", session.state, session.working)
	}
	turnEvents := 0
	for _, event := range *events {
		if event.Type != EventTurnCompleted {
			continue
		}
		turnEvents++
		var data TurnEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析回合完成事件失败: %v", err)
		}
		if turnEvents == 1 && !data.Queued {
			t.Fatalf("还有排队消息时 turn.completed 未标记 queued: %#v", data)
		}
	}

	session.handleClaudeLine([]byte(fmt.Sprintf(`{"type":"result","subtype":"success","queued_turn_count":0,"user_message_uuids":[%q]}`, message.UUID)))
	if session.state != StateIdle || session.working {
		t.Fatalf("排队消息处理完后状态 = %q, working = %t", session.state, session.working)
	}
	if session.pendingSteers != 0 || len(session.pendingSteerUUIDs) != 0 {
		t.Fatalf("待处理计数 = %d, UUID 集合 = %#v", session.pendingSteers, session.pendingSteerUUIDs)
	}
}

func TestCodexSteerSendsExpectedTurn(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	session.working = true
	session.sessionRef = "thread-1"
	session.currentTurnID = "turn-1"
	reader, writer := io.Pipe()
	session.process = &process{stdin: writer}
	defer writer.Close()

	errCh := make(chan error, 1)
	go func() {
		errCh <- session.steerCodex([]InputPart{{Type: "text", Text: "继续"}})
	}()
	line, err := bufio.NewReader(reader).ReadString('\n')
	if err != nil {
		t.Fatalf("读取 codex 请求失败: %v", err)
	}

	var request struct {
		ID     int64  `json:"id"`
		Method string `json:"method"`
		Params struct {
			ThreadID       string `json:"threadId"`
			ExpectedTurnID string `json:"expectedTurnId"`
			Input          []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"input"`
		} `json:"params"`
	}
	if err := json.Unmarshal([]byte(line), &request); err != nil {
		t.Fatalf("解析 codex 请求失败: %v", err)
	}
	if request.Method != "turn/steer" || request.Params.ThreadID != "thread-1" || request.Params.ExpectedTurnID != "turn-1" {
		t.Fatalf("codex turn/steer 请求 = %#v", request)
	}
	if len(request.Params.Input) != 1 || request.Params.Input[0].Type != "text" || request.Params.Input[0].Text != "继续" {
		t.Fatalf("codex turn/steer 输入 = %#v", request.Params.Input)
	}

	session.rpcMu.Lock()
	response := session.pendingRPC[strconv.FormatInt(request.ID, 10)]
	session.rpcMu.Unlock()
	if response == nil {
		t.Fatalf("未找到待响应的 codex 请求 %d", request.ID)
	}
	response <- rpcResponse{Result: json.RawMessage(`{"turnId":"turn-1"}`)}
	if err := <-errCh; err != nil {
		t.Fatalf("steerCodex() error = %v", err)
	}
}
