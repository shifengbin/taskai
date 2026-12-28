package agent

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taskai/internal/settings"
)

func findByItemID(t *testing.T, events []Event, eventType, itemID string) ToolEventData {
	t.Helper()
	for _, event := range events {
		if event.Type != eventType {
			continue
		}
		var data ToolEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析事件 %s 失败: %v", eventType, err)
		}
		if data.ItemID == itemID {
			return data
		}
	}
	t.Fatalf("未找到事件 %s itemID=%s，实际事件: %v", eventType, itemID, eventTypes(events))
	return ToolEventData{}
}

func TestCodexMcpToolCallErrorMapsFailedStatus(t *testing.T) {
	t.Run("failed with error", func(t *testing.T) {
		session, events := newTestSession(AgentCodex)
		session.sessionRef = "thread-main"
		notifyFakeCodex(session, "item/completed", map[string]any{
			"threadId": "thread-main",
			"item": map[string]any{
				"id": "mcp-1", "type": "mcpToolCall", "server": "demo", "tool": "search",
				"status": "failed", "error": map[string]any{"message": "连接失败"},
			},
		})
		data := findByItemID(t, *events, EventToolCompleted, "mcp-1")
		if data.Status != "error" || data.Error != "连接失败" {
			t.Fatalf("MCP 完成事件 = %#v", data)
		}
	})

	t.Run("failed without error", func(t *testing.T) {
		session, events := newTestSession(AgentCodex)
		session.sessionRef = "thread-main"
		notifyFakeCodex(session, "item/completed", map[string]any{
			"threadId": "thread-main",
			"item": map[string]any{
				"id": "mcp-2", "type": "mcpToolCall", "server": "demo", "tool": "search", "status": "failed",
			},
		})
		data := findByItemID(t, *events, EventToolCompleted, "mcp-2")
		if data.Status != "error" || data.Error != "" {
			t.Fatalf("MCP 完成事件 = %#v", data)
		}
	})

	t.Run("success with text and image", func(t *testing.T) {
		session, events := newTestSession(AgentCodex)
		session.sessionRef = "thread-main"
		imageData := base64.StdEncoding.EncodeToString([]byte("\x89PNG\r\n\x1a\nrest"))
		notifyFakeCodex(session, "item/completed", map[string]any{
			"threadId": "thread-main",
			"item": map[string]any{
				"id": "mcp-3", "type": "mcpToolCall", "server": "demo", "tool": "shot", "status": "completed",
				"result": map[string]any{"content": []map[string]any{
					{"type": "text", "text": "完成"},
					{"type": "image", "data": imageData, "mimeType": "image/png"},
				}},
			},
		})
		data := findByItemID(t, *events, EventToolCompleted, "mcp-3")
		if data.Status != "completed" || data.Output != "完成" {
			t.Fatalf("MCP 完成事件 = %#v", data)
		}
		if len(data.Images) != 1 || !strings.HasPrefix(data.Images[0].DataURL, "data:image/png;base64,") {
			t.Fatalf("MCP 图片 = %#v", data.Images)
		}
	})
}

func TestCodexExtendedItemTypes(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"

	notifyFakeCodex(session, "item/started", map[string]any{
		"threadId": "thread-main",
		"item":     map[string]any{"id": "search-1", "type": "webSearch", "query": "golang"},
	})
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item": map[string]any{
			"id": "search-1", "type": "webSearch", "query": "golang",
			"action": map[string]any{"type": "search", "queries": []string{"golang"}},
		},
	})

	started := findByItemID(t, *events, EventToolStarted, "search-1")
	if started.Name != "web-search" || started.Title != "golang" {
		t.Fatalf("搜索开始事件 = %#v", started)
	}
	completed := findByItemID(t, *events, EventToolCompleted, "search-1")
	if completed.Name != "web-search" || completed.Status != "success" || !strings.Contains(completed.Output, "搜索：golang") {
		t.Fatalf("搜索完成事件 = %#v", completed)
	}

	directory := t.TempDir()
	imagePath := filepath.Join(directory, "shot.png")
	if err := os.WriteFile(imagePath, []byte("\x89PNG\r\n\x1a\nrest"), 0o644); err != nil {
		t.Fatal(err)
	}
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item":     map[string]any{"id": "image-1", "type": "imageView", "path": imagePath},
	})
	imageCompleted := findByItemID(t, *events, EventToolCompleted, "image-1")
	if imageCompleted.Name != "image-view" || imageCompleted.FilePath != imagePath || len(imageCompleted.Images) != 1 {
		t.Fatalf("图片查看完成事件 = %#v", imageCompleted)
	}

	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item":     map[string]any{"id": "compact-1", "type": "contextCompaction"},
	})
	foundCompaction := false
	for _, event := range *events {
		if event.Type != EventCompaction {
			continue
		}
		var data CompactionEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.State == "completed" {
			foundCompaction = true
		}
	}
	if !foundCompaction {
		t.Fatalf("缺少上下文压缩完成事件，实际事件: %v", eventTypes(*events))
	}

	beforeBad := session.badLines
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main", "item": "invalid",
	})
	if session.badLines != beforeBad {
		t.Fatalf("异常 item 负载不应计入坏行，badLines=%d", session.badLines)
	}
}

func TestCodexReasoningSeparatesSummaryAndContent(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"

	notifyFakeCodex(session, "item/reasoning/summaryTextDelta", map[string]any{"threadId": "thread-main", "itemId": "r1", "delta": "概要"})
	notifyFakeCodex(session, "item/reasoning/summaryPartAdded", map[string]any{"threadId": "thread-main", "itemId": "r1", "summaryIndex": 1})
	notifyFakeCodex(session, "item/reasoning/summaryTextDelta", map[string]any{"threadId": "thread-main", "itemId": "r1", "delta": "第二段"})
	notifyFakeCodex(session, "item/reasoning/textDelta", map[string]any{"threadId": "thread-main", "itemId": "r1", "delta": "原始"})
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item":     map[string]any{"id": "r1", "type": "reasoning", "summary": []string{"概要", "第二段"}, "content": []string{"原始"}},
	})

	type reasoningEvent struct {
		eventType string
		id        string
		text      string
	}
	var collected []reasoningEvent
	for _, event := range *events {
		if event.Type != EventReasoningDelta && event.Type != EventReasoningComplete {
			continue
		}
		var data MessageCompletedData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		collected = append(collected, reasoningEvent{eventType: event.Type, id: data.ItemID, text: data.Text})
	}
	var summaryDeltas, contentDeltas []string
	var completedByID = make(map[string]string)
	for _, item := range collected {
		switch {
		case item.eventType == EventReasoningDelta && item.id == "r1:summary":
			summaryDeltas = append(summaryDeltas, item.text)
		case item.eventType == EventReasoningDelta && item.id == "r1:content":
			contentDeltas = append(contentDeltas, item.text)
		case item.eventType == EventReasoningComplete:
			completedByID[item.id] = item.text
		}
	}
	if strings.Join(summaryDeltas, "") != "概要\n\n第二段" {
		t.Fatalf("摘要增量 = %#v", summaryDeltas)
	}
	if strings.Join(contentDeltas, "") != "原始" {
		t.Fatalf("正文增量 = %#v", contentDeltas)
	}
	if completedByID["r1:summary"] != "概要\n第二段" || completedByID["r1:content"] != "原始" {
		t.Fatalf("思考完成事件 = %#v", completedByID)
	}

	emptySession, emptyEvents := newTestSession(AgentCodex)
	emptySession.sessionRef = "thread-main"
	notifyFakeCodex(emptySession, "item/reasoning/summaryPartAdded", map[string]any{"threadId": "thread-main", "itemId": "r2", "summaryIndex": 0})
	if len(*emptyEvents) != 0 {
		t.Fatalf("首个摘要段之前不应产生分隔增量，实际: %v", eventTypes(*emptyEvents))
	}
}

func compactionEvents(t *testing.T, events []Event) []CompactionEventData {
	t.Helper()
	result := make([]CompactionEventData, 0)
	for _, event := range events {
		if event.Type != EventCompaction {
			continue
		}
		var data CompactionEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析压缩事件失败: %v", err)
		}
		result = append(result, data)
	}
	return result
}

func TestClaudeConversationResetUpdatesSession(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.sessionRef = "old-ref"
	session.title = "旧标题"
	session.titleResolved = true
	session.titleGenerating = true
	session.claudeTitleRequest = "req-title"
	session.claudeTitleRequests = map[string]bool{"req-title": true}
	session.messageLocators = map[string]messageLocator{"msg-1": {nativeRef: "old-uuid"}}
	session.pendingSteerUUIDs = map[string]bool{"steer-1": true}
	session.pendingSteers = 1
	session.questionToolUses = map[string]bool{"tool-1": true}
	session.model = "claude-x"
	session.Mode = settings.AgentChatPermissionModeApproval
	session.state = StateIdle

	session.handleClaudeLine([]byte(`{"type":"conversation_reset","session_id":"old-ref","new_conversation_id":"new-ref","trigger":"clear"}`))

	if session.sessionRef != "new-ref" || session.title != "" || session.titleResolved || session.titleGenerating {
		t.Fatalf("会话重置后状态 = ref=%q title=%q resolved=%v generating=%v", session.sessionRef, session.title, session.titleResolved, session.titleGenerating)
	}
	if len(session.messageLocators) != 0 || len(session.pendingSteerUUIDs) != 0 || session.pendingSteers != 0 || len(session.questionToolUses) != 0 {
		t.Fatalf("会话重置后定位/排队状态未清空: locators=%v steers=%v pendingSteers=%d questions=%v", session.messageLocators, session.pendingSteerUUIDs, session.pendingSteers, session.questionToolUses)
	}
	var ready *SessionReadyData
	titleUpdated := false
	for _, event := range *events {
		switch event.Type {
		case EventSessionReady:
			var data SessionReadyData
			if err := json.Unmarshal(event.Data, &data); err != nil {
				t.Fatal(err)
			}
			ready = &data
		case EventSessionTitle:
			var data SessionTitleData
			if err := json.Unmarshal(event.Data, &data); err != nil {
				t.Fatal(err)
			}
			if data.Title == "" {
				titleUpdated = true
			}
		}
	}
	if ready == nil || ready.SessionRef != "new-ref" || ready.Model != "claude-x" || ready.Mode != string(settings.AgentChatPermissionModeApproval) {
		t.Fatalf("会话就绪事件 = %#v", ready)
	}
	if !titleUpdated {
		t.Fatalf("会话重置应清空标题，实际事件: %v", eventTypes(*events))
	}

	missing, missingEvents := newTestSession(AgentClaude)
	missing.sessionRef = "keep-ref"
	missing.handleClaudeLine([]byte(`{"type":"conversation_reset","trigger":"clear"}`))
	if missing.sessionRef != "keep-ref" || missing.badLines != 0 || len(*missingEvents) != 0 {
		t.Fatalf("缺少 new_conversation_id 时应跳过，ref=%q badLines=%d events=%v", missing.sessionRef, missing.badLines, eventTypes(*missingEvents))
	}
}

func TestClaudeCommandsMergePreservesDescriptions(t *testing.T) {
	t.Run("initialize then init", func(t *testing.T) {
		session, _ := newTestSession(AgentClaude)
		session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","response":{"commands":[{"name":"compact","description":"压缩上下文","argumentHint":"[说明]","builtin":true}],"models":[{"value":"m1","displayName":"M1"}]}}}`))
		session.handleClaudeLine([]byte(`{"type":"system","subtype":"init","session_id":"s1","model":"m1","slash_commands":["compact","review"],"skills":["skill-a"]}`))
		commands := make(map[string]Command)
		for _, command := range session.commands {
			commands[command.Name] = command
		}
		if compact, ok := commands["compact"]; !ok || compact.Description != "压缩上下文" || compact.ArgumentHint != "[说明]" {
			t.Fatalf("compact 命令描述丢失: %#v", commands["compact"])
		}
		if review, ok := commands["review"]; !ok || !review.Builtin {
			t.Fatalf("review 命令 = %#v", commands["review"])
		}
		if len(session.skills) == 0 || session.skills[0].Name != "skill-a" {
			t.Fatalf("技能列表 = %#v", session.skills)
		}
	})

	t.Run("init then initialize", func(t *testing.T) {
		session, _ := newTestSession(AgentClaude)
		session.handleClaudeLine([]byte(`{"type":"system","subtype":"init","session_id":"s1","model":"m1","slash_commands":["compact"],"skills":["skill-a"]}`))
		session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","response":{"commands":[{"name":"compact","description":"压缩上下文","argumentHint":"[说明]","builtin":true}],"models":[{"value":"m1","displayName":"M1"}]}}}`))
		if len(session.commands) != 1 || session.commands[0].Description != "压缩上下文" || session.commands[0].ArgumentHint != "[说明]" {
			t.Fatalf("命令列表 = %#v", session.commands)
		}
	})

	t.Run("commands_changed", func(t *testing.T) {
		session, events := newTestSession(AgentClaude)
		session.commands = []Command{{Name: "compact", Description: "旧描述", ArgumentHint: "[旧]", Builtin: true, Kind: "command"}}
		session.skills = []Skill{{Name: "skill-a", Description: "技能说明"}}
		session.handleClaudeLine([]byte(`{"type":"system","subtype":"commands_changed","commands":[{"name":"compact","description":"新描述","argumentHint":"[新]","builtin":true},{"name":"mcp-prompt","description":"MCP 提示"}]}`))
		commands := make(map[string]Command)
		for _, command := range session.commands {
			commands[command.Name] = command
		}
		if commands["compact"].Description != "新描述" || commands["compact"].ArgumentHint != "[新]" {
			t.Fatalf("compact 命令 = %#v", commands["compact"])
		}
		if prompt, ok := commands["mcp-prompt"]; !ok || prompt.Description != "MCP 提示" {
			t.Fatalf("mcp-prompt 命令 = %#v", commands["mcp-prompt"])
		}
		if len(session.skills) != 1 || session.skills[0].Description != "技能说明" {
			t.Fatalf("命令变更不应清空技能: %#v", session.skills)
		}
		if !containsString(eventTypes(*events), EventCommandsUpdated) {
			t.Fatalf("事件类型 = %v", eventTypes(*events))
		}

		before := append([]Command(nil), session.commands...)
		session.handleClaudeLine([]byte(`{"type":"system","subtype":"commands_changed","commands":"invalid"}`))
		if session.badLines != 0 || len(session.commands) != len(before) {
			t.Fatalf("异常 commands_changed 应跳过: badLines=%d commands=%#v", session.badLines, session.commands)
		}
	})
}

func TestClaudeCompactionStatusAndBoundary(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"status","status":"compacting"}`))
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"status","status":null,"compact_result":"success"}`))
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"status","status":null,"compact_result":"failed","compact_error":"摘要失败"}`))
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"compact_boundary","compact_metadata":{"trigger":"auto","pre_tokens":1234}}`))

	data := compactionEvents(t, *events)
	if len(data) != 4 {
		t.Fatalf("压缩事件数量 = %d, %#v", len(data), data)
	}
	if data[0].State != "started" || data[1].State != "idle" || data[2].State != "failed" || data[2].Error != "摘要失败" {
		t.Fatalf("压缩状态事件 = %#v", data[:3])
	}
	if data[3].State != "completed" || data[3].Trigger != "auto" || data[3].PreTokens == nil || *data[3].PreTokens != 1234 {
		t.Fatalf("压缩边界事件 = %#v", data[3])
	}

	before := session.badLines
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"compact_boundary","compact_metadata":"invalid"}`))
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"status","compact_result":123}`))
	if session.badLines != before {
		t.Fatalf("异常压缩负载不应计入坏行，badLines=%d", session.badLines)
	}
}

func TestClaudeToolResultImages(t *testing.T) {
	t.Run("extract text and base64 image", func(t *testing.T) {
		session, events := newTestSession(AgentClaude)
		imageData := base64.StdEncoding.EncodeToString([]byte("image-bytes"))
		payload, _ := json.Marshal(map[string]any{
			"type": "user",
			"message": map[string]any{"content": []map[string]any{{
				"type": "tool_result", "tool_use_id": "tool-1", "content": []map[string]any{
					{"type": "text", "text": "截图完成"},
					{"type": "image", "source": map[string]any{"type": "base64", "media_type": "image/png", "data": imageData}},
				},
			}}},
		})
		session.handleClaudeLine(payload)

		data := findByItemID(t, *events, EventToolCompleted, "tool-1")
		if data.Output != "截图完成" || len(data.Images) != 1 || data.Images[0].DataURL != "data:image/png;base64,"+imageData {
			t.Fatalf("工具完成事件 = %#v", data)
		}
		if data.ImagesOmitted != 0 {
			t.Fatalf("图片省略数 = %d", data.ImagesOmitted)
		}
	})

	t.Run("url image and malformed block", func(t *testing.T) {
		session, events := newTestSession(AgentClaude)
		payload, _ := json.Marshal(map[string]any{
			"type": "user",
			"message": map[string]any{"content": []map[string]any{{
				"type": "tool_result", "tool_use_id": "tool-2", "content": []map[string]any{
					{"type": "text", "text": "文本"},
					{"type": "image", "source": map[string]any{"type": "url", "url": "https://example.com/a.png"}},
					{"type": "image", "source": map[string]any{"type": "url", "url": "file:///tmp/a.png"}},
				},
			}}},
		})
		session.handleClaudeLine(payload)

		data := findByItemID(t, *events, EventToolCompleted, "tool-2")
		if data.Output != "文本" || len(data.Images) != 1 || data.Images[0].DataURL != "https://example.com/a.png" || data.ImagesOmitted != 1 {
			t.Fatalf("工具完成事件 = %#v", data)
		}
	})

	t.Run("image count limit", func(t *testing.T) {
		content := make([]map[string]any, 0, 5)
		for index := 0; index < 4; index++ {
			content = append(content, map[string]any{
				"type":   "image",
				"source": map[string]any{"type": "base64", "media_type": "image/png", "data": base64.StdEncoding.EncodeToString([]byte("img"))},
			})
		}
		raw, _ := json.Marshal(map[string]any{
			"type": "user",
			"message": map[string]any{"content": []map[string]any{{
				"type": "tool_result", "tool_use_id": "tool-3", "content": content,
			}}},
		})
		session, events := newTestSession(AgentClaude)
		session.handleClaudeLine(raw)
		data := findByItemID(t, *events, EventToolCompleted, "tool-3")
		if len(data.Images) != maxToolImages || data.ImagesOmitted != 1 {
			t.Fatalf("图片数量限制结果 = images:%d omitted:%d", len(data.Images), data.ImagesOmitted)
		}
	})

	t.Run("oversized image omitted", func(t *testing.T) {
		images := make([]ToolImage, 0)
		omitted := 0
		total := 0
		oversized := strings.Repeat("A", (maxToolImageBytes/3+2)*4)
		appendToolImage(&images, &omitted, &total, "image/png", oversized, "", "big.png")
		if len(images) != 0 || omitted != 1 {
			t.Fatalf("超大图片应被省略: images=%d omitted=%d", len(images), omitted)
		}
	})

	t.Run("readToolImageFile limits", func(t *testing.T) {
		directory := t.TempDir()
		textPath := filepath.Join(directory, "note.txt")
		if err := os.WriteFile(textPath, []byte("not an image"), 0o644); err != nil {
			t.Fatal(err)
		}
		if images, omitted := readToolImageFile(textPath); len(images) != 0 || omitted != 0 {
			t.Fatalf("非图片文件不应产生图片: images=%d omitted=%d", len(images), omitted)
		}
		if images, omitted := readToolImageFile(filepath.Join(directory, "missing.png")); len(images) != 0 || omitted != 0 {
			t.Fatalf("缺失文件不应产生图片: images=%d omitted=%d", len(images), omitted)
		}
		if images, omitted := readToolImageFile(""); len(images) != 0 || omitted != 0 {
			t.Fatalf("空路径不应产生图片: images=%d omitted=%d", len(images), omitted)
		}
	})

	t.Run("mcp result fallback and structured content", func(t *testing.T) {
		text, images, omitted := codexMcpToolResult(json.RawMessage(`{"content":[{"type":"resource","uri":"file:///a"}],"structuredContent":{"ok":true}}`))
		if !strings.Contains(text, `"uri":"file:///a"`) || !strings.Contains(text, `"ok":true`) || len(images) != 0 || omitted != 0 {
			t.Fatalf("MCP 结构化结果 = text:%q images:%d omitted:%d", text, len(images), omitted)
		}
	})
}
