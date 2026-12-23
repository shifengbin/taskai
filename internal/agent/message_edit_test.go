package agent

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

func claudeUserLine(uuid, turnPromptID string, turnIndex int, text string) string {
	return fmt.Sprintf(`{"type":"user","uuid":%q,"turnPromptId":%q,"turnPosition":{"promptIndex":0,"turnIndex":%d},"message":{"role":"user","content":[{"type":"text","text":%q}]}}`, uuid, turnPromptID, turnIndex, text)
}

func claudeAssistantLine(uuid, messageID, text string) string {
	return fmt.Sprintf(`{"type":"assistant","uuid":%q,"message":{"id":%q,"role":"assistant","content":[{"type":"text","text":%q}]}}`, uuid, messageID, text)
}

func TestClaudeTruncatePlanAndTruncate(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "claude-truncate-session"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"custom-title","customTitle":"测试会话"}`,
		claudeUserLine("u1", "p1", 1, "第一句"),
		claudeAssistantLine("a1", "m1", "回复一"),
		claudeUserLine("u2", "p2", 2, "第二句"),
		claudeUserLine("u3", "p2", 2, "执行中追加"),
		claudeAssistantLine("a2", "m2", "回复二"),
	)

	plan, err := planClaudeTruncate(directory, sessionRef, "u2")
	if err != nil {
		t.Fatalf("planClaudeTruncate() error = %v", err)
	}
	if plan.DeleteCount != 3 || plan.AdjustedForTurnBoundary || plan.DeleteFromMessageID != "u2" {
		t.Fatalf("普通消息截断计划 = %#v", plan)
	}
	steerPlan, err := planClaudeTruncate(directory, sessionRef, "u3")
	if err != nil {
		t.Fatalf("追加消息截断计划 error = %v", err)
	}
	if steerPlan.DeleteCount != 3 || !steerPlan.AdjustedForTurnBoundary || steerPlan.DeleteFromMessageID != "u2" {
		t.Fatalf("追加消息截断计划 = %#v", steerPlan)
	}
	if _, err := truncateClaudeTranscript(directory, sessionRef, "u3"); err != nil {
		t.Fatalf("truncateClaudeTranscript() error = %v", err)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(contents), "第二句") || strings.Contains(string(contents), "回复二") {
		t.Fatalf("截断后仍包含被删除内容: %s", string(contents))
	}
	if !strings.Contains(string(contents), "第一句") || !strings.Contains(string(contents), "回复一") {
		t.Fatalf("截断后丢失保留内容: %s", string(contents))
	}
	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 2 || page.Items[0].Text != "第一句" || page.Items[1].Text != "回复一" {
		t.Fatalf("截断后历史 = %#v", page.Items)
	}
}

func TestClaudeTruncateFirstMessage(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	sessionRef := "claude-first-message-session"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"api-request-route","provider":"test"}`,
		claudeUserLine("u1", "p1", 1, "第一句"),
		claudeAssistantLine("a1", "m1", "回复一"),
	)
	plan, err := planClaudeTruncate(directory, sessionRef, "u1")
	if err != nil {
		t.Fatalf("planClaudeTruncate() error = %v", err)
	}
	if plan.DeleteCount != 2 {
		t.Fatalf("删除第一条消息计划 = %#v", plan)
	}
	if _, err := truncateClaudeTranscript(directory, sessionRef, "u1"); err != nil {
		t.Fatalf("truncateClaudeTranscript() error = %v", err)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(contents), "第一句") || strings.Contains(string(contents), "回复一") {
		t.Fatalf("删除第一条消息后仍有内容: %s", string(contents))
	}
	if !strings.Contains(string(contents), "api-request-route") {
		t.Fatalf("不应删除前置元数据: %s", string(contents))
	}
	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 0 {
		t.Fatalf("清空后历史 = %#v", page.Items)
	}
}

func TestSanitizeClaudeTranscriptRemovesToolDeltaAttachments(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	sessionRef := "claude-sanitize-session"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"attachment","uuid":"att1","attachment":{"type":"hook_success"}}`,
		`{"type":"attachment","uuid":"att2","attachment":{"type":"deferred_tools_delta","addedNames":["mcp__x__y"]}}`,
		claudeUserLine("u1", "p1", 1, "保留消息"),
		`{"type":"attachment","uuid":"att3","attachment":{"type":"mcp_instructions_delta","addedNames":["x"]}}`,
		claudeAssistantLine("a1", "m1", "保留回复"),
	)
	if err := sanitizeClaudeTranscriptForResume(directory, sessionRef); err != nil {
		t.Fatalf("sanitizeClaudeTranscriptForResume() error = %v", err)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(contents)
	for _, removed := range []string{"deferred_tools_delta", "mcp_instructions_delta"} {
		if strings.Contains(text, removed) {
			t.Fatalf("清理后仍包含 %s: %s", removed, text)
		}
	}
	for _, kept := range []string{"hook_success", "保留消息", "保留回复"} {
		if !strings.Contains(text, kept) {
			t.Fatalf("清理后丢失 %s: %s", kept, text)
		}
	}
	if err := sanitizeClaudeTranscriptForResume(directory, sessionRef); err != nil {
		t.Fatalf("重复清理 error = %v", err)
	}
}

func TestClaudeTruncateRejectsMalformedTranscript(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	sessionRef := "claude-malformed-session"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	original := claudeUserLine("u1", "p1", 1, "你好") + "\n{\"type\":\"user\",\n"
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(original), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := planClaudeTruncate(directory, sessionRef, "u1"); err == nil {
		t.Fatal("格式异常的记录应拒绝计划")
	}
	if _, err := truncateClaudeTranscript(directory, sessionRef, "u1"); err == nil {
		t.Fatal("格式异常的记录应拒绝截断")
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(contents) != original {
		t.Fatalf("拒绝操作后原记录应保持不变: %q", string(contents))
	}
	if _, err := planClaudeTruncate(directory, sessionRef, "missing"); err == nil {
		t.Fatal("目标消息不存在时应返回错误")
	}
}

func TestReplaceClaudeTranscriptFileFailureKeepsOriginal(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root 用户不受目录只读权限限制")
	}
	directory := t.TempDir()
	path := filepath.Join(directory, "session.jsonl")
	if err := os.WriteFile(path, []byte("old\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(directory, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(directory, 0o700)
	if err := replaceClaudeTranscriptFile(path, []byte("new\n")); err == nil {
		t.Fatal("只读目录写入应失败")
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(contents) != "old\n" {
		t.Fatalf("写入失败后原记录被修改: %q", string(contents))
	}
}

func TestClaudeMessageLocatorAndEventPayload(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.state = StateIdle
	session.working = false
	session.process = &process{stdin: &memoryWriteCloser{}}
	if err := session.Send([]InputPart{{Type: "text", Text: "你好", MessageID: "client-1"}}); err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	nativeRef, midTurn := session.messageLocator("client-1")
	if nativeRef == "" || midTurn {
		t.Fatalf("普通消息定位 = %q, midTurn = %t", nativeRef, midTurn)
	}
	data := userMessageEventData(t, *events, "client-1")
	if data.NativeRef != nativeRef {
		t.Fatalf("用户消息事件原生定位 = %q，期望 %q", data.NativeRef, nativeRef)
	}
	if err := session.Steer([]InputPart{{Type: "text", Text: "追加", MessageID: "client-2"}}); err != nil {
		t.Fatalf("Steer() error = %v", err)
	}
	steerRef, steerMidTurn := session.messageLocator("client-2")
	if steerRef == "" || steerRef == nativeRef || !steerMidTurn {
		t.Fatalf("追加消息定位 = %q, midTurn = %t", steerRef, steerMidTurn)
	}
	steerData := userMessageEventData(t, *events, "client-2")
	if steerData.NativeRef != steerRef {
		t.Fatalf("追加消息事件原生定位 = %q，期望 %q", steerData.NativeRef, steerRef)
	}
}

func TestUserMessageEventIncludesImagePreview(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.attachments = map[string]Attachment{
		"img": {ID: "img", Name: "a.png", Kind: AttachmentKindImage, Size: 10, PreviewDataURL: "data:image/png;base64,abc"},
		"txt": {ID: "txt", Name: "b.txt", Kind: AttachmentKindText, Size: 5, PreviewDataURL: "data:text/plain;base64,xyz"},
	}
	session.emitUserMessage([]InputPart{
		{Type: "text", Text: "看图", MessageID: "client-image"},
		{Type: "attachment", AttachmentID: "img"},
		{Type: "attachment", AttachmentID: "txt"},
	})
	data := userMessageEventData(t, *events, "client-image")
	if len(data.Attachments) != 2 {
		t.Fatalf("附件数量 = %d", len(data.Attachments))
	}
	if data.Attachments[0].PreviewDataURL != "data:image/png;base64,abc" {
		t.Fatalf("图片附件预览 = %#v", data.Attachments[0])
	}
	if data.Attachments[1].PreviewDataURL != "" {
		t.Fatalf("非图片附件不应带预览 = %#v", data.Attachments[1])
	}
	session.replayMu.Lock()
	defer session.replayMu.Unlock()
	if len(session.replayEvents) == 0 {
		t.Fatal("用户消息事件未写入回放缓冲")
	}
	replayPayload := session.replayEvents[len(session.replayEvents)-1].Data
	if !strings.Contains(string(replayPayload), "data:image/png;base64,abc") {
		t.Fatalf("回放缓冲缺少图片预览: %s", string(replayPayload))
	}
}

func TestCodexMessageLocatorRecordedOnSendAndSteer(t *testing.T) {
	session, _ := newFakeCodexSession(t, "", settings.AgentChatPermissionModeBypass)
	requests := startFakeCodexRequests(t, session)
	done := make(chan error, 1)
	go func() {
		done <- session.Send([]InputPart{{Type: "text", Text: "第一句", MessageID: "client-1"}})
	}()
	request := waitFakeCodexRequest(t, requests, "turn/start")
	respondFakeCodex(session, request, map[string]any{"turn": map[string]any{"id": "turn-1"}})
	if err := <-done; err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	locator, midTurn := session.messageLocator("client-1")
	if locator != "turn-1" || midTurn {
		t.Fatalf("Codex 普通消息定位 = %q, midTurn = %t", locator, midTurn)
	}
	steerDone := make(chan error, 1)
	go func() {
		steerDone <- session.Steer([]InputPart{{Type: "text", Text: "追加", MessageID: "client-2"}})
	}()
	steerRequest := waitFakeCodexRequest(t, requests, "turn/steer")
	respondFakeCodex(session, steerRequest, map[string]any{})
	if err := <-steerDone; err != nil {
		t.Fatalf("Steer() error = %v", err)
	}
	steerLocator, steerMidTurn := session.messageLocator("client-2")
	if steerLocator != "turn-1" || !steerMidTurn {
		t.Fatalf("Codex 追加消息定位 = %q, midTurn = %t", steerLocator, steerMidTurn)
	}
}

func TestSessionValidateMessageAttachments(t *testing.T) {
	path := filepath.Join(t.TempDir(), "a.txt")
	if err := os.WriteFile(path, []byte("内容"), 0o600); err != nil {
		t.Fatal(err)
	}
	session, _ := newTestSession(AgentClaude)
	session.attachments = map[string]Attachment{
		"a": {ID: "a", Name: "a.txt", Path: path, Kind: AttachmentKindText},
	}
	if err := session.validateMessageAttachments([]string{"a"}); err != nil {
		t.Fatalf("可用附件校验 error = %v", err)
	}
	if err := session.validateMessageAttachments([]string{"missing"}); err == nil || !strings.Contains(err.Error(), "附件不可用") {
		t.Fatalf("缺失附件校验 = %v", err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := session.validateMessageAttachments([]string{"a"}); err == nil || !strings.Contains(err.Error(), "附件不可用") {
		t.Fatalf("文件不存在校验 = %v", err)
	}
}

func TestClaudeAPIErrorEmitsRequestRetryStatus(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"api_error","error":{"message":"502 upstream_error","status":502},"retryAttempt":2,"maxRetries":9}`))
	var found *Event
	for index := range *events {
		if (*events)[index].Type == EventRequestError {
			found = &(*events)[index]
			break
		}
	}
	if found == nil {
		t.Fatalf("未产生模型请求错误事件: %#v", eventTypes(*events))
	}
	var data RequestErrorData
	if err := json.Unmarshal(found.Data, &data); err != nil {
		t.Fatalf("解析模型请求错误事件失败: %v", err)
	}
	if data.Message != "502 upstream_error" || data.Attempt != 2 || data.MaxRetries != 9 || !data.Retrying {
		t.Fatalf("模型请求错误事件 = %#v", data)
	}
}

func TestClaudeAPIRetryEventEmitsRetryStatus(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"api_retry","attempt":1,"max_retries":10,"retry_delay_ms":623,"error_status":502,"error":"server_error"}`))
	var found *Event
	for index := range *events {
		if (*events)[index].Type == EventRequestError {
			found = &(*events)[index]
			break
		}
	}
	if found == nil {
		t.Fatalf("未产生模型重试事件: %#v", eventTypes(*events))
	}
	var data RequestErrorData
	if err := json.Unmarshal(found.Data, &data); err != nil {
		t.Fatalf("解析重试事件失败: %v", err)
	}
	if data.Message != "HTTP 502：server_error" || data.Attempt != 1 || data.MaxRetries != 10 || !data.Retrying {
		t.Fatalf("重试事件数据 = %#v", data)
	}
}

func TestWaitCodexStoppedTimeout(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	session.working = true
	session.state = StateWorking
	if err := session.waitCodexStopped(20 * time.Millisecond); err == nil {
		t.Fatal("等待 Codex 回合停止超时应返回错误")
	}
	session.working = false
	session.state = StateIdle
	if err := session.waitCodexStopped(20 * time.Millisecond); err != nil {
		t.Fatalf("已停止的 Codex 回合不应报错: %v", err)
	}
}

func userMessageEventData(t *testing.T, events []Event, messageID string) UserMessageData {
	t.Helper()
	for _, event := range events {
		if event.Type != EventUserMessage {
			continue
		}
		var data UserMessageData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析用户消息事件失败: %v", err)
		}
		if data.MessageID == messageID {
			return data
		}
	}
	t.Fatalf("未找到用户消息事件 %q: %#v", messageID, events)
	return UserMessageData{}
}
