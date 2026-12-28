package agent

import (
	"encoding/json"
	"strings"
	"testing"

	"taskai/internal/settings"
)

func failFakeCodex(t *testing.T, session *Session, request map[string]any, message string) {
	t.Helper()
	payload, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0", "id": request["id"],
		"error": map[string]any{"code": -32000, "message": message},
	})
	if err != nil {
		t.Fatal(err)
	}
	session.handleCodexLine(payload)
}

func TestClaudeMCPStatusFromInitAndInitializeResponse(t *testing.T) {
	t.Run("system init mcp_servers", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.handleClaudeLine([]byte(`{
			"type":"system","subtype":"init","session_id":"s1","model":"m",
			"slash_commands":[],"skills":[],
			"mcp_servers":[{"name":"fs","status":"connected"},{"name":"bad","status":"failed","error":"boom"},{"name":"missing"}]
		}`))
		event := waitAgentEvent(t, events, EventMCP, nil)
		var data MCPEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if len(data.Servers) != 3 {
			t.Fatalf("MCP 列表 = %#v", data.Servers)
		}
		if data.Servers[0].Name != "fs" || data.Servers[0].Status != "connected" {
			t.Fatalf("第一个服务 = %#v", data.Servers[0])
		}
		if data.Servers[1].Status != "failed" || data.Servers[1].Error != "boom" {
			t.Fatalf("失败服务 = %#v", data.Servers[1])
		}
		if data.Servers[2].Status != "unknown" {
			t.Fatalf("缺失状态应归一为 unknown: %#v", data.Servers[2])
		}
	})

	t.Run("initialize 响应 mcpServers", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.handleClaudeLine([]byte(`{
			"type":"control_response","response":{"subtype":"success","request_id":"init-1","response":{
				"mcpServers":[
					{"name":"docs","status":"needs-auth","tools":[{"name":"search"},{"name":"fetch"}]},
					{"name":"broken","status":"failed","error":"连接失败"}
				]
			}}
		}`))
		event := waitAgentEvent(t, events, EventMCP, nil)
		var data MCPEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if len(data.Servers) != 2 || data.Servers[0].ToolCount == nil || *data.Servers[0].ToolCount != 2 || data.Servers[0].Status != "needs-auth" {
			t.Fatalf("initialize MCP 状态 = %#v", data.Servers)
		}
	})

	t.Run("异常条目跳过且不累计坏行", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentClaude)
		session.handleClaudeLine([]byte(`{
			"type":"system","subtype":"init","session_id":"s1","slash_commands":[],"skills":[],
			"mcp_servers":[{"name":"ok","status":"connected"},{"name":"","status":"connected"},"bad"]
		}`))
		event := waitAgentEvent(t, events, EventMCP, nil)
		var data MCPEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if len(data.Servers) != 1 || data.Servers[0].Name != "ok" {
			t.Fatalf("异常条目应跳过: %#v", data.Servers)
		}
		if session.badLines != 0 {
			t.Fatalf("坏行计数 = %d", session.badLines)
		}
	})
}

func TestClaudeRefreshMCPStatus(t *testing.T) {
	session, events := newAsyncTitleSession(t, AgentClaude)
	requests := startSessionControlPipe(t, session)
	done := make(chan struct {
		servers []MCPServerStatus
		err     error
	}, 1)
	go func() {
		servers, err := session.RefreshMCPStatus()
		done <- struct {
			servers []MCPServerStatus
			err     error
		}{servers, err}
	}()
	request := waitSessionControlRequest(t, requests, "mcp_status")
	respondClaudeControl(t, session, request, map[string]any{
		"mcpServers": []map[string]any{{"name": "fs", "status": "connected", "tools": []any{map[string]any{"name": "read"}}}},
	})
	result := <-done
	if result.err != nil {
		t.Fatalf("RefreshMCPStatus() error = %v", result.err)
	}
	if len(result.servers) != 1 || result.servers[0].ToolCount == nil || *result.servers[0].ToolCount != 1 {
		t.Fatalf("刷新结果 = %#v", result.servers)
	}
	waitAgentEvent(t, events, EventMCP, nil)

	// 刷新失败保留旧列表且不推送空列表。
	drainFakeCodexEvents(events)
	done = make(chan struct {
		servers []MCPServerStatus
		err     error
	}, 1)
	go func() {
		servers, err := session.RefreshMCPStatus()
		done <- struct {
			servers []MCPServerStatus
			err     error
		}{servers, err}
	}()
	request = waitSessionControlRequest(t, requests, "mcp_status")
	failClaudeControl(t, session, request, "CLI 错误")
	result = <-done
	if result.err == nil || !strings.Contains(result.err.Error(), "CLI 错误") {
		t.Fatalf("刷新失败 error = %v", result.err)
	}
	session.mu.Lock()
	kept := append([]MCPServerStatus(nil), session.mcpServers...)
	session.mu.Unlock()
	if len(kept) != 1 || kept[0].Name != "fs" {
		t.Fatalf("刷新失败后旧列表丢失: %#v", kept)
	}
	if len(drainFakeCodexEvents(events)) != 0 {
		t.Fatal("刷新失败不应推送 mcp.updated")
	}

	// 响应缺少 mcpServers 视为失败。
	if _, err := parseClaudeMCPStatusResponse("success", "", json.RawMessage(`{"bad":true}`)); err == nil {
		t.Fatal("缺少 mcpServers 应返回错误")
	}
	if _, err := parseClaudeMCPStatusResponse("success", "", json.RawMessage(`not-json`)); err == nil {
		t.Fatal("非法 JSON 应返回错误")
	}
}

func TestCodexMCPStatusListAndStartupUpdate(t *testing.T) {
	servers, err := parseCodexMCPServers(json.RawMessage(`{
		"data":[
			{"name":"zeta","runtimeStatus":"failed","authStatus":"notLoggedIn","tools":{},"toolsError":"连接失败","httpUrl":"https://z.example"},
			{"name":"alpha","runtimeStatus":"connected","authStatus":"oAuth","tools":{"read":{},"write":{}}},
			{"name":"beta","runtimeStatus":null,"authStatus":"unknown","tools":{"a":{}}}
		]
	}`))
	if err != nil {
		t.Fatalf("parseCodexMCPServers() error = %v", err)
	}
	if len(servers) != 3 || servers[0].Name != "alpha" || servers[1].Name != "beta" || servers[2].Name != "zeta" {
		t.Fatalf("排序结果 = %#v", servers)
	}
	if servers[0].Status != "connected" || servers[0].AuthStatus != "oAuth" || servers[0].ToolCount == nil || *servers[0].ToolCount != 2 {
		t.Fatalf("alpha 状态 = %#v", servers[0])
	}
	if servers[1].Status != "unknown" || servers[2].Status != "failed" || servers[2].Error != "连接失败" || servers[2].URL != "https://z.example" {
		t.Fatalf("其他状态 = %#v", servers[1:])
	}

	session, events := newFakeCodexSession(t, "", settings.AgentChatPermissionModeBypass)
	requests := startFakeCodexRequests(t, session)
	done := make(chan struct {
		servers []MCPServerStatus
		err     error
	}, 1)
	go func() {
		list, err := session.RefreshMCPStatus()
		done <- struct {
			servers []MCPServerStatus
			err     error
		}{list, err}
	}()
	reload := waitFakeCodexRequest(t, requests, "config/mcpServer/reload")
	respondFakeCodex(session, reload, nil)
	listRequest := waitFakeCodexRequest(t, requests, "mcpServerStatus/list")
	params, _ := listRequest["params"].(map[string]any)
	if params["threadId"] != "thread-main" || params["detail"] != "toolsAndAuthOnly" {
		t.Fatalf("mcpServerStatus/list 参数 = %#v", params)
	}
	respondFakeCodex(session, listRequest, map[string]any{
		"data": []map[string]any{{"name": "fs", "runtimeStatus": "connected", "authStatus": "bearerToken", "tools": map[string]any{"read": map[string]any{}}}},
	})
	result := <-done
	if result.err != nil || len(result.servers) != 1 || result.servers[0].Name != "fs" || result.servers[0].Status != "connected" {
		t.Fatalf("Codex MCP 刷新 = %#v err=%v", result.servers, result.err)
	}
	waitAgentEvent(t, events, EventMCP, nil)

	// startupStatus/updated 局部更新并保留已有认证和工具数量。
	drainFakeCodexEvents(events)
	notifyFakeCodex(session, "mcpServer/startupStatus/updated", map[string]any{
		"name": "fs", "status": "failed", "error": "启动失败", "threadId": "thread-main",
	})
	event := waitAgentEvent(t, events, EventMCP, nil)
	var data MCPEventData
	if err := json.Unmarshal(event.Data, &data); err != nil {
		t.Fatal(err)
	}
	if len(data.Servers) != 1 || data.Servers[0].Status != "failed" || data.Servers[0].Error != "启动失败" || data.Servers[0].AuthStatus != "bearerToken" || data.Servers[0].ToolCount == nil || *data.Servers[0].ToolCount != 1 {
		t.Fatalf("局部更新结果 = %#v", data.Servers)
	}
	// 新服务追加到列表。
	notifyFakeCodex(session, "mcpServer/startupStatus/updated", map[string]any{
		"name": "new", "status": "starting", "threadId": "thread-main",
	})
	event = waitAgentEvent(t, events, EventMCP, nil)
	if err := json.Unmarshal(event.Data, &data); err != nil {
		t.Fatal(err)
	}
	if len(data.Servers) != 2 || data.Servers[1].Name != "new" || data.Servers[1].Status != "pending" {
		t.Fatalf("新服务追加结果 = %#v", data.Servers)
	}

	// 刷新失败保留旧列表。
	drainFakeCodexEvents(events)
	done = make(chan struct {
		servers []MCPServerStatus
		err     error
	}, 1)
	go func() {
		list, err := session.RefreshMCPStatus()
		done <- struct {
			servers []MCPServerStatus
			err     error
		}{list, err}
	}()
	reload = waitFakeCodexRequest(t, requests, "config/mcpServer/reload")
	failFakeCodex(t, session, reload, "重载失败")
	result = <-done
	if result.err == nil || !strings.Contains(result.err.Error(), "重载失败") {
		t.Fatalf("刷新失败 error = %v", result.err)
	}
	session.mu.Lock()
	kept := append([]MCPServerStatus(nil), session.mcpServers...)
	session.mu.Unlock()
	if len(kept) != 2 {
		t.Fatalf("刷新失败后旧列表被清空: %#v", kept)
	}
	if len(drainFakeCodexEvents(events)) != 0 {
		t.Fatal("刷新失败不应推送 mcp.updated")
	}

	// 异常通知负载跳过且不累计坏行。
	badLines := session.badLines
	notifyFakeCodex(session, "mcpServer/startupStatus/updated", []any{"bad"})
	if session.badLines != badLines {
		t.Fatalf("异常通知改变了坏行计数: %d -> %d", badLines, session.badLines)
	}
}

func TestCodexElicitationRequestResponseFlow(t *testing.T) {
	formParams := `{
		"serverName":"demo","threadId":"thread-main","mode":"form","message":"请填写配置",
		"requestedSchema":{
			"type":"object",
			"required":["name"],
			"properties":{
				"name":{"type":"string","title":"名称","description":"服务名称"},
				"age":{"type":"integer"},
				"agree":{"type":"boolean"},
				"env":{"type":"string","enum":["dev","prod"],"enumNames":["开发","生产"]},
				"tags":{"type":"array","items":{"type":"string","enum":["a","b"]}}
			}
		}
	}`
	session, events := newAsyncTitleSession(t, AgentCodex)
	session.sessionRef = "thread-main"
	requests := startFakeCodexRequests(t, session)
	session.handleCodexLine([]byte(`{"id":10,"method":"mcpServer/elicitation/request","params":` + formParams + `}`))
	event := waitAgentEvent(t, events, EventElicitation, nil)
	var data ElicitationEventData
	if err := json.Unmarshal(event.Data, &data); err != nil {
		t.Fatal(err)
	}
	if data.RequestID != "10" || data.Mode != "form" || data.ServerName != "demo" || data.Message != "请填写配置" || data.Schema == nil {
		t.Fatalf("授权事件 = %#v", data)
	}
	fields := map[string]ElicitationField{}
	for _, field := range data.Schema.Fields {
		fields[field.Name] = field
	}
	if !fields["name"].Required || fields["name"].Title != "名称" || fields["name"].Description != "服务名称" || fields["name"].Type != "string" {
		t.Fatalf("name 字段 = %#v", fields["name"])
	}
	if fields["age"].Type != "integer" || fields["agree"].Type != "boolean" {
		t.Fatalf("数字/布尔字段 = %#v / %#v", fields["age"], fields["agree"])
	}
	if fields["env"].Type != "enum" || len(fields["env"].Options) != 2 || fields["env"].Options[1].Label != "生产" {
		t.Fatalf("枚举字段 = %#v", fields["env"])
	}
	if fields["tags"].Type != "multiSelect" || len(fields["tags"].Options) != 2 {
		t.Fatalf("多选字段 = %#v", fields["tags"])
	}

	// 非法动作不删除待处理请求。
	if err := session.RespondElicitation("10", "unknown", nil); err == nil {
		t.Fatal("非法动作应报错")
	}
	if _, found := session.pendingApprovals["10"]; !found {
		t.Fatal("非法动作不应删除待处理请求")
	}
	// 表单接受缺少内容应报错并保留请求。
	if err := session.RespondElicitation("10", "accept", nil); err == nil {
		t.Fatal("表单接受缺少内容应报错")
	}
	if _, found := session.pendingApprovals["10"]; !found {
		t.Fatal("缺少内容的接受不应删除待处理请求")
	}

	content := map[string]any{"name": "demo", "age": float64(3)}
	if err := session.RespondElicitation("10", "accept", content); err != nil {
		t.Fatalf("RespondElicitation() error = %v", err)
	}
	response := <-requests
	if response["id"] != float64(10) {
		t.Fatalf("响应 ID = %#v", response)
	}
	result, _ := response["result"].(map[string]any)
	if result["action"] != "accept" || result["content"].(map[string]any)["name"] != "demo" {
		t.Fatalf("响应结果 = %#v", result)
	}
	resolved := waitAgentEvent(t, events, EventElicitationDone, nil)
	var resolvedData ElicitationResolvedData
	if err := json.Unmarshal(resolved.Data, &resolvedData); err != nil {
		t.Fatal(err)
	}
	if resolvedData.RequestID != "10" || resolvedData.Action != "accept" {
		t.Fatalf("授权完成事件 = %#v", resolvedData)
	}
	if _, found := session.pendingApprovals["10"]; found {
		t.Fatal("成功响应后应移除待处理请求")
	}
	if err := session.RespondElicitation("10", "decline", nil); err == nil || !strings.Contains(err.Error(), "不存在") {
		t.Fatalf("重复响应 error = %v", err)
	}
}

func TestCodexElicitationModesAndErrors(t *testing.T) {
	t.Run("URL 授权与拒绝取消", func(t *testing.T) {
		for _, action := range []string{"accept", "decline", "cancel"} {
			session, events := newAsyncTitleSession(t, AgentCodex)
			requests := startFakeCodexRequests(t, session)
			session.handleCodexLine([]byte(`{"id":12,"method":"mcpServer/elicitation/request","params":{"serverName":"demo","threadId":"t1","mode":"url","message":"请在浏览器完成授权","url":"https://example.com/auth","elicitationId":"el-1"}}`))
			event := waitAgentEvent(t, events, EventElicitation, nil)
			var data ElicitationEventData
			if err := json.Unmarshal(event.Data, &data); err != nil {
				t.Fatal(err)
			}
			if data.Mode != "url" || data.URL != "https://example.com/auth" || data.ElicitationID != "el-1" {
				t.Fatalf("URL 授权事件 = %#v", data)
			}
			if err := session.RespondElicitation("12", action, nil); err != nil {
				t.Fatalf("RespondElicitation(%s) error = %v", action, err)
			}
			response := <-requests
			result, _ := response["result"].(map[string]any)
			if result["action"] != action {
				t.Fatalf("动作响应 = %#v", result)
			}
			if _, hasContent := result["content"]; hasContent {
				t.Fatalf("无内容动作不应返回 content: %#v", result)
			}
		}
	})

	t.Run("未知模式和非法负载自动拒绝且不计坏行", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentCodex)
		requests := startFakeCodexRequests(t, session)
		session.handleCodexLine([]byte(`{"id":13,"method":"mcpServer/elicitation/request","params":{"serverName":"demo","threadId":"t1","mode":"future","message":"x"}}`))
		response := <-requests
		result, _ := response["result"].(map[string]any)
		if result["action"] != "decline" {
			t.Fatalf("未知模式响应 = %#v", result)
		}
		session.handleCodexLine([]byte(`{"id":14,"method":"mcpServer/elicitation/request","params":"bad"}`))
		response = <-requests
		result, _ = response["result"].(map[string]any)
		if result["action"] != "decline" {
			t.Fatalf("非法负载响应 = %#v", result)
		}
		if len(session.pendingApprovals) != 0 {
			t.Fatalf("自动拒绝请求不应进入待处理: %#v", session.pendingApprovals)
		}
		if len(drainFakeCodexEvents(events)) != 0 {
			t.Fatal("自动拒绝请求不应推送授权事件")
		}
		if session.badLines != 0 {
			t.Fatalf("坏行计数 = %d", session.badLines)
		}
	})

	t.Run("openai 表单解析失败显示不支持", func(t *testing.T) {
		session, events := newAsyncTitleSession(t, AgentCodex)
		requests := startFakeCodexRequests(t, session)
		session.handleCodexLine([]byte(`{"id":15,"method":"mcpServer/elicitation/request","params":{"serverName":"demo","threadId":"t1","mode":"openai/form","message":"自定义表单","requestedSchema":{"type":"object","properties":{"complex":{"type":"object"}}}}}`))
		event := waitAgentEvent(t, events, EventElicitation, nil)
		var data ElicitationEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.Mode != "unsupported" || data.Schema != nil {
			t.Fatalf("不支持表单事件 = %#v", data)
		}
		if err := session.RespondElicitation("15", "accept", nil); err == nil || !strings.Contains(err.Error(), "不支持接受") {
			t.Fatalf("不支持模式接受 error = %v", err)
		}
		if err := session.RespondElicitation("15", "decline", nil); err != nil {
			t.Fatalf("拒绝不支持模式 error = %v", err)
		}
		response := <-requests
		result, _ := response["result"].(map[string]any)
		if result["action"] != "decline" {
			t.Fatalf("响应结果 = %#v", result)
		}
	})

	t.Run("缺少 URL 或表单 schema 自动拒绝", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentCodex)
		requests := startFakeCodexRequests(t, session)
		session.handleCodexLine([]byte(`{"id":16,"method":"mcpServer/elicitation/request","params":{"serverName":"demo","threadId":"t1","mode":"url","message":"x"}}`))
		response := <-requests
		result, _ := response["result"].(map[string]any)
		if result["action"] != "decline" {
			t.Fatalf("缺少 URL 响应 = %#v", result)
		}
		session.handleCodexLine([]byte(`{"id":17,"method":"mcpServer/elicitation/request","params":{"serverName":"demo","threadId":"t1","mode":"form","message":"x"}}`))
		response = <-requests
		result, _ = response["result"].(map[string]any)
		if result["action"] != "decline" {
			t.Fatalf("缺少 schema 响应 = %#v", result)
		}
	})

	t.Run("关闭会话取消未处理授权", func(t *testing.T) {
		session, _ := newAsyncTitleSession(t, AgentCodex)
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		session.handleCodexLine([]byte(`{"id":18,"method":"mcpServer/elicitation/request","params":{"serverName":"demo","threadId":"t1","mode":"url","message":"x","url":"https://e.com","elicitationId":"el"}}`))
		if _, found := session.pendingApprovals["18"]; !found {
			t.Fatal("授权请求未记录")
		}
		close(session.done)
		if err := session.Close("closed"); err != nil {
			t.Fatalf("Close() error = %v", err)
		}
		if !strings.Contains(buffer.String(), `"action":"cancel"`) {
			t.Fatalf("关闭会话应回复 cancel: %s", buffer.String())
		}
	})
}

func TestRefreshMCPStatusRejectsUnavailableSessions(t *testing.T) {
	session := &Session{ID: "s", TaskID: "t", Agent: AgentCodex, state: StateIdle, done: make(chan struct{})}
	if _, err := session.RefreshMCPStatus(); err == nil {
		t.Fatal("无线程时应返回错误")
	}
	claude := &Session{ID: "c", TaskID: "t", Agent: AgentClaude, state: StateExited, done: make(chan struct{})}
	if _, err := claude.RefreshMCPStatus(); err == nil {
		t.Fatal("退出会话刷新 MCP 应返回错误")
	}
}

func TestChange6EventDataSerialization(t *testing.T) {
	toolCount := 2
	budget := int64(100)
	payloads := []any{
		MCPEventData{Servers: []MCPServerStatus{{Name: "fs", Status: "connected", AuthStatus: "oAuth", ToolCount: &toolCount, URL: "https://fs.example"}}},
		ElicitationEventData{
			RequestID: "el-1", ServerName: "demo", Message: "请填写", Mode: "form",
			Schema: &ElicitationSchema{Fields: []ElicitationField{{
				Name: "name", Title: "名称", Type: "string", Required: true,
				Options: []ElicitationOption{},
			}}},
			URL: "https://example.com", ElicitationID: "auth-1",
		},
		ElicitationResolvedData{RequestID: "el-1", Action: "accept"},
		GoalEventData{Goal: &GoalState{Objective: "完成重构", Status: "active", TokensUsed: 12, TokenBudget: &budget, TimeUsedSeconds: 5}},
		RewindFilesResult{CanRewind: true, FilesChanged: []string{"/a"}, Insertions: 2, Deletions: 1, SkippedLinks: 1},
	}
	for _, payload := range payloads {
		data, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("序列化失败: %v", err)
		}
		event := Event{Type: EventMCP, Data: data}
		encoded, err := json.Marshal(event)
		if err != nil || !strings.Contains(string(encoded), `"type":"mcp.updated"`) {
			t.Fatalf("事件序列化 = %s err=%v", encoded, err)
		}
	}
	goalJSON, _ := json.Marshal(GoalEventData{})
	if string(goalJSON) != "{}" {
		t.Fatalf("空目标事件应省略 goal: %s", goalJSON)
	}
}
