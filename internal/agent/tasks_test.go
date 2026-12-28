package agent

import (
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"
)

func lastTasksEvent(t *testing.T, events []Event) TaskEventData {
	t.Helper()
	var result TaskEventData
	found := false
	for _, event := range events {
		if event.Type != EventTask {
			continue
		}
		if err := json.Unmarshal(event.Data, &result); err != nil {
			t.Fatalf("解析任务事件失败: %v", err)
		}
		found = true
	}
	if !found {
		t.Fatalf("缺少任务事件，实际事件: %v", eventTypes(events))
	}
	return result
}

func findTask(t *testing.T, tasks []TaskEntry, id string) TaskEntry {
	t.Helper()
	for _, task := range tasks {
		if task.ID == id {
			return task
		}
	}
	t.Fatalf("未找到任务 %s: %#v", id, tasks)
	return TaskEntry{}
}

func TestClaudeTaskLifecycleEvents(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_started","task_id":"t1","tool_use_id":"call-1","description":"后台构建","subagent_type":"Explore","task_type":"subagent","is_backgrounded":true}`))
	tasks := lastTasksEvent(t, *events).Tasks
	task := findTask(t, tasks, "t1")
	if task.Kind != "subagent" || task.Description != "后台构建" || task.Status != "running" || !task.Stoppable || task.ToolUseID != "call-1" || !task.IsBackgrounded {
		t.Fatalf("task_started 任务 = %#v", task)
	}

	session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_progress","task_id":"t1","usage":{"total_tokens":100,"tool_uses":2,"duration_ms":1500},"last_tool_name":"Bash","summary":"进行中"}`))
	task = findTask(t, lastTasksEvent(t, *events).Tasks, "t1")
	if task.Tokens == nil || *task.Tokens != 100 || task.ToolUses == nil || *task.ToolUses != 2 ||
		task.DurationMS == nil || *task.DurationMS != 1500 || task.LastToolName != "Bash" || task.Summary != "进行中" {
		t.Fatalf("task_progress 任务 = %#v", task)
	}

	session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_updated","task_id":"t1","patch":{"status":"killed","error":"用户停止"}}`))
	task = findTask(t, lastTasksEvent(t, *events).Tasks, "t1")
	if task.Status != "stopped" || task.Error != "用户停止" {
		t.Fatalf("task_updated 任务 = %#v", task)
	}

	session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_started","task_id":"t2","description":"生成报告"}`))
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_notification","task_id":"t2","status":"completed","summary":"报告已生成","duration_ms":3000,"output_file":"/tmp/report.txt"}`))
	task = findTask(t, lastTasksEvent(t, *events).Tasks, "t2")
	if task.Status != "completed" || task.Summary != "报告已生成" || task.DurationMS == nil || *task.DurationMS != 3000 || task.OutputFile != "/tmp/report.txt" {
		t.Fatalf("task_notification 任务 = %#v", task)
	}
	notice, ok := findNoticeEvent(t, *events, "task-notification")
	if !ok || notice.TaskID != "t2" || notice.Status != "completed" || notice.Summary != "报告已生成" || notice.OutputFile != "/tmp/report.txt" || notice.Level != "info" {
		t.Fatalf("任务通知卡片 = %#v", notice)
	}
	if notice.Key != "task-notification:t2:completed" {
		t.Fatalf("任务通知 key = %q", notice.Key)
	}

	session.handleClaudeLine([]byte(`{"type":"system","subtype":"background_tasks_changed","tasks":[{"task_id":"t3","task_type":"bash","description":"监听日志"}]}`))
	tasks = lastTasksEvent(t, *events).Tasks
	if task := findTask(t, tasks, "t3"); task.Status != "running" || task.Description != "监听日志" {
		t.Fatalf("background_tasks_changed 任务 = %#v", task)
	}
	if task := findTask(t, tasks, "t2"); task.Status != "completed" {
		t.Fatalf("background_tasks_changed 不应删除已完成任务: %#v", task)
	}

	session.handleClaudeLine([]byte(`{"type":"tool_progress","tool_use_id":"call-2","tool_name":"Bash","task_id":"t3","elapsed_time_seconds":3.5}`))
	toolUpdated := findByItemID(t, *events, EventToolUpdated, "call-2")
	if toolUpdated.DurationMS != 3500 {
		t.Fatalf("工具进度耗时 = %#v", toolUpdated)
	}
	task = findTask(t, lastTasksEvent(t, *events).Tasks, "t3")
	if task.DurationMS == nil || *task.DurationMS != 3500 || task.LastToolName != "Bash" {
		t.Fatalf("tool_progress 更新任务 = %#v", task)
	}

	before := session.badLines
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_started"}`))
	session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_progress","task_id":"t1","usage":"bad"}`))
	session.handleClaudeLine([]byte(`{"type":"tool_progress","elapsed_time_seconds":"bad"}`))
	if session.badLines != before {
		t.Fatalf("异常任务负载不应计入坏行: badLines=%d", session.badLines)
	}
}

func TestTurnCompletedClearsFinishedTasks(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	tracker := session.claudeTaskTracker()
	tracker.Upsert(TaskEntry{ID: "t1", Description: "运行中", Status: "running"})
	tracker.Upsert(TaskEntry{ID: "t2", Description: "已完成", Status: "completed"})
	tracker.Upsert(TaskEntry{ID: "t3", Description: "已停止", Status: "stopped"})
	session.emitTasks(tracker)
	session.finishTurn(StateIdle, "", nil)
	tasks := lastTasksEvent(t, *events).Tasks
	if len(tasks) != 1 || tasks[0].ID != "t1" {
		t.Fatalf("回合结束后任务 = %#v", tasks)
	}
}

func TestClaudeTaskStop(t *testing.T) {
	t.Run("error response reverts task", func(t *testing.T) {
		session, events := newTestSession(AgentClaude)
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_started","task_id":"t1","description":"构建"}`))
		if err := session.StopTask("t1"); err != nil {
			t.Fatalf("StopTask() error = %v", err)
		}
		if task := findTask(t, lastTasksEvent(t, *events).Tasks, "t1"); task.Status != "stopping" {
			t.Fatalf("停止中任务状态 = %#v", task)
		}
		output := buffer.String()
		if !strings.Contains(output, `"subtype":"stop_task"`) || !strings.Contains(output, `"task_id":"t1"`) {
			t.Fatalf("stop_task 控制请求输出 = %s", output)
		}
		requestID := requestIDFromBuffer(t, buffer, "stop_task")
		session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"error","request_id":"` + requestID + `","error":"任务不存在"}}`))
		if task := findTask(t, lastTasksEvent(t, *events).Tasks, "t1"); task.Status != "running" {
			t.Fatalf("错误响应后任务状态 = %#v", task)
		}
		notice, ok := findNoticeEvent(t, *events, "task-stop")
		if !ok || notice.Level != "error" || notice.Text != "任务不存在" {
			t.Fatalf("停止失败提示 = %#v", notice)
		}
	})

	t.Run("success keeps stopping", func(t *testing.T) {
		session, events := newTestSession(AgentClaude)
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_started","task_id":"t1","description":"构建"}`))
		if err := session.StopTask("t1"); err != nil {
			t.Fatalf("StopTask() error = %v", err)
		}
		requestID := requestIDFromBuffer(t, buffer, "stop_task")
		session.handleClaudeLine([]byte(`{"type":"control_response","response":{"subtype":"success","request_id":"` + requestID + `"}}`))
		if task := findTask(t, lastTasksEvent(t, *events).Tasks, "t1"); task.Status != "stopping" {
			t.Fatalf("成功响应后任务状态 = %#v", task)
		}
		if _, ok := findNoticeEvent(t, *events, "task-stop"); ok {
			t.Fatalf("成功响应不应产生错误提示")
		}
	})

	t.Run("timeout reverts task", func(t *testing.T) {
		session, _ := newTestSession(AgentClaude)
		session.taskStopTimeout = 30 * time.Millisecond
		buffer := &bufferWriteCloser{}
		session.process = &process{stdin: buffer}
		var mu sync.Mutex
		var captured []Event
		session.publish = func(event Event) {
			mu.Lock()
			captured = append(captured, event)
			mu.Unlock()
		}
		readEvents := func() []Event {
			mu.Lock()
			defer mu.Unlock()
			return append([]Event(nil), captured...)
		}
		session.handleClaudeLine([]byte(`{"type":"system","subtype":"task_started","task_id":"t1","description":"构建"}`))
		if err := session.StopTask("t1"); err != nil {
			t.Fatalf("StopTask() error = %v", err)
		}
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			events := readEvents()
			if task := findTask(t, lastTasksEvent(t, events).Tasks, "t1"); task.Status == "running" {
				notice, ok := findNoticeEvent(t, events, "task-stop")
				if !ok || notice.Level != "warning" {
					t.Fatalf("超时提示 = %#v", notice)
				}
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("超时后任务未恢复运行状态")
	})

	t.Run("unsupported and missing tasks", func(t *testing.T) {
		claude, _ := newTestSession(AgentClaude)
		if err := claude.StopTask("missing"); err == nil || !strings.Contains(err.Error(), "不存在") {
			t.Fatalf("不存在任务错误 = %v", err)
		}
		claude.handleClaudeLine([]byte(`{"type":"system","subtype":"task_started","task_id":"done","description":"任务"}`))
		claude.handleClaudeLine([]byte(`{"type":"system","subtype":"task_updated","task_id":"done","patch":{"status":"completed"}}`))
		if err := claude.StopTask("done"); err == nil || !strings.Contains(err.Error(), "无法停止") {
			t.Fatalf("已完成任务错误 = %v", err)
		}
		codex, _ := newTestSession(AgentCodex)
		if err := codex.StopTask("any"); err == nil || !strings.Contains(err.Error(), "不支持") {
			t.Fatalf("Codex 停止任务错误 = %v", err)
		}
	})
}

func requestIDFromBuffer(t *testing.T, buffer *bufferWriteCloser, subtype string) string {
	t.Helper()
	for _, line := range strings.Split(buffer.String(), "\n") {
		if !strings.Contains(line, `"subtype":"`+subtype+`"`) {
			continue
		}
		var message struct {
			RequestID string `json:"request_id"`
		}
		if json.Unmarshal([]byte(line), &message) == nil && message.RequestID != "" {
			return message.RequestID
		}
	}
	t.Fatalf("未找到 %s 控制请求，输出: %s", subtype, buffer.String())
	return ""
}

func TestClaudeSubagentRouting(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.currentMessageID = "msg-main"
	session.handleClaudeLine([]byte(`{"type":"stream_event","parent_tool_use_id":"tool-agent","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"子代理文本"}}}`))
	session.handleClaudeLine([]byte(`{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"主文本"}}}`))
	var deltaParent, deltaItem string
	for _, event := range *events {
		if event.Type != EventMessageDelta {
			continue
		}
		var data MessageDeltaData
		_ = json.Unmarshal(event.Data, &data)
		if data.Text == "子代理文本" {
			deltaParent, deltaItem = data.ParentToolUseID, data.ItemID
		}
	}
	if deltaParent != "tool-agent" || !strings.HasPrefix(deltaItem, "sub:tool-agent:") {
		t.Fatalf("子代理增量 = parent:%q item:%q", deltaParent, deltaItem)
	}

	session.handleClaudeLine([]byte(`{"type":"assistant","parent_tool_use_id":"tool-agent","uuid":"sub-u1","message":{"id":"sub-m1","content":[{"type":"text","text":"子代理回复"},{"type":"tool_use","id":"sub-tool-1","name":"Bash","input":{"command":"ls"}},{"type":"tool_use","id":"sub-plan-1","name":"TaskCreate","input":{"subject":"不应进入主计划"}}]}}`))
	session.handleClaudeLine([]byte(`{"type":"assistant","uuid":"main-u1","message":{"id":"main-m1","content":[{"type":"text","text":"主回复"}]}}`))
	session.handleClaudeLine([]byte(`{"type":"user","parent_tool_use_id":"tool-agent","message":{"content":[{"type":"tool_result","tool_use_id":"sub-tool-1","content":"ok"}]}}`))

	subText, mainText, subTool, subResult, subPlanNested := false, false, false, false, false
	for _, event := range *events {
		switch event.Type {
		case EventMessageCompleted:
			var data MessageCompletedData
			_ = json.Unmarshal(event.Data, &data)
			if data.Text == "子代理回复" && data.ParentToolUseID == "tool-agent" && strings.HasPrefix(data.ItemID, "sub:tool-agent:") {
				subText = true
			}
			if data.Text == "主回复" && data.ParentToolUseID == "" {
				mainText = true
			}
		case EventToolStarted:
			var data ToolEventData
			_ = json.Unmarshal(event.Data, &data)
			if data.ItemID == "sub-tool-1" && data.ParentToolUseID == "tool-agent" {
				subTool = true
			}
			if data.ItemID == "sub-plan-1" && data.ParentToolUseID == "tool-agent" {
				subPlanNested = true
			}
		case EventToolCompleted:
			var data ToolEventData
			_ = json.Unmarshal(event.Data, &data)
			if data.ItemID == "sub-tool-1" && data.ParentToolUseID == "tool-agent" {
				subResult = true
			}
		}
	}
	if !subText || !mainText || !subTool || !subResult {
		t.Fatalf("子代理路由结果 = subText:%v mainText:%v subTool:%v subResult:%v events:%v", subText, mainText, subTool, subResult, eventTypes(*events))
	}
	if !subPlanNested {
		t.Fatalf("子代理任务工具应作为嵌套工具事件路由")
	}
	if len(planEvents(t, *events)) != 0 {
		t.Fatalf("子代理任务工具不应更新主计划: %#v", planEvents(t, *events))
	}

	forkSession, forkEvents := newTestSession(AgentClaude)
	forkSession.handleClaudeLine([]byte(`{"type":"assistant","parent_tool_use_id":"forked-command-skill-a","uuid":"fork-u1","message":{"id":"fork-m1","content":[{"type":"thinking","thinking":"技能思考"}]}}`))
	found := false
	for _, event := range *forkEvents {
		if event.Type != EventReasoningComplete {
			continue
		}
		var data MessageCompletedData
		_ = json.Unmarshal(event.Data, &data)
		if data.ParentToolUseID == "forked-command-skill-a" && strings.HasPrefix(data.ItemID, "sub:forked-command-skill-a:") {
			found = true
		}
	}
	if !found {
		t.Fatalf("forked-command 子代理消息应带父标识: %v", eventTypes(*forkEvents))
	}
}

func TestCodexCollabAgentItems(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "item/started", map[string]any{
		"threadId": "thread-main",
		"item": map[string]any{
			"id": "collab-1", "type": "collabAgentToolCall", "tool": "spawnAgent", "status": "inProgress",
			"senderThreadId": "thread-main", "receiverThreadIds": []string{"thread-b"}, "prompt": "检查代码",
		},
	})
	started := findByItemID(t, *events, EventToolStarted, "collab-1")
	if started.Name != "subagent" || !strings.Contains(started.Title, "创建子代理") || !strings.Contains(started.Title, "thread-b") {
		t.Fatalf("子代理工具开始 = %#v", started)
	}
	message := "完成检查"
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item": map[string]any{
			"id": "collab-1", "type": "collabAgentToolCall", "tool": "spawnAgent", "status": "completed",
			"senderThreadId": "thread-main", "receiverThreadIds": []string{"thread-b"},
			"agentsStates": map[string]any{"thread-b": map[string]any{"status": "completed", "message": message}},
		},
	})
	completed := findByItemID(t, *events, EventToolCompleted, "collab-1")
	if completed.Status != "completed" || !strings.Contains(completed.Output, "thread-b: completed - 完成检查") || completed.Error != "" {
		t.Fatalf("子代理工具完成 = %#v", completed)
	}

	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item": map[string]any{
			"id": "collab-2", "type": "collabAgentToolCall", "tool": "wait", "status": "failed",
			"senderThreadId": "thread-main", "receiverThreadIds": []string{"thread-c"},
			"agentsStates": map[string]any{"thread-c": map[string]any{"status": "errored", "message": "超时"}},
		},
	})
	failed := findByItemID(t, *events, EventToolCompleted, "collab-2")
	if failed.Status != "failed" || failed.Error != "超时" {
		t.Fatalf("失败子代理工具 = %#v", failed)
	}
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main",
		"item":     map[string]any{"id": "collab-3", "type": "collabAgentToolCall", "tool": "interruptAgent", "status": "interrupted", "senderThreadId": "thread-main", "receiverThreadIds": []string{"thread-b"}},
	})
	if interrupted := findByItemID(t, *events, EventToolCompleted, "collab-3"); interrupted.Status != "interrupted" || !strings.Contains(interrupted.Title, "中断子代理") {
		t.Fatalf("中断子代理工具 = %#v", interrupted)
	}

	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main", "item": map[string]any{"id": "act-1", "type": "subAgentActivity", "kind": "started", "agentPath": "/root/explorer", "agentThreadId": "thread-b"},
	})
	task := findTask(t, lastTasksEvent(t, *events).Tasks, "thread-b")
	if task.Kind != "subagent" || task.Status != "running" || task.Stoppable || task.Description != "/root/explorer" {
		t.Fatalf("子代理任务开始 = %#v", task)
	}
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main", "item": map[string]any{"id": "act-2", "type": "subAgentActivity", "kind": "completed", "agentPath": "/root/explorer", "agentThreadId": "thread-b"},
	})
	if task := findTask(t, lastTasksEvent(t, *events).Tasks, "thread-b"); task.Status != "completed" {
		t.Fatalf("子代理任务完成 = %#v", task)
	}
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main", "item": map[string]any{"id": "act-3", "type": "subAgentActivity", "kind": "interrupted", "agentPath": "/root/other", "agentThreadId": "thread-c"},
	})
	if task := findTask(t, lastTasksEvent(t, *events).Tasks, "thread-c"); task.Status != "stopped" {
		t.Fatalf("子代理任务中断 = %#v", task)
	}

	notifyFakeCodex(session, "item/commandExecution/terminalInteraction", map[string]any{
		"threadId": "thread-main", "itemId": "cmd-1", "processId": "p1", "stdin": "yes",
	})
	updated := findByItemID(t, *events, EventToolUpdated, "cmd-1")
	if !strings.Contains(updated.OutputDelta, "[输入] yes") {
		t.Fatalf("交互输入更新 = %#v", updated)
	}

	before := session.badLines
	notifyFakeCodex(session, "item/completed", map[string]any{"threadId": "thread-main", "item": "invalid"})
	notifyFakeCodex(session, "item/commandExecution/terminalInteraction", map[string]any{"threadId": "thread-main", "itemId": 1})
	if session.badLines != before {
		t.Fatalf("异常任务负载不应计入坏行: badLines=%d", session.badLines)
	}
}

func TestClaudeForwardSubagentTextArgument(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	arguments := strings.Join(session.claudeArguments(), " ")
	if !strings.Contains(arguments, "--forward-subagent-text") {
		t.Fatalf("Claude 启动参数缺少 --forward-subagent-text: %s", arguments)
	}
}

func TestManagerStopTaskErrors(t *testing.T) {
	manager := NewManager(nil)
	if err := manager.StopTask("task-missing", "session-missing", "task-1"); err == nil {
		t.Fatal("不存在的会话应返回错误")
	}
	codexSession, _ := newTestSession(AgentCodex)
	codexSession.TaskID = "task-1"
	codexSession.ID = "session-1"
	manager.sessions["session-1"] = codexSession
	if err := manager.StopTask("task-1", "session-1", "task-x"); err == nil || !strings.Contains(err.Error(), "不支持") {
		t.Fatalf("Codex 会话停止任务错误 = %v", err)
	}
}
