package agent

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"time"
)

const maxTrackedTasks = 50

// taskTracker 维护会话内后台任务和子代理任务的快照。
type taskTracker struct {
	order []string
	tasks map[string]TaskEntry
}

func newTaskTracker() *taskTracker {
	return &taskTracker{tasks: make(map[string]TaskEntry)}
}

func (tracker *taskTracker) ensure() {
	if tracker.tasks == nil {
		tracker.tasks = make(map[string]TaskEntry)
	}
}

// Upsert 合并任务字段；返回任务快照是否发生变化。
func (tracker *taskTracker) Upsert(entry TaskEntry) bool {
	tracker.ensure()
	entry.ID = strings.TrimSpace(entry.ID)
	if entry.ID == "" {
		return false
	}
	if entry.Status == "" {
		entry.Status = "running"
	}
	if entry.Kind == "" {
		entry.Kind = "background"
	}
	existing, found := tracker.tasks[entry.ID]
	if !found {
		tracker.tasks[entry.ID] = entry
		tracker.order = append(tracker.order, entry.ID)
		tracker.evict()
		return true
	}
	merged := existing
	if entry.Kind != "" {
		merged.Kind = entry.Kind
	}
	if entry.Description != "" {
		merged.Description = entry.Description
	}
	if entry.SubagentType != "" {
		merged.SubagentType = entry.SubagentType
	}
	if entry.Status != "" {
		merged.Status = entry.Status
	}
	if entry.IsBackgrounded {
		merged.IsBackgrounded = true
	}
	if entry.ParentID != "" {
		merged.ParentID = entry.ParentID
	}
	if entry.ToolUseID != "" {
		merged.ToolUseID = entry.ToolUseID
	}
	if entry.Stoppable {
		merged.Stoppable = true
	}
	if entry.Summary != "" {
		merged.Summary = entry.Summary
	}
	if entry.Error != "" {
		merged.Error = entry.Error
	}
	if entry.LastToolName != "" {
		merged.LastToolName = entry.LastToolName
	}
	if entry.Tokens != nil {
		merged.Tokens = entry.Tokens
	}
	if entry.ToolUses != nil {
		merged.ToolUses = entry.ToolUses
	}
	if entry.DurationMS != nil {
		merged.DurationMS = entry.DurationMS
	}
	if entry.OutputFile != "" {
		merged.OutputFile = entry.OutputFile
	}
	if reflect.DeepEqual(existing, merged) {
		return false
	}
	tracker.tasks[entry.ID] = merged
	return true
}

// Update 修改已有任务；返回任务快照是否发生变化。
func (tracker *taskTracker) Update(id string, mutate func(*TaskEntry)) bool {
	tracker.ensure()
	existing, found := tracker.tasks[id]
	if !found {
		return false
	}
	updated := existing
	mutate(&updated)
	if reflect.DeepEqual(existing, updated) {
		return false
	}
	tracker.tasks[id] = updated
	return true
}

func (tracker *taskTracker) Get(id string) (TaskEntry, bool) {
	tracker.ensure()
	entry, found := tracker.tasks[id]
	return entry, found
}

func (tracker *taskTracker) List() []TaskEntry {
	tracker.ensure()
	result := make([]TaskEntry, 0, len(tracker.order))
	for _, id := range tracker.order {
		if entry, found := tracker.tasks[id]; found {
			result = append(result, entry)
		}
	}
	return result
}

// ClearFinished 保留运行中的任务，移除已完成或已停止的任务。
func (tracker *taskTracker) ClearFinished() bool {
	tracker.ensure()
	order := tracker.order[:0]
	changed := false
	for _, id := range tracker.order {
		entry, found := tracker.tasks[id]
		if !found {
			continue
		}
		if entry.Status == "completed" || entry.Status == "failed" || entry.Status == "stopped" {
			delete(tracker.tasks, id)
			changed = true
			continue
		}
		order = append(order, id)
	}
	tracker.order = order
	return changed
}

func (tracker *taskTracker) evict() {
	for len(tracker.order) > maxTrackedTasks {
		dropIndex := 0
		for index, id := range tracker.order {
			entry := tracker.tasks[id]
			if entry.Status != "pending" && entry.Status != "running" && entry.Status != "stopping" {
				dropIndex = index
				break
			}
		}
		id := tracker.order[dropIndex]
		delete(tracker.tasks, id)
		tracker.order = append(tracker.order[:dropIndex], tracker.order[dropIndex+1:]...)
	}
}

func (session *Session) claudeTaskTracker() *taskTracker {
	session.mu.Lock()
	defer session.mu.Unlock()
	if session.claudeTasks == nil {
		session.claudeTasks = newTaskTracker()
	}
	return session.claudeTasks
}

func (session *Session) codexTaskTracker() *taskTracker {
	session.mu.Lock()
	defer session.mu.Unlock()
	if session.codexTasks == nil {
		session.codexTasks = newTaskTracker()
	}
	return session.codexTasks
}

func (session *Session) emitTasks(tracker *taskTracker) {
	session.emit(EventTask, TaskEventData{Tasks: tracker.List()})
}

// clearFinishedTasks 在对话回合结束时清理已完成的任务，保留仍在运行的任务。
func (session *Session) clearFinishedTasks() {
	if tracker := session.claudeTaskTracker(); tracker.ClearFinished() {
		session.emitTasks(tracker)
	}
	if tracker := session.codexTaskTracker(); tracker.ClearFinished() {
		session.emitTasks(tracker)
	}
}

// handleClaudeTaskStarted 处理 Claude 后台任务或子代理开始事件。
func (session *Session) handleClaudeTaskStarted(line []byte) {
	var message struct {
		TaskID         string `json:"task_id"`
		ToolUseID      string `json:"tool_use_id"`
		Description    string `json:"description"`
		SubagentType   string `json:"subagent_type"`
		TaskType       string `json:"task_type"`
		IsBackgrounded bool   `json:"is_backgrounded"`
		ParentTaskID   string `json:"parent_task_id"`
		WorkflowName   string `json:"workflow_name"`
	}
	if json.Unmarshal(line, &message) != nil || strings.TrimSpace(message.TaskID) == "" {
		return
	}
	lowerType := strings.ToLower(message.TaskType)
	kind := "background"
	switch {
	case message.SubagentType != "" || strings.Contains(lowerType, "agent") || strings.Contains(lowerType, "subagent"):
		kind = "subagent"
	case message.WorkflowName != "" || strings.Contains(lowerType, "workflow"):
		kind = "workflow"
	}
	description := firstNonEmptyString(message.Description, message.SubagentType, message.TaskType, "后台任务")
	tracker := session.claudeTaskTracker()
	if tracker.Upsert(TaskEntry{
		ID: strings.TrimSpace(message.TaskID), Kind: kind, Description: description,
		SubagentType: message.SubagentType, Status: "running", IsBackgrounded: message.IsBackgrounded,
		ParentID: message.ParentTaskID, ToolUseID: message.ToolUseID, Stoppable: true,
	}) {
		session.emitTasks(tracker)
	}
}

// handleClaudeTaskProgress 处理任务进度与用量更新。
func (session *Session) handleClaudeTaskProgress(line []byte) {
	var message struct {
		TaskID       string `json:"task_id"`
		Description  string `json:"description"`
		SubagentType string `json:"subagent_type"`
		Usage        *struct {
			TotalTokens *int64 `json:"total_tokens"`
			ToolUses    *int64 `json:"tool_uses"`
			DurationMS  *int64 `json:"duration_ms"`
		} `json:"usage"`
		LastToolName string `json:"last_tool_name"`
		Summary      string `json:"summary"`
	}
	if json.Unmarshal(line, &message) != nil || strings.TrimSpace(message.TaskID) == "" {
		return
	}
	taskID := strings.TrimSpace(message.TaskID)
	tracker := session.claudeTaskTracker()
	changed := false
	if _, found := tracker.Get(taskID); !found {
		changed = tracker.Upsert(TaskEntry{
			ID: taskID, Kind: "background", Description: firstNonEmptyString(message.Description, message.SubagentType, "后台任务"),
			SubagentType: message.SubagentType, Status: "running", Stoppable: true,
		})
	}
	updateChanged := tracker.Update(taskID, func(entry *TaskEntry) {
		if description := strings.TrimSpace(message.Description); description != "" {
			entry.Description = description
		}
		if message.SubagentType != "" {
			entry.SubagentType = message.SubagentType
		}
		if message.LastToolName != "" {
			entry.LastToolName = message.LastToolName
		}
		if message.Summary != "" {
			entry.Summary = message.Summary
		}
		if message.Usage != nil {
			if message.Usage.TotalTokens != nil {
				entry.Tokens = message.Usage.TotalTokens
			}
			if message.Usage.ToolUses != nil {
				entry.ToolUses = message.Usage.ToolUses
			}
			if message.Usage.DurationMS != nil {
				entry.DurationMS = message.Usage.DurationMS
			}
		}
	})
	if changed || updateChanged {
		session.emitTasks(tracker)
	}
}

// handleClaudeTaskUpdated 处理任务状态变更。
func (session *Session) handleClaudeTaskUpdated(line []byte) {
	var message struct {
		TaskID string `json:"task_id"`
		Patch  struct {
			Status         string `json:"status"`
			Description    string `json:"description"`
			Error          string `json:"error"`
			IsBackgrounded *bool  `json:"is_backgrounded"`
		} `json:"patch"`
	}
	if json.Unmarshal(line, &message) != nil || strings.TrimSpace(message.TaskID) == "" {
		return
	}
	taskID := strings.TrimSpace(message.TaskID)
	status := mapClaudeTaskStatus(message.Patch.Status)
	if status == "" && message.Patch.Description == "" && message.Patch.Error == "" && message.Patch.IsBackgrounded == nil {
		return
	}
	tracker := session.claudeTaskTracker()
	changed := false
	if _, found := tracker.Get(taskID); !found {
		nextStatus := status
		if nextStatus == "" {
			nextStatus = "running"
		}
		changed = tracker.Upsert(TaskEntry{
			ID: taskID, Kind: "background", Description: firstNonEmptyString(message.Patch.Description, "后台任务"),
			Status: nextStatus, Stoppable: true,
		})
	}
	updated := tracker.Update(taskID, func(entry *TaskEntry) {
		if status != "" {
			entry.Status = status
		}
		if description := strings.TrimSpace(message.Patch.Description); description != "" {
			entry.Description = description
		}
		if errText := strings.TrimSpace(message.Patch.Error); errText != "" {
			entry.Error = errText
		}
		if message.Patch.IsBackgrounded != nil && *message.Patch.IsBackgrounded {
			entry.IsBackgrounded = true
		}
	})
	if changed || updated {
		session.emitTasks(tracker)
	}
}

func mapClaudeTaskStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "pending":
		return "pending"
	case "running":
		return "running"
	case "completed":
		return "completed"
	case "failed":
		return "failed"
	case "killed", "stopped":
		return "stopped"
	default:
		return ""
	}
}

// handleClaudeTaskNotification 处理任务结束通知并生成任务通知卡片。
func (session *Session) handleClaudeTaskNotification(line []byte) {
	var message struct {
		TaskID     string `json:"task_id"`
		ToolUseID  string `json:"tool_use_id"`
		Status     string `json:"status"`
		TaskType   string `json:"task_type"`
		OutputFile string `json:"output_file"`
		Summary    string `json:"summary"`
		DurationMS *int64 `json:"duration_ms"`
	}
	if json.Unmarshal(line, &message) != nil || strings.TrimSpace(message.TaskID) == "" {
		return
	}
	taskID := strings.TrimSpace(message.TaskID)
	status := "completed"
	switch strings.ToLower(strings.TrimSpace(message.Status)) {
	case "completed":
		status = "completed"
	case "failed":
		status = "failed"
	case "stopped":
		status = "stopped"
	}
	tracker := session.claudeTaskTracker()
	existing, found := tracker.Get(taskID)
	description := ""
	if found {
		description = existing.Description
	}
	if description == "" {
		description = firstNonEmptyString(message.TaskType, message.ToolUseID, "后台任务")
	}
	toolUseID := firstNonEmptyString(message.ToolUseID, existing.ToolUseID)
	if !found {
		tracker.Upsert(TaskEntry{ID: taskID, Kind: "background", Description: description, ToolUseID: toolUseID, Stoppable: true, Status: status})
	}
	tracker.Update(taskID, func(entry *TaskEntry) {
		entry.Status = status
		if summary := strings.TrimSpace(message.Summary); summary != "" {
			entry.Summary = summary
		}
		if message.DurationMS != nil {
			entry.DurationMS = message.DurationMS
		}
		if message.OutputFile != "" {
			entry.OutputFile = message.OutputFile
		}
		if toolUseID != "" {
			entry.ToolUseID = toolUseID
		}
	})
	session.emitTasks(tracker)

	level := "info"
	text := "后台任务已完成"
	switch status {
	case "failed":
		level = "error"
		text = "后台任务失败"
	case "stopped":
		level = "warning"
		text = "后台任务已停止"
	}
	summary := strings.TrimSpace(message.Summary)
	if summary != "" {
		text = summary
	}
	session.emit(EventNotice, NoticeEventData{
		Kind: "task-notification", Level: level, Text: text, Details: description,
		Key: "task-notification:" + taskID + ":" + status, TaskID: taskID, ToolUseID: toolUseID,
		Status: status, Summary: summary, OutputFile: message.OutputFile, DurationMS: message.DurationMS,
	})
}

// handleClaudeBackgroundTasksChanged 补充当前后台任务列表，不删除可能仍在执行的任务。
func (session *Session) handleClaudeBackgroundTasksChanged(line []byte) {
	var message struct {
		Tasks []struct {
			TaskID       string `json:"task_id"`
			TaskType     string `json:"task_type"`
			SubagentType string `json:"subagent_type"`
			Description  string `json:"description"`
			ParentTaskID string `json:"parent_task_id"`
		} `json:"tasks"`
	}
	if json.Unmarshal(line, &message) != nil {
		return
	}
	tracker := session.claudeTaskTracker()
	changed := false
	for _, task := range message.Tasks {
		if strings.TrimSpace(task.TaskID) == "" {
			continue
		}
		kind := "background"
		if task.SubagentType != "" || strings.Contains(strings.ToLower(task.TaskType), "agent") {
			kind = "subagent"
		}
		if tracker.Upsert(TaskEntry{
			ID: strings.TrimSpace(task.TaskID), Kind: kind,
			Description:  firstNonEmptyString(task.Description, task.SubagentType, "后台任务"),
			SubagentType: task.SubagentType, Status: "running", ParentID: task.ParentTaskID, Stoppable: true,
		}) {
			changed = true
		}
	}
	if changed {
		session.emitTasks(tracker)
	}
}

// handleClaudeToolProgress 处理工具执行进度，更新运行中工具耗时和相关任务。
func (session *Session) handleClaudeToolProgress(line []byte) {
	var message struct {
		ToolUseID      string  `json:"tool_use_id"`
		ToolName       string  `json:"tool_name"`
		TaskID         string  `json:"task_id"`
		ElapsedSeconds float64 `json:"elapsed_time_seconds"`
	}
	if json.Unmarshal(line, &message) != nil {
		return
	}
	if strings.TrimSpace(message.ToolUseID) != "" && message.ElapsedSeconds > 0 {
		session.emit(EventToolUpdated, ToolEventData{
			ItemID: strings.TrimSpace(message.ToolUseID), DurationMS: int64(message.ElapsedSeconds * 1000),
		})
	}
	if strings.TrimSpace(message.TaskID) == "" {
		return
	}
	tracker := session.claudeTaskTracker()
	changed := tracker.Update(strings.TrimSpace(message.TaskID), func(entry *TaskEntry) {
		if message.ElapsedSeconds > 0 {
			duration := int64(message.ElapsedSeconds * 1000)
			entry.DurationMS = &duration
		}
		if message.ToolName != "" {
			entry.LastToolName = message.ToolName
		}
	})
	if changed {
		session.emitTasks(tracker)
	}
}

// StopTask 停止运行中的后台任务或子代理。
func (session *Session) StopTask(taskID string) error {
	taskID = strings.TrimSpace(taskID)
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.BackgroundTaskStop }) {
		legacy := ""
		if session.Agent == AgentClaude || session.Agent == AgentCodex {
			legacy = "当前代理会话不支持停止后台任务"
		}
		return agentUnsupportedError(session.Agent, "停止后台任务", legacy)
	}
	if taskID == "" {
		return errors.New("任务 ID 不能为空")
	}
	tracker := session.claudeTaskTracker()
	task, found := tracker.Get(taskID)
	if !found {
		return errors.New("后台任务不存在或已结束")
	}
	if task.Status != "running" && task.Status != "pending" {
		return fmt.Errorf("任务当前状态为 %s，无法停止", task.Status)
	}
	if !task.Stoppable {
		return errors.New("该任务不支持停止")
	}
	if !tracker.Update(taskID, func(entry *TaskEntry) { entry.Status = "stopping" }) {
		return errors.New("任务状态未变化")
	}
	requestID := newSessionRef()
	session.mu.Lock()
	if session.pendingTaskStops == nil {
		session.pendingTaskStops = make(map[string]string)
	}
	session.pendingTaskStops[requestID] = taskID
	session.mu.Unlock()
	session.emitTasks(tracker)
	timeout := session.taskStopTimeout
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	if err := session.sendClaudeControlWithID("stop_task", requestID, map[string]any{"task_id": taskID}); err != nil {
		session.mu.Lock()
		delete(session.pendingTaskStops, requestID)
		session.mu.Unlock()
		if tracker.Update(taskID, func(entry *TaskEntry) {
			if entry.Status == "stopping" {
				entry.Status = "running"
			}
		}) {
			session.emitTasks(tracker)
		}
		return fmt.Errorf("发送停止请求失败: %w", err)
	}
	go func() {
		select {
		case <-time.After(timeout):
			session.mu.Lock()
			pending, exists := session.pendingTaskStops[requestID]
			if exists {
				delete(session.pendingTaskStops, requestID)
			}
			session.mu.Unlock()
			if !exists {
				return
			}
			tracker := session.claudeTaskTracker()
			if tracker.Update(pending, func(entry *TaskEntry) {
				if entry.Status == "stopping" {
					entry.Status = "running"
				}
			}) {
				session.emitTasks(tracker)
				session.emit(EventNotice, NoticeEventData{
					Kind: "task-stop", Level: "warning", Text: "停止后台任务超时", Details: pending,
					Key: "task-stop-timeout:" + pending,
				})
			}
		case <-session.done:
		}
	}()
	return nil
}

// handleClaudeStopTaskResponse 处理 stop_task 控制请求的响应，失败时恢复任务状态。
func (session *Session) handleClaudeStopTaskResponse(requestID, subtype, detail string) bool {
	session.mu.Lock()
	taskID, found := session.pendingTaskStops[requestID]
	if found {
		delete(session.pendingTaskStops, requestID)
	}
	session.mu.Unlock()
	if !found {
		return false
	}
	if subtype == "error" {
		reason := strings.TrimSpace(detail)
		if reason == "" {
			reason = "停止后台任务失败"
		}
		tracker := session.claudeTaskTracker()
		if tracker.Update(taskID, func(entry *TaskEntry) {
			if entry.Status == "stopping" {
				entry.Status = "running"
			}
		}) {
			session.emitTasks(tracker)
		}
		session.emit(EventNotice, NoticeEventData{
			Kind: "task-stop", Level: "error", Text: reason, Details: taskID,
			Key: "task-stop-error:" + taskID + ":" + reason,
		})
	}
	return true
}
