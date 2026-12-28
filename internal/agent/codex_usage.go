package agent

import (
	"encoding/json"
	"fmt"
	"strings"
)

type codexTokenBreakdown struct {
	InputTokens           *int64 `json:"inputTokens"`
	OutputTokens          *int64 `json:"outputTokens"`
	CachedInputTokens     *int64 `json:"cachedInputTokens"`
	ReasoningOutputTokens *int64 `json:"reasoningOutputTokens"`
	CacheWriteInputTokens *int64 `json:"cacheWriteInputTokens"`
	TotalTokens           *int64 `json:"totalTokens"`
}

func mapCodexTokenBreakdown(raw *codexTokenBreakdown) *TokenUsageBreakdown {
	if raw == nil {
		return nil
	}
	result := &TokenUsageBreakdown{
		InputTokens:              raw.InputTokens,
		OutputTokens:             raw.OutputTokens,
		CachedInputTokens:        raw.CachedInputTokens,
		ReasoningTokens:          raw.ReasoningOutputTokens,
		CacheCreationInputTokens: raw.CacheWriteInputTokens,
		TotalTokens:              raw.TotalTokens,
	}
	if result.InputTokens == nil && result.OutputTokens == nil && result.CachedInputTokens == nil &&
		result.ReasoningTokens == nil && result.CacheCreationInputTokens == nil && result.TotalTokens == nil {
		return nil
	}
	return result
}

// handleCodexTokenUsage 处理 Codex 线程用量通知，并推导上下文占用。
func (session *Session) handleCodexTokenUsage(params json.RawMessage) {
	var message struct {
		TokenUsage *struct {
			Last               *codexTokenBreakdown `json:"last"`
			Total              *codexTokenBreakdown `json:"total"`
			ModelContextWindow *int64               `json:"modelContextWindow"`
		} `json:"tokenUsage"`
	}
	if json.Unmarshal(params, &message) != nil || message.TokenUsage == nil {
		return
	}
	data := UsageData{
		Source:     "codex",
		Last:       mapCodexTokenBreakdown(message.TokenUsage.Last),
		Total:      mapCodexTokenBreakdown(message.TokenUsage.Total),
		ContextMax: message.TokenUsage.ModelContextWindow,
	}
	if data.Last != nil {
		data.ContextUsed = data.Last.TotalTokens
	}
	if data.ContextUsed != nil && data.ContextMax != nil && *data.ContextMax > 0 {
		data.ContextPercentage = usageFloatPtr(float64(*data.ContextUsed) / float64(*data.ContextMax) * 100)
	}
	if data.Last == nil && data.Total == nil && data.ContextMax == nil {
		return
	}
	session.emit(EventUsage, data)
}

type codexRateLimitWindow struct {
	UsedPercent        int    `json:"usedPercent"`
	WindowDurationMins *int64 `json:"windowDurationMins"`
	ResetsAt           *int64 `json:"resetsAt"`
}

type codexRateLimitSnapshot struct {
	Primary              *codexRateLimitWindow `json:"primary"`
	Secondary            *codexRateLimitWindow `json:"secondary"`
	PlanType             *string               `json:"planType"`
	LimitID              *string               `json:"limitId"`
	LimitName            *string               `json:"limitName"`
	RateLimitReachedType *string               `json:"rateLimitReachedType"`
	SpendControlReached  *bool                 `json:"spendControlReached"`
}

// mergeCodexRateLimits 按 schema 的稀疏更新规则合并限额快照，nil 字段保留旧值。
func mergeCodexRateLimits(current, incoming *codexRateLimitSnapshot) *codexRateLimitSnapshot {
	if incoming == nil {
		return current
	}
	if current == nil {
		copied := *incoming
		return &copied
	}
	merged := *current
	if incoming.Primary != nil {
		copied := *incoming.Primary
		merged.Primary = &copied
	}
	if incoming.Secondary != nil {
		copied := *incoming.Secondary
		merged.Secondary = &copied
	}
	if incoming.PlanType != nil {
		merged.PlanType = incoming.PlanType
	}
	if incoming.LimitID != nil {
		merged.LimitID = incoming.LimitID
	}
	if incoming.LimitName != nil {
		merged.LimitName = incoming.LimitName
	}
	if incoming.RateLimitReachedType != nil {
		merged.RateLimitReachedType = incoming.RateLimitReachedType
	}
	if incoming.SpendControlReached != nil {
		merged.SpendControlReached = incoming.SpendControlReached
	}
	return &merged
}

// handleCodexRateLimitsUpdate 处理账号限额更新通知。
func (session *Session) handleCodexRateLimitsUpdate(params json.RawMessage) {
	var message struct {
		RateLimits *codexRateLimitSnapshot `json:"rateLimits"`
	}
	if json.Unmarshal(params, &message) != nil || message.RateLimits == nil {
		return
	}
	session.applyCodexRateLimits(message.RateLimits)
}

// refreshCodexRateLimits 在会话就绪后非阻塞读取一次账号限额快照，失败忽略。
func (session *Session) refreshCodexRateLimits() {
	session.mu.Lock()
	threadID := session.sessionRef
	session.mu.Unlock()
	params := map[string]any{}
	if threadID != "" {
		params["threadId"] = threadID
	}
	result, err := session.rpcRequest("account/rateLimits/read", params, handshakeTimeout)
	if err != nil {
		return
	}
	var message struct {
		RateLimits *codexRateLimitSnapshot `json:"rateLimits"`
	}
	if json.Unmarshal(result, &message) != nil || message.RateLimits == nil {
		return
	}
	session.applyCodexRateLimits(message.RateLimits)
}

// applyCodexRateLimits 合并限额快照并推送限额条目与拒绝提示。
func (session *Session) applyCodexRateLimits(incoming *codexRateLimitSnapshot) {
	session.mu.Lock()
	merged := mergeCodexRateLimits(session.codexRateLimits, incoming)
	session.codexRateLimits = merged
	session.mu.Unlock()
	if merged == nil {
		return
	}
	name := ""
	if merged.LimitName != nil {
		name = strings.TrimSpace(*merged.LimitName)
	}
	if name == "" && merged.LimitID != nil {
		name = strings.TrimSpace(*merged.LimitID)
	}
	reached := merged.RateLimitReachedType != nil && strings.TrimSpace(*merged.RateLimitReachedType) != ""
	if merged.SpendControlReached != nil && *merged.SpendControlReached {
		reached = true
	}
	limits := make([]RateLimitEntry, 0, 2)
	appendWindow := func(scope string, window *codexRateLimitWindow) {
		if window == nil {
			return
		}
		status := "allowed"
		if reached {
			status = "reached"
		}
		limits = append(limits, RateLimitEntry{
			Kind: "codex", Scope: scope, Name: name,
			UsedPercent: usageFloatPtr(float64(window.UsedPercent)), WindowDurationMins: window.WindowDurationMins,
			ResetsAt: window.ResetsAt, Status: status,
		})
	}
	appendWindow("primary", merged.Primary)
	appendWindow("secondary", merged.Secondary)
	if len(limits) > 0 {
		session.emit(EventUsage, UsageData{Source: "codex", Limits: limits})
	}
	if merged.RateLimitReachedType != nil && strings.TrimSpace(*merged.RateLimitReachedType) != "" {
		reason := strings.TrimSpace(*merged.RateLimitReachedType)
		text := "Codex 账号限额已触发"
		if name != "" {
			text = fmt.Sprintf("Codex 账号限额已触发（%s）", name)
		}
		session.emit(EventNotice, NoticeEventData{
			Kind: "rate-limit", Level: "error", Text: text, Details: reason,
			Key: "rate-limit:codex:" + name + ":" + reason,
		})
	} else if merged.SpendControlReached != nil && *merged.SpendControlReached {
		session.emit(EventNotice, NoticeEventData{
			Kind: "rate-limit", Level: "error", Text: "Codex 已达到消费限额",
			Key: "rate-limit:codex:spend-control:" + name,
		})
	}
}

func (session *Session) handleCodexModelRerouted(params json.RawMessage) {
	var message struct {
		FromModel string `json:"fromModel"`
		ToModel   string `json:"toModel"`
		Reason    string `json:"reason"`
	}
	if json.Unmarshal(params, &message) != nil || (message.FromModel == "" && message.ToModel == "") {
		return
	}
	text := "模型已切换"
	switch {
	case message.FromModel != "" && message.ToModel != "":
		text = fmt.Sprintf("模型已由 %s 切换为 %s", message.FromModel, message.ToModel)
	case message.ToModel != "":
		text = "模型已切换为 " + message.ToModel
	case message.FromModel != "":
		text = "模型已由 " + message.FromModel + " 切换"
	}
	details := message.Reason
	if details == "" && message.ToModel != "" {
		details = "新模型：" + message.ToModel
	}
	session.emit(EventNotice, NoticeEventData{
		Kind: "model-rerouted", Level: "warning", Text: text, Details: details,
		Key: "model-rerouted:" + message.FromModel + ":" + message.ToModel + ":" + message.Reason,
	})
}

func (session *Session) handleCodexModelVerification(params json.RawMessage) {
	var message struct {
		Verifications []string `json:"verifications"`
	}
	if json.Unmarshal(params, &message) != nil || len(message.Verifications) == 0 {
		return
	}
	filtered := make([]string, 0, len(message.Verifications))
	for _, value := range message.Verifications {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			filtered = append(filtered, trimmed)
		}
	}
	if len(filtered) == 0 {
		return
	}
	joined := strings.Join(filtered, "、")
	session.emit(EventNotice, NoticeEventData{
		Kind: "model-verification", Level: "warning", Text: "模型要求额外验证：" + joined,
		Key: "model-verification:" + strings.Join(filtered, ","),
	})
}

func (session *Session) handleCodexModelSafetyBuffering(params json.RawMessage) {
	var message struct {
		Model           string   `json:"model"`
		Reasons         []string `json:"reasons"`
		ShowBufferingUI bool     `json:"showBufferingUi"`
		FasterModel     *string  `json:"fasterModel"`
	}
	if json.Unmarshal(params, &message) != nil {
		return
	}
	if !message.ShowBufferingUI && len(message.Reasons) == 0 {
		return
	}
	text := "模型正在进行安全缓冲"
	if len(message.Reasons) > 0 {
		text = "模型安全缓冲：" + strings.Join(message.Reasons, "、")
	}
	details := make([]string, 0, 2)
	if message.Model != "" {
		details = append(details, "模型："+message.Model)
	}
	if message.FasterModel != nil && strings.TrimSpace(*message.FasterModel) != "" {
		details = append(details, "快速模型："+strings.TrimSpace(*message.FasterModel))
	}
	session.emit(EventNotice, NoticeEventData{
		Kind: "model-safety", Level: "warning", Text: text, Details: strings.Join(details, "；"),
		Key: "model-safety:" + message.Model + ":" + strings.Join(message.Reasons, ","),
	})
}

func (session *Session) handleCodexWarning(params json.RawMessage) {
	var message struct {
		Message string `json:"message"`
	}
	if json.Unmarshal(params, &message) != nil {
		return
	}
	text := strings.TrimSpace(message.Message)
	if text == "" {
		return
	}
	session.emit(EventNotice, NoticeEventData{Kind: "warning", Level: "warning", Text: text, Key: "warning:" + text})
}

func (session *Session) handleCodexConfigWarning(params json.RawMessage) {
	var message struct {
		Summary string `json:"summary"`
		Details string `json:"details"`
		Path    string `json:"path"`
	}
	if json.Unmarshal(params, &message) != nil {
		return
	}
	summary := strings.TrimSpace(message.Summary)
	if summary == "" {
		return
	}
	path := strings.TrimSpace(message.Path)
	details := strings.TrimSpace(message.Details)
	if path != "" {
		if details != "" {
			details = path + "：" + details
		} else {
			details = path
		}
	}
	session.emit(EventNotice, NoticeEventData{
		Kind: "config-warning", Level: "warning", Text: summary, Details: details,
		Key: "config-warning:" + summary + ":" + path,
	})
}

func (session *Session) handleCodexDeprecationNotice(params json.RawMessage) {
	var message struct {
		Summary string `json:"summary"`
		Details string `json:"details"`
	}
	if json.Unmarshal(params, &message) != nil {
		return
	}
	summary := strings.TrimSpace(message.Summary)
	if summary == "" {
		return
	}
	session.emit(EventNotice, NoticeEventData{
		Kind: "deprecation", Level: "info", Text: summary, Details: strings.TrimSpace(message.Details),
		Key: "deprecation:" + summary,
	})
}
