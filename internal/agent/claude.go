package agent

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"taskai/internal/settings"
)

const (
	claudeTitleTimeout         = 30 * time.Second
	claudeTitleRetryDelay      = 3 * time.Second
	maxClaudeTitleRetries      = 5
	claudeThinkingEnableBudget = 32000
)

// claudeSideQuestionTimeout 是单次旁问等待答案的最长时间，测试中可缩短。
var claudeSideQuestionTimeout = 60 * time.Second

func (session *Session) startClaude() error {
	if err := session.ensureContextModeDir(); err != nil {
		return err
	}
	session.sessionRef = newSessionRef()
	if session.resumeRef != "" && session.forkRef == "" {
		session.sessionRef = session.resumeRef
	}
	if session.resumeRef != "" {
		// 旧会话记录可能含有延迟工具附件，恢复前清理，避免 CLI 重新生成工具新增块触发网关 502。
		_ = sanitizeClaudeTranscriptForResume(session.Directory, session.resumeRef)
	}
	if title := readClaudeSessionTitle(session.Directory, session.sessionRef); title != "" {
		session.mu.Lock()
		session.title = title
		session.titleResolved = true
		session.mu.Unlock()
	}
	// 恢复会话沿用原会话记录中的思考等级，不使用按代理保存的偏好。
	if session.resumeRef != "" && session.forkRef == "" && session.effort == "" {
		if effort := readClaudeSessionEffort(session.Directory, session.resumeRef); effort != "" {
			session.mu.Lock()
			if session.effort == "" {
				session.effort = effort
			}
			session.mu.Unlock()
		}
	}
	arguments := session.claudeArguments()
	started, err := startAgentProcess(session.executable(), session.Directory, arguments, session.agentProcessEnvironment())
	if err != nil {
		return err
	}
	session.process = started
	session.startPumps()

	// Older CLI versions may not answer initialize. The session still becomes
	// usable because commands are refreshed from system/init on each turn.
	_ = session.sendClaudeControl("initialize", map[string]any{
		"hooks":         map[string]any{},
		"sdkMcpServers": []any{},
	})
	// 明确思考等级在首个回合前通过控制请求应用，同时覆盖本机 effort 环境并开启思考；
	// 选择默认时不发送任何控制，完全沿用 CLI/用户自己的配置。
	session.mu.Lock()
	initialEffort := session.effort
	session.mu.Unlock()
	if initialEffort != "" {
		_ = session.sendClaudeEffortControl(newSessionRef(), initialEffort)
		_ = session.sendClaudeThinkingControl(newSessionRef(), initialEffort)
	}
	session.markReady()
	return nil
}

func (session *Session) claudeArguments() []string {
	arguments := []string{
		"-p",
		"--input-format", "stream-json",
		"--output-format", "stream-json",
		"--verbose",
		"--include-partial-messages",
		"--forward-subagent-text",
		"--permission-prompt-tool=stdio",
		"--allow-dangerously-skip-permissions",
		"--permission-mode", claudePermissionModeArgument(session.Mode),
	}
	// default 表示使用 CLI 默认模型，不作为具体模型名传入。
	if model := session.model; model != "" && model != "default" {
		arguments = append(arguments, "--model", model)
	}
	if session.forkRef != "" {
		arguments = append(arguments, "--resume", session.forkRef, "--fork-session", "--session-id", session.sessionRef)
	} else if session.resumeRef != "" {
		arguments = append(arguments, "--resume", session.resumeRef)
	} else {
		arguments = append(arguments, "--session-id", session.sessionRef)
	}
	// 禁用延迟工具搜索：恢复会话时 context-mode hook 会引导模型先调用 ToolSearch，
	// CLI 随后在对话中间插入 tool_addition 工具定义块，当前模型网关处理这类块会持续返回 502。
	// 通过内联 --settings 覆盖用户配置，让工具在会话开始时一次性提供。
	arguments = append(arguments, "--settings", `{"env":{"ENABLE_TOOL_SEARCH":"false"}}`)
	return append(arguments, "--add-dir", session.attachmentDir)
}

func claudePermissionModeArgument(mode settings.AgentChatPermissionMode) string {
	switch mode {
	case settings.AgentChatPermissionModeApproval:
		return "manual"
	case settings.AgentChatPermissionModeAcceptEdits:
		return "acceptEdits"
	case settings.AgentChatPermissionModePlan:
		return "plan"
	case settings.AgentChatPermissionModeDontAsk:
		return "dontAsk"
	case settings.AgentChatPermissionModeAuto:
		return "auto"
	default:
		return "bypassPermissions"
	}
}

func claudeControlPermissionMode(mode settings.AgentChatPermissionMode) string {
	switch mode {
	case settings.AgentChatPermissionModeApproval:
		return "default"
	case settings.AgentChatPermissionModeAcceptEdits:
		return "acceptEdits"
	case settings.AgentChatPermissionModePlan:
		return "plan"
	case settings.AgentChatPermissionModeDontAsk:
		return "dontAsk"
	case settings.AgentChatPermissionModeAuto:
		return "auto"
	default:
		return "bypassPermissions"
	}
}

func (session *Session) markReady() {
	session.mu.Lock()
	if session.state == StateStarting {
		session.state = StateIdle
	}
	state := session.state
	mode := string(session.Mode)
	sessionRef := session.sessionRef
	model := session.model
	effort := session.effort
	models := append([]ModelInfo(nil), session.models...)
	commands := append([]Command(nil), session.commands...)
	skills := append([]Skill(nil), session.skills...)
	session.mu.Unlock()
	session.emit(EventSessionReady, SessionReadyData{
		SessionRef: sessionRef,
		Mode:       mode,
		Model:      model,
		Models:     models,
		Commands:   commands,
		Skills:     skills,
		Effort:     effort,
	})
	session.emit(EventSessionState, SessionStateData{State: state, Mode: mode})
}

func (session *Session) sendClaude(parts []InputPart) error {
	content, err := session.claudeMessageContent(parts)
	if err != nil {
		return err
	}
	session.supersedeClaudeTitle()
	nativeID := newSessionRef()
	if err := session.writeClaudeUserMessage(content, nativeID, false); err != nil {
		return err
	}
	session.recordMessageLocator(parts, nativeID, false)
	// 标题生成基于首条用户消息，不必等待助手回复，避免首回合较慢时标题一直是占位。
	session.maybeRequestClaudeTitle()
	return nil
}

// supersedeClaudeTitle 把上一回合尚未返回的标题请求视为已取消，让本回合结束后重新请求。
func (session *Session) supersedeClaudeTitle() {
	session.mu.Lock()
	if session.claudeTitleRequest != "" {
		session.claudeTitleRequest = ""
		session.titleGenerating = false
	}
	session.claudeTitleRetries = 0
	session.mu.Unlock()
}

// steerClaude 在回合执行中把用户消息写入输入流。Claude CLI 默认在当前回合的下一个工具结果后读取，
// 如果当前回合已经结束，则作为下一回合处理。
func (session *Session) steerClaude(parts []InputPart) error {
	content, err := session.claudeMessageContent(parts)
	if err != nil {
		return err
	}
	id := newSessionRef()
	session.mu.Lock()
	session.pendingSteers++
	session.pendingSteerUUIDs[id] = true
	session.mu.Unlock()
	if err := session.writeClaudeUserMessage(content, id, true); err != nil {
		session.mu.Lock()
		delete(session.pendingSteerUUIDs, id)
		if session.pendingSteers > 0 {
			session.pendingSteers--
		}
		session.mu.Unlock()
		return err
	}
	session.recordMessageLocator(parts, id, true)
	return nil
}

func (session *Session) claudeMessageContent(parts []InputPart) ([]map[string]any, error) {
	content := make([]map[string]any, 0, len(parts))
	for _, part := range parts {
		switch part.Type {
		case "text":
			if part.Text != "" {
				content = append(content, map[string]any{"type": "text", "text": part.Text})
			}
		case "skill":
			if part.Name != "" {
				content = append(content, map[string]any{"type": "text", "text": "/" + part.Name})
			}
		case "attachment":
			attachment, err := session.attachmentContent(part.AttachmentID)
			if err != nil {
				return nil, err
			}
			session.mu.Lock()
			model := session.model
			session.mu.Unlock()
			block, err := claudeAttachmentBlock(attachment, model)
			if err != nil {
				return nil, err
			}
			content = append(content, block...)
		default:
			if part.Path != "" {
				content = append(content, map[string]any{"type": "text", "text": "附件：" + part.Path})
			}
		}
	}
	if len(content) == 0 {
		return nil, fmt.Errorf("消息内容不能为空")
	}
	return content, nil
}

func (session *Session) writeClaudeUserMessage(content []map[string]any, id string, steer bool) error {
	message := map[string]any{
		"type": "user",
		"message": map[string]any{
			"role":    "user",
			"content": content,
		},
		"uuid": id,
	}
	if steer {
		message["parent_tool_use_id"] = nil
		message["priority"] = "next"
		message["origin"] = map[string]any{"kind": "human"}
	}
	return session.writeJSON(message)
}

func (session *Session) sendClaudeControl(subtype string, payload map[string]any) error {
	return session.sendClaudeControlWithID(subtype, newSessionRef(), payload)
}

func (session *Session) sendClaudeControlWithID(subtype, requestID string, payload map[string]any) error {
	request := map[string]any{"subtype": subtype}
	for key, value := range payload {
		request[key] = value
	}
	return session.writeJSON(map[string]any{
		"type":       "control_request",
		"request_id": requestID,
		"request":    request,
	})
}

// readClaudeSessionTitle 读取 Claude 会话记录里已有的原生标题，优先 custom-title。
func readClaudeSessionTitle(directory, sessionRef string) string {
	source, err := findClaudeHistorySource(directory, sessionRef)
	if err != nil || len(source.files) == 0 {
		return ""
	}
	var aiTitle, customTitle string
	_ = scanHistoryLines(source.files[0], func(line []byte) error {
		var entry claudeHistoryLine
		if json.Unmarshal(line, &entry) != nil || entry.IsMeta || entry.IsSidechain {
			return nil
		}
		switch entry.Type {
		case "ai-title":
			if entry.AITitle != "" {
				aiTitle = entry.AITitle
			}
		case "custom-title":
			if entry.CustomTitle != "" {
				customTitle = entry.CustomTitle
			}
		}
		return nil
	})
	for _, candidate := range []string{customTitle, aiTitle} {
		if title := historyTitle(candidate); title != "" {
			return title
		}
	}
	return ""
}

// requestClaudeTitleAfterTurn 在每个回合结束后重置自动重试计数并请求标题。
func (session *Session) requestClaudeTitleAfterTurn() {
	session.mu.Lock()
	session.claudeTitleRetries = 0
	session.mu.Unlock()
	session.maybeRequestClaudeTitle()
}

// scheduleClaudeTitleRetry 在标题生成失败后延迟重试，避免临时接口错误导致标题一直停留在占位文案。
func (session *Session) scheduleClaudeTitleRetry() {
	session.mu.Lock()
	if session.closed || session.titleResolved || session.titleGenerating || session.claudeTitleRetries >= maxClaudeTitleRetries {
		session.mu.Unlock()
		return
	}
	session.claudeTitleRetries++
	done := session.done
	session.mu.Unlock()
	go func() {
		timer := time.NewTimer(claudeTitleRetryDelay)
		defer timer.Stop()
		select {
		case <-timer.C:
			session.maybeRequestClaudeTitle()
		case <-done:
		}
	}()
}

// claudeTitleDescription 构造 Claude 标题生成描述；CLI 对少于 10 个字符的描述直接返回空标题。
func claudeTitleDescription(message string) string {
	description := strings.TrimSpace(strings.ReplaceAll(message, "\n", " "))
	if description == "" {
		return "请根据当前会话内容生成标题"
	}
	if utf8.RuneCountInString(description) < 10 {
		description = "用户发送的消息内容：" + description
	}
	return description
}

// maybeRequestClaudeTitle 请求 Claude 自己生成会话标题。
func (session *Session) maybeRequestClaudeTitle() {
	session.mu.Lock()
	if session.closed || session.titleResolved {
		session.mu.Unlock()
		return
	}
	if session.titleGenerating && time.Since(session.claudeTitleSentAt) < claudeTitleTimeout {
		session.mu.Unlock()
		return
	}
	description := claudeTitleDescription(session.firstMessage)
	requestID := newSessionRef()
	if session.claudeTitleRequests == nil {
		session.claudeTitleRequests = make(map[string]bool)
	}
	session.claudeTitleRequests[requestID] = true
	session.titleGenerating = true
	session.claudeTitleRequest = requestID
	session.claudeTitleSentAt = time.Now()
	session.mu.Unlock()

	if err := session.sendClaudeControlWithID("generate_session_title", requestID, map[string]any{
		"description": description,
		"persist":     true,
	}); err != nil {
		session.mu.Lock()
		delete(session.claudeTitleRequests, requestID)
		if session.claudeTitleRequest == requestID {
			session.titleGenerating = false
			session.claudeTitleRequest = ""
		}
		session.mu.Unlock()
	}
}

// AskSideQuestion 在 Claude 会话上发起旁问，不写入主会话记录，也不影响当前回合。
func (session *Session) AskSideQuestion(question string, history []SideQuestionTurn) (string, error) {
	question = strings.TrimSpace(question)
	if question == "" {
		return "", errors.New("旁问内容不能为空")
	}
	session.mu.Lock()
	if session.closed || session.state == StateExited {
		session.mu.Unlock()
		return "", ErrSessionExited
	}
	if session.pendingSideQuestions == nil {
		session.pendingSideQuestions = make(map[string]chan sideQuestionResult)
	}
	requestID := newSessionRef()
	resultCh := make(chan sideQuestionResult, 1)
	session.pendingSideQuestions[requestID] = resultCh
	session.mu.Unlock()

	if history == nil {
		history = []SideQuestionTurn{}
	}
	if err := session.sendClaudeControlWithID("side_question", requestID, map[string]any{
		"question": question,
		"history":  history,
	}); err != nil {
		session.mu.Lock()
		delete(session.pendingSideQuestions, requestID)
		session.mu.Unlock()
		return "", err
	}
	timer := time.NewTimer(claudeSideQuestionTimeout)
	defer timer.Stop()
	select {
	case result := <-resultCh:
		return result.answer, result.err
	case <-timer.C:
		session.mu.Lock()
		if _, found := session.pendingSideQuestions[requestID]; found {
			// 保留空占位以忽略超时后迟到的响应。
			session.pendingSideQuestions[requestID] = nil
		}
		session.mu.Unlock()
		return "", errors.New("旁问超时")
	case <-session.done:
		session.mu.Lock()
		delete(session.pendingSideQuestions, requestID)
		session.mu.Unlock()
		return "", ErrSessionExited
	}
}

func (session *Session) sendClaudeInterrupt() error {
	return session.sendClaudeControl("interrupt", nil)
}

func (session *Session) sendClaudePermissionMode(requestID string, mode settings.AgentChatPermissionMode) error {
	return session.sendClaudeControlWithID("set_permission_mode", requestID, map[string]any{
		"mode": claudeControlPermissionMode(mode),
	})
}

// respondClaudeControlError 回复 Claude 控制请求处理失败。
func (session *Session) respondClaudeControlError(requestID, message string) error {
	return session.writeJSON(map[string]any{
		"type": "control_response",
		"response": map[string]any{
			"subtype":    "error",
			"request_id": requestID,
			"error":      message,
		},
	})
}

// respondClaudeApproval 回复 Claude can_use_tool 审批请求。
func (session *Session) respondClaudeApproval(requestID string, pending pendingApproval, decision ApprovalDecision) error {
	if decision == DecisionPlanApproveAuto || decision == DecisionPlanApproveManual || decision == DecisionPlanContinue {
		if pending.Kind != "plan" {
			return errors.New("计划审批决策仅适用于计划审批请求")
		}
		return session.respondClaudePlanApproval(requestID, pending, decision)
	}
	response := map[string]any{}
	switch decision {
	case DecisionAllowOnce:
		response["behavior"] = "allow"
		if len(pending.Input) > 0 {
			response["updatedInput"] = pending.Input
		}
	case DecisionAllowSession:
		// 仅按 CLI 给出的建议规则生成会话范围权限，不再按工具名整体放行。
		if !pending.AllowSession || len(pending.Suggestions) == 0 {
			return errors.New("当前审批请求没有可用的始终允许规则")
		}
		updated, err := claudeSessionPermissionUpdates(pending.Suggestions)
		if err != nil {
			return err
		}
		response["behavior"] = "allow"
		if len(pending.Input) > 0 {
			response["updatedInput"] = pending.Input
		}
		response["updatedPermissions"] = updated
	case DecisionDeny:
		response["behavior"] = "deny"
		response["message"] = "用户拒绝了此操作"
		response["interrupt"] = false
	case DecisionDenyInterrupt:
		response["behavior"] = "deny"
		response["message"] = "用户拒绝了此操作并中断回合"
		response["interrupt"] = true
	default:
		return fmt.Errorf("不支持的审批决定: %q", decision)
	}
	return session.writeClaudeControlResult(requestID, response)
}

// writeClaudeControlResult 写入成功控制响应。
func (session *Session) writeClaudeControlResult(requestID string, response map[string]any) error {
	return session.writeJSON(map[string]any{
		"type": "control_response",
		"response": map[string]any{
			"subtype":    "success",
			"request_id": requestID,
			"response":   response,
		},
	})
}

// claudeSessionPermissionUpdates 把 CLI 建议规则复制为会话范围权限更新。
func claudeSessionPermissionUpdates(suggestions []json.RawMessage) ([]map[string]any, error) {
	updates := make([]map[string]any, 0, len(suggestions))
	for _, raw := range suggestions {
		var suggestion map[string]any
		if err := json.Unmarshal(raw, &suggestion); err != nil {
			return nil, fmt.Errorf("解析审批建议失败: %w", err)
		}
		if len(suggestion) == 0 {
			continue
		}
		// 目标范围一律改为 session，避免写入 localSettings 等持久化位置。
		suggestion["destination"] = "session"
		updates = append(updates, suggestion)
	}
	if len(updates) == 0 {
		return nil, errors.New("当前审批请求没有可用的始终允许规则")
	}
	return updates, nil
}

// respondClaudePlanApproval 处理 Claude 计划审批的三个决策。
func (session *Session) respondClaudePlanApproval(requestID string, pending pendingApproval, decision ApprovalDecision) error {
	if decision == DecisionPlanContinue {
		return session.writeClaudeControlResult(requestID, map[string]any{
			"behavior":  "deny",
			"message":   "请继续完善计划",
			"interrupt": false,
		})
	}
	response := map[string]any{"behavior": "allow"}
	if len(pending.Input) > 0 {
		response["updatedInput"] = pending.Input
	}
	// 先允许退出计划模式，再切换权限模式；模式切换失败不回滚已批准的工具调用。
	if err := session.writeClaudeControlResult(requestID, response); err != nil {
		return err
	}
	nextMode := settings.AgentChatPermissionModeAcceptEdits
	if decision == DecisionPlanApproveManual {
		nextMode = settings.AgentChatPermissionModeApproval
	}
	if err := session.SetMode(nextMode); err != nil {
		session.emit(EventNotice, NoticeEventData{
			Kind: "permission-mode", Level: "error", Text: "切换权限模式失败：" + err.Error(),
			Details: err.Error(), Key: "permission-mode:plan:" + requestID,
		})
	}
	return nil
}

func (session *Session) respondClaudeQuestion(pending pendingApproval, answers []QuestionAnswer) error {
	var input map[string]json.RawMessage
	if err := json.Unmarshal(pending.Input, &input); err != nil {
		return fmt.Errorf("解析问题输入失败: %w", err)
	}
	answerMap := make(map[string]string, len(answers))
	for _, answer := range answers {
		value := strings.Join(answer.Answers, ", ")
		if strings.TrimSpace(value) == "" {
			value = "[No preference]"
		}
		answerMap[answer.QuestionID] = value
	}
	var questionInput struct {
		Questions []struct {
			Question string `json:"question"`
		} `json:"questions"`
	}
	_ = json.Unmarshal(pending.Input, &questionInput)
	for _, question := range questionInput.Questions {
		if _, found := answerMap[question.Question]; !found {
			answerMap[question.Question] = "[No preference]"
		}
	}
	encodedAnswers, err := json.Marshal(answerMap)
	if err != nil {
		return err
	}
	input["answers"] = encodedAnswers
	updatedInput, err := json.Marshal(input)
	if err != nil {
		return err
	}
	return session.writeJSON(map[string]any{
		"type": "control_response",
		"response": map[string]any{
			"subtype":    "success",
			"request_id": pending.RequestID,
			"response": map[string]any{
				"behavior":     "allow",
				"updatedInput": json.RawMessage(updatedInput),
			},
		},
	})
}

func claudeQuestions(raw json.RawMessage) []Question {
	var input struct {
		Questions []struct {
			Question    string `json:"question"`
			Header      string `json:"header"`
			MultiSelect bool   `json:"multiSelect"`
			Options     []struct {
				Label       string `json:"label"`
				Description string `json:"description"`
			} `json:"options"`
		} `json:"questions"`
	}
	if err := json.Unmarshal(raw, &input); err != nil {
		return nil
	}
	questions := make([]Question, 0, len(input.Questions))
	for index, question := range input.Questions {
		questionID := strings.TrimSpace(question.Question)
		if questionID == "" {
			questionID = fmt.Sprintf("question-%d", index)
		}
		options := make([]string, 0, len(question.Options))
		descriptions := make([]string, 0, len(question.Options))
		for _, option := range question.Options {
			options = append(options, option.Label)
			descriptions = append(descriptions, option.Description)
		}
		questions = append(questions, Question{
			ID: questionID, Header: question.Header, Question: question.Question,
			Options: options, OptionDescriptions: descriptions, MultiSelect: question.MultiSelect,
		})
	}
	return questions
}

func (session *Session) handleClaudeLine(line []byte) {
	var envelope struct {
		Type      string `json:"type"`
		Subtype   string `json:"subtype"`
		SessionID string `json:"session_id"`
	}
	if err := json.Unmarshal(line, &envelope); err != nil {
		session.noteBadLine(err)
		return
	}
	session.noteGoodLine()
	switch envelope.Type {
	case "system":
		switch envelope.Subtype {
		case "init":
			session.handleClaudeInit(line)
		case "api_error", "api_retry":
			session.handleClaudeAPIError(line)
		case "status":
			session.handleClaudeStatus(line)
		case "compact_boundary":
			session.handleClaudeCompactBoundary(line)
		case "commands_changed":
			session.handleClaudeCommandsChanged(line)
		case "model_refusal_fallback":
			session.handleClaudeModelRefusal(line, true)
		case "model_refusal_no_fallback":
			session.handleClaudeModelRefusal(line, false)
		case "task_started":
			session.handleClaudeTaskStarted(line)
		case "task_progress":
			session.handleClaudeTaskProgress(line)
		case "task_updated":
			session.handleClaudeTaskUpdated(line)
		case "task_notification":
			session.handleClaudeTaskNotification(line)
		case "background_tasks_changed":
			session.handleClaudeBackgroundTasksChanged(line)
		case "permission_denied":
			session.handleClaudePermissionDenied(line)
		}
	case "stream_event":
		session.handleClaudeStreamEvent(line)
	case "assistant":
		session.handleClaudeAssistant(line)
	case "user":
		session.handleClaudeToolResult(line)
	case "result":
		session.handleClaudeResult(line)
	case "control_request":
		session.handleClaudeControlRequest(line)
	case "control_response":
		session.handleClaudeControlResponse(line)
	case "command_lifecycle":
		session.handleClaudeCommandLifecycle(line)
	case "conversation_reset":
		session.handleClaudeConversationReset(line)
	case "rate_limit_event":
		session.handleClaudeRateLimitEvent(line)
	case "tool_progress":
		session.handleClaudeToolProgress(line)
	}
}

// handleClaudeRateLimitEvent 把 Claude 限流事件转换为限额条目与提示。
func (session *Session) handleClaudeRateLimitEvent(line []byte) {
	var message struct {
		RateLimitInfo *struct {
			Status      string   `json:"status"`
			ResetsAt    *float64 `json:"resetsAt"`
			Utilization *float64 `json:"utilization"`
			ErrorCode   string   `json:"errorCode"`
		} `json:"rate_limit_info"`
	}
	if err := json.Unmarshal(line, &message); err != nil || message.RateLimitInfo == nil {
		return
	}
	info := message.RateLimitInfo
	status := strings.TrimSpace(info.Status)
	if status == "" {
		return
	}
	entry := RateLimitEntry{Kind: "claude", Scope: "claude", Name: status, Status: status}
	if info.Utilization != nil {
		used := *info.Utilization
		if used <= 1 {
			used *= 100
		}
		entry.UsedPercent = usageFloatPtr(used)
	}
	if info.ResetsAt != nil {
		entry.ResetsAt = usageInt64Ptr(int64(*info.ResetsAt))
	}
	session.emit(EventUsage, UsageData{Source: "claude", Limits: []RateLimitEntry{entry}})
	switch status {
	case "allowed_warning":
		session.emit(EventNotice, NoticeEventData{
			Kind: "rate-limit", Level: "warning", Text: "Claude 用量接近上限",
			Key: "rate-limit:claude:" + status,
		})
	case "rejected":
		text := "Claude 请求被限流"
		if info.ErrorCode == "credits_required" {
			text = "Claude 额度已用尽，需要购买使用额度"
		}
		session.emit(EventNotice, NoticeEventData{
			Kind: "rate-limit", Level: "error", Text: text,
			Details: info.ErrorCode, Key: "rate-limit:claude:" + status + ":" + info.ErrorCode,
		})
	}
}

// handleClaudeModelRefusal 把模型拒绝后的回退或未回退状态转为提示。
func (session *Session) handleClaudeModelRefusal(line []byte, fallback bool) {
	var message struct {
		OriginalModel string `json:"original_model"`
		FallbackModel string `json:"fallback_model"`
		Model         string `json:"model"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		return
	}
	original := strings.TrimSpace(message.OriginalModel)
	if original == "" {
		original = strings.TrimSpace(message.Model)
	}
	fallbackModel := strings.TrimSpace(message.FallbackModel)
	notice := NoticeEventData{Kind: "model-rerouted", Level: "warning"}
	if fallback {
		if fallbackModel != "" {
			notice.Text = fmt.Sprintf("模型 %s 拒绝了请求，已切换到 %s 重试", original, fallbackModel)
		} else {
			notice.Text = "模型拒绝了请求，已切换到备用模型重试"
		}
		notice.Key = "model-refusal:" + original + ":" + fallbackModel
	} else {
		if original != "" {
			notice.Text = fmt.Sprintf("模型 %s 拒绝了请求，且没有配置备用模型", original)
		} else {
			notice.Text = "模型拒绝了请求，且没有配置备用模型"
		}
		notice.Key = "model-refusal:" + original + ":none"
	}
	if original != "" {
		notice.Details = "原始模型：" + original
	}
	session.emit(EventNotice, notice)
}

// handleClaudeConversationReset 处理 Claude 会话重置（例如 /clear），
// 更新会话引用并清除与旧对话绑定的缓存状态。
func (session *Session) handleClaudeConversationReset(line []byte) {
	var message struct {
		NewConversationID string `json:"new_conversation_id"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		return
	}
	newRef := strings.TrimSpace(message.NewConversationID)
	if newRef == "" {
		return
	}
	session.mu.Lock()
	session.sessionRef = newRef
	session.title = ""
	session.titleResolved = false
	session.titleGenerating = false
	session.claudeTitleRequest = ""
	session.claudeTitleRequests = make(map[string]bool)
	session.claudeTitleRetries = 0
	session.messageLocators = make(map[string]messageLocator)
	session.pendingSteerUUIDs = make(map[string]bool)
	session.pendingSteers = 0
	session.questionToolUses = make(map[string]bool)
	model := session.model
	models := append([]ModelInfo(nil), session.models...)
	commands := append([]Command(nil), session.commands...)
	skills := append([]Skill(nil), session.skills...)
	effort := session.effort
	mode := string(session.Mode)
	state := session.state
	session.mu.Unlock()

	if session.timeline != nil {
		session.timeline.Reset()
	}
	session.resetClaudePlan()
	if tracker := session.claudeTaskTracker(); tracker.ClearFinished() {
		session.emitTasks(tracker)
	}
	session.emit(EventSessionTitle, SessionTitleData{Title: ""})
	session.emit(EventUsage, UsageData{Source: "claude", Reset: true})
	session.emit(EventSessionReady, SessionReadyData{
		Model: model, Models: models, SessionRef: newRef, Mode: mode, Commands: commands, Skills: skills, Effort: effort,
	})
	session.emit(EventSessionState, SessionStateData{State: state, Mode: mode})
}

// handleClaudeStatus 处理 Claude 上下文压缩状态。
func (session *Session) handleClaudeStatus(line []byte) {
	var message struct {
		Status        string `json:"status"`
		CompactResult string `json:"compact_result"`
		CompactError  string `json:"compact_error"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		return
	}
	switch {
	case message.Status == "compacting":
		session.emit(EventCompaction, CompactionEventData{State: "started"})
	case message.Status == "" && message.CompactResult == "success":
		// 压缩边界由 compact_boundary 事件表示，这里只清除进行中状态。
		session.emit(EventCompaction, CompactionEventData{State: "idle"})
	case message.Status == "" && message.CompactResult == "failed":
		reason := strings.TrimSpace(message.CompactError)
		if reason == "" {
			reason = "上下文压缩失败"
		}
		session.emit(EventCompaction, CompactionEventData{State: "failed", Error: reason})
	}
}

// handleClaudeCompactBoundary 处理 Claude 压缩完成边界。
func (session *Session) handleClaudeCompactBoundary(line []byte) {
	var message struct {
		CompactMetadata *struct {
			Trigger   string `json:"trigger"`
			PreTokens *int   `json:"pre_tokens"`
		} `json:"compact_metadata"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		return
	}
	data := CompactionEventData{State: "completed"}
	if message.CompactMetadata != nil {
		data.Trigger = message.CompactMetadata.Trigger
		data.PreTokens = message.CompactMetadata.PreTokens
	}
	session.emit(EventCompaction, data)
}

// handleClaudeCommandsChanged 处理 Claude 命令列表变更并推送最新命令。
func (session *Session) handleClaudeCommandsChanged(line []byte) {
	var message struct {
		Commands []struct {
			Name         string `json:"name"`
			Description  string `json:"description"`
			ArgumentHint string `json:"argumentHint"`
			Builtin      bool   `json:"builtin"`
		} `json:"commands"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		return
	}
	session.mu.Lock()
	existing := make(map[string]Command, len(session.commands))
	for _, command := range session.commands {
		existing[command.Name] = command
	}
	commands := make([]Command, 0, len(message.Commands))
	for _, raw := range message.Commands {
		name := strings.TrimSpace(raw.Name)
		if name == "" {
			continue
		}
		command := Command{Name: name, Description: raw.Description, ArgumentHint: raw.ArgumentHint, Builtin: raw.Builtin, Kind: "command"}
		if previous, ok := existing[name]; ok {
			if command.Description == "" {
				command.Description = previous.Description
			}
			if command.ArgumentHint == "" {
				command.ArgumentHint = previous.ArgumentHint
			}
			if !command.Builtin {
				command.Builtin = previous.Builtin
			}
			if previous.Kind == "skill" {
				command.Kind = "skill"
			}
		}
		commands = append(commands, command)
	}
	session.commands = commands
	skills := append([]Skill(nil), session.skills...)
	models := append([]ModelInfo(nil), session.models...)
	model := session.model
	effort := session.effort
	session.mu.Unlock()
	session.emit(EventCommandsUpdated, CommandsEventData{
		Commands: commands, Skills: skills, Models: models, Model: model, Effort: effort,
	})
}

// handleClaudeAPIError 把模型请求失败/自动重试状态推送给前端。
func (session *Session) handleClaudeAPIError(line []byte) {
	var message struct {
		Attempt          int             `json:"attempt"`
		MaxRetries       int             `json:"max_retries"`
		RetryAttempt     int             `json:"retryAttempt"`
		LegacyMaxRetries int             `json:"maxRetries"`
		ErrorStatus      *int            `json:"error_status"`
		Error            json.RawMessage `json:"error"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		session.noteBadLine(err)
		return
	}
	attempt := message.Attempt
	if attempt == 0 {
		attempt = message.RetryAttempt
	}
	maxRetries := message.MaxRetries
	if maxRetries == 0 {
		maxRetries = message.LegacyMaxRetries
	}
	session.emit(EventRequestError, RequestErrorData{
		Message:    claudeAPIErrorDetail(message.ErrorStatus, message.Error),
		Attempt:    attempt,
		MaxRetries: maxRetries,
		Retrying:   maxRetries > 0 && attempt > 0 && attempt <= maxRetries,
	})
}

// claudeAPIErrorDetail 从 api_retry 或 api_error 的 error 字段提取可读说明。
func claudeAPIErrorDetail(errorStatus *int, rawError json.RawMessage) string {
	status := 0
	if errorStatus != nil {
		status = *errorStatus
	}
	text := ""
	if len(rawError) > 0 {
		var errorText string
		if json.Unmarshal(rawError, &errorText) == nil {
			text = strings.TrimSpace(errorText)
		} else {
			var errorObject struct {
				Message string `json:"message"`
				Status  int    `json:"status"`
			}
			if json.Unmarshal(rawError, &errorObject) == nil {
				text = strings.TrimSpace(errorObject.Message)
				if status == 0 {
					status = errorObject.Status
				}
			}
		}
	}
	if text != "" && !strings.EqualFold(text, "unknown") {
		if status > 0 && !strings.Contains(text, fmt.Sprintf("%d", status)) {
			return fmt.Sprintf("HTTP %d：%s", status, text)
		}
		return text
	}
	if status > 0 {
		return fmt.Sprintf("HTTP %d", status)
	}
	return "网络连接失败或模型服务暂不可用"
}

// handleClaudeCommandLifecycle 跟踪执行中附加消息何时真正开始，避免提前把会话标记为空闲。
func (session *Session) handleClaudeCommandLifecycle(line []byte) {
	var message struct {
		CommandUUID string `json:"command_uuid"`
		State       string `json:"state"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		session.noteBadLine(err)
		return
	}
	if message.State != "started" || message.CommandUUID == "" {
		return
	}
	session.mu.Lock()
	if session.pendingSteerUUIDs[message.CommandUUID] {
		delete(session.pendingSteerUUIDs, message.CommandUUID)
		if session.pendingSteers > 0 {
			session.pendingSteers--
		}
	}
	session.mu.Unlock()
}

// readClaudeSessionEffort 读取 Claude 会话记录中最后一条主要助手消息的思考等级。
func readClaudeSessionEffort(directory, sessionRef string) string {
	source, err := findClaudeHistorySource(directory, sessionRef)
	if err != nil || len(source.files) == 0 {
		return ""
	}
	effort := ""
	_ = scanHistoryLines(source.files[0], func(line []byte) error {
		var entry claudeHistoryLine
		if json.Unmarshal(line, &entry) != nil || entry.IsMeta || entry.IsSidechain || entry.Type != "assistant" {
			return nil
		}
		if value := strings.TrimSpace(entry.Effort); value != "" {
			effort = value
		}
		return nil
	})
	return effort
}

// claudeModelEffortSupported 判断当前模型是否支持指定思考等级；缺少模型元数据或匹配不到模型时不做判断。
func claudeModelEffortSupported(models []ModelInfo, model, effort string) bool {
	if effort == "" || len(models) == 0 {
		return true
	}
	candidate := strings.TrimSpace(model)
	if candidate == "" {
		candidate = "default"
	}
	for _, item := range models {
		if item.Value != candidate && (item.ResolvedModel == "" || item.ResolvedModel != candidate) {
			continue
		}
		if !item.SupportsEffort {
			return false
		}
		for _, level := range item.EffortLevels {
			if level.Value == effort {
				return true
			}
		}
		return false
	}
	return true
}

func (session *Session) handleClaudeInit(line []byte) {
	var message struct {
		SessionID             string            `json:"session_id"`
		Model                 string            `json:"model"`
		SlashCommands         []string          `json:"slash_commands"`
		Skills                []string          `json:"skills"`
		TerminalSlashCommands []string          `json:"terminal_slash_commands"`
		MCPServers            []json.RawMessage `json:"mcp_servers"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		session.noteBadLine(err)
		return
	}
	hidden := make(map[string]bool, len(message.TerminalSlashCommands))
	for _, name := range message.TerminalSlashCommands {
		hidden[name] = true
	}
	session.mu.Lock()
	existingCommands := make(map[string]Command, len(session.commands))
	for _, command := range session.commands {
		existingCommands[command.Name] = command
	}
	existingSkills := make(map[string]Skill, len(session.skills))
	for _, skill := range session.skills {
		existingSkills[skill.Name] = skill
	}
	session.mu.Unlock()
	skills := make([]Skill, 0, len(message.Skills))
	skillNames := make(map[string]bool, len(message.Skills))
	for _, name := range message.Skills {
		skillNames[name] = true
		skill := Skill{Name: name}
		if previous, ok := existingSkills[name]; ok {
			skill.Description = previous.Description
			skill.Path = previous.Path
		}
		skills = append(skills, skill)
	}
	commands := make([]Command, 0, len(message.SlashCommands))
	for _, name := range message.SlashCommands {
		if hidden[name] {
			continue
		}
		kind := "command"
		if skillNames[name] {
			kind = "skill"
		}
		command := Command{Name: name, Kind: kind, Builtin: kind == "command"}
		if previous, ok := existingCommands[name]; ok {
			if previous.Description != "" {
				command.Description = previous.Description
			}
			if previous.ArgumentHint != "" {
				command.ArgumentHint = previous.ArgumentHint
			}
			command.Builtin = previous.Builtin || command.Builtin
		}
		commands = append(commands, command)
	}

	session.mu.Lock()
	if message.SessionID != "" {
		session.sessionRef = message.SessionID
	}
	if message.Model != "" {
		session.model = message.Model
	}
	if len(commands) > 0 || len(message.SlashCommands) == 0 {
		session.commands = commands
	}
	if len(skills) > 0 || len(message.Skills) == 0 {
		session.skills = skills
	}
	if session.state == StateStarting {
		session.state = StateIdle
	}
	clearedEffort := false
	if session.effort != "" && !claudeModelEffortSupported(session.models, session.model, session.effort) {
		session.effort = ""
		clearedEffort = true
	}
	model := session.model
	effort := session.effort
	models := append([]ModelInfo(nil), session.models...)
	sessionRef := session.sessionRef
	mode := string(session.Mode)
	state := session.state
	session.mu.Unlock()

	if clearedEffort {
		_ = session.clearClaudeEffort()
	}
	session.emit(EventCommandsUpdated, CommandsEventData{Commands: commands, Skills: skills, Models: models, Model: model, Effort: effort})
	session.emit(EventSessionReady, SessionReadyData{
		Model: model, Models: models, SessionRef: sessionRef, Mode: mode, Commands: commands, Skills: skills, Effort: effort,
	})
	session.emit(EventSessionState, SessionStateData{State: state, Mode: mode})
	if message.MCPServers != nil {
		session.emitMCP(parseClaudeMCPServers(message.MCPServers))
	}
}

func (session *Session) handleClaudeStreamEvent(line []byte) {
	var message struct {
		ParentToolUseID string `json:"parent_tool_use_id"`
		Event           struct {
			Type    string `json:"type"`
			Index   int    `json:"index"`
			Message struct {
				ID string `json:"id"`
			} `json:"message"`
			Delta struct {
				Type     string `json:"type"`
				Text     string `json:"text"`
				Thinking string `json:"thinking"`
			} `json:"delta"`
		} `json:"event"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		session.noteBadLine(err)
		return
	}
	if message.Event.Type == "message_start" && message.Event.Message.ID != "" {
		session.mu.Lock()
		session.currentMessageID = message.Event.Message.ID
		session.mu.Unlock()
		return
	}
	if message.Event.Type != "content_block_delta" {
		return
	}
	session.mu.Lock()
	messageID := session.currentMessageID
	session.mu.Unlock()
	parentToolUseID := strings.TrimSpace(message.ParentToolUseID)
	itemID := fmt.Sprintf("%s:%d", messageID, message.Event.Index)
	if parentToolUseID != "" {
		itemID = fmt.Sprintf("sub:%s:%s:%d", parentToolUseID, messageID, message.Event.Index)
	}
	switch message.Event.Delta.Type {
	case "text_delta":
		session.emitTextDeltaWithParent(EventMessageDelta, itemID, message.Event.Delta.Text, parentToolUseID)
	case "thinking_delta":
		session.emitTextDeltaWithParent(EventReasoningDelta, itemID, message.Event.Delta.Thinking, parentToolUseID)
	}
}

func (session *Session) handleClaudeAssistant(line []byte) {
	var message struct {
		UUID    string `json:"uuid"`
		Message struct {
			ID      string `json:"id"`
			Content []struct {
				Type     string          `json:"type"`
				Text     string          `json:"text"`
				Thinking string          `json:"thinking"`
				ID       string          `json:"id"`
				Name     string          `json:"name"`
				Input    json.RawMessage `json:"input"`
			} `json:"content"`
		} `json:"message"`
		ContextUsage    json.RawMessage `json:"context_usage"`
		ParentToolUseID string          `json:"parent_tool_use_id"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		// 单条助手消息负载异常只跳过，不计入坏行。
		return
	}
	if len(message.ContextUsage) > 0 && strings.TrimSpace(string(message.ContextUsage)) != "null" {
		var contextUsage struct {
			Model        string   `json:"model"`
			TotalTokens  *int64   `json:"total_tokens"`
			RawMaxTokens *int64   `json:"raw_max_tokens"`
			Percentage   *float64 `json:"percentage"`
			Categories   []struct {
				Name   string `json:"name"`
				Tokens int64  `json:"tokens"`
			} `json:"categories"`
		}
		if json.Unmarshal(message.ContextUsage, &contextUsage) == nil {
			data := UsageData{
				Source: "claude", ContextUsed: contextUsage.TotalTokens,
				ContextMax: contextUsage.RawMaxTokens, ContextPercentage: contextUsage.Percentage,
			}
			for _, category := range contextUsage.Categories {
				if category.Name != "" {
					data.Categories = append(data.Categories, UsageCategory{Name: category.Name, Tokens: category.Tokens})
				}
			}
			if data.ContextUsed != nil || data.ContextMax != nil || data.ContextPercentage != nil || len(data.Categories) > 0 {
				session.emit(EventUsage, data)
			}
		}
	}
	parentToolUseID := strings.TrimSpace(message.ParentToolUseID)
	for index, block := range message.Message.Content {
		blockID := message.UUID
		if blockID == "" {
			blockID = message.Message.ID
		}
		itemID := fmt.Sprintf("%s:%d", blockID, index)
		if parentToolUseID != "" {
			itemID = fmt.Sprintf("sub:%s:%s:%d", parentToolUseID, blockID, index)
		}
		switch block.Type {
		case "text":
			if block.Text != "" {
				session.emit(EventMessageCompleted, MessageCompletedData{ItemID: itemID, Text: block.Text, ParentToolUseID: parentToolUseID})
			}
		case "thinking":
			if block.Thinking != "" {
				session.emit(EventReasoningComplete, MessageCompletedData{ItemID: itemID, Text: block.Thinking, ParentToolUseID: parentToolUseID})
			}
		case "tool_use":
			toolID := block.ID
			if toolID == "" {
				toolID = itemID
			}
			// 主对话的任务跟踪工具只更新待办面板，不再生成普通工具卡片。
			if parentToolUseID == "" && isClaudePlanTool(block.Name) {
				session.applyClaudePlanToolUse(toolID, block.Name, block.Input)
				continue
			}
			// AskUserQuestion 由问题卡片交互，不生成工具卡片，避免回答后卡片一直停在执行中。
			if strings.EqualFold(block.Name, "AskUserQuestion") && len(claudeQuestions(block.Input)) > 0 {
				continue
			}
			displayName, title := claudeToolCall(block.Name, block.Input)
			session.emit(EventToolStarted, ToolEventData{
				ItemID: toolID, Name: displayName, Title: title, Status: "running", Input: block.Input,
				FilePath: firstJSONString(block.Input, "file_path"), Diff: claudeToolDiff(block.Name, block.Input),
				ParentToolUseID: parentToolUseID,
			})
		}
	}
}

func (session *Session) handleClaudeToolResult(line []byte) {
	var message struct {
		ParentToolUseID string `json:"parent_tool_use_id"`
		Message         struct {
			Content []struct {
				Type      string          `json:"type"`
				ToolUseID string          `json:"tool_use_id"`
				Content   json.RawMessage `json:"content"`
				IsError   bool            `json:"is_error"`
			} `json:"content"`
		} `json:"message"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		session.noteBadLine(err)
		return
	}
	for _, block := range message.Message.Content {
		if block.Type != "tool_result" || block.ToolUseID == "" {
			continue
		}
		session.mu.Lock()
		isQuestion := session.questionToolUses[block.ToolUseID]
		if isQuestion {
			delete(session.questionToolUses, block.ToolUseID)
		}
		session.mu.Unlock()
		if isQuestion {
			continue
		}
		parentToolUseID := strings.TrimSpace(message.ParentToolUseID)
		if parentToolUseID == "" && session.applyClaudePlanToolResult(block.ToolUseID, block.IsError, block.Content) {
			continue
		}
		status := "success"
		if block.IsError {
			status = "error"
		}
		output, images, omitted := claudeToolResultContent(block.Content)
		session.emit(EventToolCompleted, ToolEventData{
			ItemID: block.ToolUseID, Status: status, Output: output, Images: images, ImagesOmitted: omitted,
			ParentToolUseID: parentToolUseID,
		})
	}
}

func (session *Session) handleClaudeResult(line []byte) {
	var message struct {
		Subtype          string          `json:"subtype"`
		Result           string          `json:"result"`
		IsError          bool            `json:"is_error"`
		Usage            json.RawMessage `json:"usage"`
		SessionID        string          `json:"session_id"`
		QueuedTurnCount  *int            `json:"queued_turn_count"`
		UserMessageUUIDs []string        `json:"user_message_uuids"`
		TotalCostUSD     *float64        `json:"total_cost_usd"`
		NumTurns         *int            `json:"num_turns"`
		DurationMS       *int64          `json:"duration_ms"`
		ModelUsage       map[string]struct {
			InputTokens              *int64   `json:"inputTokens"`
			OutputTokens             *int64   `json:"outputTokens"`
			CacheReadInputTokens     *int64   `json:"cacheReadInputTokens"`
			CacheCreationInputTokens *int64   `json:"cacheCreationInputTokens"`
			CostUSD                  *float64 `json:"costUSD"`
		} `json:"modelUsage"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		session.noteBadLine(err)
		return
	}
	var lastUsage *TokenUsageBreakdown
	if len(message.Usage) > 0 && strings.TrimSpace(string(message.Usage)) != "null" {
		var detail struct {
			InputTokens              *int64 `json:"input_tokens"`
			OutputTokens             *int64 `json:"output_tokens"`
			CacheCreationInputTokens *int64 `json:"cache_creation_input_tokens"`
			CacheReadInputTokens     *int64 `json:"cache_read_input_tokens"`
		}
		if json.Unmarshal(message.Usage, &detail) == nil {
			if detail.InputTokens != nil || detail.OutputTokens != nil || detail.CacheCreationInputTokens != nil || detail.CacheReadInputTokens != nil {
				lastUsage = &TokenUsageBreakdown{
					InputTokens:              detail.InputTokens,
					OutputTokens:             detail.OutputTokens,
					CacheCreationInputTokens: detail.CacheCreationInputTokens,
					CachedInputTokens:        detail.CacheReadInputTokens,
				}
			}
		}
	}
	var modelUsage map[string]ModelUsage
	if len(message.ModelUsage) > 0 {
		modelUsage = make(map[string]ModelUsage, len(message.ModelUsage))
		for name, usage := range message.ModelUsage {
			if strings.TrimSpace(name) == "" {
				continue
			}
			modelUsage[name] = ModelUsage{
				InputTokens: usage.InputTokens, OutputTokens: usage.OutputTokens,
				CachedInputTokens: usage.CacheReadInputTokens, CacheCreationInputTokens: usage.CacheCreationInputTokens,
				CostUSD: usage.CostUSD,
			}
		}
	}
	usageData := UsageData{
		Source: "claude", Last: lastUsage, CostUSD: message.TotalCostUSD,
		ModelUsage: modelUsage, Turns: message.NumTurns, DurationMS: message.DurationMS,
	}
	session.mu.Lock()
	if message.SessionID != "" {
		session.sessionRef = message.SessionID
	}
	// 用户点击停止后 CLI 会返回 error_during_execution；这是正常停止，不是错误。
	interrupted := session.interruptRequested
	session.interruptRequested = false
	session.mu.Unlock()

	var turnError error
	if !interrupted && (message.IsError || (message.Subtype != "" && message.Subtype != "success")) {
		reason := message.Result
		if reason == "" {
			reason = message.Subtype
		}
		turnError = fmt.Errorf("%s", reason)
		session.emit(EventError, ErrorEventData{Message: reason})
	}
	session.mu.Lock()
	for _, id := range message.UserMessageUUIDs {
		if session.pendingSteerUUIDs[id] {
			delete(session.pendingSteerUUIDs, id)
			if session.pendingSteers > 0 {
				session.pendingSteers--
			}
		}
	}
	// CLI 返回的 queued_turn_count 是当前仍在队列里的用户消息数；
	// 旧版 CLI 没有这个字段时，退回本地待处理计数。
	queued := session.pendingSteers > 0
	if message.QueuedTurnCount != nil {
		queued = *message.QueuedTurnCount > 0
	}
	if queued {
		session.working = true
		session.state = StateWorking
	} else {
		session.working = false
		session.state = StateIdle
	}
	state := session.state
	mode := string(session.Mode)
	session.mu.Unlock()
	if usageData.Last != nil || usageData.CostUSD != nil || len(usageData.ModelUsage) > 0 || usageData.Turns != nil || usageData.DurationMS != nil {
		session.emit(EventUsage, usageData)
	}
	session.clearFinishedTasks()
	session.emit(EventTurnCompleted, TurnEventData{Status: "completed", Error: errorText(turnError), Usage: message.Usage, Queued: queued})
	session.emit(EventSessionState, SessionStateData{State: state, Mode: mode})
	if !queued {
		session.requestClaudeTitleAfterTurn()
	}
}

func (session *Session) handleClaudeControlRequest(line []byte) {
	var message struct {
		RequestID string `json:"request_id"`
		Request   struct {
			Subtype               string            `json:"subtype"`
			ToolName              string            `json:"tool_name"`
			DisplayName           string            `json:"display_name"`
			Description           string            `json:"description"`
			Input                 json.RawMessage   `json:"input"`
			PermissionSuggestions []json.RawMessage `json:"permission_suggestions"`
			ToolUseID             string            `json:"tool_use_id"`
			ToolUseIDCamel        string            `json:"toolUseId"`
			AgentID               string            `json:"agent_id"`
			AgentIDCamel          string            `json:"agentId"`
			BlockedPath           string            `json:"blocked_path"`
			BlockedPathCamel      string            `json:"blockedPath"`
			DecisionReason        string            `json:"decision_reason"`
			DecisionReasonCamel   string            `json:"decisionReason"`
			SuppressAlwaysAllow   bool              `json:"suppress_always_allow_rule"`
			SuppressAlwaysAllowCC bool              `json:"suppressAlwaysAllowRule"`
		} `json:"request"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		// 单条控制请求负载异常只跳过，不计入坏行；无法取得 request_id 时也无法回复。
		return
	}
	if message.RequestID == "" {
		return
	}
	if message.Request.Subtype != "can_use_tool" {
		// 未知控制请求必须回复错误，否则 CLI 会一直等待响应。
		_ = session.respondClaudeControlError(message.RequestID, "unsupported control request: "+message.Request.Subtype)
		return
	}
	toolUseID := firstNonEmptyString(message.Request.ToolUseID, message.Request.ToolUseIDCamel)
	agentID := firstNonEmptyString(message.Request.AgentID, message.Request.AgentIDCamel)
	blockedPath := firstNonEmptyString(message.Request.BlockedPath, message.Request.BlockedPathCamel)
	decisionReason := firstNonEmptyString(message.Request.DecisionReason, message.Request.DecisionReasonCamel)
	suppressAlwaysAllow := message.Request.SuppressAlwaysAllow || message.Request.SuppressAlwaysAllowCC
	if strings.EqualFold(message.Request.ToolName, "AskUserQuestion") {
		questions := claudeQuestions(message.Request.Input)
		if len(questions) > 0 {
			session.mu.Lock()
			session.pendingApprovals[message.RequestID] = pendingApproval{
				RequestID: message.RequestID, Agent: AgentClaude, Kind: "question", Method: "can_use_tool",
				ToolName: "AskUserQuestion", Input: message.Request.Input,
			}
			if toolUseID != "" {
				session.questionToolUses[toolUseID] = true
			}
			session.mu.Unlock()
			session.emit(EventQuestionRequested, QuestionEventData{RequestID: message.RequestID, Questions: questions})
			return
		}
	}
	// 计划审批需要展示计划正文和三个专用决策。
	if strings.EqualFold(message.Request.ToolName, "ExitPlanMode") {
		plan := claudeExitPlanText(message.Request.Input, session.Directory)
		session.mu.Lock()
		session.pendingApprovals[message.RequestID] = pendingApproval{
			RequestID: message.RequestID, Agent: AgentClaude, Kind: "plan", Method: "can_use_tool",
			ToolName: message.Request.ToolName, Input: message.Request.Input,
		}
		session.mu.Unlock()
		// 计划审批统一使用固定标题，避免展示内部工具名 ExitPlanMode。
		session.emit(EventApprovalRequested, ApprovalEventData{
			RequestID: message.RequestID, Kind: "plan", Title: "计划审批", Description: message.Request.Description,
			ToolName: message.Request.ToolName, Input: message.Request.Input, Plan: plan,
			AllowSession: false, BlockedPath: blockedPath, DecisionReason: decisionReason,
			AgentID: agentID, ToolUseID: toolUseID,
			Options: []string{
				string(DecisionPlanApproveAuto),
				string(DecisionPlanApproveManual),
				string(DecisionPlanContinue),
			},
		})
		return
	}
	allowSession := len(message.Request.PermissionSuggestions) > 0 && !suppressAlwaysAllow
	session.mu.Lock()
	session.pendingApprovals[message.RequestID] = pendingApproval{
		RequestID: message.RequestID, Agent: AgentClaude, Kind: "tool", Method: "can_use_tool",
		ToolName: message.Request.ToolName, Input: message.Request.Input,
		Suggestions:  append([]json.RawMessage(nil), message.Request.PermissionSuggestions...),
		AllowSession: allowSession,
	}
	session.mu.Unlock()
	title := message.Request.DisplayName
	if title == "" {
		title = message.Request.ToolName
	}
	options := []string{string(DecisionAllowOnce)}
	if allowSession {
		options = append(options, string(DecisionAllowSession))
	}
	options = append(options, string(DecisionDeny), string(DecisionDenyInterrupt))
	session.emit(EventApprovalRequested, ApprovalEventData{
		RequestID: message.RequestID, Kind: "tool", Title: title, Description: message.Request.Description,
		ToolName: message.Request.ToolName, Input: message.Request.Input, AllowSession: allowSession,
		BlockedPath: blockedPath, DecisionReason: decisionReason, AgentID: agentID, ToolUseID: toolUseID,
		Options: options,
	})
}

const maxClaudePlanFileSize = 256 * 1024

// claudeExitPlanText 从 ExitPlanMode 输入提取计划正文，必要时受限读取计划文件。
func claudeExitPlanText(input json.RawMessage, directory string) string {
	if len(input) == 0 {
		return ""
	}
	var payload map[string]json.RawMessage
	if err := json.Unmarshal(input, &payload); err != nil {
		return ""
	}
	textValue := func(keys ...string) string {
		for _, key := range keys {
			raw, found := payload[key]
			if !found || len(raw) == 0 {
				continue
			}
			var value string
			if json.Unmarshal(raw, &value) == nil && strings.TrimSpace(value) != "" {
				return value
			}
		}
		return ""
	}
	if plan := textValue("plan", "content"); plan != "" {
		return plan
	}
	path := textValue("planFilePath", "plan_file_path", "filePath", "file_path")
	if path == "" {
		return ""
	}
	return readClaudePlanFile(directory, path)
}

// readClaudePlanFile 只读取会话工作目录内且不超过大小限制的普通文件。
func readClaudePlanFile(directory, rawPath string) string {
	if strings.TrimSpace(directory) == "" || !filepath.IsAbs(rawPath) {
		return ""
	}
	candidate := filepath.Clean(rawPath)
	if !pathInside(directory, candidate) {
		return ""
	}
	root, err := filepath.Abs(directory)
	if err != nil {
		return ""
	}
	canonicalRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return ""
	}
	canonicalPath, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		return ""
	}
	if !pathInside(canonicalRoot, canonicalPath) {
		return ""
	}
	file, err := os.Open(canonicalPath)
	if err != nil {
		return ""
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxClaudePlanFileSize {
		return ""
	}
	data, err := io.ReadAll(io.LimitReader(file, maxClaudePlanFileSize+1))
	if err != nil || len(data) > maxClaudePlanFileSize {
		return ""
	}
	return string(data)
}

// handleClaudePermissionDenied 把权限拒绝系统消息转换为提示事件。
func (session *Session) handleClaudePermissionDenied(line []byte) {
	var message struct {
		ToolName         string `json:"tool_name"`
		ToolUseID        string `json:"tool_use_id"`
		AgentID          string `json:"agent_id"`
		DecisionReason   string `json:"decision_reason"`
		DecisionReasonTy string `json:"decision_reason_type"`
		Message          string `json:"message"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		return
	}
	toolName := strings.TrimSpace(message.ToolName)
	toolUseID := strings.TrimSpace(message.ToolUseID)
	decisionReason := strings.TrimSpace(message.DecisionReason)
	reasonType := strings.TrimSpace(message.DecisionReasonTy)
	fallback := strings.TrimSpace(message.Message)
	text := "权限被拒绝"
	if toolName != "" {
		text = "权限被拒绝：" + toolName
	} else if fallback != "" {
		text = fallback
	}
	details := make([]string, 0, 3)
	if decisionReason != "" {
		details = append(details, "原因："+decisionReason)
	}
	if reasonType != "" {
		details = append(details, "决定来源："+reasonType)
	}
	if fallback != "" && fallback != decisionReason {
		details = append(details, fallback)
	}
	key := "permission-denied:" + toolUseID + ":" + reasonType
	if toolUseID == "" {
		key = "permission-denied:" + toolName + ":" + decisionReason
	}
	session.emit(EventNotice, NoticeEventData{
		Kind: "permission-denied", Level: "warning", Text: text,
		Details: strings.Join(details, "\n"), Key: key, ToolUseID: toolUseID,
	})
}

func (session *Session) handleClaudeControlResponse(line []byte) {
	var message struct {
		Response struct {
			Subtype   string `json:"subtype"`
			RequestID string `json:"request_id"`
			Error     string `json:"error"`
			Response  struct {
				Title    string `json:"title"`
				Answer   string `json:"response"`
				Commands []struct {
					Name         string `json:"name"`
					Description  string `json:"description"`
					ArgumentHint string `json:"argumentHint"`
					Builtin      bool   `json:"builtin"`
				} `json:"commands"`
				Models []struct {
					Value                 string   `json:"value"`
					DisplayName           string   `json:"displayName"`
					Description           string   `json:"description"`
					ResolvedModel         string   `json:"resolvedModel"`
					SupportsEffort        bool     `json:"supportsEffort"`
					SupportedEffortLevels []string `json:"supportedEffortLevels"`
				} `json:"models"`
				McpServers []json.RawMessage `json:"mcpServers"`
			} `json:"response"`
		} `json:"response"`
	}
	if err := json.Unmarshal(line, &message); err != nil {
		session.noteBadLine(err)
		return
	}
	session.mu.Lock()
	sideQuestionCh, isSideQuestion := session.pendingSideQuestions[message.Response.RequestID]
	if isSideQuestion {
		delete(session.pendingSideQuestions, message.Response.RequestID)
	}
	wasTitleRequest := message.Response.RequestID != "" && session.claudeTitleRequests[message.Response.RequestID]
	if wasTitleRequest {
		delete(session.claudeTitleRequests, message.Response.RequestID)
	}
	activeTitleRequest := wasTitleRequest && session.claudeTitleRequest == message.Response.RequestID
	if activeTitleRequest {
		session.claudeTitleRequest = ""
		session.titleGenerating = false
	}
	effortChange, isEffortRequest := session.pendingEffortChanges[message.Response.RequestID]
	if isEffortRequest {
		delete(session.pendingEffortChanges, message.Response.RequestID)
	}
	modeChange, isModeRequest := session.pendingModeChanges[message.Response.RequestID]
	if isModeRequest {
		delete(session.pendingModeChanges, message.Response.RequestID)
		active := session.pendingModeRequest == message.Response.RequestID
		if active {
			session.pendingModeRequest = ""
		}
		// 非最新请求或被关闭的会话只清理记录，不覆盖当前模式。
		isModeRequest = active && !session.closed && session.state != StateExited
	}
	rewindCh, isRewindRequest := session.pendingRewinds[message.Response.RequestID]
	if isRewindRequest {
		delete(session.pendingRewinds, message.Response.RequestID)
	}
	mcpStatusCh, isMCPStatusRequest := session.pendingMCPStatus[message.Response.RequestID]
	if isMCPStatusRequest {
		delete(session.pendingMCPStatus, message.Response.RequestID)
	}
	session.mu.Unlock()
	if session.handleClaudeStopTaskResponse(message.Response.RequestID, message.Response.Subtype, message.Response.Error) {
		return
	}
	if isRewindRequest {
		if rewindCh != nil {
			result, err := parseClaudeRewindResult(line, message.Response.Subtype, message.Response.Error)
			select {
			case rewindCh <- rewindFilesOutcome{result: result, err: err}:
			default:
			}
		}
		return
	}
	if isMCPStatusRequest {
		if mcpStatusCh != nil {
			subtype, errMsg, rawResponse, ok := parseClaudeControlResponseRaw(line)
			var outcome claudeMCPStatusOutcome
			if !ok {
				outcome.err = errors.New("解析 MCP 状态响应失败")
			} else {
				outcome.servers, outcome.err = parseClaudeMCPStatusResponse(subtype, errMsg, rawResponse)
			}
			select {
			case mcpStatusCh <- outcome:
			default:
			}
		}
		return
	}
	if isModeRequest {
		failure := ""
		if message.Response.Subtype == "error" {
			failure = strings.TrimSpace(message.Response.Error)
			if failure == "" {
				failure = "CLI 拒绝了模式切换"
			}
		}
		session.finishClaudePermissionMode(message.Response.RequestID, modeChange, failure)
		return
	}
	if isSideQuestion {
		if sideQuestionCh != nil {
			result := sideQuestionResult{}
			if message.Response.Subtype == "error" {
				reason := strings.TrimSpace(message.Response.Error)
				if reason == "" {
					reason = "旁问失败"
				}
				result.err = errors.New(reason)
			} else if answer := strings.TrimSpace(message.Response.Response.Answer); answer == "" {
				result.err = errors.New("旁问没有返回答案")
			} else {
				result.answer = answer
			}
			select {
			case sideQuestionCh <- result:
			default:
			}
		}
		return
	}
	if wasTitleRequest {
		if activeTitleRequest {
			if message.Response.Subtype != "error" {
				session.setSessionTitle(message.Response.Response.Title)
			}
			session.mu.Lock()
			resolved := session.titleResolved
			session.mu.Unlock()
			if !resolved {
				session.scheduleClaudeTitleRetry()
			}
		}
		return
	}
	if isEffortRequest {
		if message.Response.Subtype == "error" {
			reason := strings.TrimSpace(message.Response.Error)
			if reason == "" {
				reason = "思考等级调整失败"
			}
			session.mu.Lock()
			restored := false
			if !effortChange.handled && session.effort == effortChange.next {
				session.effort = effortChange.previous
				restored = true
			}
			effortChange.handled = true
			previous := effortChange.previous
			session.mu.Unlock()
			if restored {
				session.emitCommandsUpdated()
				_ = session.sendClaudeEffortControl(newSessionRef(), previous)
				_ = session.sendClaudeThinkingControl(newSessionRef(), previous)
			}
			session.emit(EventError, ErrorEventData{Message: reason})
		}
		return
	}
	if message.Response.Subtype == "error" && message.Response.Error != "" {
		session.emit(EventError, ErrorEventData{Message: message.Response.Error})
		return
	}
	commands := make([]Command, 0, len(message.Response.Response.Commands))
	for _, command := range message.Response.Response.Commands {
		commands = append(commands, Command{
			Name: command.Name, Description: command.Description, ArgumentHint: command.ArgumentHint,
			Builtin: command.Builtin, Kind: "command",
		})
	}
	models := make([]ModelInfo, 0, len(message.Response.Response.Models))
	for _, model := range message.Response.Response.Models {
		effortLevels := make([]EffortLevel, 0, len(model.SupportedEffortLevels))
		if model.SupportsEffort {
			for _, level := range model.SupportedEffortLevels {
				if level != "" {
					effortLevels = append(effortLevels, EffortLevel{Value: level})
				}
			}
		}
		models = append(models, ModelInfo{
			Value: model.Value, DisplayName: model.DisplayName, Description: model.Description, ResolvedModel: model.ResolvedModel,
			SupportsEffort: model.SupportsEffort, EffortLevels: effortLevels,
		})
	}
	if message.Response.Response.McpServers != nil {
		session.emitMCP(parseClaudeMCPServers(message.Response.Response.McpServers))
	}
	if len(commands) == 0 && len(models) == 0 {
		return
	}
	session.mu.Lock()
	if len(commands) > 0 {
		session.commands = commands
	} else {
		commands = append([]Command(nil), session.commands...)
	}
	if len(models) > 0 {
		session.models = models
	} else {
		models = append([]ModelInfo(nil), session.models...)
	}
	clearedEffort := false
	if session.effort != "" && !claudeModelEffortSupported(session.models, session.model, session.effort) {
		session.effort = ""
		clearedEffort = true
	}
	model := session.model
	effort := session.effort
	skills := append([]Skill(nil), session.skills...)
	session.mu.Unlock()
	if clearedEffort {
		_ = session.clearClaudeEffort()
	}
	session.emit(EventCommandsUpdated, CommandsEventData{Commands: commands, Skills: skills, Models: models, Model: model, Effort: effort})
}

// clearClaudeEffort 清除会话级思考等级和思考开关覆盖，恢复 CLI/用户默认配置。
func (session *Session) clearClaudeEffort() error {
	return errors.Join(
		session.sendClaudeEffortControl(newSessionRef(), ""),
		session.sendClaudeThinkingControl(newSessionRef(), ""),
	)
}

// sendClaudeEffortControl 发送思考等级覆盖请求；空等级恢复 CLI/用户默认配置。
func (session *Session) sendClaudeEffortControl(requestID, effort string) error {
	var settingsValue map[string]any
	if effort == "" {
		settingsValue = map[string]any{"effortLevel": nil, "env": nil}
	} else {
		// CLAUDE_CODE_EFFORT_LEVEL 的优先级高于 effortLevel 和 --effort，需要一起覆盖。
		settingsValue = map[string]any{
			"effortLevel": effort,
			"env":         map[string]any{"CLAUDE_CODE_EFFORT_LEVEL": effort},
		}
	}
	return session.sendClaudeControlWithID("apply_flag_settings", requestID, map[string]any{
		"settings": settingsValue,
	})
}

// sendClaudeThinkingControl 在明确等级时开启思考，默认等级时恢复会话默认思考设置。
func (session *Session) sendClaudeThinkingControl(requestID, effort string) error {
	var budget any
	if effort != "" {
		budget = claudeThinkingEnableBudget
	}
	return session.sendClaudeControlWithID("set_max_thinking_tokens", requestID, map[string]any{
		"max_thinking_tokens": budget,
	})
}

func claudeAttachmentBlock(attachment Attachment, model string) ([]map[string]any, error) {
	switch attachment.Kind {
	case AttachmentKindImage:
		data, err := os.ReadFile(attachment.Path)
		if err != nil {
			return nil, err
		}
		mime := http.DetectContentType(data)
		return []map[string]any{{
			"type": "image",
			"source": map[string]any{
				"type": "base64", "media_type": mime, "data": base64.StdEncoding.EncodeToString(data),
			},
		}}, nil
	case AttachmentKindText:
		data, err := os.ReadFile(attachment.Path)
		if err != nil {
			return nil, err
		}
		if int64(len(data)) <= maxInlineTextSize {
			return []map[string]any{{
				"type": "text", "text": string(data) + "\n\n附件路径：" + attachment.Path,
			}}, nil
		}
		return []map[string]any{{"type": "text", "text": "附件：" + attachment.Path}}, nil
	case AttachmentKindPDF:
		if !claudeModelSupportsDocument(model) {
			return []map[string]any{{"type": "text", "text": "附件（PDF）：" + attachment.Path}}, nil
		}
		data, err := os.ReadFile(attachment.Path)
		if err != nil {
			return nil, err
		}
		return []map[string]any{
			{
				"type": "document",
				"source": map[string]any{
					"type": "base64", "media_type": "application/pdf", "data": base64.StdEncoding.EncodeToString(data),
				},
			},
			{"type": "text", "text": "附件：" + attachment.Path},
		}, nil
	default:
		return []map[string]any{{"type": "text", "text": "附件：" + attachment.Path}}, nil
	}
}

// claudeModelSupportsDocument limits PDF document blocks to Anthropic models.
// A non-Anthropic provider can accept the request and then hang, so those
// providers receive a file path instead.
func claudeModelSupportsDocument(model string) bool {
	return strings.HasPrefix(strings.ToLower(model), "claude-")
}

// claudeToolCall returns the display category and an inline summary for a
// Claude tool call. Skill calls are surfaced as skills instead of generic tools.
func claudeToolCall(name string, input json.RawMessage) (string, string) {
	if strings.EqualFold(name, "Skill") {
		skill := firstJSONString(input, "skill", "command", "name")
		if skill == "" {
			skill = name
		}
		return "skill", skill
	}
	title := firstJSONString(input, "command", "file_path", "path", "notebook_path", "pattern", "query", "url", "description", "prompt")
	if title == "" {
		title = name
	}
	return name, title
}

type diffBlock struct {
	Old string
	New string
}

func claudeToolDiff(name string, input json.RawMessage) string {
	switch strings.ToLower(name) {
	case "edit":
		var payload struct {
			FilePath  string `json:"file_path"`
			OldString string `json:"old_string"`
			NewString string `json:"new_string"`
		}
		if json.Unmarshal(input, &payload) != nil {
			return ""
		}
		return simpleLineDiff(payload.FilePath, []diffBlock{{Old: payload.OldString, New: payload.NewString}})
	case "write":
		var payload struct {
			FilePath string `json:"file_path"`
			Content  string `json:"content"`
		}
		if json.Unmarshal(input, &payload) != nil {
			return ""
		}
		return simpleLineDiff(payload.FilePath, []diffBlock{{New: payload.Content}})
	case "multiedit":
		var payload struct {
			FilePath string `json:"file_path"`
			Edits    []struct {
				OldString string `json:"old_string"`
				NewString string `json:"new_string"`
			} `json:"edits"`
		}
		if json.Unmarshal(input, &payload) != nil {
			return ""
		}
		blocks := make([]diffBlock, 0, len(payload.Edits))
		for _, edit := range payload.Edits {
			blocks = append(blocks, diffBlock{Old: edit.OldString, New: edit.NewString})
		}
		return simpleLineDiff(payload.FilePath, blocks)
	default:
		return ""
	}
}

func simpleLineDiff(path string, blocks []diffBlock) string {
	if len(blocks) == 0 {
		return ""
	}
	if path == "" {
		path = "文件"
	}
	oldLines := make([]string, 0)
	newLines := make([]string, 0)
	for _, block := range blocks {
		oldLines = append(oldLines, splitDiffLines(block.Old)...)
		newLines = append(newLines, splitDiffLines(block.New)...)
	}
	if len(oldLines) == 0 && len(newLines) == 0 {
		return ""
	}
	var builder strings.Builder
	oldHeader := "--- a/" + path
	newHeader := "+++ b/" + path
	if isAbsoluteDiffPath(path) {
		oldHeader = "--- " + path
		newHeader = "+++ " + path
	}
	builder.WriteString(oldHeader + "\n" + newHeader + "\n")
	fmt.Fprintf(&builder, "@@ -1,%d +1,%d @@\n", len(oldLines), len(newLines))
	for _, line := range oldLines {
		builder.WriteString("-" + line + "\n")
	}
	for _, line := range newLines {
		builder.WriteString("+" + line + "\n")
	}
	return builder.String()
}

func splitDiffLines(text string) []string {
	if text == "" {
		return nil
	}
	return strings.Split(strings.TrimSuffix(text, "\n"), "\n")
}

func isAbsoluteDiffPath(path string) bool {
	return strings.HasPrefix(path, "/") || (len(path) >= 2 && path[1] == ':')
}

func firstJSONString(raw json.RawMessage, keys ...string) string {
	if len(raw) == 0 {
		return ""
	}
	var text string
	if err := json.Unmarshal(raw, &text); err == nil {
		return strings.TrimSpace(text)
	}
	var object map[string]any
	if err := json.Unmarshal(raw, &object); err != nil {
		return ""
	}
	for _, key := range keys {
		if value, ok := object[key].(string); ok && strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func claudeContentText(raw json.RawMessage) string {
	text, _, _ := claudeToolResultContent(raw)
	return text
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}
