package agent

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"taskai/internal/settings"
)

func TestEffortFieldsSerializeEmptyAndExplicit(t *testing.T) {
	models := []ModelInfo{{
		Value:          "model-a",
		DisplayName:    "Model A",
		SupportsEffort: true,
		EffortLevels: []EffortLevel{
			{Value: "low"},
			{Value: "high", Description: "严格思考"},
		},
	}}

	commandsData, err := json.Marshal(CommandsEventData{Model: "model-a", Effort: "", Models: models})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(commandsData), `"effort":""`) {
		t.Fatalf("空思考等级应显式序列化: %s", commandsData)
	}
	for _, want := range []string{`"supportsEffort":true`, `"effortLevels":[{"value":"low"},{"value":"high","description":"严格思考"}]`} {
		if !strings.Contains(string(commandsData), want) {
			t.Fatalf("模型等级信息缺少 %s: %s", want, commandsData)
		}
	}

	readyData, err := json.Marshal(SessionReadyData{Model: "model-a", Effort: "high", Models: models})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(readyData), `"effort":"high"`) {
		t.Fatalf("就绪事件应包含思考等级: %s", readyData)
	}
	emptyReady, err := json.Marshal(SessionReadyData{})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(emptyReady), `"effort":""`) {
		t.Fatalf("就绪事件空思考等级应显式序列化: %s", emptyReady)
	}

	infoData, err := json.Marshal(SessionInfo{Effort: "low"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(infoData), `"effort":"low"`) {
		t.Fatalf("会话信息应包含思考等级: %s", infoData)
	}
	emptyInfo, err := json.Marshal(SessionInfo{})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(emptyInfo), `"effort":""`) {
		t.Fatalf("会话信息空思考等级应显式序列化: %s", emptyInfo)
	}
}

func TestClaudeModelMetadataParsesEffortLevels(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"control_response",
		"response":{"subtype":"success","response":{
			"models":[
				{"value":"model-a","displayName":"Model A","supportsEffort":true,"supportedEffortLevels":["low","medium","high","xhigh","max"]},
				{"value":"model-b","displayName":"Model B","supportsEffort":false,"supportedEffortLevels":["low","high"]},
				{"value":"model-c","displayName":"Model C","supportsEffort":true}
			]
		}}
	}`))
	if len(session.models) != 3 {
		t.Fatalf("模型列表 = %#v", session.models)
	}
	modelA := session.models[0]
	if !modelA.SupportsEffort || len(modelA.EffortLevels) != 5 || modelA.EffortLevels[0].Value != "low" || modelA.EffortLevels[4].Value != "max" {
		t.Fatalf("模型 A 等级信息 = %#v", modelA)
	}
	for _, level := range modelA.EffortLevels {
		if level.Description != "" {
			t.Fatalf("Claude 等级不应带说明: %#v", level)
		}
	}
	if session.models[1].SupportsEffort || len(session.models[1].EffortLevels) != 0 {
		t.Fatalf("不支持思考等级的模型不应带档位: %#v", session.models[1])
	}
	if !session.models[2].SupportsEffort || len(session.models[2].EffortLevels) != 0 {
		t.Fatalf("缺少档位列表时应为空: %#v", session.models[2])
	}
	if !containsString(eventTypes(*events), EventCommandsUpdated) {
		t.Fatalf("事件类型 = %#v", eventTypes(*events))
	}
}

func TestCodexFetchModelsParsesReasoningEfforts(t *testing.T) {
	session, _ := newAsyncTitleSession(t, AgentCodex)
	requests := startFakeCodexRequests(t, session)
	done := make(chan []ModelInfo, 1)
	go func() {
		done <- session.fetchCodexModels()
	}()
	request := waitFakeCodexRequest(t, requests, "model/list")
	respondFakeCodex(session, request, map[string]any{"data": []map[string]any{
		{
			"id": "model-a", "model": "model-a", "displayName": "Model A", "hidden": false,
			"defaultReasoningEffort": "low",
			"supportedReasoningEfforts": []map[string]any{
				{"reasoningEffort": "low", "description": "快速响应"},
				{"reasoningEffort": "high", "description": "深入思考"},
				{"reasoningEffort": "ultra", "description": ""},
			},
		},
		{
			"id": "model-hidden", "model": "model-hidden", "displayName": "Hidden", "hidden": true,
			"supportedReasoningEfforts": []map[string]any{{"reasoningEffort": "high", "description": "隐藏"}},
		},
		{
			"id": "model-b", "model": "model-b", "displayName": "Model B", "hidden": false,
			"supportedReasoningEfforts": []map[string]any{},
		},
	}})
	models := <-done
	if len(models) != 2 {
		t.Fatalf("模型列表 = %#v", models)
	}
	modelA := models[0]
	if !modelA.SupportsEffort || len(modelA.EffortLevels) != 3 {
		t.Fatalf("模型 A 等级信息 = %#v", modelA)
	}
	if modelA.EffortLevels[0] != (EffortLevel{Value: "low", Description: "快速响应"}) ||
		modelA.EffortLevels[1] != (EffortLevel{Value: "high", Description: "深入思考"}) ||
		modelA.EffortLevels[2] != (EffortLevel{Value: "ultra"}) {
		t.Fatalf("模型 A 等级顺序或说明错误: %#v", modelA.EffortLevels)
	}
	if models[1].SupportsEffort || len(models[1].EffortLevels) != 0 {
		t.Fatalf("空等级模型应不支持思考等级: %#v", models[1])
	}
}

func TestClaudeArgumentsDoNotPassEffortFlag(t *testing.T) {
	session := &Session{
		Mode: settings.AgentChatPermissionModeBypass, sessionRef: "new-ref", attachmentDir: "/tmp/attachments", effort: "high",
	}
	if arguments := session.claudeArguments(); containsString(arguments, "--effort") {
		t.Fatalf("思考等级应通过控制请求应用，不应传 --effort: %#v", arguments)
	}
}

func TestReadClaudeSessionEffort(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := t.TempDir()
	sessionRef := "effort-session"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"assistant","isMeta":true,"effort":"max","message":{"role":"assistant","content":[]}}`,
		`{"type":"assistant","effort":"medium","message":{"role":"assistant","content":[]}}`,
		`{"type":"assistant","isSidechain":true,"effort":"ultra","message":{"role":"assistant","content":[]}}`,
		`{"type":"assistant","effort":"high","message":{"role":"assistant","content":[]}}`,
		`{"type":"assistant","effort":"","message":{"role":"assistant","content":[]}}`,
		`{"type":"user","message":{"role":"user","content":"继续"}}`,
	)
	if got := readClaudeSessionEffort(directory, sessionRef); got != "high" {
		t.Fatalf("readClaudeSessionEffort() = %q，期望 high", got)
	}
	if got := readClaudeSessionEffort(directory, "missing-session"); got != "" {
		t.Fatalf("缺失记录应返回空等级，实际 %q", got)
	}
}

func TestClaudeModelListClearsUnsupportedEffort(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.model = "model-a"
	session.effort = "high"
	session.handleClaudeLine([]byte(`{
		"type":"control_response",
		"response":{"subtype":"success","response":{
			"models":[
				{"value":"model-a","displayName":"Model A","supportsEffort":true,"supportedEffortLevels":["low","medium"]}
			]
		}}
	}`))
	if session.effort != "" {
		t.Fatalf("不支持的等级应清回默认，实际 %q", session.effort)
	}
	output := buffer.String()
	for _, want := range []string{`"subtype":"apply_flag_settings"`, `"effortLevel":null`, `"env":null`, `"subtype":"set_max_thinking_tokens"`, `"max_thinking_tokens":null`} {
		if !strings.Contains(output, want) {
			t.Fatalf("清除请求缺少 %s，实际 %s", want, output)
		}
	}
	foundEffort := false
	for _, event := range *events {
		if event.Type != EventCommandsUpdated {
			continue
		}
		var data CommandsEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.Effort == "" {
			foundEffort = true
		}
	}
	if !foundEffort {
		t.Fatalf("commands.updated 应以空等级推送: %#v", eventTypes(*events))
	}
}

func newClaudeEffortSession(t *testing.T) (*Session, *[]Event, *bufferWriteCloser) {
	t.Helper()
	session, events := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.state = StateIdle
	session.model = "model-a"
	session.models = []ModelInfo{
		{Value: "model-a", DisplayName: "Model A", SupportsEffort: true, EffortLevels: []EffortLevel{{Value: "low"}, {Value: "high"}}},
		{Value: "model-b", DisplayName: "Model B", SupportsEffort: true, EffortLevels: []EffortLevel{{Value: "low"}}},
	}
	return session, events, buffer
}

func claudeControlMessages(t *testing.T, output string) []map[string]any {
	t.Helper()
	messages := make([]map[string]any, 0)
	for _, line := range strings.Split(strings.TrimSpace(output), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		var message map[string]any
		if err := json.Unmarshal([]byte(line), &message); err != nil {
			t.Fatalf("解析控制请求失败: %v, 输出: %s", err, line)
		}
		messages = append(messages, message)
	}
	return messages
}

func findClaudeControlRequest(t *testing.T, output, subtype string) map[string]any {
	t.Helper()
	for _, message := range claudeControlMessages(t, output) {
		request, ok := message["request"].(map[string]any)
		if ok && request["subtype"] == subtype {
			return request
		}
	}
	t.Fatalf("缺少 %s 控制请求: %s", subtype, output)
	return nil
}

func claudeControlRequestID(t *testing.T, output, subtype string) string {
	t.Helper()
	for _, message := range claudeControlMessages(t, output) {
		request, ok := message["request"].(map[string]any)
		if ok && request["subtype"] == subtype {
			value, _ := message["request_id"].(string)
			return value
		}
	}
	t.Fatalf("缺少 %s 控制请求: %s", subtype, output)
	return ""
}

func TestClaudeSetEffortSendsEffortAndThinkingControls(t *testing.T) {
	session, events, buffer := newClaudeEffortSession(t)
	if err := session.SetEffort("high"); err != nil {
		t.Fatalf("SetEffort() error = %v", err)
	}
	applyRequest := findClaudeControlRequest(t, buffer.String(), "apply_flag_settings")
	settingsValue, ok := applyRequest["settings"].(map[string]any)
	if !ok || settingsValue["effortLevel"] != "high" {
		t.Fatalf("控制请求 settings = %#v", applyRequest["settings"])
	}
	envValue, ok := settingsValue["env"].(map[string]any)
	if !ok || envValue["CLAUDE_CODE_EFFORT_LEVEL"] != "high" {
		t.Fatalf("控制请求 env = %#v", settingsValue["env"])
	}
	thinkingRequest := findClaudeControlRequest(t, buffer.String(), "set_max_thinking_tokens")
	if thinkingRequest["max_thinking_tokens"] != float64(32000) {
		t.Fatalf("思考预算 = %#v，期望 32000", thinkingRequest["max_thinking_tokens"])
	}
	if session.effort != "high" {
		t.Fatalf("会话等级 = %q，期望 high", session.effort)
	}
	found := false
	for _, event := range *events {
		if event.Type != EventCommandsUpdated {
			continue
		}
		var data CommandsEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.Effort == "high" {
			found = true
		}
	}
	if !found {
		t.Fatalf("应推送带新等级的 commands.updated: %#v", eventTypes(*events))
	}

	buffer.Reset()
	if err := session.SetEffort(""); err != nil {
		t.Fatalf("SetEffort(default) error = %v", err)
	}
	clearRequest := findClaudeControlRequest(t, buffer.String(), "apply_flag_settings")
	clearSettings, ok := clearRequest["settings"].(map[string]any)
	if !ok {
		t.Fatalf("清除请求 settings = %#v", clearRequest)
	}
	if value, exists := clearSettings["effortLevel"]; !exists || value != nil {
		t.Fatalf("清除请求应显式传 effortLevel null: %#v", clearSettings)
	}
	if value, exists := clearSettings["env"]; !exists || value != nil {
		t.Fatalf("清除请求应清空 env 覆盖: %#v", clearSettings)
	}
	clearThinking := findClaudeControlRequest(t, buffer.String(), "set_max_thinking_tokens")
	if value, exists := clearThinking["max_thinking_tokens"]; !exists || value != nil {
		t.Fatalf("清除请求应显式传 max_thinking_tokens null: %#v", clearThinking)
	}
	if session.effort != "" {
		t.Fatalf("默认等级应为空，实际 %q", session.effort)
	}
}

func TestClaudeSetEffortRejectsUnsupportedLevel(t *testing.T) {
	session, _, buffer := newClaudeEffortSession(t)
	if err := session.SetEffort("ultra"); err == nil {
		t.Fatal("不支持的等级应返回错误")
	}
	if session.effort != "" {
		t.Fatalf("拒绝后等级不应改变: %q", session.effort)
	}
	if buffer.String() != "" {
		t.Fatalf("不支持的等级不应发送控制请求: %s", buffer.String())
	}
}

func TestClaudeSetEffortControlErrorRollsBack(t *testing.T) {
	session, events, buffer := newClaudeEffortSession(t)
	if err := session.SetEffort("high"); err != nil {
		t.Fatalf("SetEffort() error = %v", err)
	}
	requestID := claudeControlRequestID(t, buffer.String(), "apply_flag_settings")
	buffer.Reset()
	session.handleClaudeLine([]byte(fmt.Sprintf(`{
		"type":"control_response",
		"response":{"subtype":"error","request_id":%q,"error":"effortLevel 无效"}
	}`, requestID)))
	if session.effort != "" {
		t.Fatalf("控制请求报错后应恢复原等级，实际 %q", session.effort)
	}
	hasOldEffort := false
	hasError := false
	for _, event := range *events {
		switch event.Type {
		case EventCommandsUpdated:
			var data CommandsEventData
			if json.Unmarshal(event.Data, &data) != nil {
				t.Fatal(event.Data)
			}
			if data.Effort == "" {
				hasOldEffort = true
			}
		case EventError:
			var data ErrorEventData
			if json.Unmarshal(event.Data, &data) == nil && strings.Contains(data.Message, "effortLevel") {
				hasError = true
			}
		}
	}
	if !hasOldEffort || !hasError {
		t.Fatalf("回滚后应推送恢复事件和错误，事件: %#v", eventTypes(*events))
	}
	restoreApply := findClaudeControlRequest(t, buffer.String(), "apply_flag_settings")
	restoreSettings, _ := restoreApply["settings"].(map[string]any)
	if value, exists := restoreSettings["effortLevel"]; !exists || value != nil {
		t.Fatalf("回滚应恢复默认等级: %#v", restoreSettings)
	}
	restoreThinking := findClaudeControlRequest(t, buffer.String(), "set_max_thinking_tokens")
	if value, exists := restoreThinking["max_thinking_tokens"]; !exists || value != nil {
		t.Fatalf("回滚应恢复默认思考预算: %#v", restoreThinking)
	}
}

func TestClaudeSetEffortThinkingErrorRollsBackToPreviousLevel(t *testing.T) {
	session, events, buffer := newClaudeEffortSession(t)
	session.effort = "low"
	if err := session.SetEffort("high"); err != nil {
		t.Fatalf("SetEffort() error = %v", err)
	}
	requestID := claudeControlRequestID(t, buffer.String(), "set_max_thinking_tokens")
	buffer.Reset()
	session.handleClaudeLine([]byte(fmt.Sprintf(`{
		"type":"control_response",
		"response":{"subtype":"error","request_id":%q,"error":"thinking 无效"}
	}`, requestID)))
	if session.effort != "low" {
		t.Fatalf("思考请求报错后应恢复原等级，实际 %q", session.effort)
	}
	restoreApply := findClaudeControlRequest(t, buffer.String(), "apply_flag_settings")
	restoreSettings, _ := restoreApply["settings"].(map[string]any)
	if restoreSettings["effortLevel"] != "low" {
		t.Fatalf("回滚应恢复原等级: %#v", restoreSettings)
	}
	restoreThinking := findClaudeControlRequest(t, buffer.String(), "set_max_thinking_tokens")
	if restoreThinking["max_thinking_tokens"] != float64(32000) {
		t.Fatalf("回滚后思考仍应开启: %#v", restoreThinking)
	}
	if !containsString(eventTypes(*events), EventError) {
		t.Fatalf("应显示错误事件: %#v", eventTypes(*events))
	}
}

type failWriteCloser struct{}

func (failWriteCloser) Write([]byte) (int, error) { return 0, errors.New("写入失败") }
func (failWriteCloser) Close() error              { return nil }

func TestClaudeSetModelKeepsSupportedEffort(t *testing.T) {
	session, events, buffer := newClaudeEffortSession(t)
	session.models[1].EffortLevels = []EffortLevel{{Value: "low"}, {Value: "high"}}
	session.effort = "high"
	if err := session.SetModel("model-b"); err != nil {
		t.Fatalf("SetModel() error = %v", err)
	}
	if session.model != "model-b" || session.effort != "high" {
		t.Fatalf("切换后状态 = %q / %q", session.model, session.effort)
	}
	if strings.Contains(buffer.String(), "apply_flag_settings") {
		t.Fatalf("等级仍被支持时不应清除: %s", buffer.String())
	}
	last := lastCommandsEvent(t, *events)
	if last.Model != "model-b" || last.Effort != "high" {
		t.Fatalf("更新事件 = %#v", last)
	}
}

func TestClaudeSetModelClearsUnsupportedEffort(t *testing.T) {
	session, events, buffer := newClaudeEffortSession(t)
	session.effort = "high"
	if err := session.SetModel("model-b"); err != nil {
		t.Fatalf("SetModel() error = %v", err)
	}
	if session.model != "model-b" || session.effort != "" {
		t.Fatalf("切换后状态 = %q / %q", session.model, session.effort)
	}
	for _, want := range []string{`"subtype":"apply_flag_settings"`, `"effortLevel":null`, `"env":null`, `"subtype":"set_max_thinking_tokens"`, `"max_thinking_tokens":null`} {
		if !strings.Contains(buffer.String(), want) {
			t.Fatalf("清除请求缺少 %s: %s", want, buffer.String())
		}
	}
	last := lastCommandsEvent(t, *events)
	if last.Model != "model-b" || last.Effort != "" {
		t.Fatalf("更新事件 = %#v", last)
	}
}

func TestClaudeSetModelFailureKeepsEffort(t *testing.T) {
	session, events, _ := newClaudeEffortSession(t)
	session.process = &process{stdin: failWriteCloser{}}
	session.effort = "high"
	if err := session.SetModel("model-b"); err == nil {
		t.Fatal("set_model 写入失败应返回错误")
	}
	if session.model != "model-a" || session.effort != "high" {
		t.Fatalf("失败后状态 = %q / %q", session.model, session.effort)
	}
	if len(*events) != 0 {
		t.Fatalf("失败后不应推送更新事件: %#v", eventTypes(*events))
	}
}

func lastCommandsEvent(t *testing.T, events []Event) CommandsEventData {
	t.Helper()
	var last CommandsEventData
	found := false
	for _, event := range events {
		if event.Type != EventCommandsUpdated {
			continue
		}
		if err := json.Unmarshal(event.Data, &last); err != nil {
			t.Fatal(err)
		}
		found = true
	}
	if !found {
		t.Fatalf("没有 commands.updated 事件: %#v", eventTypes(events))
	}
	return last
}

func TestCodexSetEffortUpdatesNextTurnEffort(t *testing.T) {
	session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
	session.models = []ModelInfo{{
		Value: "model-a", DisplayName: "Model A", SupportsEffort: true,
		EffortLevels: []EffortLevel{{Value: "low"}, {Value: "high"}},
	}}
	requests := startFakeCodexRequests(t, session)

	first := sendFakeCodexTurn(t, session, requests, "第一回合")
	if params := first["params"].(map[string]any); params["effort"] != nil {
		t.Fatalf("默认等级不应携带 effort: %#v", params)
	}
	drainFakeCodexEvents(events)
	completeFakeCodexTurn(session)

	if err := session.SetEffort("high"); err != nil {
		t.Fatalf("SetEffort() error = %v", err)
	}
	waitFakeCodexNoRequest(t, requests)
	session.mu.Lock()
	effort := session.effort
	session.mu.Unlock()
	if effort != "high" {
		t.Fatalf("会话等级 = %q，期望 high", effort)
	}
	emittedEffort := ""
	for _, event := range drainFakeCodexEvents(events) {
		if event.Type != EventCommandsUpdated {
			continue
		}
		var data CommandsEventData
		if json.Unmarshal(event.Data, &data) == nil {
			emittedEffort = data.Effort
		}
	}
	if emittedEffort != "high" {
		t.Fatalf("commands.updated 等级 = %q，期望 high", emittedEffort)
	}

	second := sendFakeCodexTurn(t, session, requests, "第二回合")
	if params := second["params"].(map[string]any); params["effort"] != "high" {
		t.Fatalf("第二回合 effort = %#v，期望 high", params["effort"])
	}
	drainFakeCodexEvents(events)
	completeFakeCodexTurn(session)

	if err := session.SetEffort(""); err != nil {
		t.Fatalf("SetEffort(default) error = %v", err)
	}
	third := sendFakeCodexTurn(t, session, requests, "第三回合")
	if params := third["params"].(map[string]any); params["effort"] != nil {
		t.Fatalf("恢复默认后不应携带 effort: %#v", params)
	}
}

func TestCodexSetEffortRejectsUnsupportedLevel(t *testing.T) {
	session, _ := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
	session.models = []ModelInfo{{
		Value: "model-a", SupportsEffort: true, EffortLevels: []EffortLevel{{Value: "low"}},
	}}
	if err := session.SetEffort("high"); err == nil {
		t.Fatal("不支持的等级应返回错误")
	}
	if session.effort != "" {
		t.Fatalf("拒绝后等级不应改变: %q", session.effort)
	}
}

func TestCodexSetModelClearsUnsupportedEffort(t *testing.T) {
	session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
	session.models = []ModelInfo{
		{Value: "model-a", DisplayName: "Model A", SupportsEffort: true, EffortLevels: []EffortLevel{{Value: "low"}, {Value: "high"}}},
		{Value: "model-b", DisplayName: "Model B", SupportsEffort: true, EffortLevels: []EffortLevel{{Value: "low"}}},
	}
	session.effort = "high"
	requests := startFakeCodexRequests(t, session)
	if err := session.SetModel("model-b"); err != nil {
		t.Fatalf("SetModel() error = %v", err)
	}
	waitFakeCodexNoRequest(t, requests)
	if session.model != "model-b" || session.effort != "" {
		t.Fatalf("切换后状态 = %q / %q", session.model, session.effort)
	}
	last := lastCommandsEvent(t, drainFakeCodexEvents(events))
	if last.Model != "model-b" || last.Effort != "" {
		t.Fatalf("更新事件 = %#v", last)
	}
}
