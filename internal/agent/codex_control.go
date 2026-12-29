package agent

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// ensureCodexControlTarget 校验会话能力并返回可执行控制操作的线程 ID。
func (session *Session) ensureCodexControlTarget(action string, supports func(AgentCapabilityFlags) bool) (string, error) {
	session.mu.Lock()
	defer session.mu.Unlock()
	if !agentSupports(session.Agent, supports) {
		legacy := ""
		if session.Agent == AgentClaude || session.Agent == AgentCodex {
			legacy = fmt.Sprintf("只有 Codex 会话支持%s", action)
		}
		return "", agentUnsupportedError(session.Agent, action, legacy)
	}
	if session.closed || session.state == StateExited {
		return "", ErrSessionExited
	}
	if session.state == StateStarting {
		return "", errors.New("会话正在启动，请稍后再试")
	}
	threadID := strings.TrimSpace(session.sessionRef)
	if threadID == "" {
		return "", errors.New("codex 线程尚未就绪")
	}
	return threadID, nil
}

// normalizeReviewTarget 校验审查目标并转换为协议参数。
func normalizeReviewTarget(target ReviewTarget) (map[string]any, error) {
	switch strings.TrimSpace(target.Type) {
	case "uncommittedChanges":
		return map[string]any{"type": "uncommittedChanges"}, nil
	case "baseBranch":
		branch := strings.TrimSpace(target.Branch)
		if branch == "" {
			return nil, errors.New("审查目标需要填写基准分支")
		}
		return map[string]any{"type": "baseBranch", "branch": branch}, nil
	case "commit":
		sha := strings.TrimSpace(target.SHA)
		if sha == "" {
			return nil, errors.New("审查目标需要填写提交 SHA")
		}
		params := map[string]any{"type": "commit", "sha": sha}
		if title := strings.TrimSpace(target.Title); title != "" {
			params["title"] = title
		}
		return params, nil
	case "custom":
		instructions := strings.TrimSpace(target.Instructions)
		if instructions == "" {
			return nil, errors.New("审查目标需要填写自定义说明")
		}
		return map[string]any{"type": "custom", "instructions": instructions}, nil
	default:
		return nil, fmt.Errorf("不支持的审查目标类型: %q", target.Type)
	}
}

// StartReview 在 Codex 会话中启动代码审查回合。
func (manager *Manager) StartReview(taskID, sessionID string, target ReviewTarget) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.StartReview(target)
}

// StartReview 发送 review/start 并在会话中进入工作状态。
func (session *Session) StartReview(target ReviewTarget) error {
	params, err := normalizeReviewTarget(target)
	if err != nil {
		return err
	}
	session.mu.Lock()
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.Review }) {
		legacy := ""
		if session.Agent == AgentClaude || session.Agent == AgentCodex {
			legacy = "只有 Codex 会话支持代码审查"
		}
		session.mu.Unlock()
		return agentUnsupportedError(session.Agent, "代码审查", legacy)
	}
	if session.closed || session.state == StateExited {
		session.mu.Unlock()
		return ErrSessionExited
	}
	if session.state == StateStarting {
		session.mu.Unlock()
		return errors.New("会话正在启动，暂时不能开始审查")
	}
	if session.working {
		session.mu.Unlock()
		return ErrTurnRunning
	}
	threadID := strings.TrimSpace(session.sessionRef)
	if threadID == "" {
		session.mu.Unlock()
		return errors.New("codex 线程尚未就绪")
	}
	session.working = true
	session.state = StateWorking
	session.suppressAgentEvents = false
	mode := string(session.Mode)
	session.mu.Unlock()
	session.emit(EventSessionState, SessionStateData{State: StateWorking, Mode: mode})

	result, err := session.rpcRequest("review/start", map[string]any{
		"threadId": threadID,
		"target":   params,
	}, handshakeTimeout)
	if err != nil {
		session.finishTurn(StateIdle, "", err)
		return err
	}
	var response struct {
		ReviewThreadID string `json:"reviewThreadId"`
		Turn           struct {
			ID string `json:"id"`
		} `json:"turn"`
	}
	if json.Unmarshal(result, &response) == nil && response.Turn.ID != "" {
		session.mu.Lock()
		session.currentTurnID = response.Turn.ID
		session.mu.Unlock()
	}
	return nil
}

// RenameThread 重命名 Codex 会话并在成功后更新会话标题。
func (manager *Manager) RenameThread(taskID, sessionID, name string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.RenameThread(name)
}

// RenameThread 调用 thread/name/set 并更新本地标题。
func (session *Session) RenameThread(name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("会话名称不能为空")
	}
	threadID, err := session.ensureCodexControlTarget("重命名", func(capabilities AgentCapabilityFlags) bool { return capabilities.SessionManage })
	if err != nil {
		return err
	}
	if _, err := session.rpcRequest("thread/name/set", map[string]any{"threadId": threadID, "name": name}, handshakeTimeout); err != nil {
		return fmt.Errorf("重命名会话失败: %w", err)
	}
	session.setSessionTitle(name)
	return nil
}

// ArchiveThread 归档 Codex 会话，成功后关闭并从活动会话中移除。
func (manager *Manager) ArchiveThread(taskID, sessionID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	threadID, err := session.ensureCodexControlTarget("归档", func(capabilities AgentCapabilityFlags) bool { return capabilities.SessionManage })
	if err != nil {
		return err
	}
	if _, err := session.rpcRequest("thread/archive", map[string]any{"threadId": threadID}, handshakeTimeout); err != nil {
		return fmt.Errorf("归档会话失败: %w", err)
	}
	_ = manager.Close(taskID, sessionID)
	ReleaseAgentHistory(AgentCodex, threadID)
	return nil
}

// DeleteThread 删除 Codex 会话，成功后关闭并从活动会话中移除。
func (manager *Manager) DeleteThread(taskID, sessionID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	threadID, err := session.ensureCodexControlTarget("删除", func(capabilities AgentCapabilityFlags) bool { return capabilities.SessionManage })
	if err != nil {
		return err
	}
	if _, err := session.rpcRequest("thread/delete", map[string]any{"threadId": threadID}, handshakeTimeout); err != nil {
		return fmt.Errorf("删除会话失败: %w", err)
	}
	_ = manager.Close(taskID, sessionID)
	ReleaseAgentHistory(AgentCodex, threadID)
	return nil
}

// SetGoal 设置 Codex 会话目标。
func (manager *Manager) SetGoal(taskID, sessionID, objective string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.SetGoal(objective)
}

// SetGoal 调用 thread/goal/set 并更新前端目标状态。
func (session *Session) SetGoal(objective string) error {
	objective = strings.TrimSpace(objective)
	if objective == "" {
		return errors.New("目标内容不能为空")
	}
	threadID, err := session.ensureCodexControlTarget("设置目标", func(capabilities AgentCapabilityFlags) bool { return capabilities.Goal })
	if err != nil {
		return err
	}
	result, err := session.rpcRequest("thread/goal/set", map[string]any{
		"threadId": threadID, "objective": objective, "origin": "user",
	}, handshakeTimeout)
	if err != nil {
		return fmt.Errorf("设置会话目标失败: %w", err)
	}
	goal, parseErr := parseCodexGoalResponse(result)
	if parseErr == nil && goal != nil {
		session.emitGoal(goal)
		return nil
	}
	// 响应缺少目标时通过 get 刷新，避免界面状态缺失。
	refreshed, refreshErr := session.fetchCodexGoal()
	if refreshErr != nil {
		if parseErr != nil {
			return parseErr
		}
		return refreshErr
	}
	session.emitGoal(refreshed)
	return nil
}

// ClearGoal 清除 Codex 会话目标。
func (manager *Manager) ClearGoal(taskID, sessionID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.ClearGoal()
}

// ClearGoal 调用 thread/goal/clear 并清除前端目标状态。
func (session *Session) ClearGoal() error {
	threadID, err := session.ensureCodexControlTarget("清除目标", func(capabilities AgentCapabilityFlags) bool { return capabilities.Goal })
	if err != nil {
		return err
	}
	if _, err := session.rpcRequest("thread/goal/clear", map[string]any{
		"threadId": threadID, "origin": "user",
	}, handshakeTimeout); err != nil {
		return fmt.Errorf("清除会话目标失败: %w", err)
	}
	session.emitGoal(nil)
	return nil
}

// RefreshSkills 重新读取 Codex 技能列表并推送命令更新事件。
func (manager *Manager) RefreshSkills(taskID, sessionID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.RefreshSkills()
}

// RefreshSkills 强制重新读取 Codex 技能并更新会话状态。
func (session *Session) RefreshSkills() error {
	if _, err := session.ensureCodexControlTarget("刷新技能", func(capabilities AgentCapabilityFlags) bool { return capabilities.Skills }); err != nil {
		return err
	}
	skills, err := session.fetchCodexSkillsWithReload(true)
	if err != nil {
		return err
	}
	session.mu.Lock()
	session.skills = skills
	commands := append([]Command(nil), session.commands...)
	models := append([]ModelInfo(nil), session.models...)
	model := session.model
	effort := session.effort
	session.mu.Unlock()
	session.emit(EventCommandsUpdated, CommandsEventData{
		Commands: commands, Skills: skills, Models: models, Model: model, Effort: effort,
	})
	return nil
}

// refreshCodexSkillsFromServer 处理 skills/changed 通知，失败时保留旧技能列表。
func (session *Session) refreshCodexSkillsFromServer() {
	skills, err := session.fetchCodexSkillsWithReload(true)
	if err != nil {
		return
	}
	session.mu.Lock()
	session.skills = skills
	commands := append([]Command(nil), session.commands...)
	models := append([]ModelInfo(nil), session.models...)
	model := session.model
	effort := session.effort
	session.mu.Unlock()
	session.emit(EventCommandsUpdated, CommandsEventData{
		Commands: commands, Skills: skills, Models: models, Model: model, Effort: effort,
	})
}

// codexGoalRaw 是协议返回的 ThreadGoal 结构。
type codexGoalRaw struct {
	ThreadID        string `json:"threadId"`
	Objective       string `json:"objective"`
	Status          string `json:"status"`
	TokensUsed      int64  `json:"tokensUsed"`
	TokenBudget     *int64 `json:"tokenBudget"`
	TimeUsedSeconds int64  `json:"timeUsedSeconds"`
	UpdatedAt       int64  `json:"updatedAt"`
}

func (raw *codexGoalRaw) toGoalState() *GoalState {
	if raw == nil {
		return nil
	}
	goal := &GoalState{
		ThreadID: strings.TrimSpace(raw.ThreadID), Objective: strings.TrimSpace(raw.Objective),
		Status: strings.TrimSpace(raw.Status), TokensUsed: raw.TokensUsed,
		TimeUsedSeconds: raw.TimeUsedSeconds, UpdatedAt: raw.UpdatedAt,
	}
	if raw.TokenBudget != nil {
		budget := *raw.TokenBudget
		goal.TokenBudget = &budget
	}
	if goal.Objective == "" && goal.Status == "" {
		return nil
	}
	return goal
}

func parseCodexGoalResponse(result json.RawMessage) (*GoalState, error) {
	var response struct {
		Goal *codexGoalRaw `json:"goal"`
	}
	if err := json.Unmarshal(result, &response); err != nil {
		return nil, fmt.Errorf("解析会话目标失败: %w", err)
	}
	return response.Goal.toGoalState(), nil
}

// emitGoal 推送目标更新事件；nil 表示目标已清除。
func (session *Session) emitGoal(goal *GoalState) {
	var copied *GoalState
	if goal != nil {
		value := *goal
		copied = &value
	}
	session.emit(EventGoal, GoalEventData{Goal: copied})
}

// handleCodexGoalUpdated 处理 thread/goal/updated 通知。
func (session *Session) handleCodexGoalUpdated(params json.RawMessage) {
	var payload struct {
		Goal *codexGoalRaw `json:"goal"`
	}
	if json.Unmarshal(params, &payload) != nil {
		return
	}
	session.emitGoal(payload.Goal.toGoalState())
}

// fetchCodexGoal 通过 thread/goal/get 读取当前会话目标。
func (session *Session) fetchCodexGoal() (*GoalState, error) {
	threadID, err := session.ensureCodexControlTarget("读取目标", func(capabilities AgentCapabilityFlags) bool { return capabilities.Goal })
	if err != nil {
		return nil, err
	}
	result, err := session.rpcRequest("thread/goal/get", map[string]any{"threadId": threadID}, handshakeTimeout)
	if err != nil {
		return nil, err
	}
	return parseCodexGoalResponse(result)
}

// refreshCodexGoal 在会话启动时读取已有目标并推送，失败时静默忽略。
func (session *Session) refreshCodexGoal() {
	goal, err := session.fetchCodexGoal()
	if err != nil || goal == nil {
		return
	}
	session.emitGoal(goal)
}
