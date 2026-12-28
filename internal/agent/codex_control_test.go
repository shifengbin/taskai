package agent

import (
	"encoding/json"
	"strings"
	"testing"

	"taskai/internal/settings"
)

func goalEventGoal(t *testing.T, events chan Event) *GoalState {
	t.Helper()
	event := waitAgentEvent(t, events, EventGoal, nil)
	var data GoalEventData
	if err := json.Unmarshal(event.Data, &data); err != nil {
		t.Fatal(err)
	}
	return data.Goal
}

func TestCodexStartReviewTargetsAndFailures(t *testing.T) {
	cases := []struct {
		name   string
		target ReviewTarget
		check  map[string]any
	}{
		{
			name:   "未提交变更",
			target: ReviewTarget{Type: "uncommittedChanges"},
			check:  map[string]any{"type": "uncommittedChanges"},
		},
		{
			name:   "基准分支",
			target: ReviewTarget{Type: "baseBranch", Branch: " main "},
			check:  map[string]any{"type": "baseBranch", "branch": "main"},
		},
		{
			name:   "提交",
			target: ReviewTarget{Type: "commit", SHA: " abc123 ", Title: "修复问题"},
			check:  map[string]any{"type": "commit", "sha": "abc123", "title": "修复问题"},
		},
		{
			name:   "自定义说明",
			target: ReviewTarget{Type: "custom", Instructions: "检查错误处理"},
			check:  map[string]any{"type": "custom", "instructions": "检查错误处理"},
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
			requests := startFakeCodexRequests(t, session)
			done := make(chan error, 1)
			go func() { done <- session.StartReview(testCase.target) }()
			request := waitFakeCodexRequest(t, requests, "review/start")
			params, _ := request["params"].(map[string]any)
			if params["threadId"] != "thread-main" {
				t.Fatalf("review/start 线程 = %#v", params)
			}
			target, _ := params["target"].(map[string]any)
			for key, want := range testCase.check {
				if target[key] != want {
					t.Fatalf("review target[%s] = %#v, want %#v (all=%#v)", key, target[key], want, target)
				}
			}
			respondFakeCodex(session, request, map[string]any{"reviewThreadId": "thread-main", "turn": map[string]any{"id": "turn-review"}})
			if err := <-done; err != nil {
				t.Fatalf("StartReview() error = %v", err)
			}
			session.mu.Lock()
			working := session.working
			turnID := session.currentTurnID
			session.mu.Unlock()
			if !working || turnID != "turn-review" {
				t.Fatalf("审查启动后状态 working=%t turn=%q", working, turnID)
			}
			waitAgentEvent(t, events, EventSessionState, nil)
		})
	}

	t.Run("非法目标不发送请求", func(t *testing.T) {
		invalidTargets := []ReviewTarget{
			{Type: "baseBranch"},
			{Type: "commit", SHA: "  "},
			{Type: "custom", Instructions: ""},
			{Type: "unknown"},
		}
		for _, target := range invalidTargets {
			session, _ := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
			requests := startFakeCodexRequests(t, session)
			if err := session.StartReview(target); err == nil {
				t.Fatalf("非法审查目标 %#v 应报错", target)
			}
			waitFakeCodexNoRequest(t, requests)
		}
	})

	t.Run("非 Codex 或执行中拒绝", func(t *testing.T) {
		claude, _ := newAsyncTitleSession(t, AgentClaude)
		if err := claude.StartReview(ReviewTarget{Type: "uncommittedChanges"}); err == nil || !strings.Contains(err.Error(), "只有 Codex") {
			t.Fatalf("Claude 审查 error = %v", err)
		}
		session, _ := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
		session.working = true
		if err := session.StartReview(ReviewTarget{Type: "uncommittedChanges"}); err == nil {
			t.Fatal("执行中不应启动审查")
		}
	})

	t.Run("失败响应恢复空闲", func(t *testing.T) {
		session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
		requests := startFakeCodexRequests(t, session)
		done := make(chan error, 1)
		go func() { done <- session.StartReview(ReviewTarget{Type: "uncommittedChanges"}) }()
		request := waitFakeCodexRequest(t, requests, "review/start")
		failFakeCodex(t, session, request, "审查失败")
		if err := <-done; err == nil || !strings.Contains(err.Error(), "审查失败") {
			t.Fatalf("StartReview() error = %v", err)
		}
		session.mu.Lock()
		working := session.working
		state := session.state
		session.mu.Unlock()
		if working || state != StateIdle {
			t.Fatalf("失败后状态 working=%t state=%q", working, state)
		}
		event := waitAgentEvent(t, events, EventTurnCompleted, nil)
		var data TurnEventData
		if err := json.Unmarshal(event.Data, &data); err != nil {
			t.Fatal(err)
		}
		if data.Status != "failed" || !strings.Contains(data.Error, "审查失败") {
			t.Fatalf("失败回合事件 = %#v", data)
		}
	})
}

func TestCodexReviewModeItems(t *testing.T) {
	session, events := newAsyncTitleSession(t, AgentCodex)
	session.handleCodexLine([]byte(`{"method":"item/started","params":{"item":{"id":"rev-1","type":"enteredReviewMode","review":"未提交变更"}}}`))
	if len(drainFakeCodexEvents(events)) != 0 {
		t.Fatal("审查开始 item 未完成时不应推送提示")
	}
	session.handleCodexLine([]byte(`{"method":"item/completed","params":{"item":{"id":"rev-1","type":"enteredReviewMode","review":"未提交变更"}}}`))
	event := waitAgentEvent(t, events, EventNotice, nil)
	var notice NoticeEventData
	if err := json.Unmarshal(event.Data, &notice); err != nil {
		t.Fatal(err)
	}
	if notice.Kind != "review" || notice.Text != "开始代码审查" || notice.Details != "未提交变更" {
		t.Fatalf("审查开始提示 = %#v", notice)
	}
	session.handleCodexLine([]byte(`{"method":"item/completed","params":{"item":{"id":"rev-2","type":"exitedReviewMode","review":"完成"}}}`))
	event = waitAgentEvent(t, events, EventNotice, nil)
	if err := json.Unmarshal(event.Data, &notice); err != nil {
		t.Fatal(err)
	}
	if notice.Kind != "review" || notice.Text != "代码审查完成" || notice.Details != "完成" {
		t.Fatalf("审查完成提示 = %#v", notice)
	}
	// 异常 item 跳过且不累计坏行。
	badLines := session.badLines
	session.handleCodexLine([]byte(`{"method":"item/completed","params":{"item":"bad"}}`))
	if session.badLines != badLines {
		t.Fatalf("异常 item 改变了坏行计数: %d -> %d", badLines, session.badLines)
	}
}

func TestCodexRenameThread(t *testing.T) {
	session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
	session.titleResolved = false
	requests := startFakeCodexRequests(t, session)
	if err := session.RenameThread("  "); err == nil {
		t.Fatal("空名称应报错")
	}
	waitFakeCodexNoRequest(t, requests)

	done := make(chan error, 1)
	go func() { done <- session.RenameThread(" 新会话名称 ") }()
	request := waitFakeCodexRequest(t, requests, "thread/name/set")
	params, _ := request["params"].(map[string]any)
	if params["threadId"] != "thread-main" || params["name"] != "新会话名称" {
		t.Fatalf("thread/name/set 参数 = %#v", params)
	}
	respondFakeCodex(session, request, map[string]any{})
	if err := <-done; err != nil {
		t.Fatalf("RenameThread() error = %v", err)
	}
	session.mu.Lock()
	title := session.title
	session.mu.Unlock()
	if title != "新会话名称" {
		t.Fatalf("重命名后标题 = %q", title)
	}
	event := waitAgentEvent(t, events, EventSessionTitle, nil)
	var titleData SessionTitleData
	if err := json.Unmarshal(event.Data, &titleData); err != nil {
		t.Fatal(err)
	}
	if titleData.Title != "新会话名称" {
		t.Fatalf("标题事件 = %#v", titleData)
	}

	claude, _ := newAsyncTitleSession(t, AgentClaude)
	if err := claude.RenameThread("名称"); err == nil || !strings.Contains(err.Error(), "只有 Codex") {
		t.Fatalf("Claude 重命名 error = %v", err)
	}
}

func TestCodexGoalSetClearGetAndNotifications(t *testing.T) {
	session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
	requests := startFakeCodexRequests(t, session)
	done := make(chan error, 1)
	go func() { done <- session.SetGoal(" 完成重构 ") }()
	request := waitFakeCodexRequest(t, requests, "thread/goal/set")
	params, _ := request["params"].(map[string]any)
	if params["threadId"] != "thread-main" || params["objective"] != "完成重构" || params["origin"] != "user" {
		t.Fatalf("thread/goal/set 参数 = %#v", params)
	}
	respondFakeCodex(session, request, map[string]any{"goal": map[string]any{
		"threadId": "thread-main", "objective": "完成重构", "status": "active",
		"tokensUsed": 120, "tokenBudget": 5000, "timeUsedSeconds": 30, "updatedAt": 1000,
	}})
	if err := <-done; err != nil {
		t.Fatalf("SetGoal() error = %v", err)
	}
	goal := goalEventGoal(t, events)
	if goal == nil || goal.Objective != "完成重构" || goal.Status != "active" || goal.TokensUsed != 120 || goal.TokenBudget == nil || *goal.TokenBudget != 5000 || goal.TimeUsedSeconds != 30 {
		t.Fatalf("目标事件 = %#v", goal)
	}
	if err := session.SetGoal("   "); err == nil {
		t.Fatal("空目标应报错")
	}
	waitFakeCodexNoRequest(t, requests)

	go func() { done <- session.ClearGoal() }()
	request = waitFakeCodexRequest(t, requests, "thread/goal/clear")
	params, _ = request["params"].(map[string]any)
	if params["threadId"] != "thread-main" || params["origin"] != "user" {
		t.Fatalf("thread/goal/clear 参数 = %#v", params)
	}
	respondFakeCodex(session, request, map[string]any{"cleared": true})
	if err := <-done; err != nil {
		t.Fatalf("ClearGoal() error = %v", err)
	}
	if cleared := goalEventGoal(t, events); cleared != nil {
		t.Fatalf("清除目标事件 = %#v", cleared)
	}

	// 启动刷新使用 thread/goal/get。
	go session.refreshCodexGoal()
	request = waitFakeCodexRequest(t, requests, "thread/goal/get")
	respondFakeCodex(session, request, map[string]any{"goal": map[string]any{
		"threadId": "thread-main", "objective": "读取目标", "status": "paused",
	}})
	if goal = goalEventGoal(t, events); goal == nil || goal.Objective != "读取目标" || goal.Status != "paused" {
		t.Fatalf("get 目标事件 = %#v", goal)
	}

	notifyFakeCodex(session, "thread/goal/updated", map[string]any{
		"threadId": "thread-main",
		"goal":     map[string]any{"threadId": "thread-main", "objective": "通知目标", "status": "complete", "tokensUsed": 42},
	})
	if goal = goalEventGoal(t, events); goal == nil || goal.Objective != "通知目标" || goal.TokensUsed != 42 {
		t.Fatalf("目标更新通知 = %#v", goal)
	}
	notifyFakeCodex(session, "thread/goal/cleared", map[string]any{"threadId": "thread-main"})
	if cleared := goalEventGoal(t, events); cleared != nil {
		t.Fatalf("目标清除通知 = %#v", cleared)
	}
	// 异常通知负载不累计坏行。
	badLines := session.badLines
	notifyFakeCodex(session, "thread/goal/updated", map[string]any{"goal": "bad"})
	if session.badLines != badLines {
		t.Fatalf("异常目标通知改变坏行计数: %d -> %d", badLines, session.badLines)
	}

	claude, _ := newAsyncTitleSession(t, AgentClaude)
	if err := claude.SetGoal("目标"); err == nil || !strings.Contains(err.Error(), "只有 Codex") {
		t.Fatalf("Claude 设置目标 error = %v", err)
	}
}

func TestCodexSkillsRefreshAndChangedNotification(t *testing.T) {
	session, events := newFakeCodexSession(t, "model-a", settings.AgentChatPermissionModeBypass)
	session.skills = []Skill{{Name: "old", Description: "旧技能"}}
	requests := startFakeCodexRequests(t, session)
	done := make(chan error, 1)
	go func() { done <- session.RefreshSkills() }()
	request := waitFakeCodexRequest(t, requests, "skills/list")
	params, _ := request["params"].(map[string]any)
	if params["forceReload"] != true {
		t.Fatalf("刷新技能参数 = %#v", params)
	}
	respondFakeCodex(session, request, map[string]any{"data": []map[string]any{
		{"skills": []map[string]any{
			{"name": "new-skill", "description": "新技能", "path": "/skills/new", "enabled": true},
			{"name": "disabled", "enabled": false},
		}},
	}})
	if err := <-done; err != nil {
		t.Fatalf("RefreshSkills() error = %v", err)
	}
	event := waitAgentEvent(t, events, EventCommandsUpdated, nil)
	var commands CommandsEventData
	if err := json.Unmarshal(event.Data, &commands); err != nil {
		t.Fatal(err)
	}
	if len(commands.Skills) != 1 || commands.Skills[0].Name != "new-skill" || commands.Skills[0].Description != "新技能" {
		t.Fatalf("刷新后技能 = %#v", commands.Skills)
	}
	session.mu.Lock()
	kept := append([]Skill(nil), session.skills...)
	session.mu.Unlock()
	if len(kept) != 1 || kept[0].Name != "new-skill" {
		t.Fatalf("会话技能 = %#v", kept)
	}

	// 刷新失败保留旧技能。
	drainFakeCodexEvents(events)
	done = make(chan error, 1)
	go func() { done <- session.RefreshSkills() }()
	request = waitFakeCodexRequest(t, requests, "skills/list")
	failFakeCodex(t, session, request, "读取失败")
	if err := <-done; err == nil || !strings.Contains(err.Error(), "读取失败") {
		t.Fatalf("刷新失败 error = %v", err)
	}
	session.mu.Lock()
	kept = append([]Skill(nil), session.skills...)
	session.mu.Unlock()
	if len(kept) != 1 || kept[0].Name != "new-skill" {
		t.Fatalf("失败后技能被修改: %#v", kept)
	}

	// skills/changed 通知触发强制刷新。
	notifyFakeCodex(session, "skills/changed", map[string]any{})
	request = waitFakeCodexRequest(t, requests, "skills/list")
	params, _ = request["params"].(map[string]any)
	if params["forceReload"] != true {
		t.Fatalf("skills/changed 刷新参数 = %#v", params)
	}
	respondFakeCodex(session, request, map[string]any{"data": []map[string]any{
		{"skills": []map[string]any{{"name": "notified", "enabled": true}}},
	}})
	event = waitAgentEvent(t, events, EventCommandsUpdated, nil)
	if err := json.Unmarshal(event.Data, &commands); err != nil {
		t.Fatal(err)
	}
	if len(commands.Skills) != 1 || commands.Skills[0].Name != "notified" {
		t.Fatalf("skills/changed 后技能 = %#v", commands.Skills)
	}
}
