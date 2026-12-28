package agent

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taskai/internal/settings"
)

func parseClaudeControlRequests(t *testing.T, output string) []map[string]any {
	t.Helper()
	requests := make([]map[string]any, 0)
	for _, line := range strings.Split(strings.TrimSpace(output), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		var message map[string]any
		if err := json.Unmarshal([]byte(line), &message); err != nil {
			t.Fatalf("解析输出失败: %v line=%s", err, line)
		}
		if message["type"] == "control_request" {
			requests = append(requests, message)
		}
	}
	return requests
}

func claudeControlResponseJSON(t *testing.T, requestID, subtype, errMsg string) []byte {
	t.Helper()
	response := map[string]any{
		"type": "control_response",
		"response": map[string]any{
			"subtype":    subtype,
			"request_id": requestID,
			"response":   map[string]any{},
		},
	}
	if errMsg != "" {
		response["response"].(map[string]any)["error"] = errMsg
	}
	data, err := json.Marshal(response)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func waitAgentEvent(t *testing.T, events chan Event, eventType string, predicate func(Event) bool) Event {
	t.Helper()
	timeout := time.After(2 * time.Second)
	for {
		select {
		case event := <-events:
			if event.Type == eventType && (predicate == nil || predicate(event)) {
				return event
			}
		case <-timeout:
			t.Fatalf("等待事件 %q 超时", eventType)
		}
	}
}

func claudeModeRequestID(t *testing.T, output string) string {
	t.Helper()
	requests := parseClaudeControlRequests(t, output)
	for index := len(requests) - 1; index >= 0; index-- {
		request, _ := requests[index]["request"].(map[string]any)
		if request != nil && request["subtype"] == "set_permission_mode" {
			id, _ := requests[index]["request_id"].(string)
			return id
		}
	}
	t.Fatalf("未找到 set_permission_mode 请求: %s", output)
	return ""
}

func TestClaudePermissionModeArguments(t *testing.T) {
	cases := []struct {
		mode        settings.AgentChatPermissionMode
		argument    string
		controlMode string
	}{
		{mode: settings.AgentChatPermissionModeBypass, argument: "bypassPermissions", controlMode: "bypassPermissions"},
		{mode: settings.AgentChatPermissionModeApproval, argument: "manual", controlMode: "default"},
		{mode: settings.AgentChatPermissionModeAcceptEdits, argument: "acceptEdits", controlMode: "acceptEdits"},
		{mode: settings.AgentChatPermissionModePlan, argument: "plan", controlMode: "plan"},
		{mode: settings.AgentChatPermissionModeDontAsk, argument: "dontAsk", controlMode: "dontAsk"},
		{mode: settings.AgentChatPermissionModeAuto, argument: "auto", controlMode: "auto"},
	}
	for _, testCase := range cases {
		if got := claudePermissionModeArgument(testCase.mode); got != testCase.argument {
			t.Errorf("claudePermissionModeArgument(%q) = %q, want %q", testCase.mode, got, testCase.argument)
		}
		if got := claudeControlPermissionMode(testCase.mode); got != testCase.controlMode {
			t.Errorf("claudeControlPermissionMode(%q) = %q, want %q", testCase.mode, got, testCase.controlMode)
		}
		session := &Session{Mode: testCase.mode, attachmentDir: "/tmp/attachments"}
		arguments := session.claudeArguments()
		found := false
		for index := 0; index+1 < len(arguments); index++ {
			if arguments[index] == "--permission-mode" && arguments[index+1] == testCase.argument {
				found = true
			}
		}
		if !found {
			t.Errorf("claudeArguments(%q) 未包含 --permission-mode %q: %#v", testCase.mode, testCase.argument, arguments)
		}
	}
}

func TestCodexInitializationDeclaresRequiredHumanApproval(t *testing.T) {
	params := codexInitializeParams()
	capabilities, ok := params["capabilities"].(map[string]any)
	if !ok || capabilities["experimentalApi"] != true || capabilities["requiredHumanApproval"] != true || capabilities["mcpServerOpenaiFormElicitation"] != true {
		t.Fatalf("codex initialize capabilities = %#v", params["capabilities"])
	}
	extensions, ok := capabilities["extensions"].(map[string]any)
	if !ok || extensions["openai/form"] == nil {
		t.Fatalf("codex initialize extensions = %#v", capabilities["extensions"])
	}
}

func TestCodexReadOnlyModeMapping(t *testing.T) {
	if got := codexApprovalPolicy(settings.AgentChatPermissionModeReadOnly); got != "on-request" {
		t.Fatalf("只读模式 approvalPolicy = %q", got)
	}
	if got := codexSandboxMode(settings.AgentChatPermissionModeReadOnly); got != "read-only" {
		t.Fatalf("只读模式 sandbox = %q", got)
	}
	policy := codexSandboxPolicy(settings.AgentChatPermissionModeReadOnly)
	if policy["type"] != "readOnly" {
		t.Fatalf("只读模式 sandboxPolicy = %#v", policy)
	}
	session, _ := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeReadOnly)
	requests := startFakeCodexRequests(t, session)
	request := sendFakeCodexTurn(t, session, requests, "只读分析")
	assertCodexTurnParams(t, request, "on-request", "readOnly", "model-a")
}

func TestSetModeRejectsUnsupportedModes(t *testing.T) {
	t.Run("Claude 拒绝 readOnly", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		t.Cleanup(func() { close(session.done) })
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		err := session.SetMode(settings.AgentChatPermissionModeReadOnly)
		if err == nil || !strings.Contains(err.Error(), "不支持的代理权限模式") {
			t.Fatalf("SetMode(readOnly) error = %v", err)
		}
		if session.Mode != settings.AgentChatPermissionModeBypass {
			t.Fatalf("非法模式改变了会话模式: %q", session.Mode)
		}
		if buffer.String() != "" {
			t.Fatalf("非法模式不应发送控制请求: %s", buffer.String())
		}
		if len(events) != 0 {
			t.Fatalf("非法模式不应推送事件: %#v", eventTypesFromChannel(events))
		}
	})
	t.Run("Codex 拒绝 acceptEdits", func(t *testing.T) {
		session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeApproval)
		err := session.SetMode(settings.AgentChatPermissionModeAcceptEdits)
		if err == nil || !strings.Contains(err.Error(), "不支持的代理权限模式") {
			t.Fatalf("SetMode(acceptEdits) error = %v", err)
		}
		if session.Mode != settings.AgentChatPermissionModeApproval {
			t.Fatalf("非法模式改变了会话模式: %q", session.Mode)
		}
		if len(events) != 0 {
			t.Fatalf("非法模式不应推送事件")
		}
	})
}

func eventTypesFromChannel(events chan Event) []string {
	types := make([]string, 0)
	for {
		select {
		case event := <-events:
			types = append(types, event.Type)
		default:
			return types
		}
	}
}

func TestClaudeSetModeConfirmationAndRollback(t *testing.T) {
	t.Run("成功确认后更新模式", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		t.Cleanup(func() { close(session.done) })
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.SetMode(settings.AgentChatPermissionModeAcceptEdits); err != nil {
			t.Fatalf("SetMode() error = %v", err)
		}
		if session.Mode != settings.AgentChatPermissionModeBypass {
			t.Fatalf("确认前模式 = %q", session.Mode)
		}
		requestID := claudeModeRequestID(t, buffer.String())
		session.handleClaudeLine(claudeControlResponseJSON(t, requestID, "success", ""))
		if session.Mode != settings.AgentChatPermissionModeAcceptEdits {
			t.Fatalf("确认后模式 = %q", session.Mode)
		}
		event := waitAgentEvent(t, events, EventSessionState, func(event Event) bool {
			var data SessionStateData
			return json.Unmarshal(event.Data, &data) == nil && data.Mode == string(settings.AgentChatPermissionModeAcceptEdits)
		})
		if event.Type != EventSessionState {
			t.Fatalf("事件类型 = %q", event.Type)
		}
	})

	t.Run("错误响应回滚并提示", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		t.Cleanup(func() { close(session.done) })
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.SetMode(settings.AgentChatPermissionModeAuto); err != nil {
			t.Fatalf("SetMode() error = %v", err)
		}
		requestID := claudeModeRequestID(t, buffer.String())
		session.handleClaudeLine(claudeControlResponseJSON(t, requestID, "error", "auto 模式不可用"))
		if session.Mode != settings.AgentChatPermissionModeBypass {
			t.Fatalf("失败后模式 = %q", session.Mode)
		}
		waitAgentEvent(t, events, EventSessionState, func(event Event) bool {
			var data SessionStateData
			return json.Unmarshal(event.Data, &data) == nil && data.Mode == string(settings.AgentChatPermissionModeBypass)
		})
		noticeEvent := waitAgentEvent(t, events, EventNotice, nil)
		var notice NoticeEventData
		if err := json.Unmarshal(noticeEvent.Data, &notice); err != nil {
			t.Fatal(err)
		}
		if notice.Kind != "permission-mode" || !strings.Contains(notice.Text, "auto 模式不可用") {
			t.Fatalf("失败提示 = %#v", notice)
		}
	})

	t.Run("超时回滚并提示", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.permissionModeTimeout = 20 * time.Millisecond
		t.Cleanup(func() { close(session.done) })
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.SetMode(settings.AgentChatPermissionModePlan); err != nil {
			t.Fatalf("SetMode() error = %v", err)
		}
		waitAgentEvent(t, events, EventNotice, func(event Event) bool {
			var notice NoticeEventData
			return json.Unmarshal(event.Data, &notice) == nil && notice.Kind == "permission-mode" && strings.Contains(notice.Text, "超时")
		})
		if session.Mode != settings.AgentChatPermissionModeBypass {
			t.Fatalf("超时后模式 = %q", session.Mode)
		}
	})

	t.Run("连续切换只以最后一次为准", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		t.Cleanup(func() { close(session.done) })
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.SetMode(settings.AgentChatPermissionModeAcceptEdits); err != nil {
			t.Fatalf("SetMode(acceptEdits) error = %v", err)
		}
		firstID := claudeModeRequestID(t, buffer.String())
		if err := session.SetMode(settings.AgentChatPermissionModePlan); err != nil {
			t.Fatalf("SetMode(plan) error = %v", err)
		}
		secondID := claudeModeRequestID(t, buffer.String())
		if firstID == secondID {
			t.Fatalf("两次切换应使用不同请求 ID")
		}
		session.handleClaudeLine(claudeControlResponseJSON(t, firstID, "success", ""))
		if session.Mode != settings.AgentChatPermissionModeBypass {
			t.Fatalf("旧请求响应不应覆盖当前模式: %q", session.Mode)
		}
		session.handleClaudeLine(claudeControlResponseJSON(t, secondID, "success", ""))
		if session.Mode != settings.AgentChatPermissionModePlan {
			t.Fatalf("最后请求确认后模式 = %q", session.Mode)
		}
		waitAgentEvent(t, events, EventSessionState, func(event Event) bool {
			var data SessionStateData
			return json.Unmarshal(event.Data, &data) == nil && data.Mode == string(settings.AgentChatPermissionModePlan)
		})
	})

	t.Run("会话关闭忽略迟到响应", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentClaude)
		t.Cleanup(func() { close(session.done) })
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.SetMode(settings.AgentChatPermissionModeApproval); err != nil {
			t.Fatalf("SetMode() error = %v", err)
		}
		requestID := claudeModeRequestID(t, buffer.String())
		session.mu.Lock()
		session.closed = true
		session.mu.Unlock()
		session.handleClaudeLine(claudeControlResponseJSON(t, requestID, "success", ""))
		if session.Mode != settings.AgentChatPermissionModeBypass {
			t.Fatalf("关闭后迟到响应改变了模式: %q", session.Mode)
		}
	})
}

func TestClaudeApprovalSuggestionDetails(t *testing.T) {
	t.Run("携带建议与详情字段", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.handleClaudeLine([]byte(`{
			"type":"control_request","request_id":"req-1",
			"request":{"subtype":"can_use_tool","tool_name":"Bash","display_name":"执行命令","description":"需要写入","input":{"command":"ls"},
				"permission_suggestions":[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"ls"}],"behavior":"allow","destination":"localSettings"}],
				"tool_use_id":"tool-1","agent_id":"agent-1","blocked_path":"/tmp/a","decision_reason":"需要批准"}
		}`))
		event := waitAgentEvent(t, events, EventApprovalRequested, nil)
		var data ApprovalEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if !data.AllowSession || len(data.Options) != 4 || data.Options[1] != string(DecisionAllowSession) {
			t.Fatalf("审批选项 = %#v allowSession=%t", data.Options, data.AllowSession)
		}
		if data.ToolUseID != "tool-1" || data.AgentID != "agent-1" || data.BlockedPath != "/tmp/a" || data.DecisionReason != "需要批准" {
			t.Fatalf("审批详情 = %#v", data)
		}
		pending := session.pendingApprovals["req-1"]
		if len(pending.Suggestions) != 1 || !pending.AllowSession {
			t.Fatalf("待处理审批 = %#v", pending)
		}
	})

	t.Run("无建议隐藏始终允许", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.handleClaudeLine([]byte(`{
			"type":"control_request","request_id":"req-1",
			"request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"ls"}}
		}`))
		event := waitAgentEvent(t, events, EventApprovalRequested, nil)
		var data ApprovalEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.AllowSession {
			t.Fatalf("无建议时 allowSession 应为 false")
		}
		if containsString(data.Options, string(DecisionAllowSession)) || len(data.Options) != 3 {
			t.Fatalf("无建议时选项 = %#v", data.Options)
		}
		if data.BlockedPath != "" || data.DecisionReason != "" || data.AgentID != "" || data.ToolUseID != "" {
			t.Fatalf("缺失字段应保持为空: %#v", data)
		}
	})

	t.Run("标记禁止始终允许", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.handleClaudeLine([]byte(`{
			"type":"control_request","request_id":"req-1",
			"request":{"subtype":"can_use_tool","tool_name":"Bash","input":{},"suppress_always_allow_rule":true,
				"permission_suggestions":[{"type":"addRules","rules":[],"behavior":"allow","destination":"session"}]}
		}`))
		event := waitAgentEvent(t, events, EventApprovalRequested, nil)
		var data ApprovalEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.AllowSession || containsString(data.Options, string(DecisionAllowSession)) {
			t.Fatalf("禁止始终允许时选项 = %#v allowSession=%t", data.Options, data.AllowSession)
		}
	})

	t.Run("兼容驼峰字段名", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.handleClaudeLine([]byte(`{
			"type":"control_request","request_id":"req-1",
			"request":{"subtype":"can_use_tool","tool_name":"Write","input":{},
				"suppressAlwaysAllowRule":true,"blockedPath":"/work/a.go","decisionReason":"越界","agentId":"sub-2","toolUseId":"tool-9"}
		}`))
		event := waitAgentEvent(t, events, EventApprovalRequested, nil)
		var data ApprovalEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.AllowSession || data.BlockedPath != "/work/a.go" || data.DecisionReason != "越界" || data.AgentID != "sub-2" || data.ToolUseID != "tool-9" {
			t.Fatalf("驼峰字段解析 = %#v", data)
		}
	})
}

func TestClaudeAllowSessionUsesSessionDestination(t *testing.T) {
	t.Run("返回 session 范围权限更新", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.pendingApprovals["req-1"] = pendingApproval{
			RequestID: "req-1", Agent: AgentClaude, Kind: "tool", ToolName: "Bash",
			Input:        json.RawMessage(`{"command":"ls"}`),
			Suggestions:  []json.RawMessage{json.RawMessage(`{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"ls"}],"behavior":"allow","destination":"localSettings"}`)},
			AllowSession: true,
		}
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.RespondApproval("req-1", DecisionAllowSession); err != nil {
			t.Fatalf("RespondApproval() error = %v", err)
		}
		output := buffer.String()
		if strings.Contains(output, "localSettings") {
			t.Fatalf("响应不应写入持久化目的地: %s", output)
		}
		var payload struct {
			Response struct {
				Subtype  string `json:"subtype"`
				Response struct {
					Behavior           string           `json:"behavior"`
					UpdatedPermissions []map[string]any `json:"updatedPermissions"`
				} `json:"response"`
			} `json:"response"`
		}
		if err := json.Unmarshal([]byte(strings.TrimSpace(output)), &payload); err != nil {
			t.Fatalf("解析响应失败: %v %s", err, output)
		}
		if payload.Response.Subtype != "success" || payload.Response.Response.Behavior != "allow" {
			t.Fatalf("响应内容 = %#v", payload)
		}
		if len(payload.Response.Response.UpdatedPermissions) != 1 || payload.Response.Response.UpdatedPermissions[0]["destination"] != "session" {
			t.Fatalf("updatedPermissions = %#v", payload.Response.Response.UpdatedPermissions)
		}
		waitAgentEvent(t, events, EventApprovalResolved, nil)
	})

	t.Run("无建议时返回错误并保留待处理", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.pendingApprovals["req-1"] = pendingApproval{
			RequestID: "req-1", Agent: AgentClaude, Kind: "tool", ToolName: "Bash",
			Input: json.RawMessage(`{"command":"ls"}`),
		}
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		err := session.RespondApproval("req-1", DecisionAllowSession)
		if err == nil || !strings.Contains(err.Error(), "始终允许") {
			t.Fatalf("无建议始终允许 error = %v", err)
		}
		if buffer.String() != "" {
			t.Fatalf("错误决策不应写入响应: %s", buffer.String())
		}
		if _, found := session.pendingApprovals["req-1"]; !found {
			t.Fatal("失败后应保留待处理审批")
		}
		if len(events) != 0 {
			t.Fatalf("失败决策不应推送 resolved 事件: %#v", eventTypesFromChannel(events))
		}
	})
}

func TestClaudePermissionDeniedNotice(t *testing.T) {
	session, events := newAsyncTitleSession(t, AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"system","subtype":"permission_denied","tool_name":"Bash","tool_use_id":"tool-1",
		"decision_reason_type":"rule","decision_reason":"deny 规则禁止","message":"已拒绝"
	}`))
	event := waitAgentEvent(t, events, EventNotice, nil)
	var notice NoticeEventData
	if err := json.Unmarshal(event.Data, &notice); err != nil {
		t.Fatal(err)
	}
	if notice.Kind != "permission-denied" || !strings.Contains(notice.Text, "Bash") || !strings.Contains(notice.Details, "deny 规则禁止") || !strings.Contains(notice.Details, "决定来源：rule") || notice.ToolUseID != "tool-1" {
		t.Fatalf("权限拒绝提示 = %#v", notice)
	}
	if session.badLines != 0 {
		t.Fatalf("坏行计数 = %d", session.badLines)
	}

	session.handleClaudeLine([]byte(`{"type":"system","subtype":"permission_denied","tool_name":"Write"}`))
	missing := waitAgentEvent(t, events, EventNotice, nil)
	var fallback NoticeEventData
	if err := json.Unmarshal(missing.Data, &fallback); err != nil {
		t.Fatal(err)
	}
	if fallback.Kind != "permission-denied" || !strings.Contains(fallback.Text, "Write") || fallback.Details != "" {
		t.Fatalf("缺失字段提示 = %#v", fallback)
	}

	session.handleClaudeLine([]byte(`{"type":"system","subtype":"permission_denied"}`))
	empty := waitAgentEvent(t, events, EventNotice, nil)
	var emptyNotice NoticeEventData
	if err := json.Unmarshal(empty.Data, &emptyNotice); err != nil {
		t.Fatal(err)
	}
	if emptyNotice.Text != "权限被拒绝" {
		t.Fatalf("兜底提示 = %#v", emptyNotice)
	}
	if session.badLines != 0 {
		t.Fatalf("坏行计数被改变: %d", session.badLines)
	}
}

func TestClaudePlanApprovalEventDetails(t *testing.T) {
	emit := func(t *testing.T, directory, input string) ApprovalEventData {
		t.Helper()
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.Directory = directory
		line := `{"type":"control_request","request_id":"plan-1","request":{"subtype":"can_use_tool","tool_name":"ExitPlanMode","input":` + input + `}}`
		session.handleClaudeLine([]byte(line))
		event := waitAgentEvent(t, events, EventApprovalRequested, nil)
		var data ApprovalEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		return data
	}

	t.Run("读取 plan 字段", func(t *testing.T) {
		data := emit(t, t.TempDir(), `{"plan":"# 计划\n- 步骤一"}`)
		if data.Kind != "plan" || data.Plan != "# 计划\n- 步骤一" || data.AllowSession {
			t.Fatalf("计划审批 = %#v", data)
		}
		expected := []string{string(DecisionPlanApproveAuto), string(DecisionPlanApproveManual), string(DecisionPlanContinue)}
		if len(data.Options) != len(expected) {
			t.Fatalf("计划选项 = %#v", data.Options)
		}
		for index := range expected {
			if data.Options[index] != expected[index] {
				t.Fatalf("计划选项 = %#v", data.Options)
			}
		}
	})

	t.Run("读取工作目录内计划文件", func(t *testing.T) {
		directory := t.TempDir()
		path := filepath.Join(directory, "plan.md")
		if err := os.WriteFile(path, []byte("文件中的计划"), 0o600); err != nil {
			t.Fatal(err)
		}
		data := emit(t, directory, `{"planFilePath":"`+path+`"}`)
		if data.Plan != "文件中的计划" {
			t.Fatalf("计划文件正文 = %q", data.Plan)
		}
	})

	t.Run("越界路径不读取", func(t *testing.T) {
		directory := t.TempDir()
		outside := t.TempDir()
		path := filepath.Join(outside, "plan.md")
		if err := os.WriteFile(path, []byte("外部计划"), 0o600); err != nil {
			t.Fatal(err)
		}
		if data := emit(t, directory, `{"planFilePath":"`+path+`"}`); data.Plan != "" {
			t.Fatalf("越界路径不应读取: %q", data.Plan)
		}
		if data := emit(t, directory, `{"planFilePath":"../plan.md"}`); data.Plan != "" {
			t.Fatalf("相对越界路径不应读取: %q", data.Plan)
		}
	})

	t.Run("超大文件不读取", func(t *testing.T) {
		directory := t.TempDir()
		path := filepath.Join(directory, "large.md")
		if err := os.WriteFile(path, []byte(strings.Repeat("a", maxClaudePlanFileSize+1)), 0o600); err != nil {
			t.Fatal(err)
		}
		if data := emit(t, directory, `{"planFilePath":"`+path+`"}`); data.Plan != "" {
			t.Fatalf("超大计划文件不应读取")
		}
	})

	t.Run("读取失败保留原始输入", func(t *testing.T) {
		directory := t.TempDir()
		data := emit(t, directory, `{"planFilePath":"`+filepath.Join(directory, "missing.md")+`","note":"原输入"}`)
		if data.Plan != "" {
			t.Fatalf("缺失文件不应产生正文: %q", data.Plan)
		}
		if !strings.Contains(string(data.Input), "原输入") {
			t.Fatalf("原始输入未保留: %s", data.Input)
		}
		if data.Kind != "plan" || len(data.Options) != 3 {
			t.Fatalf("读取失败时仍应可审批: %#v", data)
		}
	})
}

func TestClaudePlanApprovalDecisions(t *testing.T) {
	setup := func(t *testing.T, mode settings.AgentChatPermissionMode) (*Session, chan Event, *bufferWriteCloser) {
		t.Helper()
		session, events := newAsyncTitleSession(t, AgentClaude)
		t.Cleanup(func() { close(session.done) })
		session.Mode = mode
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		session.pendingApprovals["plan-1"] = pendingApproval{
			RequestID: "plan-1", Agent: AgentClaude, Kind: "plan", ToolName: "ExitPlanMode",
			Input: json.RawMessage(`{"plan":"# 计划"}`),
		}
		return session, events, buffer
	}

	t.Run("批准并自动接受编辑", func(t *testing.T) {
		session, _, buffer := setup(t, settings.AgentChatPermissionModePlan)
		if err := session.RespondApproval("plan-1", DecisionPlanApproveAuto); err != nil {
			t.Fatalf("RespondApproval() error = %v", err)
		}
		output := buffer.String()
		if !strings.Contains(output, `"behavior":"allow"`) || !strings.Contains(output, `"mode":"acceptEdits"`) {
			t.Fatalf("批准响应输出 = %s", output)
		}
		requestID := claudeModeRequestID(t, output)
		if session.Mode != settings.AgentChatPermissionModePlan {
			t.Fatalf("模式确认前应为 plan: %q", session.Mode)
		}
		session.handleClaudeLine(claudeControlResponseJSON(t, requestID, "success", ""))
		if session.Mode != settings.AgentChatPermissionModeAcceptEdits {
			t.Fatalf("确认后模式 = %q", session.Mode)
		}
	})

	t.Run("批准并逐项审批", func(t *testing.T) {
		session, _, buffer := setup(t, settings.AgentChatPermissionModePlan)
		if err := session.RespondApproval("plan-1", DecisionPlanApproveManual); err != nil {
			t.Fatalf("RespondApproval() error = %v", err)
		}
		output := buffer.String()
		if !strings.Contains(output, `"behavior":"allow"`) || !strings.Contains(output, `"mode":"default"`) {
			t.Fatalf("批准并逐项审批输出 = %s", output)
		}
		requestID := claudeModeRequestID(t, output)
		session.handleClaudeLine(claudeControlResponseJSON(t, requestID, "success", ""))
		if session.Mode != settings.AgentChatPermissionModeApproval {
			t.Fatalf("确认后模式 = %q", session.Mode)
		}
	})

	t.Run("继续规划", func(t *testing.T) {
		session, _, buffer := setup(t, settings.AgentChatPermissionModePlan)
		if err := session.RespondApproval("plan-1", DecisionPlanContinue); err != nil {
			t.Fatalf("RespondApproval() error = %v", err)
		}
		output := buffer.String()
		if !strings.Contains(output, `"behavior":"deny"`) || !strings.Contains(output, "请继续完善计划") || strings.Contains(output, "set_permission_mode") {
			t.Fatalf("继续规划输出 = %s", output)
		}
		if session.Mode != settings.AgentChatPermissionModePlan {
			t.Fatalf("继续规划后模式 = %q", session.Mode)
		}
	})

	t.Run("模式切换失败提示并保持 plan", func(t *testing.T) {
		session, events, buffer := setup(t, settings.AgentChatPermissionModePlan)
		if err := session.RespondApproval("plan-1", DecisionPlanApproveAuto); err != nil {
			t.Fatalf("RespondApproval() error = %v", err)
		}
		requestID := claudeModeRequestID(t, buffer.String())
		session.handleClaudeLine(claudeControlResponseJSON(t, requestID, "error", "模式不可用"))
		if session.Mode != settings.AgentChatPermissionModePlan {
			t.Fatalf("模式切换失败后应保持 plan: %q", session.Mode)
		}
		waitAgentEvent(t, events, EventNotice, func(event Event) bool {
			var notice NoticeEventData
			return json.Unmarshal(event.Data, &notice) == nil && notice.Kind == "permission-mode" && strings.Contains(notice.Text, "模式不可用")
		})
	})

	t.Run("非计划审批拒绝计划决策", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.pendingApprovals["tool-1"] = pendingApproval{
			RequestID: "tool-1", Agent: AgentClaude, Kind: "tool", ToolName: "Bash",
			Input: json.RawMessage(`{"command":"ls"}`),
		}
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		if err := session.RespondApproval("tool-1", DecisionPlanApproveAuto); err == nil {
			t.Fatal("普通审批不应接受计划决策")
		}
		if buffer.String() != "" {
			t.Fatalf("非法决策不应写入响应: %s", buffer.String())
		}
		if _, found := session.pendingApprovals["tool-1"]; !found {
			t.Fatal("失败后应保留待处理审批")
		}
		if len(events) != 0 {
			t.Fatalf("非法决策不应推送事件")
		}
	})
}

func TestCodexApprovalDetailsAndOptions(t *testing.T) {
	emit := func(t *testing.T, method, params string) ApprovalEventData {
		t.Helper()
		session, events := newAsyncTitleSession(t, AgentCodex)
		session.handleCodexLine([]byte(`{"id":7,"method":"` + method + `","params":` + params + `}`))
		event := waitAgentEvent(t, events, EventApprovalRequested, nil)
		var data ApprovalEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		return data
	}

	t.Run("命令审批完整详情与扩展选项", func(t *testing.T) {
		data := emit(t, "item/commandExecution/requestApproval", `{
			"command":"curl https://example.com","cwd":"/work","reason":"需要联网",
			"commandActions":[{"type":"unknown","command":"curl https://example.com"}],
			"proposedExecpolicyAmendment":["curl https://example.com"],
			"proposedNetworkPolicyAmendments":[{"action":"allow","host":"example.com"}]
		}`)
		if data.Kind != "command" || data.Title != "执行命令" || data.ApprovalKind != "command" || data.Cwd != "/work" {
			t.Fatalf("命令审批详情 = %#v", data)
		}
		if !strings.Contains(string(data.CommandActions), "curl https://example.com") || len(data.ExecPolicyAmendment) != 1 || !strings.Contains(string(data.NetworkPolicyAmendments), "example.com") {
			t.Fatalf("命令审批扩展详情 = %#v", data)
		}
		wantOptions := []string{
			string(DecisionAllowOnce), string(DecisionAllowSession), string(DecisionAllowExecPolicy),
			string(DecisionAllowNetwork), string(DecisionDeny), string(DecisionDenyInterrupt),
		}
		if len(data.Options) != len(wantOptions) {
			t.Fatalf("命令审批选项 = %#v", data.Options)
		}
		for index := range wantOptions {
			if data.Options[index] != wantOptions[index] {
				t.Fatalf("命令审批选项 = %#v", data.Options)
			}
		}
		if !data.AllowSession {
			t.Fatal("常规命令审批应允许始终允许")
		}
	})

	t.Run("网络建议仅拒绝时不提供网络放行", func(t *testing.T) {
		data := emit(t, "item/commandExecution/requestApproval", `{
			"command":"curl https://example.com","proposedNetworkPolicyAmendments":[{"action":"deny","host":"example.com"}]
		}`)
		if containsString(data.Options, string(DecisionAllowNetwork)) || len(data.Options) != 4 {
			t.Fatalf("仅拒绝建议时选项 = %#v", data.Options)
		}
	})

	t.Run("受管人工命令三选项", func(t *testing.T) {
		data := emit(t, "item/commandExecution/requestApproval", `{
			"command":"rm -rf /","kind":"humanCommand","cwd":"/work","proposedExecpolicyAmendment":["rm -rf /"]
		}`)
		if data.ApprovalKind != "humanCommand" || data.AllowSession {
			t.Fatalf("受管人工命令详情 = %#v", data)
		}
		wantOptions := []string{string(DecisionAllowOnce), string(DecisionDeny), string(DecisionDenyInterrupt)}
		if len(data.Options) != len(wantOptions) {
			t.Fatalf("受管人工命令选项 = %#v", data.Options)
		}
		for index := range wantOptions {
			if data.Options[index] != wantOptions[index] {
				t.Fatalf("受管人工命令选项 = %#v", data.Options)
			}
		}
	})

	t.Run("文件审批详情", func(t *testing.T) {
		data := emit(t, "item/fileChange/requestApproval", `{"reason":"需要写入源码","grantRoot":"/work"}`)
		if data.Kind != "file-change" || data.Description != "需要写入源码" || data.GrantRoot != "/work" || len(data.Options) != 4 {
			t.Fatalf("文件审批详情 = %#v", data)
		}
	})

	t.Run("权限申请详情", func(t *testing.T) {
		data := emit(t, "item/permissions/requestApproval", `{
			"reason":"需要访问网络","cwd":"/work","permissions":{"fileSystem":{"write":["/tmp"]},"network":{"enabled":true}}
		}`)
		if data.Kind != "permissions" || data.Cwd != "/work" || !strings.Contains(string(data.Permissions), "\"enabled\":true") || len(data.Options) != 4 {
			t.Fatalf("权限申请详情 = %#v", data)
		}
	})

	t.Run("缺失字段仍正常审批", func(t *testing.T) {
		data := emit(t, "item/commandExecution/requestApproval", `{}`)
		if data.ApprovalKind != "command" || data.Cwd != "" || len(data.ApprovalKind) == 0 || len(data.Options) != 4 {
			t.Fatalf("缺失字段命令审批 = %#v", data)
		}
	})
}

func TestCodexApprovalExtendedDecisionMapping(t *testing.T) {
	respond := func(t *testing.T, method, params string, decision ApprovalDecision) (map[string]any, error) {
		t.Helper()
		session, _ := newAsyncTitleSession(t, AgentCodex)
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		pending := pendingApproval{
			RequestID: "7", Agent: AgentCodex, Method: method,
			Params: json.RawMessage(params), RPCID: json.RawMessage("7"),
		}
		err := session.respondCodexApproval("7", pending, decision)
		if err != nil {
			return nil, err
		}
		var output map[string]any
		if unmarshalErr := json.Unmarshal([]byte(strings.TrimSpace(buffer.String())), &output); unmarshalErr != nil {
			t.Fatalf("解析 Codex 响应失败: %v %s", unmarshalErr, buffer.String())
		}
		result, _ := output["result"].(map[string]any)
		return result, nil
	}

	commandParams := `{"kind":"command","proposedExecpolicyAmendment":["curl https://example.com"],"proposedNetworkPolicyAmendments":[{"action":"deny","host":"bad.com"},{"action":"allow","host":"example.com"}]}`
	cases := []struct {
		decision ApprovalDecision
		check    func(t *testing.T, result map[string]any)
	}{
		{
			decision: DecisionAllowOnce,
			check: func(t *testing.T, result map[string]any) {
				if result["decision"] != "accept" {
					t.Fatalf("decision = %#v", result["decision"])
				}
			},
		},
		{
			decision: DecisionAllowSession,
			check: func(t *testing.T, result map[string]any) {
				if result["decision"] != "acceptForSession" {
					t.Fatalf("decision = %#v", result["decision"])
				}
			},
		},
		{
			decision: DecisionAllowExecPolicy,
			check: func(t *testing.T, result map[string]any) {
				decisionMap, _ := result["decision"].(map[string]any)
				execMap, _ := decisionMap["acceptWithExecpolicyAmendment"].(map[string]any)
				amendment, _ := execMap["execpolicy_amendment"].([]any)
				if len(amendment) != 1 || amendment[0] != "curl https://example.com" {
					t.Fatalf("execpolicy 决策 = %#v", result["decision"])
				}
			},
		},
		{
			decision: DecisionAllowNetwork,
			check: func(t *testing.T, result map[string]any) {
				decisionMap, _ := result["decision"].(map[string]any)
				networkMap, _ := decisionMap["applyNetworkPolicyAmendment"].(map[string]any)
				amendment, _ := networkMap["network_policy_amendment"].(map[string]any)
				if amendment["action"] != "allow" || amendment["host"] != "example.com" {
					t.Fatalf("网络放行决策 = %#v", result["decision"])
				}
			},
		},
		{
			decision: DecisionDeny,
			check: func(t *testing.T, result map[string]any) {
				if result["decision"] != "decline" {
					t.Fatalf("decision = %#v", result["decision"])
				}
			},
		},
		{
			decision: DecisionDenyInterrupt,
			check: func(t *testing.T, result map[string]any) {
				if result["decision"] != "cancel" {
					t.Fatalf("decision = %#v", result["decision"])
				}
			},
		},
	}
	for _, testCase := range cases {
		t.Run(string(testCase.decision), func(t *testing.T) {
			result, err := respond(t, "item/commandExecution/requestApproval", commandParams, testCase.decision)
			if err != nil {
				t.Fatalf("respondCodexApproval() error = %v", err)
			}
			testCase.check(t, result)
		})
	}

	t.Run("受管人工命令仅接受三种决策", func(t *testing.T) {
		params := `{"kind":"humanCommand","command":"rm -rf /","proposedExecpolicyAmendment":["rm -rf /"]}`
		for _, decision := range []ApprovalDecision{DecisionAllowOnce, DecisionDeny, DecisionDenyInterrupt} {
			if _, err := respond(t, "item/commandExecution/requestApproval", params, decision); err != nil {
				t.Fatalf("受管人工命令决策 %q 失败: %v", decision, err)
			}
		}
		for _, decision := range []ApprovalDecision{DecisionAllowSession, DecisionAllowExecPolicy, DecisionAllowNetwork, "unknown"} {
			if _, err := respond(t, "item/commandExecution/requestApproval", params, decision); err == nil {
				t.Fatalf("受管人工命令不应接受决策 %q", decision)
			}
		}
	})

	t.Run("非法或缺失建议返回错误", func(t *testing.T) {
		invalidCases := []struct {
			method   string
			params   string
			decision ApprovalDecision
		}{
			{method: "item/commandExecution/requestApproval", params: `{"kind":"command"}`, decision: DecisionAllowExecPolicy},
			{method: "item/commandExecution/requestApproval", params: `{"kind":"command","proposedNetworkPolicyAmendments":[{"action":"deny","host":"x"}]}`, decision: DecisionAllowNetwork},
			{method: "item/commandExecution/requestApproval", params: `{"kind":"command"}`, decision: "unknown"},
			{method: "item/fileChange/requestApproval", params: `{}`, decision: DecisionAllowExecPolicy},
			{method: "item/permissions/requestApproval", params: `{}`, decision: DecisionAllowNetwork},
			{method: "item/tool/unknown", params: `{}`, decision: DecisionAllowOnce},
		}
		for _, testCase := range invalidCases {
			if _, err := respond(t, testCase.method, testCase.params, testCase.decision); err == nil {
				t.Fatalf("expected error for method=%s decision=%s params=%s", testCase.method, testCase.decision, testCase.params)
			}
		}
	})

	t.Run("权限申请回显权限与范围", func(t *testing.T) {
		params := `{"permissions":{"network":{"enabled":true}}}`
		result, err := respond(t, "item/permissions/requestApproval", params, DecisionAllowSession)
		if err != nil {
			t.Fatal(err)
		}
		if result["scope"] != "session" || result["permissions"] == nil {
			t.Fatalf("权限申请响应 = %#v", result)
		}
		result, err = respond(t, "item/permissions/requestApproval", params, DecisionDeny)
		if err != nil {
			t.Fatal(err)
		}
		if result["scope"] != "turn" || len(result["permissions"].(map[string]any)) != 0 {
			t.Fatalf("拒绝权限申请响应 = %#v", result)
		}
	})
}
