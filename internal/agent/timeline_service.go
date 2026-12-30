package agent

import (
	"errors"
	"strconv"
	"strings"
	"time"
)

var timelineReadFlight flightGroup

// GetTimeline 返回统一时间线页：活动会话合并原生历史与实时事件，历史会话只读取原生记录。
func (manager *Manager) GetTimeline(target TimelineTarget, view, cursor string, limit int) (TimelinePage, error) {
	key := "timeline|" + target.TaskID + "|" + target.SessionID + "|" + target.Agent + "|" + target.SessionRef + "|" + view + "|" + cursor + "|" + strconv.Itoa(limit)
	value, err := timelineReadFlight.Do(key, func() (any, error) {
		return manager.getTimeline(target, view, cursor, limit)
	})
	if err != nil {
		return TimelinePage{}, err
	}
	return value.(TimelinePage), nil
}

func (manager *Manager) getTimeline(target TimelineTarget, view, cursor string, limit int) (TimelinePage, error) {
	view, err := normalizeTimelineView(view)
	if err != nil {
		return TimelinePage{}, err
	}
	if limit <= 0 {
		limit = timelineTurnsPerPage
	}
	if limit > timelineMaxTurnsPerPage {
		limit = timelineMaxTurnsPerPage
	}
	now := time.Now().UnixMilli()
	if strings.TrimSpace(target.SessionID) != "" {
		session := manager.session(target.TaskID, target.SessionID)
		if session == nil {
			return TimelinePage{}, newTimelineError("agent_session_not_found", "代理会话不存在或已结束")
		}
		info := session.Info()
		historyTurns, historyPlan, historyErr := manager.historyTurnsForSession(session, info)
		if historyErr != nil && info.Agent == AgentCodex {
			var cause *TimelineError
			session.mu.Lock()
			restored := session.resumeRef != "" || session.forkRef != ""
			session.mu.Unlock()
			if restored || !errors.As(historyErr, &cause) || cause.Code != "session_history_not_found" {
				return TimelinePage{}, newTimelineError("session_history_unavailable", "暂时无法读取 Codex 历史，请重新加载")
			}
		}
		page := TimelinePage{View: view, Info: &info}
		var pageErr error
		session.timeline.WithTurns(func(liveTurns []*rawTimelineTurn, seq uint64, state TimelineSessionState) {
			merged := mergeTimelineTurns(historyTurns, liveTurns)
			paged, next, hasMore, err := paginateRawTurns(merged, cursor, limit)
			if err != nil {
				pageErr = err
				return
			}
			page.Seq = seq
			page.State = buildTimelineSessionState(info, state, false)
			if page.State.Plan == nil && historyPlan != nil {
				page.State.Plan = clonePlanState(historyPlan)
			}
			page.Plan = clonePlanState(page.State.Plan)
			page.Turns = projectHistoryTurns(paged, view, now)
			page.NextCursor = next
			page.HasMore = hasMore
		})
		if pageErr != nil {
			return TimelinePage{}, pageErr
		}
		return page, nil
	}
	info, turns, plan, err := manager.loadHistoryTimeline(target)
	if err != nil {
		return TimelinePage{}, err
	}
	paged, next, hasMore, err := paginateRawTurns(turns, cursor, limit)
	if err != nil {
		return TimelinePage{}, err
	}
	state := TimelineSessionState{
		Title: info.Title, State: info.State, Mode: string(info.Mode), SessionRef: info.SessionRef,
		Model: info.Model, Models: info.Models, Commands: info.Commands, Skills: info.Skills,
		Effort: info.Effort, ReadOnly: true,
	}
	if plan != nil {
		state.Plan = clonePlanState(plan)
	}
	return TimelinePage{
		View:       view,
		Info:       &info,
		State:      state,
		Turns:      projectHistoryTurns(paged, view, now),
		NextCursor: next,
		HasMore:    hasMore,
		Plan:       clonePlanState(plan),
	}, nil
}

// GetTurnSteps 返回指定轮次的步骤列表（轻量字段）。
func (manager *Manager) GetTurnSteps(target TimelineTarget, turnID, cursor string, limit int) (TimelineStepListPage, error) {
	key := "steps|" + target.TaskID + "|" + target.SessionID + "|" + target.Agent + "|" + target.SessionRef + "|" + turnID + "|" + cursor + "|" + strconv.Itoa(limit)
	value, err := timelineReadFlight.Do(key, func() (any, error) {
		return manager.getTurnSteps(target, turnID, cursor, limit)
	})
	if err != nil {
		return TimelineStepListPage{}, err
	}
	return value.(TimelineStepListPage), nil
}

func (manager *Manager) getTurnSteps(target TimelineTarget, turnID, cursor string, limit int) (TimelineStepListPage, error) {
	if strings.TrimSpace(turnID) == "" {
		return TimelineStepListPage{}, newTimelineError("turn_not_found", "对话轮次不能为空")
	}
	if strings.TrimSpace(target.SessionID) != "" {
		session := manager.session(target.TaskID, target.SessionID)
		if session == nil {
			return TimelineStepListPage{}, newTimelineError("agent_session_not_found", "代理会话不存在或已结束")
		}
		if page, found, err := session.timeline.TurnSteps(turnID, cursor, limit); found {
			return page, err
		}
		info := session.Info()
		if strings.TrimSpace(info.SessionRef) != "" {
			turns, _, _ := manager.historyTurnsForSession(session, info)
			if turn := findRawTurn(turns, turnID); turn != nil {
				return buildTurnStepsPage(turn, cursor, limit)
			}
		}
		return TimelineStepListPage{}, newTimelineError("detail_expired", "对话轮次不存在或已失效，请刷新时间线")
	}
	_, turns, _, err := manager.loadHistoryTimeline(target)
	if err != nil {
		return TimelineStepListPage{}, err
	}
	turn := findRawTurn(turns, turnID)
	if turn == nil {
		return TimelineStepListPage{}, newTimelineError("detail_expired", "对话轮次不存在或已失效，请刷新时间线")
	}
	return buildTurnStepsPage(turn, cursor, limit)
}

// GetStepDetail 返回单个步骤的完整详情，支持截断和继续加载游标。
func (manager *Manager) GetStepDetail(target TimelineTarget, stepID, cursor string, limit int) (TimelineDetailPage, error) {
	key := "detail|" + target.TaskID + "|" + target.SessionID + "|" + target.Agent + "|" + target.SessionRef + "|" + stepID + "|" + cursor + "|" + strconv.Itoa(limit)
	value, err := timelineReadFlight.Do(key, func() (any, error) {
		return manager.getStepDetail(target, stepID, cursor, limit)
	})
	if err != nil {
		return TimelineDetailPage{}, err
	}
	return value.(TimelineDetailPage), nil
}

func (manager *Manager) getStepDetail(target TimelineTarget, stepID, cursor string, limit int) (TimelineDetailPage, error) {
	if strings.TrimSpace(stepID) == "" {
		return TimelineDetailPage{}, newTimelineError("step_not_found", "步骤不能为空")
	}
	buildPage := func(detail TimelineStepDetail, seq uint64) (TimelineDetailPage, error) {
		truncatedDetail, next, truncated, err := truncateStepDetail(detail, cursor, limit)
		if err != nil {
			return TimelineDetailPage{}, err
		}
		return TimelineDetailPage{
			Detail: truncatedDetail, NextCursor: next, HasMore: next != "", Truncated: truncated, Seq: seq,
		}, nil
	}
	if strings.TrimSpace(target.SessionID) != "" {
		session := manager.session(target.TaskID, target.SessionID)
		if session == nil {
			return TimelineDetailPage{}, newTimelineError("agent_session_not_found", "代理会话不存在或已结束")
		}
		if detail, _, found := session.timeline.FindStepDetail(stepID); found {
			return buildPage(detail, session.timeline.Seq())
		}
		info := session.Info()
		if strings.TrimSpace(info.SessionRef) != "" {
			turns, _, _ := manager.historyTurnsForSession(session, info)
			if step, _ := findRawStep(turns, stepID); step != nil {
				return buildPage(buildStepDetail(step), session.timeline.Seq())
			}
		}
		return TimelineDetailPage{}, newTimelineError("detail_expired", "详情已失效，请刷新时间线")
	}
	_, turns, _, err := manager.loadHistoryTimeline(target)
	if err != nil {
		return TimelineDetailPage{}, err
	}
	step, _ := findRawStep(turns, stepID)
	if step == nil {
		return TimelineDetailPage{}, newTimelineError("detail_expired", "详情已失效，请刷新时间线")
	}
	return buildPage(buildStepDetail(step), 0)
}

// GetTurnFileChanges 返回指定轮次按路径合并后的文件列表。
func (manager *Manager) GetTurnFileChanges(target TimelineTarget, turnID string) (TimelineFileChangesPage, error) {
	if strings.TrimSpace(turnID) == "" {
		return TimelineFileChangesPage{}, newTimelineError("turn_not_found", "对话轮次不能为空")
	}
	if strings.TrimSpace(target.SessionID) != "" {
		session := manager.session(target.TaskID, target.SessionID)
		if session == nil {
			return TimelineFileChangesPage{}, newTimelineError("agent_session_not_found", "代理会话不存在或已结束")
		}
		if page, found := session.timeline.TurnFileChanges(turnID); found {
			page.Seq = session.timeline.Seq()
			return page, nil
		}
		info := session.Info()
		if strings.TrimSpace(info.SessionRef) != "" {
			turns, _, _ := manager.historyTurnsForSession(session, info)
			if turn := findRawTurn(turns, turnID); turn != nil {
				return buildTurnFileChangesPage(turn), nil
			}
		}
		return TimelineFileChangesPage{}, newTimelineError("detail_expired", "文件更改已失效，请刷新时间线")
	}
	_, turns, _, err := manager.loadHistoryTimeline(target)
	if err != nil {
		return TimelineFileChangesPage{}, err
	}
	turn := findRawTurn(turns, turnID)
	if turn == nil {
		return TimelineFileChangesPage{}, newTimelineError("detail_expired", "文件更改已失效，请刷新时间线")
	}
	return buildTurnFileChangesPage(turn), nil
}

// SetDetailWatch 登记当前客户端展开查看的轮次、步骤和文件更改列表。
func (manager *Manager) SetDetailWatch(taskID, sessionID string, watch TimelineWatch) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return newTimelineError("agent_session_not_found", "代理会话不存在或已结束")
	}
	session.timeline.SetWatch(watch)
	return nil
}

// TruncateTimeline 截断消息后返回新的时间线页。
func (manager *Manager) TruncateTimeline(taskID, sessionID, messageID, view string) (TimelinePage, error) {
	if _, err := manager.Truncate(taskID, sessionID, messageID); err != nil {
		return TimelinePage{}, err
	}
	return manager.GetTimeline(TimelineTarget{TaskID: taskID, SessionID: sessionID}, view, "", 0)
}

func normalizeTimelineView(view string) (string, error) {
	view = strings.ToLower(strings.TrimSpace(view))
	switch view {
	case "", TimelineViewDetailed:
		return TimelineViewDetailed, nil
	case TimelineViewCompact:
		return TimelineViewCompact, nil
	default:
		return "", newTimelineError("unsupported_view", "不支持的时间线视图类型")
	}
}

func buildTimelineSessionState(info SessionInfo, extra TimelineSessionState, readOnly bool) TimelineSessionState {
	state := extra
	state.Title = info.Title
	state.State = info.State
	state.Mode = string(info.Mode)
	state.SessionRef = info.SessionRef
	state.Model = info.Model
	state.Models = append([]ModelInfo(nil), info.Models...)
	state.Commands = append([]Command(nil), info.Commands...)
	state.Skills = append([]Skill(nil), info.Skills...)
	state.Effort = info.Effort
	state.ReadOnly = readOnly
	return state
}

func (manager *Manager) historyTurnsForSession(session *Session, info SessionInfo) ([]*rawTimelineTurn, *PlanState, error) {
	if session == nil || strings.TrimSpace(info.SessionRef) == "" {
		return nil, nil, nil
	}
	return readHistoryTimelineTurns(session.Directory, info.Agent, info.SessionRef)
}

func (manager *Manager) loadHistoryTimeline(target TimelineTarget) (SessionInfo, []*rawTimelineTurn, *PlanState, error) {
	if strings.TrimSpace(target.TaskID) == "" {
		return SessionInfo{}, nil, nil, newTimelineError("invalid_target", "任务 ID 不能为空")
	}
	agentKind := strings.ToLower(strings.TrimSpace(target.Agent))
	if agentKind != AgentClaude && agentKind != AgentCodex {
		return SessionInfo{}, nil, nil, newTimelineError("unsupported_agent", "不支持的代理类型: "+target.Agent)
	}
	sessionRef := strings.TrimSpace(target.SessionRef)
	if !safeHistorySessionRef(sessionRef) {
		return SessionInfo{}, nil, nil, newTimelineError("invalid_target", "会话 ID 无效")
	}
	manager.mu.Lock()
	resolver := manager.taskDirectory
	manager.mu.Unlock()
	if resolver == nil {
		return SessionInfo{}, nil, nil, newTimelineError("invalid_target", "无法解析任务操作目录")
	}
	directory, err := resolver(target.TaskID)
	if err != nil {
		return SessionInfo{}, nil, nil, err
	}
	turns, plan, err := readHistoryTimelineTurns(directory, agentKind, sessionRef)
	if err != nil {
		return SessionInfo{}, nil, nil, timelineHistoryError(err)
	}
	info := SessionInfo{TaskID: target.TaskID, Agent: agentKind, SessionRef: sessionRef, State: StateExited}
	return info, turns, plan, nil
}

func readHistoryTimelineTurns(directory, agentKind, sessionRef string) ([]*rawTimelineTurn, *PlanState, error) {
	directory = canonicalHistoryDirectory(directory)
	if directory == "" {
		return nil, nil, newTimelineError("invalid_target", "任务操作目录不能为空")
	}
	agentKind = strings.ToLower(strings.TrimSpace(agentKind))
	if agentKind != AgentClaude && agentKind != AgentCodex {
		return nil, nil, newTimelineError("unsupported_agent", "不支持的代理类型: "+agentKind)
	}
	sessionRef = strings.TrimSpace(sessionRef)
	if !safeHistorySessionRef(sessionRef) {
		return nil, nil, newTimelineError("invalid_target", "会话 ID 无效")
	}
	var source historySource
	var err error
	if agentKind == AgentClaude {
		source, err = findClaudeHistorySource(directory, sessionRef)
	} else {
		source, err = findCodexHistorySource(directory, sessionRef)
	}
	if err != nil {
		return nil, nil, timelineHistoryError(err)
	}
	_, turns, plan, err := cachedHistoryItems(source)
	if err != nil {
		return nil, nil, timelineHistoryError(err)
	}
	return turns, plan, nil
}

func timelineHistoryError(err error) error {
	if err == nil {
		return nil
	}
	var timelineErr *TimelineError
	if errors.As(err, &timelineErr) {
		return err
	}
	message := err.Error()
	switch {
	case strings.Contains(message, "不支持的代理类型"):
		return newTimelineError("unsupported_agent", message)
	case strings.Contains(message, "会话记录不存在"):
		return newTimelineError("session_history_not_found", message)
	case strings.Contains(message, "会话 ID 无效"):
		return newTimelineError("invalid_target", message)
	default:
		return newTimelineError("session_history_unavailable", message)
	}
}

const timelineTurnMatchWindowMS = int64(10 * time.Minute / time.Millisecond)

// mergeTimelineTurns 先按原生轮次和消息标识对齐，再把独立实时轮次插入历史间隙。
func mergeTimelineTurns(history, live []*rawTimelineTurn) []*rawTimelineTurn {
	if len(history) == 0 {
		return live
	}
	if len(live) == 0 {
		return history
	}
	merged := append([]*rawTimelineTurn(nil), history...)
	byTurn := make(map[string]int, len(history))
	byID := make(map[string]int, len(history))
	byMessage := make(map[string]int, len(history))
	for index, turn := range history {
		if turn == nil {
			continue
		}
		if turn.codexTurnID != "" {
			byTurn[turn.codexTurnID] = index
		}
		if turn.ID != "" {
			byID[turn.ID] = index
		}
		for _, item := range turn.Items {
			if item != nil && item.Kind == "user" && item.ID != "" {
				byMessage[item.ID] = index
			}
		}
	}
	claimed := make([]bool, len(history))
	matches := make([]int, len(live))
	for index, turn := range live {
		matches[index] = -1
		if turn == nil {
			continue
		}
		match, found := byTurn[turn.codexTurnID]
		if !found {
			match, found = byID[turn.ID]
		}
		if !found {
			for _, item := range turn.Items {
				if item == nil || item.Kind != "user" || item.NativeRef == "" {
					continue
				}
				match, found = byTurn[item.NativeRef]
				if !found && turn.codexTurnID == "" {
					match, found = byMessage[item.NativeRef]
				}
				if found {
					break
				}
			}
		}
		if found && !claimed[match] && compatibleTurns(history[match], turn) {
			claimed[match] = true
			matches[index] = match
		}
	}
	next := len(history)
	for index := len(live) - 1; index >= 0; index-- {
		turn := live[index]
		if turn == nil {
			continue
		}
		match := matches[index]
		if match < 0 {
			match = matchTimelineTurnByUser(history[:next], claimed, turn)
			matches[index] = match
		}
		if match >= 0 {
			claimed[match] = true
			merged[match] = withHistoryReplies(history[match], turn)
			next = match
		}
	}
	result := make([]*rawTimelineTurn, 0, len(history)+len(live))
	start := 0
	for index, turn := range live {
		if turn == nil {
			continue
		}
		if match := matches[index]; match >= 0 {
			if match >= start {
				result = append(result, merged[start:match+1]...)
				start = match + 1
			}
			continue
		}
		for start < len(history) && !claimed[start] && (turn.StartedAt == 0 || history[start].StartedAt <= turn.StartedAt) {
			result = append(result, history[start])
			start++
		}
		result = append(result, turn)
	}
	return append(result, merged[start:]...)
}

// compatibleTurns 排除文字相同但原生轮次不同的消息。
func compatibleTurns(history, live *rawTimelineTurn) bool {
	return history.codexTurnID == "" || live.codexTurnID == "" || history.codexTurnID == live.codexTurnID
}

// matchTimelineTurnByUser 仅在旧记录可唯一定位时按文本和时间回退。
func matchTimelineTurnByUser(history []*rawTimelineTurn, claimed []bool, live *rawTimelineTurn) int {
	key, ok := rawTurnUserKey(live)
	if !ok {
		return -1
	}
	candidate := -1
	for index, turn := range history {
		if claimed[index] || turn == nil || !compatibleTurns(turn, live) {
			continue
		}
		diff := turn.StartedAt - live.StartedAt
		if turn.StartedAt > 0 && live.StartedAt > 0 && (diff > timelineTurnMatchWindowMS || diff < -timelineTurnMatchWindowMS) {
			continue
		}
		text, found := rawTurnUserKey(turn)
		if !found {
			continue
		}
		if turn.codexSkill && key != text {
			_, args, _ := strings.Cut(text, " ")
			text = strings.TrimSpace(args)
		}
		if text != key {
			continue
		}
		if candidate >= 0 {
			return -1
		}
		candidate = index
	}
	return candidate
}

// withHistoryReplies 将实时流缺少的 Codex 回复放回相邻消息之间，避免修改缓存。
func withHistoryReplies(history, live *rawTimelineTurn) *rawTimelineTurn {
	if history.codexTurnID == "" && live.codexTurnID == "" && !history.codexSkill {
		return live
	}
	positions := make(map[string]int)
	for index, item := range live.Items {
		if item.Kind == "assistant" {
			positions[item.ID] = index
		}
	}
	var items []*timelineRawItem
	start := 0
	for _, item := range history.Items {
		if item.Kind != "assistant" {
			continue
		}
		if pos, found := positions[item.ID]; found && pos >= start {
			items = append(items, live.Items[start:pos+1]...)
			start = pos + 1
			continue
		}
		for start < len(live.Items) && live.Items[start].Kind != "assistant" {
			items = append(items, live.Items[start])
			start++
		}
		if start < len(live.Items) && live.Items[start].Text == item.Text {
			items = append(items, live.Items[start])
			start++
			continue
		}
		copyItem := *item
		copyItem.TurnID = live.ID
		items = append(items, &copyItem)
	}
	if len(items) == 0 {
		return live
	}
	result := *live
	result.Items = append(items, live.Items[start:]...)
	return &result
}

func rawTurnUserKey(turn *rawTimelineTurn) (string, bool) {
	if turn == nil {
		return "", false
	}
	for _, item := range turn.Items {
		if item == nil || item.Kind != "user" {
			continue
		}
		var builder strings.Builder
		builder.WriteString(strings.TrimSpace(item.Text))
		for _, attachment := range item.Attachments {
			builder.WriteByte('\x00')
			builder.WriteString(attachment.ID)
			builder.WriteByte('\x00')
			builder.WriteString(attachment.Name)
			builder.WriteByte('\x00')
			builder.WriteString(attachment.Kind)
			builder.WriteByte('\x00')
			builder.WriteString(strconv.FormatInt(attachment.Size, 10))
		}
		return builder.String(), true
	}
	return "", false
}

func paginateRawTurns(turns []*rawTimelineTurn, cursor string, limit int) ([]*rawTimelineTurn, string, bool, error) {
	total := len(turns)
	end := total
	if strings.TrimSpace(cursor) != "" {
		value, err := strconv.Atoi(strings.TrimSpace(cursor))
		if err != nil || value < 0 || value > total {
			return nil, "", false, newTimelineError("invalid_cursor", "游标无效")
		}
		end = value
	}
	start := end - limit
	if start < 0 {
		start = 0
	}
	next := ""
	if start > 0 {
		next = strconv.Itoa(start)
	}
	return turns[start:end], next, start > 0, nil
}

func buildTurnStepsPage(turn *rawTimelineTurn, cursor string, limit int) (TimelineStepListPage, error) {
	steps := collectTurnSteps(turn)
	paged, next, hasMore, err := paginateSteps(steps, cursor, limit)
	if err != nil {
		return TimelineStepListPage{}, err
	}
	page := TimelineStepListPage{TurnID: turn.ID, NextCursor: next, HasMore: hasMore}
	for _, step := range paged {
		page.Steps = append(page.Steps, projectTimelineStep(step))
	}
	return page, nil
}

func buildTurnFileChangesPage(turn *rawTimelineTurn) TimelineFileChangesPage {
	files := turnFileListFromSteps(turn)
	summary := TimelineFileChangesSummary{FileCount: len(files)}
	for _, file := range files {
		summary.Additions += file.Additions
		summary.Deletions += file.Deletions
	}
	return TimelineFileChangesPage{TurnID: turn.ID, Files: files, Summary: summary}
}
