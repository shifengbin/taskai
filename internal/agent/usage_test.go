package agent

import (
	"bytes"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"
)

func findUsageEvent(t *testing.T, events []Event) (UsageData, bool) {
	t.Helper()
	for _, event := range events {
		if event.Type != EventUsage {
			continue
		}
		var data UsageData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析用量事件失败: %v", err)
		}
		return data, true
	}
	return UsageData{}, false
}

func findNoticeEvent(t *testing.T, events []Event, kind string) (NoticeEventData, bool) {
	t.Helper()
	for _, event := range events {
		if event.Type != EventNotice {
			continue
		}
		var data NoticeEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析提示事件失败: %v", err)
		}
		if data.Kind == kind {
			return data, true
		}
	}
	return NoticeEventData{}, false
}

func TestClaudeResultUsageMapping(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s1",
		"usage":{"input_tokens":120,"output_tokens":30,"cache_creation_input_tokens":5,"cache_read_input_tokens":40},
		"total_cost_usd":0.0123,"num_turns":2,"duration_ms":1500,
		"modelUsage":{"claude-sonnet":{"inputTokens":120,"outputTokens":30,"cacheReadInputTokens":40,"cacheCreationInputTokens":5,"costUSD":0.0123}}
	}`))

	data, ok := findUsageEvent(t, *events)
	if !ok {
		t.Fatalf("缺少用量事件，实际事件: %v", eventTypes(*events))
	}
	if data.Source != "claude" || data.Last == nil || *data.Last.InputTokens != 120 || *data.Last.OutputTokens != 30 ||
		*data.Last.CachedInputTokens != 40 || *data.Last.CacheCreationInputTokens != 5 {
		t.Fatalf("本轮用量 = %#v", data)
	}
	if data.CostUSD == nil || *data.CostUSD != 0.0123 || data.Turns == nil || *data.Turns != 2 || data.DurationMS == nil || *data.DurationMS != 1500 {
		t.Fatalf("费用/轮次/耗时 = %#v", data)
	}
	if usage, ok := data.ModelUsage["claude-sonnet"]; !ok || usage.CostUSD == nil || *usage.CostUSD != 0.0123 || *usage.CachedInputTokens != 40 {
		t.Fatalf("模型用量 = %#v", data.ModelUsage)
	}

	// 失败结果仍带用量时也要推送。
	errorSession, errorEvents := newTestSession(AgentClaude)
	errorSession.handleClaudeLine([]byte(`{
		"type":"result","subtype":"error_during_execution","is_error":true,"result":"失败",
		"usage":{"input_tokens":10,"output_tokens":0},"total_cost_usd":0.001
	}`))
	errorData, ok := findUsageEvent(t, *errorEvents)
	if !ok || errorData.Last == nil || *errorData.Last.InputTokens != 10 || errorData.CostUSD == nil || *errorData.CostUSD != 0.001 {
		t.Fatalf("失败结果用量 = %#v", errorData)
	}

	// 没有任何用量字段时不推送。
	emptySession, emptyEvents := newTestSession(AgentClaude)
	emptySession.handleClaudeLine([]byte(`{"type":"result","subtype":"success","result":"ok"}`))
	if _, ok := findUsageEvent(t, *emptyEvents); ok {
		t.Fatalf("缺少字段时不应推送用量事件: %v", eventTypes(*emptyEvents))
	}
}

func TestClaudeContextUsageMapping(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{
		"type":"assistant","uuid":"u1","message":{"id":"m1","content":[{"type":"text","text":"上下文报告"}]},
		"context_usage":{"model":"claude-sonnet","total_tokens":42000,"raw_max_tokens":200000,"percentage":21,
			"categories":[{"name":"Messages","tokens":30000,"color":"blue","kind":"used"},{"name":"Free space","tokens":158000,"kind":"free"}]}
	}`))
	data, ok := findUsageEvent(t, *events)
	if !ok {
		t.Fatalf("缺少上下文用量事件，实际事件: %v", eventTypes(*events))
	}
	if data.ContextUsed == nil || *data.ContextUsed != 42000 || data.ContextMax == nil || *data.ContextMax != 200000 ||
		data.ContextPercentage == nil || *data.ContextPercentage != 21 {
		t.Fatalf("上下文用量 = %#v", data)
	}
	if len(data.Categories) != 2 || data.Categories[0].Name != "Messages" || data.Categories[0].Tokens != 30000 {
		t.Fatalf("分类明细 = %#v", data.Categories)
	}

	textOnly, textEvents := newTestSession(AgentClaude)
	textOnly.handleClaudeLine([]byte(`{"type":"assistant","uuid":"u2","message":{"id":"m2","content":[{"type":"text","text":"仅文本表格"}]}}`))
	if _, ok := findUsageEvent(t, *textEvents); ok {
		t.Fatalf("没有 context_usage 时不应推送用量事件: %v", eventTypes(*textEvents))
	}

	malformed, malformedEvents := newTestSession(AgentClaude)
	malformed.handleClaudeLine([]byte(`{"type":"assistant","context_usage":"invalid"}`))
	if _, ok := findUsageEvent(t, *malformedEvents); ok || malformed.badLines != 0 {
		t.Fatalf("异常 context_usage 应跳过: badLines=%d events=%v", malformed.badLines, eventTypes(*malformedEvents))
	}
}

func TestClaudeRateLimitAndModelRefusal(t *testing.T) {
	cases := []struct {
		name        string
		line        string
		wantStatus  string
		wantNotice  string
		wantText    string
		wantPercent *float64
	}{
		{
			name:        "allowed",
			line:        `{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1798000000,"utilization":0.5}}`,
			wantStatus:  "allowed",
			wantPercent: usageFloatPtr(50),
		},
		{
			name:        "warning",
			line:        `{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning","utilization":92}}`,
			wantStatus:  "allowed_warning",
			wantNotice:  "warning",
			wantText:    "Claude 用量接近上限",
			wantPercent: usageFloatPtr(92),
		},
		{
			name:       "rejected",
			line:       `{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","errorCode":"credits_required","resetsAt":1798000000}}`,
			wantStatus: "rejected",
			wantNotice: "error",
			wantText:   "Claude 额度已用尽，需要购买使用额度",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			session, events := newTestSession(AgentClaude)
			session.handleClaudeLine([]byte(testCase.line))
			data, ok := findUsageEvent(t, *events)
			if !ok || len(data.Limits) != 1 {
				t.Fatalf("限额用量 = %#v events=%v", data, eventTypes(*events))
			}
			limit := data.Limits[0]
			if limit.Kind != "claude" || limit.Status != testCase.wantStatus {
				t.Fatalf("限额条目 = %#v", limit)
			}
			if testCase.wantPercent != nil && (limit.UsedPercent == nil || *limit.UsedPercent != *testCase.wantPercent) {
				t.Fatalf("已用百分比 = %#v", limit.UsedPercent)
			}
			if testCase.wantNotice == "" {
				if _, ok := findNoticeEvent(t, *events, "rate-limit"); ok {
					t.Fatalf("allowed 状态不应产生提示")
				}
				return
			}
			notice, ok := findNoticeEvent(t, *events, "rate-limit")
			if !ok || notice.Level != testCase.wantNotice || notice.Text != testCase.wantText {
				t.Fatalf("限额提示 = %#v", notice)
			}
		})
	}

	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"model_refusal_fallback","original_model":"claude-a","fallback_model":"claude-b"}`))
	notice, ok := findNoticeEvent(t, *events, "model-rerouted")
	if !ok || !strings.Contains(notice.Text, "claude-a") || !strings.Contains(notice.Text, "claude-b") {
		t.Fatalf("模型回退提示 = %#v", notice)
	}
	noFallback, noFallbackEvents := newTestSession(AgentClaude)
	noFallback.handleClaudeLine([]byte(`{"type":"system","subtype":"model_refusal_no_fallback","original_model":"claude-a"}`))
	notice, ok = findNoticeEvent(t, *noFallbackEvents, "model-rerouted")
	if !ok || !strings.Contains(notice.Text, "没有配置备用模型") {
		t.Fatalf("无备用模型提示 = %#v", notice)
	}
}

func TestCodexTokenUsageMapping(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "thread/tokenUsage/updated", map[string]any{
		"threadId": "thread-main", "turnId": "turn-1",
		"tokenUsage": map[string]any{
			"modelContextWindow": 200000,
			"last": map[string]any{
				"inputTokens": 1000, "outputTokens": 200, "cachedInputTokens": 100,
				"reasoningOutputTokens": 50, "cacheWriteInputTokens": 10, "totalTokens": 1200,
			},
			"total": map[string]any{"inputTokens": 5000, "outputTokens": 600, "totalTokens": 5600},
		},
	})
	data, ok := findUsageEvent(t, *events)
	if !ok {
		t.Fatalf("缺少用量事件，实际: %v", eventTypes(*events))
	}
	if data.Source != "codex" || data.Last == nil || *data.Last.TotalTokens != 1200 || *data.Last.ReasoningTokens != 50 ||
		data.Total == nil || *data.Total.TotalTokens != 5600 || data.ContextMax == nil || *data.ContextMax != 200000 {
		t.Fatalf("Codex 用量 = %#v", data)
	}
	if data.ContextUsed == nil || *data.ContextUsed != 1200 || data.ContextPercentage == nil || *data.ContextPercentage != 0.6 {
		t.Fatalf("上下文占用 = %#v", data)
	}

	noWindow, noWindowEvents := newTestSession(AgentCodex)
	noWindow.sessionRef = "thread-main"
	notifyFakeCodex(noWindow, "thread/tokenUsage/updated", map[string]any{
		"threadId": "thread-main", "turnId": "turn-1",
		"tokenUsage": map[string]any{"last": map[string]any{"inputTokens": 10}},
	})
	noWindowData, ok := findUsageEvent(t, *noWindowEvents)
	if !ok || noWindowData.ContextMax != nil || noWindowData.ContextPercentage != nil || noWindowData.ContextUsed != nil {
		t.Fatalf("缺少窗口时的用量 = %#v", noWindowData)
	}

	empty, emptyEvents := newTestSession(AgentCodex)
	empty.sessionRef = "thread-main"
	notifyFakeCodex(empty, "thread/tokenUsage/updated", map[string]any{"threadId": "thread-main", "tokenUsage": map[string]any{}})
	if _, ok := findUsageEvent(t, *emptyEvents); ok || empty.badLines != 0 {
		t.Fatalf("空用量负载应跳过: badLines=%d events=%v", empty.badLines, eventTypes(*emptyEvents))
	}
}

func TestCodexRateLimitsMergeAndRead(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "account/rateLimits/updated", map[string]any{
		"rateLimits": map[string]any{
			"limitId": "codex", "limitName": "Codex 额度", "planType": "plus",
			"primary":   map[string]any{"usedPercent": 35, "windowDurationMins": 300, "resetsAt": 1798000000},
			"secondary": map[string]any{"usedPercent": 10, "windowDurationMins": 10080},
		},
	})
	data, ok := findUsageEvent(t, *events)
	if !ok || len(data.Limits) != 2 {
		t.Fatalf("限额事件 = %#v events=%v", data, eventTypes(*events))
	}
	if data.Limits[0].Scope != "primary" || *data.Limits[0].UsedPercent != 35 || data.Limits[0].Name != "Codex 额度" ||
		data.Limits[1].Scope != "secondary" || *data.Limits[1].UsedPercent != 10 {
		t.Fatalf("限额条目 = %#v", data.Limits)
	}

	// 稀疏更新只带 primary 时保留 secondary。
	events2 := &[]Event{}
	session.publish = func(event Event) { *events2 = append(*events2, event) }
	notifyFakeCodex(session, "account/rateLimits/updated", map[string]any{
		"rateLimits": map[string]any{"primary": map[string]any{"usedPercent": 80}},
	})
	merged, ok := findUsageEvent(t, *events2)
	if !ok || len(merged.Limits) != 2 || *merged.Limits[0].UsedPercent != 80 || merged.Limits[1].Scope != "secondary" {
		t.Fatalf("稀疏合并后限额 = %#v", merged)
	}
	if merged.Limits[0].ResetsAt != nil {
		t.Fatalf("新窗口未提供的字段不应沿用旧值: %#v", merged.Limits[0])
	}

	reachedEvents := &[]Event{}
	session.publish = func(event Event) { *reachedEvents = append(*reachedEvents, event) }
	notifyFakeCodex(session, "account/rateLimits/updated", map[string]any{
		"rateLimits": map[string]any{"rateLimitReachedType": "rateLimitReached"},
	})
	notice, ok := findNoticeEvent(t, *reachedEvents, "rate-limit")
	if !ok || notice.Level != "error" || !strings.Contains(notice.Text, "Codex 账号限额已触发") {
		t.Fatalf("限额拒绝提示 = %#v", notice)
	}

	// account/rateLimits/read 响应更新限额；读取失败时不影响会话。
	readSession, readEvents := newTestSession(AgentCodex)
	buffer := &lockedTestBuffer{}
	readSession.process = &process{stdin: buffer}
	readSession.sessionRef = "thread-main"
	done := make(chan struct{})
	go func() {
		readSession.refreshCodexRateLimits()
		close(done)
	}()
	requestID := waitForRPCRequestID(t, buffer, "account/rateLimits/read")
	response := `{"id":` + requestID + `,"result":{"rateLimits":{"primary":{"usedPercent":12,"resetsAt":1798000001}}}}`
	readSession.handleCodexLine([]byte(response))
	<-done
	readData, ok := findUsageEvent(t, *readEvents)
	if !ok || len(readData.Limits) != 1 || *readData.Limits[0].UsedPercent != 12 || readData.Limits[0].ResetsAt == nil || *readData.Limits[0].ResetsAt != 1798000001 {
		t.Fatalf("读取限额结果 = %#v", readData)
	}

	failSession, failEvents := newTestSession(AgentCodex)
	failSession.sessionRef = "thread-main"
	failSession.refreshCodexRateLimits()
	if _, ok := findUsageEvent(t, *failEvents); ok {
		t.Fatalf("读取失败时不应推送用量事件")
	}
}

type lockedTestBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedTestBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedTestBuffer) Close() error {
	return nil
}

func (b *lockedTestBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func waitForRPCRequestID(t *testing.T, buffer *lockedTestBuffer, method string) string {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		for _, line := range strings.Split(buffer.String(), "\n") {
			if !strings.Contains(line, `"method":"`+method+`"`) {
				continue
			}
			var message struct {
				ID json.RawMessage `json:"id"`
			}
			if json.Unmarshal([]byte(line), &message) == nil && len(message.ID) > 0 {
				return string(message.ID)
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("等待 RPC 请求 %s 超时，输出: %s", method, buffer.String())
	return ""
}

func TestCodexModelNotices(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "model/rerouted", map[string]any{
		"threadId": "thread-main", "fromModel": "gpt-a", "toModel": "gpt-b", "reason": "highRiskCyberActivity",
	})
	notice, ok := findNoticeEvent(t, *events, "model-rerouted")
	if !ok || !strings.Contains(notice.Text, "gpt-a") || !strings.Contains(notice.Text, "gpt-b") || notice.Details != "highRiskCyberActivity" {
		t.Fatalf("模型路由提示 = %#v", notice)
	}

	notifyFakeCodex(session, "model/verification", map[string]any{"threadId": "thread-main", "verifications": []string{"trustedAccessForCyber"}})
	if notice, ok := findNoticeEvent(t, *events, "model-verification"); !ok || !strings.Contains(notice.Text, "trustedAccessForCyber") {
		t.Fatalf("模型验证提示 = %#v", notice)
	}

	notifyFakeCodex(session, "model/safetyBuffering/updated", map[string]any{
		"threadId": "thread-main", "model": "gpt-a", "reasons": []string{"cyber"}, "showBufferingUi": true,
	})
	if notice, ok := findNoticeEvent(t, *events, "model-safety"); !ok || !strings.Contains(notice.Text, "cyber") {
		t.Fatalf("安全缓冲提示 = %#v", notice)
	}

	notifyFakeCodex(session, "warning", map[string]any{"message": "磁盘空间不足"})
	if notice, ok := findNoticeEvent(t, *events, "warning"); !ok || notice.Text != "磁盘空间不足" || notice.Level != "warning" {
		t.Fatalf("警告提示 = %#v", notice)
	}

	notifyFakeCodex(session, "configWarning", map[string]any{"summary": "配置项已弃用", "details": "请更新", "path": "/tmp/config.toml"})
	if notice, ok := findNoticeEvent(t, *events, "config-warning"); !ok || !strings.Contains(notice.Details, "/tmp/config.toml") {
		t.Fatalf("配置警告 = %#v", notice)
	}

	notifyFakeCodex(session, "deprecationNotice", map[string]any{"summary": "旧功能将移除", "details": "迁移说明"})
	if notice, ok := findNoticeEvent(t, *events, "deprecation"); !ok || notice.Level != "info" || notice.Text != "旧功能将移除" {
		t.Fatalf("弃用提示 = %#v", notice)
	}

	before := session.badLines
	notifyFakeCodex(session, "warning", map[string]any{"message": ""})
	notifyFakeCodex(session, "model/rerouted", map[string]any{"threadId": "thread-main"})
	if session.badLines != before {
		t.Fatalf("空提示不应计入坏行: badLines=%d", session.badLines)
	}
}
