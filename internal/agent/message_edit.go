package agent

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// TruncatePlan 描述一次消息截断的实际范围和边界调整。
type TruncatePlan struct {
	DeleteCount             int    `json:"deleteCount"`
	AdjustedForTurnBoundary bool   `json:"adjustedForTurnBoundary"`
	DeleteFromMessageID     string `json:"deleteFromMessageId,omitempty"`
}

type claudeTranscriptEntry struct {
	Type         string `json:"type"`
	UUID         string `json:"uuid"`
	IsMeta       bool   `json:"isMeta"`
	IsSidechain  bool   `json:"isSidechain"`
	TurnPromptID string `json:"turnPromptId"`
	TurnPosition *struct {
		TurnIndex int `json:"turnIndex"`
	} `json:"turnPosition"`
	Message struct {
		Content json.RawMessage `json:"content"`
	} `json:"message"`
}

type claudeUserTranscriptLine struct {
	line    int
	uuid    string
	turnKey string
}

type claudeTranscript struct {
	lines [][]byte
	users []claudeUserTranscriptLine
}

// isDisplayedClaudeUserEntry 判断 Claude 记录行是否对应界面上的用户消息。
func isDisplayedClaudeUserEntry(entry claudeTranscriptEntry) bool {
	if entry.Type != "user" || entry.IsMeta || entry.IsSidechain {
		return false
	}
	blocks, text := claudeHistoryBlocks(entry.Message.Content)
	if strings.TrimSpace(text) != "" {
		return true
	}
	for _, block := range blocks {
		if block.Type == "text" && strings.TrimSpace(block.Text) != "" {
			return true
		}
	}
	return false
}

// claudeEntryTurnKey 返回可用于识别同一回合的键；旧版记录缺少字段时返回空。
func claudeEntryTurnKey(entry claudeTranscriptEntry) string {
	if value := strings.TrimSpace(entry.TurnPromptID); value != "" {
		return "prompt:" + value
	}
	if entry.TurnPosition != nil {
		return fmt.Sprintf("turn:%d", entry.TurnPosition.TurnIndex)
	}
	return ""
}

// readClaudeTranscript 校验并读取 Claude 原生 JSONL，定位所有显示在时间线上的用户消息。
func readClaudeTranscript(path string) (claudeTranscript, error) {
	contents, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return claudeTranscript{}, errors.New("会话记录不存在")
		}
		return claudeTranscript{}, fmt.Errorf("读取会话记录失败: %w", err)
	}
	if len(contents) == 0 {
		return claudeTranscript{}, errors.New("会话记录为空")
	}
	rawLines := bytes.Split(contents, []byte("\n"))
	if len(rawLines) > 0 && len(rawLines[len(rawLines)-1]) == 0 {
		rawLines = rawLines[:len(rawLines)-1]
	}
	transcript := claudeTranscript{lines: rawLines}
	for index, line := range rawLines {
		if !json.Valid(line) {
			return claudeTranscript{}, fmt.Errorf("会话记录第 %d 行格式无效", index+1)
		}
		var head struct {
			Type string `json:"type"`
		}
		if err := json.Unmarshal(line, &head); err != nil || head.Type != "user" {
			continue
		}
		var entry claudeTranscriptEntry
		if err := json.Unmarshal(line, &entry); err != nil {
			return claudeTranscript{}, fmt.Errorf("会话记录第 %d 行格式无效", index+1)
		}
		if !isDisplayedClaudeUserEntry(entry) || strings.TrimSpace(entry.UUID) == "" {
			continue
		}
		transcript.users = append(transcript.users, claudeUserTranscriptLine{
			line: index, uuid: entry.UUID, turnKey: claudeEntryTurnKey(entry),
		})
	}
	return transcript, nil
}

// claudeTruncateRange 返回目标消息所在行和完整回合边界所在行。
func claudeTruncateRange(transcript claudeTranscript, targetNativeID string) (targetLine, boundaryLine int, boundaryUUID string, err error) {
	targetIndex := -1
	for index, entry := range transcript.users {
		if entry.uuid == targetNativeID {
			targetIndex = index
			break
		}
	}
	if targetIndex < 0 {
		return 0, 0, "", errors.New("目标消息不存在或已被删除")
	}
	target := transcript.users[targetIndex]
	boundary := target
	if target.turnKey != "" {
		for index := targetIndex - 1; index >= 0; index-- {
			previous := transcript.users[index]
			if previous.turnKey != target.turnKey {
				break
			}
			boundary = previous
		}
	}
	return target.line, boundary.line, boundary.uuid, nil
}

// planClaudeTruncate 计算 Claude 会话从目标消息起截断的范围，不修改文件。
func planClaudeTruncate(directory, sessionRef, targetNativeID string) (TruncatePlan, error) {
	targetNativeID = strings.TrimSpace(targetNativeID)
	if !safeHistorySessionRef(targetNativeID) {
		return TruncatePlan{}, errors.New("目标消息 ID 无效")
	}
	source, err := findClaudeHistorySource(directory, sessionRef)
	if err != nil {
		return TruncatePlan{}, err
	}
	transcript, err := readClaudeTranscript(source.files[0])
	if err != nil {
		return TruncatePlan{}, err
	}
	targetLine, boundaryLine, boundaryUUID, err := claudeTruncateRange(transcript, targetNativeID)
	if err != nil {
		return TruncatePlan{}, err
	}
	items, _, err := parseClaudeHistory(source.files[0])
	if err != nil {
		return TruncatePlan{}, err
	}
	deleteCount := 0
	for index, item := range items {
		if item.Kind == "user" && item.ID == boundaryUUID {
			deleteCount = len(items) - index
			break
		}
	}
	return TruncatePlan{
		DeleteCount:             deleteCount,
		AdjustedForTurnBoundary: boundaryLine < targetLine,
		DeleteFromMessageID:     boundaryUUID,
	}, nil
}

// truncateClaudeTranscript 从目标消息或其完整回合边界起截断 Claude 原生记录。
func truncateClaudeTranscript(directory, sessionRef, targetNativeID string) (TruncatePlan, error) {
	plan, err := planClaudeTruncate(directory, sessionRef, targetNativeID)
	if err != nil {
		return TruncatePlan{}, err
	}
	source, err := findClaudeHistorySource(directory, sessionRef)
	if err != nil {
		return TruncatePlan{}, err
	}
	transcript, err := readClaudeTranscript(source.files[0])
	if err != nil {
		return TruncatePlan{}, err
	}
	targetLine, boundaryLine, _, err := claudeTruncateRange(transcript, targetNativeID)
	if err != nil {
		return TruncatePlan{}, err
	}
	cutLine := boundaryLine
	if cutLine > targetLine {
		cutLine = targetLine
	}
	kept := transcript.lines[:cutLine]
	var content []byte
	if len(kept) > 0 {
		content = bytes.Join(kept, []byte("\n"))
		content = append(content, '\n')
	}
	if err := replaceClaudeTranscriptFile(source.files[0], content); err != nil {
		return TruncatePlan{}, err
	}
	ReleaseAgentHistory(AgentClaude, sessionRef)
	return plan, nil
}

// sanitizeClaudeTranscriptForResume 移除恢复会话时会被 CLI 重新解析成对话中工具新增的内部附件。
// 模型网关处理 tool_addition 块会持续返回 502，因此只清理这两类工具元数据行，不改动对话消息。
func sanitizeClaudeTranscriptForResume(directory, sessionRef string) error {
	source, err := findClaudeHistorySource(directory, sessionRef)
	if err != nil {
		return err
	}
	if len(source.files) == 0 {
		return nil
	}
	path := source.files[0]
	contents, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	rawLines := bytes.Split(contents, []byte("\n"))
	if len(rawLines) > 0 && len(rawLines[len(rawLines)-1]) == 0 {
		rawLines = rawLines[:len(rawLines)-1]
	}
	kept := make([][]byte, 0, len(rawLines))
	changed := false
	for _, line := range rawLines {
		var head struct {
			Type       string `json:"type"`
			Attachment *struct {
				Type string `json:"type"`
			} `json:"attachment"`
		}
		if json.Unmarshal(line, &head) == nil && head.Type == "attachment" && head.Attachment != nil &&
			(head.Attachment.Type == "deferred_tools_delta" || head.Attachment.Type == "mcp_instructions_delta") {
			changed = true
			continue
		}
		kept = append(kept, line)
	}
	if !changed {
		return nil
	}
	var content []byte
	if len(kept) > 0 {
		content = bytes.Join(kept, []byte("\n"))
		content = append(content, '\n')
	}
	if err := replaceClaudeTranscriptFile(path, content); err != nil {
		return err
	}
	ReleaseAgentHistory(AgentClaude, sessionRef)
	return nil
}

// replaceClaudeTranscriptFile 以同目录临时文件原子替换 Claude 原生记录。
func replaceClaudeTranscriptFile(path string, content []byte) error {
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("读取会话记录信息失败: %w", err)
	}
	directory := filepath.Dir(path)
	temporary, err := os.CreateTemp(directory, ".taskai-truncate-*")
	if err != nil {
		return fmt.Errorf("创建临时会话记录失败: %w", err)
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(info.Mode().Perm()); err != nil {
		temporary.Close()
		return fmt.Errorf("设置临时会话记录权限失败: %w", err)
	}
	if len(content) > 0 {
		if _, err := temporary.Write(content); err != nil {
			temporary.Close()
			return fmt.Errorf("写入临时会话记录失败: %w", err)
		}
	}
	if err := temporary.Close(); err != nil {
		return fmt.Errorf("关闭临时会话记录失败: %w", err)
	}
	if err := os.Rename(temporaryPath, path); err != nil {
		return fmt.Errorf("替换会话记录失败: %w", err)
	}
	return nil
}

// PlanTruncate 返回指定用户消息的实际截断计划和受影响消息数量。
func (manager *Manager) PlanTruncate(taskID, sessionID, messageID string) (TruncatePlan, error) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return TruncatePlan{}, errors.New("代理会话不存在")
	}
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.MessageEdit }) {
		return TruncatePlan{}, agentUnsupportedError(session.Agent, "编辑消息", "")
	}
	return session.planTruncate(messageID)
}

// Truncate 截断指定用户消息及之后的内容，返回截断后的最新历史页。
func (manager *Manager) Truncate(taskID, sessionID, messageID string) (HistoryPage, error) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return HistoryPage{}, errors.New("代理会话不存在")
	}
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.MessageDelete }) {
		return HistoryPage{}, agentUnsupportedError(session.Agent, "删除消息", "")
	}
	return session.truncate(messageID)
}

// ValidateAttachments 校验消息引用的附件在当前会话中仍然可用。
func (manager *Manager) ValidateAttachments(taskID, sessionID string, attachmentIDs []string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.validateMessageAttachments(attachmentIDs)
}

func (session *Session) validateMessageAttachments(attachmentIDs []string) error {
	if len(attachmentIDs) == 0 {
		return nil
	}
	session.mu.Lock()
	attachments := make([]Attachment, 0, len(attachmentIDs))
	for _, id := range attachmentIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		attachment, found := session.attachments[id]
		if !found {
			session.mu.Unlock()
			return fmt.Errorf("附件不可用: %s", id)
		}
		attachments = append(attachments, attachment)
	}
	session.mu.Unlock()
	for _, attachment := range attachments {
		if _, err := os.Stat(attachment.Path); err != nil {
			return fmt.Errorf("附件不可用: %s", attachment.Name)
		}
	}
	return nil
}

func (session *Session) ensureTruncateAllowed() error {
	session.mu.Lock()
	defer session.mu.Unlock()
	if session.closed || session.state == StateExited {
		return ErrSessionExited
	}
	if session.state == StateStarting {
		return errors.New("会话正在启动，暂时不能编辑或删除消息")
	}
	return nil
}

func (session *Session) currentSessionRef() string {
	session.mu.Lock()
	defer session.mu.Unlock()
	return session.sessionRef
}

func (session *Session) truncateRouteTarget(messageID string) string {
	messageID = strings.TrimSpace(messageID)
	if locator, _ := session.messageLocator(messageID); locator != "" {
		return locator
	}
	return messageID
}

func (session *Session) planTruncate(messageID string) (TruncatePlan, error) {
	if err := session.ensureTruncateAllowed(); err != nil {
		return TruncatePlan{}, err
	}
	if session.Agent == AgentClaude {
		sessionRef := session.currentSessionRef()
		if strings.TrimSpace(sessionRef) == "" {
			return TruncatePlan{}, errors.New("会话 ID 为空，无法截断")
		}
		return planClaudeTruncate(session.Directory, sessionRef, session.truncateRouteTarget(messageID))
	}
	return session.planCodexTruncate(messageID)
}

func (session *Session) truncate(messageID string) (HistoryPage, error) {
	session.truncateMu.Lock()
	defer session.truncateMu.Unlock()
	if err := session.ensureTruncateAllowed(); err != nil {
		return HistoryPage{}, err
	}
	if session.Agent == AgentClaude {
		return session.truncateClaude(messageID)
	}
	return session.truncateCodex(messageID)
}

func (session *Session) truncateClaude(messageID string) (HistoryPage, error) {
	directory := session.Directory
	sessionRef := session.currentSessionRef()
	target := session.truncateRouteTarget(messageID)
	if strings.TrimSpace(sessionRef) == "" {
		return HistoryPage{}, errors.New("会话 ID 为空，无法截断")
	}
	if err := session.stopAgentProcessForRestart(); err != nil {
		return HistoryPage{}, err
	}
	if _, err := truncateClaudeTranscript(directory, sessionRef, target); err != nil {
		if restartErr := session.restartClaudeInPlace(); restartErr != nil {
			return HistoryPage{}, errors.Join(err, fmt.Errorf("恢复 Claude 会话失败: %w", restartErr))
		}
		return HistoryPage{}, err
	}
	session.clearReplayContent()
	session.mu.Lock()
	session.messageLocators = make(map[string]messageLocator)
	session.mu.Unlock()
	if err := session.restartClaudeInPlace(); err != nil {
		return HistoryPage{}, err
	}
	return ReadExternalHistory(directory, AgentClaude, sessionRef, "")
}

func (session *Session) stopAgentProcessForRestart() error {
	session.mu.Lock()
	if session.closed || session.state == StateExited {
		session.mu.Unlock()
		return ErrSessionExited
	}
	pending := make([]pendingApproval, 0, len(session.pendingApprovals))
	for _, approval := range session.pendingApprovals {
		pending = append(pending, approval)
	}
	session.pendingApprovals = make(map[string]pendingApproval)
	working := session.working
	session.pendingSteers = 0
	session.pendingSteerUUIDs = make(map[string]bool)
	session.interruptRequested = false
	session.restarting = true
	session.suppressAgentEvents = true
	proc := session.process
	done := session.done
	session.mu.Unlock()

	for _, approval := range pending {
		if approval.Agent == AgentClaude {
			_ = session.respondClaudeApproval(approval.RequestID, approval, DecisionDenyInterrupt)
		}
	}
	if proc != nil {
		if working {
			_ = session.sendClaudeInterrupt()
		}
		_ = proc.closeStdin()
		if done != nil {
			select {
			case <-done:
			case <-time.After(closeTimeout):
				_ = proc.kill()
				select {
				case <-done:
				case <-time.After(closeTimeout):
					session.mu.Lock()
					session.restarting = false
					session.suppressAgentEvents = false
					session.mu.Unlock()
					return errors.New("停止代理进程失败")
				}
			}
		}
	}
	session.mu.Lock()
	session.process = nil
	session.working = false
	session.state = StateStarting
	session.currentTurnID = ""
	session.badLines = 0
	session.badLineStreak = 0
	session.stderrLines = nil
	session.mu.Unlock()
	return nil
}

func (session *Session) restartClaudeInPlace() error {
	session.mu.Lock()
	sessionRef := strings.TrimSpace(session.sessionRef)
	if sessionRef == "" {
		session.mu.Unlock()
		return errors.New("会话 ID 为空，无法恢复 Claude 会话")
	}
	session.resumeRef = sessionRef
	session.forkRef = ""
	session.done = make(chan struct{})
	session.process = nil
	session.restarting = false
	session.closed = false
	session.state = StateStarting
	session.working = false
	session.currentTurnID = ""
	session.interruptRequested = false
	session.pendingSteers = 0
	session.pendingSteerUUIDs = make(map[string]bool)
	session.pendingApprovals = make(map[string]pendingApproval)
	session.pendingRewinds = make(map[string]chan rewindFilesOutcome)
	session.pendingMCPStatus = make(map[string]chan claudeMCPStatusOutcome)
	session.suppressAgentEvents = true
	session.badLines = 0
	session.badLineStreak = 0
	session.stderrLines = nil
	session.mu.Unlock()

	if err := session.resetContextModeDir(); err != nil {
		session.mu.Lock()
		session.state = StateExited
		session.closed = true
		session.working = false
		session.mu.Unlock()
		session.emit(EventError, ErrorEventData{Message: err.Error()})
		session.emit(EventExited, ExitedEventData{Reason: "restart-failed"})
		return err
	}
	if err := session.startClaude(); err != nil {
		session.mu.Lock()
		session.state = StateExited
		session.closed = true
		session.working = false
		session.mu.Unlock()
		session.emit(EventError, ErrorEventData{Message: err.Error()})
		session.emit(EventExited, ExitedEventData{Reason: "restart-failed"})
		return err
	}
	return nil
}

func (session *Session) clearReplayContent() {
	session.replayMu.Lock()
	session.replayEvents = nil
	session.replayBytes = 0
	session.replayTruncated = true
	session.replayMu.Unlock()
	if session.timeline != nil {
		session.timeline.Reset()
	}
}
