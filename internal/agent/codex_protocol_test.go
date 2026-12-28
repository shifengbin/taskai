package agent

import (
	"encoding/json"
	"strings"
	"testing"
)

// findToolEvent 查找指定类型的工具事件并解析其数据。
func findToolEvent(t *testing.T, events []Event, eventType string) (ToolEventData, bool) {
	t.Helper()
	for _, event := range events {
		if event.Type != eventType {
			continue
		}
		var data ToolEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析工具事件 %s 失败: %v", eventType, err)
		}
		return data, true
	}
	return ToolEventData{}, false
}

func TestCodexFileChangeItemAcceptsObjectKind(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	changes := []map[string]any{{
		"path": "a.txt",
		"kind": map[string]any{"type": "update", "move_path": nil},
		"diff": "@@ -1 +1 @@\n-old\n+new\n",
	}}
	notifyFakeCodex(session, "item/started", map[string]any{
		"threadId": "thread-main",
		"item": map[string]any{
			"id": "file-1", "type": "fileChange", "status": "inProgress", "changes": changes,
		},
	})
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item": map[string]any{
			"id": "file-1", "type": "fileChange", "status": "completed", "changes": changes,
		},
	})

	if session.badLines != 0 || session.badLineStreak != 0 {
		t.Fatalf("对象形式 kind 不应计入坏行，badLines=%d badLineStreak=%d", session.badLines, session.badLineStreak)
	}
	started, ok := findToolEvent(t, *events, EventToolStarted)
	if !ok {
		t.Fatalf("缺少工具开始事件，实际事件: %v", eventTypes(*events))
	}
	if started.ItemID != "file-1" || started.FilePath != "a.txt" || started.Additions != 1 || started.Deletions != 1 || !strings.Contains(started.Diff, "+new") {
		t.Fatalf("工具开始事件 = %#v", started)
	}
	completed, ok := findToolEvent(t, *events, EventToolCompleted)
	if !ok {
		t.Fatalf("缺少工具完成事件，实际事件: %v", eventTypes(*events))
	}
	if completed.ItemID != "file-1" || completed.FilePath != "a.txt" || completed.Status != "completed" || !strings.Contains(completed.Diff, "+new") {
		t.Fatalf("工具完成事件 = %#v", completed)
	}
}

func TestCodexFileChangeItemAcceptsStringOrMissingKind(t *testing.T) {
	for _, testCase := range []struct {
		name    string
		changes []map[string]any
	}{
		{
			name: "string kind",
			changes: []map[string]any{{
				"path": "a.txt", "kind": "update", "diff": "@@ -1 +1 @@\n-old\n+new\n",
			}},
		},
		{
			name: "missing kind",
			changes: []map[string]any{{
				"path": "a.txt", "diff": "@@ -1 +1 @@\n-old\n+new\n",
			}},
		},
		{
			name: "multiple files",
			changes: []map[string]any{
				{"path": "a.txt", "kind": map[string]any{"type": "add"}, "diff": "@@ -0,0 +1 @@\n+new\n"},
				{"path": "b.txt", "kind": map[string]any{"type": "delete"}, "diff": "@@ -1 +0,0 @@\n-old\n"},
			},
		},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			session, events := newTestSession(AgentCodex)
			session.sessionRef = "thread-main"
			notifyFakeCodex(session, "item/completed", map[string]any{
				"threadId": "thread-main",
				"item": map[string]any{
					"id": "file-1", "type": "fileChange", "status": "completed", "changes": testCase.changes,
				},
			})
			if session.badLines != 0 {
				t.Fatalf("有效文件变更不应计入坏行，badLines=%d", session.badLines)
			}
			completed, ok := findToolEvent(t, *events, EventToolCompleted)
			if !ok {
				t.Fatalf("缺少工具完成事件，实际事件: %v", eventTypes(*events))
			}
			if completed.FilePath != "a.txt" || !strings.Contains(completed.Diff, "+new") {
				t.Fatalf("工具完成事件 = %#v", completed)
			}
			if testCase.name == "multiple files" && (completed.Additions != 1 || completed.Deletions != 1 || !strings.Contains(completed.Diff, "b.txt")) {
				t.Fatalf("多文件汇总事件 = %#v", completed)
			}
		})
	}
}

func TestCodexErrorNotificationMapsRequestError(t *testing.T) {
	for _, testCase := range []struct {
		name      string
		params    map[string]any
		wantEvent bool
		wantText  string
		wantRetry bool
	}{
		{
			name: "retrying",
			params: map[string]any{
				"threadId":  "thread-main",
				"error":     map[string]any{"message": "rate limit exceeded"},
				"willRetry": true,
			},
			wantEvent: true, wantText: "rate limit exceeded", wantRetry: true,
		},
		{
			name: "not retrying",
			params: map[string]any{
				"threadId":  "thread-main",
				"error":     map[string]any{"message": "server overloaded"},
				"willRetry": false,
			},
			wantEvent: true, wantText: "server overloaded", wantRetry: false,
		},
		{
			name: "empty message",
			params: map[string]any{
				"threadId":  "thread-main",
				"error":     map[string]any{"message": ""},
				"willRetry": true,
			},
			wantEvent: false,
		},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			session, events := newTestSession(AgentCodex)
			session.sessionRef = "thread-main"
			notifyFakeCodex(session, "error", testCase.params)
			if session.badLines != 0 {
				t.Fatalf("error 通知不应计入坏行，badLines=%d", session.badLines)
			}
			var got *RequestErrorData
			for _, event := range *events {
				if event.Type != EventRequestError {
					continue
				}
				var data RequestErrorData
				if err := json.Unmarshal(event.Data, &data); err != nil {
					t.Fatalf("解析请求错误事件失败: %v", err)
				}
				got = &data
			}
			if !testCase.wantEvent {
				if got != nil {
					t.Fatalf("不应产生请求错误事件，实际: %#v", *got)
				}
				return
			}
			if got == nil {
				t.Fatalf("缺少请求错误事件，实际事件: %v", eventTypes(*events))
			}
			if got.Message != testCase.wantText || got.Retrying != testCase.wantRetry {
				t.Fatalf("请求错误事件 = %#v", *got)
			}
		})
	}
}

func TestCodexErrorNotificationSkipsMalformedPayload(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	session.handleCodexLine([]byte(`{"method":"error","params":{"threadId":"thread-main","error":"bad"}}`))
	if session.badLines != 0 {
		t.Fatalf("非法 error 负载不应计入坏行，badLines=%d", session.badLines)
	}
	if len(*events) != 0 {
		t.Fatalf("非法 error 负载不应产生事件，实际: %v", eventTypes(*events))
	}
}

func TestCodexFileChangePatchUpdatedEmitsToolUpdated(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "item/fileChange/patchUpdated", map[string]any{
		"threadId": "thread-main",
		"turnId":   "turn-1",
		"itemId":   "file-1",
		"changes": []map[string]any{{
			"path": "a.txt",
			"kind": map[string]any{"type": "update", "move_path": nil},
			"diff": "@@ -1 +1 @@\n-old\n+new\n",
		}},
	})
	if session.badLines != 0 {
		t.Fatalf("patchUpdated 不应计入坏行，badLines=%d", session.badLines)
	}
	updated, ok := findToolEvent(t, *events, EventToolUpdated)
	if !ok {
		t.Fatalf("缺少工具更新事件，实际事件: %v", eventTypes(*events))
	}
	if updated.ItemID != "file-1" || updated.FilePath != "a.txt" || updated.Additions != 1 || updated.Deletions != 1 || !strings.Contains(updated.Diff, "+new") {
		t.Fatalf("工具更新事件 = %#v", updated)
	}
}

func TestCodexFileChangePatchUpdatedAggregatesMultipleFiles(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "item/fileChange/patchUpdated", map[string]any{
		"threadId": "thread-main",
		"turnId":   "turn-1",
		"itemId":   "file-1",
		"changes": []map[string]any{
			{"path": "a.txt", "kind": map[string]any{"type": "add"}, "diff": "@@ -0,0 +1 @@\n+new\n"},
			{"path": "b.txt", "kind": map[string]any{"type": "delete"}, "diff": "@@ -1 +0,0 @@\n-old\n"},
		},
	})
	updated, ok := findToolEvent(t, *events, EventToolUpdated)
	if !ok {
		t.Fatalf("缺少工具更新事件，实际事件: %v", eventTypes(*events))
	}
	if updated.ItemID != "file-1" || updated.FilePath != "a.txt" || updated.Additions != 1 || updated.Deletions != 1 {
		t.Fatalf("多文件工具更新事件 = %#v", updated)
	}
	if !strings.Contains(updated.Diff, "a.txt") || !strings.Contains(updated.Diff, "b.txt") {
		t.Fatalf("多文件 diff = %q", updated.Diff)
	}
}

func TestCodexFileChangePatchUpdatedSkipsEmptyOrMalformed(t *testing.T) {
	for _, testCase := range []struct {
		name   string
		params map[string]any
	}{
		{
			name: "empty changes",
			params: map[string]any{
				"threadId": "thread-main", "turnId": "turn-1", "itemId": "file-1", "changes": []map[string]any{},
			},
		},
		{
			name: "malformed changes",
			params: map[string]any{
				"threadId": "thread-main", "turnId": "turn-1", "itemId": "file-1", "changes": "bad",
			},
		},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			session, events := newTestSession(AgentCodex)
			session.sessionRef = "thread-main"
			notifyFakeCodex(session, "item/fileChange/patchUpdated", testCase.params)
			if session.badLines != 0 {
				t.Fatalf("异常 patchUpdated 不应计入坏行，badLines=%d", session.badLines)
			}
			if _, ok := findToolEvent(t, *events, EventToolUpdated); ok {
				t.Fatalf("异常 patchUpdated 不应产生工具更新事件: %v", eventTypes(*events))
			}
		})
	}
}

func TestCodexDeprecatedFileChangeOutputDeltaIgnored(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "item/fileChange/outputDelta", map[string]any{
		"threadId": "thread-main", "turnId": "turn-1", "itemId": "file-1", "delta": "+new\n",
	})
	if session.badLines != 0 {
		t.Fatalf("弃用通知不应计入坏行，badLines=%d", session.badLines)
	}
	if _, ok := findToolEvent(t, *events, EventToolUpdated); ok {
		t.Fatalf("弃用的 fileChange outputDelta 不应产生工具更新事件: %v", eventTypes(*events))
	}
}

func TestCodexServerRequestUnknownMethodReturnsJSONRPCError(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.handleCodexLine([]byte(`{"id":9,"method":"unknown/method","params":{"value":1}}`))

	output := buffer.String()
	if !strings.Contains(output, `"error":{"code":-32601`) || !strings.Contains(output, `Method not supported: unknown/method`) {
		t.Fatalf("未知请求应返回 JSON-RPC 错误，实际输出: %s", output)
	}
	if strings.Contains(output, `"result"`) {
		t.Fatalf("未知请求不应返回空结果，实际输出: %s", output)
	}
	if session.badLines != 0 || session.badLineStreak != 0 {
		t.Fatalf("未知请求不应计入坏行，badLines=%d badLineStreak=%d", session.badLines, session.badLineStreak)
	}
}

func TestCodexServerRequestDynamicToolCallReturnsFailure(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.handleCodexLine([]byte(`{"id":10,"method":"item/tool/call","params":{"callId":"call-1","tool":"demo","threadId":"t1","turnId":"turn-1","arguments":{}}}`))

	output := buffer.String()
	if !strings.Contains(output, `"success":false`) || !strings.Contains(output, `"errorMessage":"TaskAI 未声明可调用的动态工具"`) {
		t.Fatalf("动态工具调用应返回失败结果，实际输出: %s", output)
	}
}

func TestCodexServerRequestMcpElicitationCreatesPendingRequest(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.handleCodexLine([]byte(`{"id":11,"method":"mcpServer/elicitation/request","params":{"serverName":"demo","threadId":"t1","mode":"form","message":"confirm","requestedSchema":{"type":"object","properties":{}}}}`))

	if output := buffer.String(); output != "" {
		t.Fatalf("合法 MCP 授权请求不应自动回复: %s", output)
	}
	if _, found := session.pendingApprovals["11"]; !found {
		t.Fatal("MCP 授权请求未记录为待处理")
	}
	if !containsString(eventTypes(*events), EventElicitation) {
		t.Fatalf("事件类型 = %#v", eventTypes(*events))
	}
	if session.badLines != 0 {
		t.Fatalf("MCP 授权响应不应计入坏行，badLines=%d", session.badLines)
	}
}
