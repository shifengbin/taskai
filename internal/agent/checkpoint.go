package agent

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
)

const claudeRewindTimeout = 60 * time.Second

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type rewindFilesOutcome struct {
	result RewindFilesResult
	err    error
}

// RewindFiles 先解析消息对应的 Claude 检查点 UUID，再请求 CLI 还原文件。
func (manager *Manager) RewindFiles(taskID, sessionID, messageID string) (RewindFilesResult, error) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return RewindFilesResult{}, errors.New("代理会话不存在")
	}
	return session.RewindFiles(messageID)
}

// resolveClaudeCheckpointIDLocked 优先使用实时消息定位，其次允许历史消息直接传入 UUID。
// 调用方需持有 session.mu。
func (session *Session) resolveClaudeCheckpointIDLocked(messageID string) (string, error) {
	messageID = strings.TrimSpace(messageID)
	if messageID == "" {
		return "", errors.New("无法定位消息检查点")
	}
	if session.messageLocators != nil {
		if locator := session.messageLocators[messageID].nativeRef; locator != "" {
			return locator, nil
		}
	}
	if uuidPattern.MatchString(messageID) {
		return messageID, nil
	}
	return "", errors.New("无法定位消息检查点")
}

// RewindFiles 还原 Claude 会话文件到目标用户消息之前的状态。
func (session *Session) RewindFiles(messageID string) (RewindFilesResult, error) {
	session.mu.Lock()
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.RewindFiles }) {
		legacy := ""
		if session.Agent == AgentClaude || session.Agent == AgentCodex {
			legacy = "只有 Claude 会话支持还原文件改动"
		}
		session.mu.Unlock()
		return RewindFilesResult{}, agentUnsupportedError(session.Agent, "还原文件改动", legacy)
	}
	if session.closed || session.state == StateExited {
		session.mu.Unlock()
		return RewindFilesResult{}, errors.New("会话已结束，无法还原文件改动")
	}
	if session.state == StateStarting {
		session.mu.Unlock()
		return RewindFilesResult{}, errors.New("会话正在启动，暂时不能还原文件改动")
	}
	checkpointID, err := session.resolveClaudeCheckpointIDLocked(messageID)
	if err != nil {
		session.mu.Unlock()
		return RewindFilesResult{}, err
	}
	if session.pendingRewinds == nil {
		session.pendingRewinds = make(map[string]chan rewindFilesOutcome)
	}
	requestID := newSessionRef()
	resultCh := make(chan rewindFilesOutcome, 1)
	session.pendingRewinds[requestID] = resultCh
	timeout := session.rewindTimeout
	if timeout <= 0 {
		timeout = claudeRewindTimeout
	}
	session.mu.Unlock()

	if err := session.sendClaudeControlWithID("rewind_files", requestID, map[string]any{
		"user_message_id": checkpointID,
	}); err != nil {
		session.mu.Lock()
		delete(session.pendingRewinds, requestID)
		session.mu.Unlock()
		return RewindFilesResult{}, err
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case outcome := <-resultCh:
		if outcome.err != nil {
			return RewindFilesResult{}, outcome.err
		}
		session.emitRewindNotice(outcome.result)
		return outcome.result, nil
	case <-timer.C:
		session.mu.Lock()
		delete(session.pendingRewinds, requestID)
		session.mu.Unlock()
		return RewindFilesResult{}, errors.New("还原文件超时")
	case <-session.done:
		session.mu.Lock()
		delete(session.pendingRewinds, requestID)
		session.mu.Unlock()
		return RewindFilesResult{}, errors.New("会话已关闭，无法还原文件改动")
	}
}

// emitRewindNotice 在文件还原成功后推送包含文件数、增删行数和跳过链接数的提示。
func (session *Session) emitRewindNotice(result RewindFilesResult) {
	text := fmt.Sprintf("已还原文件改动：%d 个文件（+%d -%d）", len(result.FilesChanged), result.Insertions, result.Deletions)
	if result.SkippedLinks > 0 {
		text += fmt.Sprintf("，跳过 %d 个链接", result.SkippedLinks)
	}
	details := "仅还原主对话中 Write/Edit/NotebookEdit 的改动；Bash 命令和子代理的修改不在还原范围内。"
	session.emit(EventNotice, NoticeEventData{
		Kind: "file-rewind", Level: "info", Text: text, Details: details,
		Key: "file-rewind:" + fmt.Sprintf("%d", time.Now().UnixNano()),
	})
}

// claudeRewindPayload 兼容 camelCase 和 snake_case 字段的还原响应。
type claudeRewindPayload struct {
	CanRewind      *bool    `json:"canRewind"`
	CanRewindSnake *bool    `json:"can_rewind"`
	Error          string   `json:"error"`
	FilesChanged   []string `json:"filesChanged"`
	FilesChangedSS []string `json:"files_changed"`
	Insertions     *int     `json:"insertions"`
	Deletions      *int     `json:"deletions"`
	SkippedLinks   *int     `json:"skippedLinks"`
	SkippedLinksSS *int     `json:"skipped_links"`
}

// parseClaudeRewindResult 解析 rewind_files 控制响应，兼容 response 嵌套和顶层字段。
func parseClaudeRewindResult(line []byte, subtype, responseError string) (RewindFilesResult, error) {
	if subtype == "error" {
		return RewindFilesResult{}, mapClaudeRewindError(strings.TrimSpace(responseError))
	}
	var envelope struct {
		Response struct {
			Subtype  string          `json:"subtype"`
			Error    string          `json:"error"`
			Response json.RawMessage `json:"response"`
		} `json:"response"`
	}
	if err := json.Unmarshal(line, &envelope); err != nil {
		return RewindFilesResult{}, fmt.Errorf("解析文件还原响应失败: %w", err)
	}
	if envelope.Response.Subtype == "error" {
		return RewindFilesResult{}, mapClaudeRewindError(strings.TrimSpace(envelope.Response.Error))
	}
	raw := envelope.Response.Response
	if len(raw) == 0 || string(raw) == "null" {
		return RewindFilesResult{}, errors.New("文件还原响应为空")
	}
	var payload claudeRewindPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return RewindFilesResult{}, fmt.Errorf("解析文件还原结果失败: %w", err)
	}
	// 个别版本把结果再包一层 response。
	if payload.CanRewind == nil && payload.CanRewindSnake == nil {
		var nested struct {
			Response json.RawMessage `json:"response"`
		}
		if json.Unmarshal(raw, &nested) == nil && len(nested.Response) > 0 {
			var inner claudeRewindPayload
			if json.Unmarshal(nested.Response, &inner) == nil {
				payload = inner
			}
		}
	}
	canRewind := false
	if payload.CanRewind != nil {
		canRewind = *payload.CanRewind
	} else if payload.CanRewindSnake != nil {
		canRewind = *payload.CanRewindSnake
	}
	if errorMessage := strings.TrimSpace(payload.Error); errorMessage != "" {
		return RewindFilesResult{}, mapClaudeRewindError(errorMessage)
	}
	if !canRewind {
		return RewindFilesResult{}, errors.New("当前消息没有可还原的文件检查点")
	}
	filesChanged := payload.FilesChanged
	if filesChanged == nil {
		filesChanged = payload.FilesChangedSS
	}
	result := RewindFilesResult{CanRewind: true, FilesChanged: filesChanged}
	if payload.Insertions != nil {
		result.Insertions = *payload.Insertions
	}
	if payload.Deletions != nil {
		result.Deletions = *payload.Deletions
	}
	if payload.SkippedLinks != nil {
		result.SkippedLinks = *payload.SkippedLinks
	} else if payload.SkippedLinksSS != nil {
		result.SkippedLinks = *payload.SkippedLinksSS
	}
	return result, nil
}

// mapClaudeRewindError 把常见 CLI 错误转为可读中文，保留未识别错误的原文。
func mapClaudeRewindError(reason string) error {
	lower := strings.ToLower(reason)
	switch {
	case strings.Contains(lower, "file rewinding is not enabled"):
		return errors.New("当前会话未开启文件检查点，无法还原文件改动")
	case strings.Contains(lower, "no file checkpoint found"):
		return errors.New("这条消息没有可用的文件检查点")
	case strings.Contains(lower, "session not found"), strings.Contains(lower, "no conversation found"):
		return errors.New("找不到对应的会话记录，无法还原文件改动")
	case strings.TrimSpace(reason) == "":
		return errors.New("还原文件改动失败")
	default:
		return errors.New(reason)
	}
}
