package agent

import (
	"bufio"
	"encoding/json"
	"io"
	"strings"
	"testing"
	"time"
)

func startSessionControlPipe(t *testing.T, session *Session) chan map[string]any {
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
		_ = reader.Close()
	})
	return requests
}

func waitSessionControlRequest(t *testing.T, requests chan map[string]any, subtype string) map[string]any {
	t.Helper()
	timeout := time.After(3 * time.Second)
	for {
		select {
		case message, ok := <-requests:
			if !ok {
				t.Fatalf("等待控制请求 %s 时通道关闭", subtype)
			}
			if message["type"] != "control_request" {
				continue
			}
			request, _ := message["request"].(map[string]any)
			if request != nil && request["subtype"] == subtype {
				return message
			}
		case <-timeout:
			t.Fatalf("等待控制请求 %s 超时", subtype)
		}
	}
}

func respondClaudeControl(t *testing.T, session *Session, request map[string]any, response any) {
	t.Helper()
	payload, err := json.Marshal(map[string]any{
		"type": "control_response",
		"response": map[string]any{
			"subtype":    "success",
			"request_id": request["request_id"],
			"response":   response,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	session.handleClaudeLine(payload)
}

func failClaudeControl(t *testing.T, session *Session, request map[string]any, message string) {
	t.Helper()
	payload, err := json.Marshal(map[string]any{
		"type": "control_response",
		"response": map[string]any{
			"subtype": "error", "request_id": request["request_id"], "error": message,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	session.handleClaudeLine(payload)
}

func TestClaudeProcessEnvironmentInjectsFileCheckpointing(t *testing.T) {
	t.Setenv("CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING", "")
	session := &Session{ID: "session-1", TaskID: "task-1", Agent: AgentClaude}
	environment := session.agentProcessEnvironment()
	found := false
	for _, entry := range environment {
		if entry == "CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true" {
			found = true
		}
	}
	if !found {
		t.Fatalf("默认环境未注入文件检查点开关: %#v", environment)
	}

	// 调用方已提供设置时不覆盖。
	session.environmentProvider = func(taskID, sessionID, agent string) []string {
		return []string{"CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=false"}
	}
	environment = session.agentProcessEnvironment()
	count := 0
	for _, entry := range environment {
		if strings.HasPrefix(entry, "CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=") {
			count++
			if entry != "CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=false" {
				t.Fatalf("已有检查点配置被覆盖: %#v", environment)
			}
		}
	}
	if count != 1 {
		t.Fatalf("检查点环境变量数量 = %d，期望 1: %#v", count, environment)
	}

	// Codex 不注入 Claude 专属变量。
	codex := &Session{ID: "session-2", TaskID: "task-1", Agent: AgentCodex}
	for _, entry := range codex.agentProcessEnvironment() {
		if strings.HasPrefix(entry, "CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=") {
			t.Fatalf("Codex 不应注入 Claude 检查点环境: %#v", entry)
		}
	}
}

func TestClaudeRewindFilesSuccess(t *testing.T) {
	session, events := newAsyncTitleSession(t, AgentClaude)
	session.messageLocators = map[string]messageLocator{"user-1": {nativeRef: "uuid-live"}}
	requests := startSessionControlPipe(t, session)

	type outcome struct {
		result RewindFilesResult
		err    error
	}
	done := make(chan outcome, 1)
	go func() {
		result, err := session.RewindFiles("user-1")
		done <- outcome{result: result, err: err}
	}()
	request := waitSessionControlRequest(t, requests, "rewind_files")
	params, _ := request["request"].(map[string]any)
	if params["user_message_id"] != "uuid-live" {
		t.Fatalf("rewind_files 参数 = %#v", params)
	}
	respondClaudeControl(t, session, request, map[string]any{
		"canRewind": true, "filesChanged": []string{"/work/a.go", "/work/b.go"},
		"insertions": 3, "deletions": 1, "skippedLinks": 2,
	})
	got := <-done
	if got.err != nil {
		t.Fatalf("RewindFiles() error = %v", got.err)
	}
	if !got.result.CanRewind || len(got.result.FilesChanged) != 2 || got.result.Insertions != 3 || got.result.Deletions != 1 || got.result.SkippedLinks != 2 {
		t.Fatalf("还原结果 = %#v", got.result)
	}
	noticeEvent := waitAgentEvent(t, events, EventNotice, func(event Event) bool {
		var notice NoticeEventData
		return json.Unmarshal(event.Data, &notice) == nil && notice.Kind == "file-rewind"
	})
	var notice NoticeEventData
	if err := json.Unmarshal(noticeEvent.Data, &notice); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(notice.Text, "2 个文件") || !strings.Contains(notice.Text, "+3 -1") || !strings.Contains(notice.Text, "跳过 2 个链接") {
		t.Fatalf("还原提示 = %#v", notice)
	}
	if !strings.Contains(notice.Details, "Write/Edit/NotebookEdit") {
		t.Fatalf("还原提示未说明范围: %#v", notice)
	}
}

func TestClaudeRewindFilesHistoryUUIDAndErrors(t *testing.T) {
	t.Run("历史消息 UUID 直接作为检查点", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentClaude)
		requests := startSessionControlPipe(t, session)
		uuid := "123e4567-e89b-12d3-a456-426614174000"
		done := make(chan error, 1)
		go func() {
			_, err := session.RewindFiles(uuid)
			done <- err
		}()
		request := waitSessionControlRequest(t, requests, "rewind_files")
		params, _ := request["request"].(map[string]any)
		if params["user_message_id"] != uuid {
			t.Fatalf("历史消息检查点 = %#v", params)
		}
		respondClaudeControl(t, session, request, map[string]any{"canRewind": true})
		if err := <-done; err != nil {
			t.Fatalf("RewindFiles() error = %v", err)
		}
	})

	t.Run("无法定位和非法消息 ID", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentClaude)
		if _, err := session.RewindFiles("user-unknown"); err == nil || !strings.Contains(err.Error(), "无法定位消息检查点") {
			t.Fatalf("未知消息 ID error = %v", err)
		}
		if _, err := session.RewindFiles(""); err == nil {
			t.Fatal("空消息 ID 应报错")
		}
	})

	t.Run("非 Claude 和只读会话", func(t *testing.T) {
		codex, _ := newAsyncTitleSession(t, AgentCodex)
		if _, err := codex.RewindFiles("123e4567-e89b-12d3-a456-426614174000"); err == nil || !strings.Contains(err.Error(), "只有 Claude") {
			t.Fatalf("Codex RewindFiles error = %v", err)
		}
		exited, _ := newAsyncTitleSession(t, AgentClaude)
		exited.state = StateExited
		if _, err := exited.RewindFiles("123e4567-e89b-12d3-a456-426614174000"); err == nil || !strings.Contains(err.Error(), "会话已结束") {
			t.Fatalf("已退出 RewindFiles error = %v", err)
		}
		closed, _ := newAsyncTitleSession(t, AgentClaude)
		closed.closed = true
		if _, err := closed.RewindFiles("123e4567-e89b-12d3-a456-426614174000"); err == nil {
			t.Fatal("已关闭会话应报错")
		}
	})

	t.Run("错误响应和错误文案映射", func(t *testing.T) {
		cases := []struct {
			name      string
			response  map[string]any
			subtype   string
			errorText string
			want      string
		}{
			{name: "未开启检查点", response: map[string]any{"canRewind": false, "error": "File rewinding is not enabled for this session"}, want: "未开启文件检查点"},
			{name: "无检查点", response: map[string]any{"canRewind": false, "error": "No file checkpoint found for this message"}, want: "没有可用的文件检查点"},
			{name: "未知错误保留原文", response: map[string]any{"canRewind": false, "error": "boom special"}, want: "boom special"},
			{name: "canRewind false", response: map[string]any{"canRewind": false}, want: "没有可还原"},
		}
		for _, testCase := range cases {
			t.Run(testCase.name, func(t *testing.T) {
				session, _ := newAsyncTitleSession(t, AgentClaude)
				requests := startSessionControlPipe(t, session)
				done := make(chan error, 1)
				go func() {
					_, err := session.RewindFiles("123e4567-e89b-12d3-a456-426614174000")
					done <- err
				}()
				request := waitSessionControlRequest(t, requests, "rewind_files")
				respondClaudeControl(t, session, request, testCase.response)
				err := <-done
				if err == nil || !strings.Contains(err.Error(), testCase.want) {
					t.Fatalf("error = %v, want contains %q", err, testCase.want)
				}
			})
		}

		session, _ := newAsyncTitleSession(t, AgentClaude)
		requests := startSessionControlPipe(t, session)
		done := make(chan error, 1)
		go func() {
			_, err := session.RewindFiles("123e4567-e89b-12d3-a456-426614174000")
			done <- err
		}()
		request := waitSessionControlRequest(t, requests, "rewind_files")
		failClaudeControl(t, session, request, "控制请求失败")
		if err := <-done; err == nil || !strings.Contains(err.Error(), "控制请求失败") {
			t.Fatalf("控制错误 error = %v", err)
		}
	})

	t.Run("超时", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentClaude)
		session.rewindTimeout = 20 * time.Millisecond
		startSessionControlPipe(t, session)
		if _, err := session.RewindFiles("123e4567-e89b-12d3-a456-426614174000"); err == nil || !strings.Contains(err.Error(), "超时") {
			t.Fatalf("超时 error = %v", err)
		}
	})
}

func TestClaudeCompactWithAndWithoutInstruction(t *testing.T) {
	t.Run("带说明发送", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentClaude)
		session.titleResolved = true
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.Compact("保留接口设计"); err != nil {
			t.Fatalf("Compact() error = %v", err)
		}
		if !strings.Contains(buffer.String(), "/compact 保留接口设计") {
			t.Fatalf("压缩输出 = %s", buffer.String())
		}
	})

	t.Run("不带说明发送普通压缩", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentClaude)
		session.titleResolved = true
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.Compact("  "); err != nil {
			t.Fatalf("Compact() error = %v", err)
		}
		output := buffer.String()
		if !strings.Contains(output, `"/compact"`) || strings.Contains(output, "/compact ") {
			t.Fatalf("普通压缩输出 = %s", output)
		}
	})

	t.Run("Codex 忽略说明并提示", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentCodex)
		session.sessionRef = "thread-main"
		requests := startFakeCodexRequests(t, session)
		done := make(chan error, 1)
		go func() {
			done <- session.Compact("保留接口设计")
		}()
		request := waitFakeCodexRequest(t, requests, "thread/compact/start")
		respondFakeCodex(session, request, map[string]any{})
		if err := <-done; err != nil {
			t.Fatalf("Compact() error = %v", err)
		}
		noticeEvent := waitAgentEvent(t, events, EventNotice, nil)
		var notice NoticeEventData
		if err := json.Unmarshal(noticeEvent.Data, &notice); err != nil {
			t.Fatal(err)
		}
		if notice.Kind != "compact" || !strings.Contains(notice.Text, "不支持压缩说明") || notice.Details != "保留接口设计" {
			t.Fatalf("Codex 压缩提示 = %#v", notice)
		}
	})

	t.Run("Codex 无说明不提示", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentCodex)
		session.sessionRef = "thread-main"
		requests := startFakeCodexRequests(t, session)
		done := make(chan error, 1)
		go func() {
			done <- session.Compact("")
		}()
		request := waitFakeCodexRequest(t, requests, "thread/compact/start")
		respondFakeCodex(session, request, map[string]any{})
		if err := <-done; err != nil {
			t.Fatalf("Compact() error = %v", err)
		}
		for _, event := range drainFakeCodexEvents(events) {
			if event.Type == EventNotice {
				t.Fatalf("无说明不应提示: %s", event.Data)
			}
		}
	})
}
