package agent

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func planEvents(t *testing.T, events []Event) []PlanState {
	t.Helper()
	result := make([]PlanState, 0)
	for _, event := range events {
		if event.Type != EventPlan {
			continue
		}
		var data PlanState
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatalf("解析计划事件失败: %v", err)
		}
		result = append(result, data)
	}
	return result
}

func claudeToolUseLine(t *testing.T, toolID, name string, input map[string]any) []byte {
	t.Helper()
	rawInput, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	line, err := json.Marshal(map[string]any{
		"type": "assistant", "uuid": "u-" + toolID,
		"message": map[string]any{"id": "m-" + toolID, "content": []map[string]any{{
			"type": "tool_use", "id": toolID, "name": name, "input": json.RawMessage(rawInput),
		}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return line
}

func claudeToolResultLine(t *testing.T, toolID, text string, isError bool) []byte {
	t.Helper()
	line, err := json.Marshal(map[string]any{
		"type": "user",
		"message": map[string]any{"content": []map[string]any{{
			"type": "tool_result", "tool_use_id": toolID, "is_error": isError,
			"content": []map[string]any{{"type": "text", "text": text}},
		}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return line
}

func TestClaudeTodoEnv(t *testing.T) {
	t.Setenv("CLAUDE_CODE_ENABLE_TODO_TOOLS", "")
	session, _ := newTestSession(AgentClaude)
	if env := session.agentProcessEnvironment(); !containsString(env, "CLAUDE_CODE_ENABLE_TODO_TOOLS=1") {
		t.Fatalf("Claude 环境未注入任务工具开关: %v", env)
	}

	t.Setenv("CLAUDE_CODE_ENABLE_TODO_TOOLS", "0")
	if env := session.agentProcessEnvironment(); containsString(env, "CLAUDE_CODE_ENABLE_TODO_TOOLS=1") {
		t.Fatalf("已有环境变量不应被覆盖: %v", env)
	}

	t.Setenv("CLAUDE_CODE_ENABLE_TODO_TOOLS", "")
	session.environmentProvider = func(_, _, _ string) []string {
		return []string{"CLAUDE_CODE_ENABLE_TODO_TOOLS=keep"}
	}
	env := session.agentProcessEnvironment()
	if !containsString(env, "CLAUDE_CODE_ENABLE_TODO_TOOLS=keep") || containsString(env, "CLAUDE_CODE_ENABLE_TODO_TOOLS=1") {
		t.Fatalf("环境提供方设置的值应保留且不重复注入: %v", env)
	}

	codexSession, _ := newTestSession(AgentCodex)
	if env := codexSession.agentProcessEnvironment(); containsString(env, "CLAUDE_CODE_ENABLE_TODO_TOOLS=1") {
		t.Fatalf("Codex 会话不应注入 Claude 任务工具开关: %v", env)
	}
}

func TestClaudeTodoStateMachine(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine(claudeToolUseLine(t, "call-1", "TaskCreate", map[string]any{"subject": "写测试", "description": "覆盖主流程"}))
	plans := planEvents(t, *events)
	if len(plans) != 1 || len(plans[0].Steps) != 1 || plans[0].Steps[0].Text != "写测试" || plans[0].Steps[0].Status != "pending" {
		t.Fatalf("TaskCreate 计划 = %#v", plans)
	}
	toolStarted, toolCompleted := false, false
	for _, event := range *events {
		if event.Type == EventToolStarted {
			toolStarted = true
		}
		if event.Type == EventToolCompleted {
			toolCompleted = true
		}
	}
	if toolStarted || toolCompleted {
		t.Fatalf("任务工具不应生成普通工具卡片: %v", eventTypes(*events))
	}

	// 重复 tool_use 不重复更新。
	session.handleClaudeLine(claudeToolUseLine(t, "call-1", "TaskCreate", map[string]any{"subject": "写测试"}))
	if len(planEvents(t, *events)) != 1 {
		t.Fatalf("重复 tool_use 不应重复推送计划事件")
	}

	session.handleClaudeLine(claudeToolResultLine(t, "call-1", `{"task":{"id":"1","subject":"写测试"}}`, false))
	plans = planEvents(t, *events)
	if len(plans) != 2 || plans[1].Steps[0].ID != "1" || plans[1].Steps[0].Text != "写测试" {
		t.Fatalf("TaskCreate 结果回填 ID 后计划 = %#v", plans)
	}

	session.handleClaudeLine(claudeToolUseLine(t, "call-2", "TaskUpdate", map[string]any{"taskId": "1", "status": "in_progress"}))
	plans = planEvents(t, *events)
	if len(plans) != 3 || plans[2].Steps[0].Status != "in_progress" {
		t.Fatalf("TaskUpdate 进行中计划 = %#v", plans)
	}

	session.handleClaudeLine(claudeToolUseLine(t, "call-3", "TaskUpdate", map[string]any{"taskId": "1", "status": "completed"}))
	session.handleClaudeLine(claudeToolResultLine(t, "call-3", "", false))
	plans = planEvents(t, *events)
	if plans[len(plans)-1].Steps[0].Status != "completed" {
		t.Fatalf("TaskUpdate 完成计划 = %#v", plans[len(plans)-1])
	}

	session.handleClaudeLine(claudeToolUseLine(t, "call-4", "TaskUpdate", map[string]any{"id": "1", "status": "deleted"}))
	plans = planEvents(t, *events)
	if len(plans[len(plans)-1].Steps) != 0 {
		t.Fatalf("TaskUpdate 删除后计划 = %#v", plans[len(plans)-1])
	}

	before := len(planEvents(t, *events))
	session.handleClaudeLine(claudeToolUseLine(t, "call-5", "TaskList", map[string]any{}))
	session.handleClaudeLine(claudeToolUseLine(t, "call-6", "TaskGet", map[string]any{"taskId": "1"}))
	if len(planEvents(t, *events)) != before {
		t.Fatalf("TaskList/TaskGet 不应推送计划事件")
	}

	// 未知 ID 带 subject 时新增；无 subject 时忽略。
	session.handleClaudeLine(claudeToolUseLine(t, "call-8", "TaskUpdate", map[string]any{"taskId": "missing", "subject": "新任务", "status": "pending"}))
	session.handleClaudeLine(claudeToolUseLine(t, "call-9", "TaskUpdate", map[string]any{"taskId": "missing-2", "status": "completed"}))
	plans = planEvents(t, *events)
	last := plans[len(plans)-1]
	if len(last.Steps) != 1 || last.Steps[0].ID != "missing" || last.Steps[0].Text != "新任务" {
		t.Fatalf("未知 ID 更新后计划 = %#v", last)
	}

	// TodoWrite 全量替换。
	session.handleClaudeLine(claudeToolUseLine(t, "call-10", "TodoWrite", map[string]any{"todos": []map[string]any{
		{"content": "一", "status": "pending"},
		{"content": "二", "status": "in_progress"},
		{"content": "三", "status": "completed"},
	}}))
	plans = planEvents(t, *events)
	last = plans[len(plans)-1]
	if len(last.Steps) != 3 || last.Steps[0].ID != "todo-1" || last.Steps[1].Status != "in_progress" || last.Steps[2].Status != "completed" {
		t.Fatalf("TodoWrite 计划 = %#v", last)
	}

	// 创建失败移除临时任务。
	session.handleClaudeLine(claudeToolUseLine(t, "call-11", "TaskCreate", map[string]any{"subject": "失败任务"}))
	session.handleClaudeLine(claudeToolResultLine(t, "call-11", "创建失败", true))
	plans = planEvents(t, *events)
	last = plans[len(plans)-1]
	for _, step := range last.Steps {
		if step.Text == "失败任务" {
			t.Fatalf("失败的任务应被移除: %#v", last)
		}
	}

	// 会话重置清空计划。
	session.handleClaudeLine([]byte(`{"type":"conversation_reset","new_conversation_id":"new-ref"}`))
	plans = planEvents(t, *events)
	last = plans[len(plans)-1]
	if len(last.Steps) != 0 {
		t.Fatalf("会话重置后计划应为空: %#v", last)
	}

	// 异常参数不导致坏行。
	badBefore := session.badLines
	session.handleClaudeLine(claudeToolUseLine(t, "call-12", "TaskUpdate", map[string]any{"taskId": 123, "status": []string{"bad"}}))
	if session.badLines != badBefore {
		t.Fatalf("异常任务参数不应计入坏行: badLines=%d", session.badLines)
	}
}

func TestClaudeTaskCreatePlainTextResult(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.handleClaudeLine(claudeToolUseLine(t, "call-create", "TaskCreate", map[string]any{"subject": "实现功能"}))
	session.handleClaudeLine(claudeToolResultLine(t, "call-create", "Task #12 created successfully: 实现功能", false))
	plans := planEvents(t, *events)
	last := plans[len(plans)-1]
	if len(last.Steps) != 1 || last.Steps[0].ID != "12" || last.Steps[0].Text != "实现功能" {
		t.Fatalf("纯文本 TaskCreate 结果后计划 = %#v", last)
	}
	session.handleClaudeLine(claudeToolUseLine(t, "call-update", "TaskUpdate", map[string]any{"taskId": "12", "status": "completed"}))
	plans = planEvents(t, *events)
	last = plans[len(plans)-1]
	if len(last.Steps) != 1 || last.Steps[0].Status != "completed" {
		t.Fatalf("TaskUpdate 更新后计划 = %#v", last)
	}
}

func TestClaudeTodoHistoryPlan(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-777777777777"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"user","uuid":"u1","message":{"role":"user","content":[{"type":"text","text":"开始"}]}}`,
		`{"type":"assistant","uuid":"a1","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"TaskCreate","input":{"subject":"实现接口"}}]}}`,
		`{"type":"user","uuid":"u2","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"text","text":"{\"task\":{\"id\":\"10\",\"subject\":\"实现接口\"}}"}]}]}}`,
		`{"type":"assistant","uuid":"a2","message":{"id":"m2","content":[{"type":"tool_use","id":"t2","name":"TaskUpdate","input":{"taskId":"10","status":"in_progress"}}]}}`,
		`{"type":"assistant","uuid":"a3","message":{"id":"m3","content":[{"type":"tool_use","id":"t3","name":"TaskUpdate","input":{"taskId":"10","status":"deleted"}}]}}`,
		`{"type":"assistant","uuid":"a4","message":{"id":"m4","content":[{"type":"tool_use","id":"t4","name":"TaskCreate","input":{"subject":"写文档"}}]}}`,
		`{"type":"user","uuid":"u3","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t4","content":[{"type":"text","text":"{\"task\":{\"id\":\"11\",\"subject\":\"写文档\"}}"}]}]}}`,
		`{"type":"assistant","uuid":"a5","message":{"id":"m5","content":[{"type":"text","text":"完成"}]}}`,
	)
	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if len(page.Items) != 2 || page.Items[1].Text != "完成" {
		t.Fatalf("任务工具不应进入历史工具条目: %#v", page.Items)
	}
	if page.Plan == nil || len(page.Plan.Steps) != 1 || page.Plan.Steps[0].ID != "11" || page.Plan.Steps[0].Text != "写文档" || page.Plan.Steps[0].Status != "pending" {
		t.Fatalf("Claude 历史计划 = %#v", page.Plan)
	}

	// 没有结果时保留临时 ID，且异常记录不影响解析。
	path2 := filepath.Join(home, "projects", claudeProjectSlug(directory), "session-2.jsonl")
	writeHistoryFixture(t, path2,
		`{"type":"assistant","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"TodoWrite","input":{"todos":[{"content":"测试","status":"pending"}]}}]}}`,
	)
	items, plan, err := parseClaudeHistory(path2)
	if err != nil || plan == nil || len(plan.Steps) != 1 || plan.Steps[0].ID != "todo-1" || len(items) != 0 {
		t.Fatalf("TodoWrite 历史解析 = items:%#v plan:%#v err:%v", items, plan, err)
	}
}

func TestClaudeTodoHistoryPlainTextCreateAndUpdate(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-999999999999"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	writeHistoryFixture(t, path,
		`{"type":"assistant","uuid":"a1","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"TaskCreate","input":{"subject":"实现接口"}}]}}`,
		`{"type":"user","uuid":"u1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"text","text":"Task #10 created successfully: 实现接口"}]}]}}`,
		`{"type":"assistant","uuid":"a2","message":{"id":"m2","content":[{"type":"tool_use","id":"t2","name":"TaskUpdate","input":{"taskId":"10","status":"completed"}}]}}`,
	)
	_, plan, err := parseClaudeHistory(path)
	if err != nil || plan == nil || len(plan.Steps) != 1 || plan.Steps[0].ID != "10" || plan.Steps[0].Status != "completed" {
		t.Fatalf("纯文本任务结果历史计划 = %#v, err=%v", plan, err)
	}
}

func TestClaudeTodoHistoryPlanOnlyOnLatestPage(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	sessionRef := "11111111-2222-4333-8444-888888888888"
	path := filepath.Join(home, "projects", claudeProjectSlug(directory), sessionRef+".jsonl")
	lines := make([]string, 0, 125)
	for index := 0; index < 61; index++ {
		lines = append(lines,
			fmt.Sprintf(`{"type":"user","uuid":"u%d","message":{"role":"user","content":[{"type":"text","text":"问题 %d"}]}}`, index, index),
			fmt.Sprintf(`{"type":"assistant","uuid":"a%d","message":{"id":"m%d","content":[{"type":"text","text":"回答 %d"}]}}`, index, index, index),
		)
	}
	lines = append(lines, `{"type":"assistant","message":{"id":"m-plan","content":[{"type":"tool_use","id":"t1","name":"TaskCreate","input":{"subject":"最后的任务"}}]}}`)
	writeHistoryFixture(t, path, lines...)

	page, err := ReadExternalHistory(directory, AgentClaude, sessionRef, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if page.Plan == nil || len(page.Plan.Steps) != 1 || page.Plan.Steps[0].Text != "最后的任务" {
		t.Fatalf("最新页计划 = %#v", page.Plan)
	}
	if !page.HasMore || page.NextCursor == "" {
		t.Fatalf("分页信息 = next:%q hasMore:%v", page.NextCursor, page.HasMore)
	}
	older, err := ReadExternalHistory(directory, AgentClaude, sessionRef, page.NextCursor)
	if err != nil {
		t.Fatalf("ReadExternalHistory(older) error = %v", err)
	}
	if older.Plan != nil {
		t.Fatalf("更早分页不应返回计划: %#v", older.Plan)
	}
}

func TestCodexPlanStepsAndItem(t *testing.T) {
	session, events := newTestSession(AgentCodex)
	session.sessionRef = "thread-main"
	notifyFakeCodex(session, "turn/plan/updated", map[string]any{
		"threadId": "thread-main", "turnId": "t1", "explanation": "步骤说明",
		"plan": []map[string]any{
			{"step": "一", "status": "pending"},
			{"step": "二", "status": "inProgress"},
			{"step": "三", "status": "completed"},
			{"step": "四", "status": "unknown"},
			{"step": "  ", "status": "pending"},
		},
	})
	plans := planEvents(t, *events)
	if len(plans) != 1 || plans[0].Explanation != "步骤说明" || len(plans[0].Steps) != 4 {
		t.Fatalf("turn/plan/updated 计划 = %#v", plans)
	}
	if plans[0].Steps[0].ID != "step-1" || plans[0].Steps[1].Status != "in_progress" || plans[0].Steps[2].Status != "completed" || plans[0].Steps[3].Status != "pending" {
		t.Fatalf("计划步骤 = %#v", plans[0].Steps)
	}

	notifyFakeCodex(session, "turn/plan/updated", map[string]any{
		"threadId": "thread-main", "turnId": "t2", "plan": []map[string]any{},
	})
	plans = planEvents(t, *events)
	if len(plans) != 2 || len(plans[1].Steps) != 0 {
		t.Fatalf("空计划 = %#v", plans)
	}

	notifyFakeCodex(session, "item/started", map[string]any{
		"threadId": "thread-main", "item": map[string]any{"id": "plan-1", "type": "plan", "text": ""},
	})
	notifyFakeCodex(session, "item/plan/delta", map[string]any{"threadId": "thread-main", "itemId": "plan-1", "delta": "先做"})
	notifyFakeCodex(session, "item/plan/delta", map[string]any{"threadId": "thread-main", "itemId": "plan-2", "delta": "忽略"})
	notifyFakeCodex(session, "item/plan/delta", map[string]any{"threadId": "thread-main", "itemId": "plan-1", "delta": "再做"})
	plans = planEvents(t, *events)
	last := plans[len(plans)-1]
	if last.Text != "先做再做" || !last.Draft {
		t.Fatalf("流式计划正文 = %#v", last)
	}
	notifyFakeCodex(session, "item/completed", map[string]any{
		"threadId": "thread-main", "item": map[string]any{"id": "plan-1", "type": "plan", "text": "完整计划"},
	})
	plans = planEvents(t, *events)
	last = plans[len(plans)-1]
	if last.Text != "完整计划" || last.Draft {
		t.Fatalf("完成计划正文 = %#v", last)
	}
	for _, event := range *events {
		if event.Type != EventToolStarted && event.Type != EventToolCompleted {
			continue
		}
		var data ToolEventData
		if json.Unmarshal(event.Data, &data) == nil && data.Name == "plan" {
			t.Fatalf("plan item 不应生成普通工具卡片: %#v", data)
		}
	}

	// 侧聊线程的计划不进入主会话。
	before := len(planEvents(t, *events))
	notifyFakeCodex(session, "turn/plan/updated", map[string]any{
		"threadId": "other-thread", "turnId": "t3", "plan": []map[string]any{{"step": "侧聊", "status": "pending"}},
	})
	notifyFakeCodex(session, "item/plan/delta", map[string]any{"threadId": "other-thread", "itemId": "plan-9", "delta": "侧聊正文"})
	if len(planEvents(t, *events)) != before {
		t.Fatalf("侧聊线程计划不应更新主会话")
	}

	badBefore := session.badLines
	notifyFakeCodex(session, "turn/plan/updated", map[string]any{"threadId": "thread-main", "plan": "invalid"})
	notifyFakeCodex(session, "item/completed", map[string]any{"threadId": "thread-main", "item": "invalid"})
	if session.badLines != badBefore {
		t.Fatalf("异常计划负载不应计入坏行: badLines=%d", session.badLines)
	}
}

func TestCodexPlanHistory(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	directory := filepath.Join(home, "workspace")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	writeRollout := func(sessionRef string, extra ...string) {
		path := filepath.Join(home, "sessions", "2026", "12", "25", "rollout-2026-12-25T10-00-00-"+sessionRef+".jsonl")
		lines := []string{
			`{"type":"session_meta","timestamp":"2026-12-25T02:00:00Z","payload":{"session_id":"` + sessionRef + `","id":"` + sessionRef + `","cwd":"` + directory + `","timestamp":"2026-12-25T02:00:00Z"}}`,
			`{"type":"response_item","payload":{"type":"message","id":"m1","role":"user","content":[{"type":"input_text","text":"规划一下"}]}}`,
		}
		lines = append(lines, extra...)
		writeHistoryFixture(t, path, lines...)
	}

	sessionRefPlan := "01a2c000-0000-7000-8000-000000000001"
	writeRollout(sessionRefPlan,
		`{"type":"response_item","payload":{"type":"plan","text":"旧计划"}}`,
		`{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"Plan","id":"p1","text":"最终计划"}}}`,
	)
	page, err := ReadExternalHistory(directory, AgentCodex, sessionRefPlan, "")
	if err != nil {
		t.Fatalf("ReadExternalHistory() error = %v", err)
	}
	if page.Plan == nil || page.Plan.Text != "最终计划" {
		t.Fatalf("Codex 历史计划 = %#v", page.Plan)
	}

	sessionRefNone := "01a2c000-0000-7000-8000-000000000002"
	writeRollout(sessionRefNone)
	noPlanPage, err := ReadExternalHistory(directory, AgentCodex, sessionRefNone, "")
	if err != nil || noPlanPage.Plan != nil {
		t.Fatalf("无计划历史 = plan:%#v err:%v", noPlanPage.Plan, err)
	}

	sessionRefBad := "01a2c000-0000-7000-8000-000000000003"
	writeRollout(sessionRefBad, `{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"Plan","id":"p1","text":123}}}`)
	badPage, err := ReadExternalHistory(directory, AgentCodex, sessionRefBad, "")
	if err != nil || badPage.Plan != nil {
		t.Fatalf("异常计划历史 = plan:%#v err:%v", badPage.Plan, err)
	}
}

func TestEmitPlanDedupesUnchangedSnapshots(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.emitPlan(PlanState{Steps: []PlanStep{{ID: "1", Text: "任务", Status: "pending"}}})
	session.emitPlan(PlanState{Steps: []PlanStep{{ID: "1", Text: "任务", Status: "pending"}}})
	if len(planEvents(t, *events)) != 1 {
		t.Fatalf("相同计划快照只应推送一次: %v", eventTypes(*events))
	}
	session.emitPlan(PlanState{})
	if len(planEvents(t, *events)) != 2 {
		t.Fatalf("计划清空应推送空快照: %v", eventTypes(*events))
	}

}
