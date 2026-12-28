package agent

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taskai/internal/settings"
)

func newTestSession(agentKind string) (*Session, *[]Event) {
	events := make([]Event, 0)
	session := &Session{
		ID: "session-1", TaskID: "task-1", Agent: agentKind,
		Mode: settings.AgentChatPermissionModeBypass, state: StateWorking,
		done:              make(chan struct{}),
		pendingRPC:        make(map[string]chan rpcResponse),
		pendingApprovals:  make(map[string]pendingApproval),
		questionToolUses:  make(map[string]bool),
		pendingSteerUUIDs: make(map[string]bool),
		publish: func(event Event) {
			events = append(events, event)
		},
	}
	return session, &events
}

func eventTypes(events []Event) []string {
	types := make([]string, 0, len(events))
	for _, event := range events {
		types = append(types, event.Type)
	}
	return types
}

func TestEmitTextDeltaSkipsEmpty(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.emitTextDelta(EventReasoningDelta, "item-1", "")
	if len(*events) != 0 {
		t.Fatalf("空增量不应产生事件，实际: %v", eventTypes(*events))
	}
	session.emitTextDelta(EventReasoningDelta, "item-1", "思考")
	if len(*events) != 1 || (*events)[0].Type != EventReasoningDelta {
		t.Fatalf("非空增量应产生思考事件，实际: %v", eventTypes(*events))
	}
}

func TestClaudeAssistantBlocksUseUniqueIDs(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{"type":"assistant","uuid":"u-think","message":{"id":"msg-1","content":[{"type":"thinking","thinking":"思考"}]}}`))
	session.handleClaudeLine([]byte(`{"type":"assistant","uuid":"u-text","message":{"id":"msg-1","content":[{"type":"text","text":"回复"}]}}`))
	ids := make([]string, 0, 2)
	for _, event := range *events {
		if event.Type != EventReasoningComplete && event.Type != EventMessageCompleted {
			continue
		}
		var data MessageCompletedData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, data.ItemID)
	}
	if len(ids) != 2 || ids[0] == ids[1] || ids[0] == "" || ids[1] == "" {
		t.Fatalf("思考与文本条目 ID 应唯一，实际: %#v", ids)
	}
}

func TestClaudeInitNormalizesCommandsAndSkills(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"system","subtype":"init","session_id":"claude-session","model":"test-model",
		"slash_commands":["compact","my-skill"],"skills":["my-skill"],"terminal_slash_commands":["doctor"]
	}`))

	if session.sessionRef != "claude-session" || session.model != "test-model" {
		t.Fatalf("会话信息 = %q / %q", session.sessionRef, session.model)
	}
	if len(session.commands) != 2 || session.commands[0].Name != "compact" || session.commands[0].Kind != "command" || session.commands[1].Name != "my-skill" || session.commands[1].Kind != "skill" {
		t.Fatalf("命令列表 = %#v", session.commands)
	}
	types := eventTypes(*events)
	if !containsString(types, EventCommandsUpdated) || !containsString(types, EventSessionReady) {
		t.Fatalf("事件类型 = %#v", types)
	}
}

func TestClaudeStreamAndAssistantEvents(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{"type":"stream_event","event":{"type":"message_start","message":{"id":"message-1"}}}`))
	session.handleClaudeLine([]byte(`{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"你好"}}}`))
	session.handleClaudeLine([]byte(`{"type":"assistant","message":{"id":"message-1","content":[{"type":"text","text":"你好"}]}}`))
	session.handleClaudeLine([]byte(`{"type":"result","subtype":"success","is_error":false,"result":"你好","usage":{"input_tokens":1}}`))

	types := eventTypes(*events)
	for _, want := range []string{EventMessageDelta, EventMessageCompleted, EventTurnCompleted, EventSessionState} {
		if !containsString(types, want) {
			t.Fatalf("缺少事件 %q: %#v", want, types)
		}
	}
	if session.state != StateIdle || session.working {
		t.Fatalf("回合结束后状态 = %q, working = %t", session.state, session.working)
	}
}

func TestClaudeApprovalRequestDoesNotAutoAllowByToolName(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"control_request","request_id":"req-1",
		"request":{"subtype":"can_use_tool","tool_name":"Bash","display_name":"Bash","input":{"command":"ls"},
			"permission_suggestions":[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"ls"}],"behavior":"allow","destination":"session"}]}
	}`))
	if _, found := session.pendingApprovals["req-1"]; !found {
		t.Fatal("审批请求未记录")
	}
	if !containsString(eventTypes(*events), EventApprovalRequested) {
		t.Fatalf("事件类型 = %#v", eventTypes(*events))
	}
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	if err := session.RespondApproval("req-1", DecisionAllowSession); err != nil {
		t.Fatalf("RespondApproval() error = %v", err)
	}
	if !strings.Contains(buffer.String(), `"updatedPermissions"`) {
		t.Fatalf("始终允许响应 = %s", buffer.String())
	}

	// 后续同类调用仍会再次进入审批，不再按工具名整体放行。
	before := len(*events)
	session.handleClaudeLine([]byte(`{
		"type":"control_request","request_id":"req-2",
		"request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"pwd"}}
	}`))
	if !containsString(eventTypes((*events)[before:]), EventApprovalRequested) {
		t.Fatalf("后续同类调用未出现审批事件: %#v", eventTypes((*events)[before:]))
	}
}

func TestCodexInitializeEnablesExperimentalApi(t *testing.T) {
	params := codexInitializeParams()
	capabilities, ok := params["capabilities"].(map[string]any)
	if !ok || capabilities["experimentalApi"] != true {
		t.Fatalf("codex initialize capabilities = %#v", params["capabilities"])
	}
}

func TestCodexDeltaAndTurnCompletion(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.handleCodexLine([]byte(`{"method":"item/agentMessage/delta","params":{"itemId":"item-1","delta":"你好"}}`))
	session.handleCodexLine([]byte(`{"method":"turn/completed","params":{"turn":{"id":"turn-1","status":"completed"}}}`))

	types := eventTypes(*events)
	if !containsString(types, EventMessageDelta) || !containsString(types, EventTurnCompleted) {
		t.Fatalf("事件类型 = %#v", types)
	}
	if session.state != StateIdle || session.working {
		t.Fatalf("回合结束后状态 = %q, working = %t", session.state, session.working)
	}
}

func TestCodexApprovalRequestRecordsPending(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.handleCodexLine([]byte(`{
		"id":7,"method":"item/commandExecution/requestApproval",
		"params":{"command":"rm -rf build","reason":"需要删除构建目录"}
	}`))
	if _, found := session.pendingApprovals["7"]; !found {
		t.Fatal("审批请求未记录")
	}
	if !containsString(eventTypes(*events), EventApprovalRequested) {
		t.Fatalf("事件类型 = %#v", eventTypes(*events))
	}
}

func TestCodexResponseDispatchesPendingRequest(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	response := make(chan rpcResponse, 1)
	session.pendingRPC["3"] = response
	session.handleCodexLine([]byte(`{"id":3,"result":{"ok":true}}`))
	select {
	case result := <-response:
		if !strings.Contains(string(result.Result), `"ok":true`) {
			t.Fatalf("响应结果 = %s", result.Result)
		}
	default:
		t.Fatal("响应未分发到等待中的请求")
	}
}

func TestChunkTextKeepsUTF8(t *testing.T) {
	text := strings.Repeat("你好", 40000)
	chunks := chunkText(text, 65536)
	if len(chunks) < 2 {
		t.Fatalf("分块数量 = %d", len(chunks))
	}
	if strings.Join(chunks, "") != text {
		t.Fatal("分块拼接后内容不一致")
	}
	for _, chunk := range chunks {
		if !json.Valid([]byte(`"` + strings.ReplaceAll(chunk, `"`, `\"`) + `"`)) {
			t.Fatalf("分块不是合法文本: %q", chunk)
		}
	}
}

func containsString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

type bufferWriteCloser struct {
	bytes.Buffer
}

func (buffer *bufferWriteCloser) Close() error { return nil }

func TestClaudeControlResponseParsesModels(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"control_response",
		"response":{"subtype":"success","response":{
			"commands":[{"name":"model","description":"切换模型"}],
			"models":[
				{"value":"claude-opus","displayName":"Opus","description":"最强模型"},
				{"value":"claude-sonnet","displayName":"Sonnet","description":"平衡模型"}
			]
		}}
	}`))
	if len(session.models) != 2 || session.models[0].Value != "claude-opus" || session.models[0].DisplayName != "Opus" {
		t.Fatalf("模型列表 = %#v", session.models)
	}
	if !containsString(eventTypes(*events), EventCommandsUpdated) {
		t.Fatalf("事件类型 = %#v", eventTypes(*events))
	}
}

func TestClaudeSetModelWritesControlRequest(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	if err := session.SetModel("claude-opus"); err != nil {
		t.Fatalf("SetModel() error = %v", err)
	}
	output := buffer.String()
	if !strings.Contains(output, `"subtype":"set_model"`) || !strings.Contains(output, `"model":"claude-opus"`) {
		t.Fatalf("Claude 模型切换输出 = %s", output)
	}
	if session.model != "claude-opus" {
		t.Fatalf("会话模型 = %q", session.model)
	}
}

func TestResumedSessionSuppressesReplayEvents(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.suppressAgentEvents = true
	session.emit(EventMessageDelta, MessageDeltaData{ItemID: "m1", Text: "old"})
	if len(*events) != 0 {
		t.Fatalf("恢复会话启动时不应推送历史事件: %#v", *events)
	}
	session.emit(EventSessionReady, SessionReadyData{})
	if len(*events) != 1 {
		t.Fatalf("恢复会话仍应推送就绪事件: %#v", *events)
	}
}

func TestClaudeSetModeWritesControlRequest(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	t.Cleanup(func() { close(session.done) })
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	if err := session.SetMode(settings.AgentChatPermissionModeApproval); err != nil {
		t.Fatalf("SetMode() error = %v", err)
	}
	output := buffer.String()
	if !strings.Contains(output, `"subtype":"set_permission_mode"`) || !strings.Contains(output, `"mode":"default"`) {
		t.Fatalf("Claude 权限切换输出 = %s", output)
	}
	// 等待 CLI 确认前保持原模式。
	if session.Mode != settings.AgentChatPermissionModeBypass {
		t.Fatalf("确认前会话模式 = %q", session.Mode)
	}
	var request struct {
		RequestID string `json:"request_id"`
	}
	if err := json.Unmarshal([]byte(strings.TrimSpace(output)), &request); err != nil || request.RequestID == "" {
		t.Fatalf("解析权限切换请求失败: %v %s", err, output)
	}
	session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + request.RequestID + `","response":{}}}`))
	if session.Mode != settings.AgentChatPermissionModeApproval {
		t.Fatalf("确认后会话模式 = %q", session.Mode)
	}
	foundState := false
	for _, event := range *events {
		if event.Type != EventSessionState {
			continue
		}
		var data SessionStateData
		if json.Unmarshal(event.Data, &data) == nil && data.Mode == string(settings.AgentChatPermissionModeApproval) {
			foundState = true
		}
	}
	if !foundState {
		t.Fatalf("确认后未发出新模式 session.state: %#v", eventTypes(*events))
	}
}

func TestCodexApprovalDecisionMapping(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	pending := pendingApproval{
		Agent: AgentCodex, Method: "item/commandExecution/requestApproval", RPCID: json.RawMessage("7"),
	}
	if err := session.respondCodexApproval("7", pending, DecisionAllowSession); err != nil {
		t.Fatalf("respondCodexApproval() error = %v", err)
	}
	if !strings.Contains(buffer.String(), `"decision":"acceptForSession"`) {
		t.Fatalf("Codex 审批输出 = %s", buffer.String())
	}
}

func TestCloseDeniesPendingApprovals(t *testing.T) {
	t.Run("Claude", func(t *testing.T) {
		session, _ := newTestSession(AgentClaude)
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		close(session.done)
		session.pendingApprovals["req-1"] = pendingApproval{
			RequestID: "req-1", Agent: AgentClaude, Kind: "tool", ToolName: "Bash", Input: json.RawMessage(`{"command":"ls"}`),
		}
		if err := session.Close("closed"); err != nil {
			t.Fatalf("Close() error = %v", err)
		}
		output := buffer.String()
		if !strings.Contains(output, `"behavior":"deny"`) || !strings.Contains(output, `"interrupt":true`) {
			t.Fatalf("Claude 关闭审批输出 = %s", output)
		}
	})

	t.Run("Codex", func(t *testing.T) {
		session, _ := newTestSession(AgentCodex)
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		close(session.done)
		session.pendingApprovals["7"] = pendingApproval{
			RequestID: "7", Agent: AgentCodex, Method: "item/commandExecution/requestApproval", RPCID: json.RawMessage("7"),
		}
		if err := session.Close("closed"); err != nil {
			t.Fatalf("Close() error = %v", err)
		}
		if !strings.Contains(buffer.String(), `"decision":"cancel"`) {
			t.Fatalf("Codex 关闭审批输出 = %s", buffer.String())
		}
	})
}

func TestClaudePDFAttachmentUsesPathForCustomModels(t *testing.T) {
	attachment := Attachment{Kind: AttachmentKindPDF, Path: "/tmp/example.pdf"}
	blocks, err := claudeAttachmentBlock(attachment, "cc/deepseek-flash")
	if err != nil {
		t.Fatalf("claudeAttachmentBlock() error = %v", err)
	}
	if len(blocks) != 1 || blocks[0]["type"] != "text" || !strings.Contains(blocks[0]["text"].(string), "/tmp/example.pdf") {
		t.Fatalf("自定义模型 PDF 内容 = %#v", blocks)
	}
}

func TestClaudePDFAttachmentUsesDocumentForAnthropicModels(t *testing.T) {
	path := filepath.Join(t.TempDir(), "example.pdf")
	if err := os.WriteFile(path, []byte("%PDF-1.4\n"), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	blocks, err := claudeAttachmentBlock(Attachment{Kind: AttachmentKindPDF, Path: path}, "claude-sonnet-4-5")
	if err != nil {
		t.Fatalf("claudeAttachmentBlock() error = %v", err)
	}
	if len(blocks) != 2 || blocks[0]["type"] != "document" {
		t.Fatalf("Anthropic 模型 PDF 内容 = %#v", blocks)
	}
}

func TestClaudeAskUserQuestionEmitsQuestionEvent(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"control_request","request_id":"req-ask",
		"request":{"subtype":"can_use_tool","tool_name":"AskUserQuestion","requires_user_interaction":true,
		"input":{"questions":[{"question":"今天天气如何？","header":"天气","multiSelect":false,
		"options":[{"label":"晴天","description":"现在是晴天"},{"label":"雨天","description":"现在是雨天"}]}]}}
	}`))
	if _, found := session.pendingApprovals["req-ask"]; !found {
		t.Fatal("问题请求未记录")
	}
	if !containsString(eventTypes(*events), EventQuestionRequested) {
		t.Fatalf("事件类型 = %#v", eventTypes(*events))
	}
	pending := session.pendingApprovals["req-ask"]
	if pending.Kind != "question" || pending.ToolName != "AskUserQuestion" {
		t.Fatalf("问题请求 = %#v", pending)
	}
}

func TestClaudeAskUserQuestionToolResultDoesNotCreateToolCard(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"control_request","request_id":"req-ask",
		"request":{"subtype":"can_use_tool","tool_name":"AskUserQuestion","tool_use_id":"call-1",
		"input":{"questions":[{"question":"今天天气如何？","options":[{"label":"晴天"},{"label":"雨天"}]}]}}
	}`))
	before := len(*events)
	session.handleClaudeLine([]byte(`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"call-1","content":"answered"}]}}`))
	for _, event := range (*events)[before:] {
		if event.Type == EventToolCompleted {
			t.Fatal("AskUserQuestion 的结果不应生成工具卡片")
		}
	}
}

func TestClaudeAskUserQuestionToolUseDoesNotCreateToolCard(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"assistant","message":{"id":"message-1","content":[{"type":"tool_use","id":"call-1","name":"AskUserQuestion",
		"input":{"questions":[{"question":"今天天气如何？","options":[{"label":"晴天"}]}]}}]}
	}`))
	for _, event := range *events {
		if event.Type == EventToolStarted {
			t.Fatalf("AskUserQuestion 不应生成工具卡片: %#v", event.Data)
		}
	}
}

func TestAnswerClaudeQuestionWritesAnswers(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.pendingApprovals["req-ask"] = pendingApproval{
		RequestID: "req-ask", Agent: AgentClaude, Kind: "question", Method: "can_use_tool", ToolName: "AskUserQuestion",
		Input: json.RawMessage(`{"questions":[{"question":"今天天气如何？","options":[{"label":"晴天"}]}]}`),
	}
	if err := session.AnswerQuestion("req-ask", []QuestionAnswer{{QuestionID: "今天天气如何？", Answers: []string{"晴天"}}}); err != nil {
		t.Fatalf("AnswerQuestion() error = %v", err)
	}
	output := buffer.String()
	if !strings.Contains(output, `"answers":{"今天天气如何？":"晴天"}`) || !strings.Contains(output, `"behavior":"allow"`) {
		t.Fatalf("Claude 问题回答输出 = %s", output)
	}
}

func TestClaudeResumeArguments(t *testing.T) {
	session := &Session{
		Mode: settings.AgentChatPermissionModeBypass, sessionRef: "ref-1", resumeRef: "ref-1", attachmentDir: "/tmp/attachments",
	}
	arguments := session.claudeArguments()
	if !containsSequence(arguments, "--resume", "ref-1") {
		t.Fatalf("恢复参数缺少 --resume: %#v", arguments)
	}
	if containsSequence(arguments, "--session-id", "ref-1") {
		t.Fatalf("恢复会话不应同时使用 --session-id: %#v", arguments)
	}
	fresh := &Session{Mode: settings.AgentChatPermissionModeBypass, sessionRef: "new-ref", attachmentDir: "/tmp/attachments"}
	freshArguments := fresh.claudeArguments()
	if !containsSequence(freshArguments, "--session-id", "new-ref") || containsSequence(freshArguments, "--resume", "new-ref") {
		t.Fatalf("新会话参数 = %#v", freshArguments)
	}
	for name, args := range map[string][]string{"恢复": arguments, "新会话": freshArguments} {
		if !containsSequence(args, "--settings", `{"env":{"ENABLE_TOOL_SEARCH":"false"}}`) {
			t.Fatalf("%s参数缺少禁用延迟工具搜索设置: %#v", name, args)
		}
	}
}

func containsSequence(values []string, first, second string) bool {
	for index := 0; index+1 < len(values); index++ {
		if values[index] == first && values[index+1] == second {
			return true
		}
	}
	return false
}

func TestClaudeToolDiff(t *testing.T) {
	diff := claudeToolDiff("Edit", json.RawMessage(`{"file_path":"/tmp/a.txt","old_string":"one\nold","new_string":"one\nnew"}`))
	if !strings.Contains(diff, "--- /tmp/a.txt") || !strings.Contains(diff, "-old") || !strings.Contains(diff, "+new") {
		t.Fatalf("Edit 差异 = %s", diff)
	}
	writeDiff := claudeToolDiff("Write", json.RawMessage(`{"file_path":"/tmp/b.txt","content":"hello"}`))
	if !strings.Contains(writeDiff, "+hello") {
		t.Fatalf("Write 差异 = %s", writeDiff)
	}
	if multi := claudeToolDiff("MultiEdit", json.RawMessage(`{"file_path":"/tmp/c.txt","edits":[{"old_string":"a","new_string":"b"},{"old_string":"c","new_string":"d"}]}`)); !strings.Contains(multi, "-a") || !strings.Contains(multi, "+d") {
		t.Fatalf("MultiEdit 差异 = %s", multi)
	}
}

func TestCodexFileChangeSummaryIncludesDiff(t *testing.T) {
	changes := []codexFileChange{
		{Path: "a.txt", Diff: "@@ -1 +1 @@\n-old\n+new\n"},
		{Path: "b.txt", Diff: "@@ -1 +1 @@\n-before\n+after\n"},
	}
	path, additions, deletions, diff := fileChangeSummary(changes)
	if path != "a.txt" || additions != 2 || deletions != 2 {
		t.Fatalf("文件修改摘要 = %q +%d -%d", path, additions, deletions)
	}
	if !strings.Contains(diff, "a.txt") || !strings.Contains(diff, "b.txt") || !strings.Contains(diff, "+new") {
		t.Fatalf("文件修改差异 = %s", diff)
	}
}

func TestClaudeToolCallTitles(t *testing.T) {
	name, title := claudeToolCall("Bash", json.RawMessage(`{"command":"npm install"}`))
	if name != "Bash" || title != "npm install" {
		t.Fatalf("Bash 工具标题 = (%q, %q)", name, title)
	}
	name, title = claudeToolCall("Read", json.RawMessage(`{"file_path":"/tmp/a.txt"}`))
	if name != "Read" || title != "/tmp/a.txt" {
		t.Fatalf("Read 工具标题 = (%q, %q)", name, title)
	}
	name, title = claudeToolCall("Skill", json.RawMessage(`{"skill":"draw-diagram","args":"..."}`))
	if name != "skill" || title != "draw-diagram" {
		t.Fatalf("Skill 工具标题 = (%q, %q)", name, title)
	}
}

func TestAddAttachmentData(t *testing.T) {
	attachmentDirectory := t.TempDir()
	session := &Session{attachmentDir: attachmentDirectory, attachments: make(map[string]Attachment)}
	attachment, err := session.addAttachmentData("pasted.png", "image/png", []byte{137, 80, 78, 71})
	if err != nil {
		t.Fatalf("addAttachmentData() error = %v", err)
	}
	if attachment.Kind != AttachmentKindImage || attachment.Name != "pasted.png" || attachment.PreviewDataURL == "" {
		t.Fatalf("粘贴附件 = %#v", attachment)
	}
	if _, err := os.Stat(attachment.Path); err != nil {
		t.Fatalf("粘贴附件文件不存在: %v", err)
	}
}

func TestAddAttachmentCopiesOutsideAndReferencesInside(t *testing.T) {
	taskDirectory := t.TempDir()
	outsideDirectory := t.TempDir()
	attachmentDirectory := t.TempDir()
	insidePath := filepath.Join(taskDirectory, "note.txt")
	outsidePath := filepath.Join(outsideDirectory, "code.txt")
	if err := os.WriteFile(insidePath, []byte("inside"), 0o600); err != nil {
		t.Fatalf("WriteFile(inside) error = %v", err)
	}
	if err := os.WriteFile(outsidePath, []byte("outside"), 0o600); err != nil {
		t.Fatalf("WriteFile(outside) error = %v", err)
	}

	session := &Session{
		Directory:     taskDirectory,
		attachmentDir: attachmentDirectory,
		attachments:   make(map[string]Attachment),
	}
	added, err := session.addAttachments([]string{insidePath, outsidePath})
	if err != nil {
		t.Fatalf("addAttachments() error = %v", err)
	}
	if len(added) != 2 {
		t.Fatalf("附件数量 = %d", len(added))
	}
	inside := added[0]
	outside := added[1]
	if inside.Copied || inside.Path != insidePath || inside.Kind != AttachmentKindText {
		t.Fatalf("任务目录内附件 = %#v", inside)
	}
	if !outside.Copied || !strings.HasPrefix(outside.Path, attachmentDirectory) {
		t.Fatalf("任务目录外附件 = %#v", outside)
	}
	if err := session.removeAttachment(outside.ID); err != nil {
		t.Fatalf("removeAttachment() error = %v", err)
	}
	if _, err := os.Stat(outside.Path); !os.IsNotExist(err) {
		t.Fatalf("复制附件删除后仍存在: %v", err)
	}
	if _, err := os.Stat(inside.Path); err != nil {
		t.Fatalf("任务目录内附件不应被删除: %v", err)
	}
}

func TestClaudeUnknownControlRequestReturnsError(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.handleClaudeLine([]byte(`{"type":"control_request","request_id":"req-unknown","request":{"subtype":"some_new_request","value":1}}`))

	output := buffer.String()
	if !strings.Contains(output, `"subtype":"error"`) || !strings.Contains(output, `"request_id":"req-unknown"`) || !strings.Contains(output, `unsupported control request: some_new_request`) {
		t.Fatalf("未知控制请求应返回错误响应，实际输出: %s", output)
	}
	if session.badLines != 0 {
		t.Fatalf("未知控制请求不应计入坏行，badLines=%d", session.badLines)
	}
}
