package agent

import (
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
)

// normalizePlanStatus 把不同代理的状态值归一为统一计划状态。
func normalizePlanStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "in_progress", "inprogress", "in-progress", "running", "active":
		return "in_progress"
	case "completed", "complete", "done":
		return "completed"
	default:
		return "pending"
	}
}

// mapCodexPlanStatus 映射 Codex 计划步骤状态（pending/inProgress/completed）。
func mapCodexPlanStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "inprogress", "in_progress", "in-progress":
		return "in_progress"
	case "completed":
		return "completed"
	default:
		return "pending"
	}
}

// isClaudePlanTool 判断工具名是否属于 Claude 任务跟踪工具。
func isClaudePlanTool(name string) bool {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "taskcreate", "taskupdate", "tasklist", "taskget", "todowrite":
		return true
	default:
		return false
	}
}

type claudePlanTask struct {
	ID     string
	Text   string
	Status string
}

type claudePlanPendingCreate struct {
	ToolUseID string
	Text      string
	Status    string
}

type claudePlanTracker struct {
	order          []string
	tasks          map[string]claudePlanTask
	toolUses       map[string]bool
	pendingCreates map[string]claudePlanPendingCreate
}

func newClaudePlanTracker() *claudePlanTracker {
	return &claudePlanTracker{
		tasks:          make(map[string]claudePlanTask),
		toolUses:       make(map[string]bool),
		pendingCreates: make(map[string]claudePlanPendingCreate),
	}
}

// Reset 清空全部计划状态。
func (tracker *claudePlanTracker) Reset() {
	tracker.order = nil
	tracker.tasks = make(map[string]claudePlanTask)
	tracker.toolUses = make(map[string]bool)
	tracker.pendingCreates = make(map[string]claudePlanPendingCreate)
}

// HandleToolUse 处理任务工具调用；非任务工具返回 false。
func (tracker *claudePlanTracker) HandleToolUse(toolUseID, name string, input json.RawMessage) bool {
	if !isClaudePlanTool(name) {
		return false
	}
	toolUseID = strings.TrimSpace(toolUseID)
	if toolUseID != "" {
		if tracker.toolUses[toolUseID] {
			return true
		}
		tracker.toolUses[toolUseID] = true
	}
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "taskcreate":
		var payload struct {
			Subject         string `json:"subject"`
			Content         string `json:"content"`
			ActiveForm      string `json:"activeForm"`
			ActiveFormSnake string `json:"active_form"`
		}
		_ = json.Unmarshal(input, &payload)
		text := firstNonEmptyString(payload.Subject, payload.Content, payload.ActiveForm, payload.ActiveFormSnake)
		if text == "" {
			text = "任务"
		}
		tempID := toolUseID
		if tempID == "" {
			tempID = "task-" + strconv.Itoa(len(tracker.order)+1)
		}
		tracker.tasks[tempID] = claudePlanTask{ID: tempID, Text: text, Status: "pending"}
		tracker.order = append(tracker.order, tempID)
		if toolUseID != "" {
			tracker.pendingCreates[toolUseID] = claudePlanPendingCreate{ToolUseID: tempID, Text: text, Status: "pending"}
		}
	case "taskupdate":
		var payload struct {
			TaskID      string `json:"taskId"`
			ID          string `json:"id"`
			TaskIDSnake string `json:"task_id"`
			Status      string `json:"status"`
			Subject     string `json:"subject"`
			Content     string `json:"content"`
		}
		_ = json.Unmarshal(input, &payload)
		targetID := firstNonEmptyString(payload.TaskID, payload.ID, payload.TaskIDSnake)
		status := strings.ToLower(strings.TrimSpace(payload.Status))
		text := firstNonEmptyString(payload.Subject, payload.Content)
		if status == "deleted" {
			if targetID != "" {
				tracker.removeTask(targetID)
			}
			return true
		}
		if targetID == "" {
			return true
		}
		task, found := tracker.tasks[targetID]
		if !found {
			if text == "" {
				return true
			}
			nextStatus := normalizePlanStatus(status)
			tracker.tasks[targetID] = claudePlanTask{ID: targetID, Text: text, Status: nextStatus}
			tracker.order = append(tracker.order, targetID)
			return true
		}
		if status != "" {
			task.Status = normalizePlanStatus(status)
		}
		if text != "" {
			task.Text = text
		}
		tracker.tasks[targetID] = task
	case "todowrite":
		var payload struct {
			Todos []struct {
				Content    string `json:"content"`
				Status     string `json:"status"`
				ActiveForm string `json:"activeForm"`
			} `json:"todos"`
		}
		_ = json.Unmarshal(input, &payload)
		tracker.order = make([]string, 0, len(payload.Todos))
		tracker.tasks = make(map[string]claudePlanTask, len(payload.Todos))
		for index, todo := range payload.Todos {
			id := "todo-" + strconv.Itoa(index+1)
			text := firstNonEmptyString(todo.Content, todo.ActiveForm)
			if text == "" {
				text = "待办"
			}
			tracker.tasks[id] = claudePlanTask{ID: id, Text: text, Status: normalizePlanStatus(todo.Status)}
			tracker.order = append(tracker.order, id)
		}
	case "tasklist", "taskget":
		// 只查询不改状态。
	}
	return true
}

// HandleToolResult 处理任务工具结果；属于任务工具时返回 true（调用方不再生成工具卡片）。
func (tracker *claudePlanTracker) HandleToolResult(toolUseID string, isError bool, content json.RawMessage) bool {
	toolUseID = strings.TrimSpace(toolUseID)
	if toolUseID == "" || !tracker.toolUses[toolUseID] {
		return false
	}
	delete(tracker.toolUses, toolUseID)
	pending, ok := tracker.pendingCreates[toolUseID]
	if !ok {
		return true
	}
	delete(tracker.pendingCreates, toolUseID)
	if isError {
		tracker.removeTask(pending.ToolUseID)
		return true
	}
	text, _, _ := claudeToolResultContent(content)
	newID, subject := parseClaudeTaskCreateResult(text)
	if newID == "" || newID == pending.ToolUseID {
		return true
	}
	if subject == "" {
		subject = pending.Text
	}
	tracker.renameTask(pending.ToolUseID, newID, subject)
	return true
}

var claudeTaskCreateTextPattern = regexp.MustCompile(`(?i)\bTask\s*#\s*([^\s:：,，]+)\s+created(?:\s+successfully)?(?:\s*[:：]\s*(.*))?`)

// parseClaudeTaskCreateResult 解析 TaskCreate 结果，兼容 JSON 和纯文本提示格式。
func parseClaudeTaskCreateResult(text string) (string, string) {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return "", ""
	}
	var output struct {
		Task *struct {
			ID      string `json:"id"`
			Subject string `json:"subject"`
		} `json:"task"`
	}
	if json.Unmarshal([]byte(trimmed), &output) == nil && output.Task != nil {
		return strings.TrimSpace(output.Task.ID), strings.TrimSpace(output.Task.Subject)
	}
	match := claudeTaskCreateTextPattern.FindStringSubmatch(trimmed)
	if len(match) < 2 {
		return "", ""
	}
	subject := ""
	if len(match) > 2 {
		subject = strings.TrimSpace(match[2])
	}
	return strings.TrimSpace(match[1]), subject
}

func (tracker *claudePlanTracker) removeTask(id string) {
	if _, found := tracker.tasks[id]; !found {
		return
	}
	delete(tracker.tasks, id)
	for index, value := range tracker.order {
		if value == id {
			tracker.order = append(tracker.order[:index], tracker.order[index+1:]...)
			break
		}
	}
	for toolUseID, pending := range tracker.pendingCreates {
		if pending.ToolUseID == id {
			delete(tracker.pendingCreates, toolUseID)
		}
	}
}

func (tracker *claudePlanTracker) renameTask(oldID, newID, text string) {
	task, found := tracker.tasks[oldID]
	if !found {
		return
	}
	delete(tracker.tasks, oldID)
	task.ID = newID
	if text != "" {
		task.Text = text
	}
	tracker.tasks[newID] = task
	replaced := false
	for index, value := range tracker.order {
		if value == oldID {
			tracker.order[index] = newID
			replaced = true
			break
		}
	}
	if !replaced {
		tracker.order = append(tracker.order, newID)
	}
	// 去重同一 ID，避免重命名为已存在任务时重复展示。
	seen := make(map[string]bool, len(tracker.order))
	unique := tracker.order[:0]
	for _, id := range tracker.order {
		if seen[id] {
			continue
		}
		seen[id] = true
		unique = append(unique, id)
	}
	tracker.order = unique
}

// Snapshot 返回当前待办快照。
func (tracker *claudePlanTracker) Snapshot() PlanState {
	steps := make([]PlanStep, 0, len(tracker.order))
	for _, id := range tracker.order {
		task, found := tracker.tasks[id]
		if !found {
			continue
		}
		steps = append(steps, PlanStep{ID: task.ID, Text: task.Text, Status: task.Status})
	}
	return PlanState{Steps: steps}
}

func firstNonEmptyString(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

// claudePlanTracker 返回当前会话的 Claude 计划状态机，必要时创建。
func (session *Session) claudePlanTracker() *claudePlanTracker {
	session.mu.Lock()
	defer session.mu.Unlock()
	if session.claudePlan == nil {
		session.claudePlan = newClaudePlanTracker()
	}
	return session.claudePlan
}

// emitPlan 在计划快照变化时推送 plan.updated 事件。
func (session *Session) emitPlan(plan PlanState) {
	data, err := json.Marshal(plan)
	if err != nil {
		return
	}
	encoded := string(data)
	session.mu.Lock()
	if session.lastPlanJSON == encoded {
		session.mu.Unlock()
		return
	}
	session.lastPlanJSON = encoded
	session.mu.Unlock()
	session.emit(EventPlan, plan)
}

func (session *Session) applyClaudePlanToolUse(toolUseID, name string, input json.RawMessage) {
	tracker := session.claudePlanTracker()
	if !tracker.HandleToolUse(toolUseID, name, input) {
		return
	}
	session.emitPlan(tracker.Snapshot())
}

func (session *Session) applyClaudePlanToolResult(toolUseID string, isError bool, content json.RawMessage) bool {
	tracker := session.claudePlanTracker()
	if !tracker.HandleToolResult(toolUseID, isError, content) {
		return false
	}
	session.emitPlan(tracker.Snapshot())
	return true
}

// resetClaudePlan 清空 Claude 计划状态并推送空快照。
func (session *Session) resetClaudePlan() {
	tracker := session.claudePlanTracker()
	tracker.Reset()
	session.emitPlan(PlanState{})
}
