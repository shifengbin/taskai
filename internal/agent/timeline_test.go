package agent

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func timelineTestEvent(t *testing.T, taskID, sessionID, agentKind, eventType string, payload any) Event {
	t.Helper()
	data, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal %s: %v", eventType, err)
	}
	return Event{TaskID: taskID, SessionID: sessionID, Agent: agentKind, Type: eventType, Data: data}
}

func newTimelineTestManager(t *testing.T, tl *Timeline, sessionID string) (*Manager, *Session) {
	t.Helper()
	manager := NewManager(nil)
	session := &Session{
		ID: sessionID, TaskID: "task-1", Agent: AgentClaude, Directory: t.TempDir(),
		timeline: tl, state: StateWorking,
	}
	manager.sessions[sessionID] = session
	return manager, session
}

func TestTimelineCompactTurnAggregation(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentClaude)
	events := []Event{
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUserMessage, UserMessageData{MessageID: "user-1", Text: "修复登录问题"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventMessageDelta, MessageDeltaData{ItemID: "m1", Text: "我先"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventMessageCompleted, MessageCompletedData{ItemID: "m1", Text: "我先看看"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventReasoningDelta, MessageDeltaData{ItemID: "r1", Text: "先检查 auth.ts"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventReasoningComplete, MessageCompletedData{ItemID: "r1", Text: "先检查 auth.ts 并修改"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{
			ItemID: "t1", Name: "Edit", Title: "/repo/auth.ts", Status: "running", FilePath: "/repo/auth.ts",
			Diff: "--- a/auth.ts\n+++ b/auth.ts\n@@\n-old1\n-old2\n+new1\n+new2\n",
		}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t1", Status: "success"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{
			ItemID: "t2", Name: "Edit", Title: "/repo/auth.ts", Status: "running", FilePath: "/repo/auth.ts",
			Diff: "--- a/auth.ts\n+++ b/auth.ts\n@@\n-old1\n+new3\n",
		}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t2", Status: "success"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{
			ItemID: "t3", Name: "Bash", Title: "go test ./...", Status: "running", Input: json.RawMessage(`{"command":"go test ./..."}`),
		}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t3", Status: "success", Output: "ok"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventMessageCompleted, MessageCompletedData{ItemID: "m2", Text: "问题已修复"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventTurnCompleted, TurnEventData{Status: "completed"}),
	}
	var lastSeq uint64
	var detailEvents int
	for _, event := range events {
		for _, out := range tl.Apply(event) {
			if out.Seq == 0 || out.Seq <= lastSeq {
				t.Fatalf("timeline seq must increase: got %d after %d (%s)", out.Seq, lastSeq, out.Type)
			}
			lastSeq = out.Seq
			if out.Type == "timeline.detail" {
				detailEvents++
			}
		}
	}
	if detailEvents != 0 {
		t.Fatalf("unwatched detail events = %d, want 0", detailEvents)
	}

	manager, _ := newTimelineTestManager(t, tl, "session-1")
	page, err := manager.GetTimeline(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, TimelineViewCompact, "", 0)
	if err != nil {
		t.Fatalf("GetTimeline: %v", err)
	}
	if len(page.Turns) != 1 {
		t.Fatalf("turns = %d, want 1", len(page.Turns))
	}
	turn := page.Turns[0]
	if turn.ID != "user-1" || turn.Status != "completed" {
		t.Fatalf("turn = %+v", turn)
	}
	if len(turn.Entries) != 3 {
		t.Fatalf("compact entries = %d, want user + 2 assistant replies: %+v", len(turn.Entries), turn.Entries)
	}
	if turn.Entries[0].Kind != "user" || turn.Entries[1].Kind != "assistant" || turn.Entries[2].Kind != "assistant" {
		t.Fatalf("compact entry kinds = %+v", turn.Entries)
	}
	if turn.Entries[1].Final || !turn.Entries[2].Final {
		t.Fatalf("assistant final flags = %v, %v; want intermediate then conclusion", turn.Entries[1].Final, turn.Entries[2].Final)
	}
	if turn.StepsSummary == nil || turn.StepsSummary.StepCount != 4 {
		t.Fatalf("steps summary = %+v, want 4 steps", turn.StepsSummary)
	}
	if turn.FileChanges == nil || turn.FileChanges.FileCount != 1 || turn.FileChanges.Additions != 3 || turn.FileChanges.Deletions != 3 {
		t.Fatalf("file changes = %+v, want 1 file +3/-3", turn.FileChanges)
	}
	compactJSON, _ := json.Marshal(page)
	if strings.Contains(string(compactJSON), "先检查 auth.ts 并修改") || strings.Contains(string(compactJSON), "--- a/auth.ts") || strings.Contains(string(compactJSON), `"output"`) {
		t.Fatalf("compact response leaked heavy detail: %s", compactJSON)
	}

	steps, err := manager.GetTurnSteps(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "user-1", "", 0)
	if err != nil {
		t.Fatalf("GetTurnSteps: %v", err)
	}
	if len(steps.Steps) != 4 {
		t.Fatalf("steps = %d, want 4", len(steps.Steps))
	}
	detail, err := manager.GetStepDetail(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "t1", "", 0)
	if err != nil {
		t.Fatalf("GetStepDetail: %v", err)
	}
	if !strings.Contains(detail.Detail.Diff, "--- a/auth.ts") {
		t.Fatalf("detail diff = %q", detail.Detail.Diff)
	}
	files, err := manager.GetTurnFileChanges(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "user-1")
	if err != nil {
		t.Fatalf("GetTurnFileChanges: %v", err)
	}
	if len(files.Files) != 1 || files.Files[0].Path != "/repo/auth.ts" || files.Files[0].Additions != 3 || files.Files[0].Deletions != 3 {
		t.Fatalf("files = %+v", files)
	}
	if page.Seq != lastSeq {
		t.Fatalf("page seq = %d, want %d", page.Seq, lastSeq)
	}
}

func TestTimelineDetailedGroupingAndLazyDetail(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentClaude)
	events := []Event{
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUserMessage, UserMessageData{MessageID: "user-1", Text: "帮我改代码"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventReasoningDelta, MessageDeltaData{ItemID: "r1", Text: "先读文件"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventReasoningComplete, MessageCompletedData{ItemID: "r1", Text: "先读文件再修改"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{ItemID: "t1", Name: "Read", Title: "a.ts", Status: "running"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t1", Status: "success", Output: "file content"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{ItemID: "t2", Name: "Bash", Title: "ls", Status: "running"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t2", Status: "success", Output: "a.ts"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{
			ItemID: "t3", Name: "Edit", Title: "a.ts", Status: "running", FilePath: "a.ts",
			Diff: "--- a/a.ts\n+++ b/a.ts\n@@\n-x\n+y\n",
		}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t3", Status: "success"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventMessageCompleted, MessageCompletedData{ItemID: "m1", Text: "完成"}),
		timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventTurnCompleted, TurnEventData{Status: "completed"}),
	}
	for _, event := range events {
		tl.Apply(event)
	}
	manager, _ := newTimelineTestManager(t, tl, "session-1")
	page, err := manager.GetTimeline(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, TimelineViewDetailed, "", 0)
	if err != nil {
		t.Fatalf("GetTimeline: %v", err)
	}
	turn := page.Turns[0]
	if len(turn.Entries) != 4 {
		t.Fatalf("detailed entries = %d, want user + thinking-tools + file-change tool + assistant: %+v", len(turn.Entries), turn.Entries)
	}
	group := turn.Entries[1]
	if group.Kind != "thinking-tools" || len(group.StepIDs) != 1 || group.StepIDs[0] != "r1" || len(group.Children) != 2 {
		t.Fatalf("thinking tool group = %+v", group)
	}
	fileEntry := turn.Entries[2]
	if fileEntry.Kind != "tool" || !fileEntry.FileChange || fileEntry.ID != "t3" {
		t.Fatalf("file change entry = %+v", fileEntry)
	}
	detailedJSON, _ := json.Marshal(page)
	if strings.Contains(string(detailedJSON), "file content") || strings.Contains(string(detailedJSON), "y\n") {
		t.Fatalf("detailed light response leaked heavy content: %s", detailedJSON)
	}
}

func TestTimelineWatchDetailEventsAndFileChanges(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentClaude)
	tl.SetWatch(TimelineWatch{StepIDs: []string{"r1"}})
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUserMessage, UserMessageData{MessageID: "user-1", Text: "hi"}))
	outputs := tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventReasoningDelta, MessageDeltaData{ItemID: "r1", Text: "思考"}))
	foundDetail := false
	for _, out := range outputs {
		if out.Type == "timeline.detail" {
			foundDetail = true
			var data TimelineDetailEventData
			if err := json.Unmarshal(out.Data, &data); err != nil {
				t.Fatalf("unmarshal detail: %v", err)
			}
			if data.StepID != "r1" || data.TextDelta != "思考" {
				t.Fatalf("detail data = %+v", data)
			}
		}
	}
	if !foundDetail {
		t.Fatal("watched reasoning delta did not emit timeline.detail")
	}
	outputs = tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{
		ItemID: "t1", Name: "Edit", Title: "a.ts", Status: "running", FilePath: "a.ts",
		Diff: "--- a/a.ts\n+++ b/a.ts\n@@\n-a\n+b\n",
	}))
	for _, out := range outputs {
		if out.Type == "timeline.detail" {
			t.Fatalf("unwatched tool emitted detail: %+v", out)
		}
	}

	tl.SetWatch(TimelineWatch{TurnIDs: []string{"user-1"}})
	outputs = tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolUpdated, ToolEventData{ItemID: "t1", OutputDelta: "输出"}))
	foundToolDetail := false
	for _, out := range outputs {
		if out.Type == "timeline.detail" {
			foundToolDetail = true
		}
	}
	if !foundToolDetail {
		t.Fatal("watched turn did not emit tool detail")
	}
	tl.SetWatch(TimelineWatch{FileChangeTurnIDs: []string{"user-1"}})
	outputs = tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolUpdated, ToolEventData{
		ItemID: "t1", Diff: "--- a/a.ts\n+++ b/a.ts\n@@\n-a\n+b\n+c\n",
	}))
	foundFiles := false
	for _, out := range outputs {
		if out.Type == "timeline.fileChanges" {
			foundFiles = true
			var data TimelineFileChangesEventData
			if err := json.Unmarshal(out.Data, &data); err != nil {
				t.Fatalf("unmarshal file changes: %v", err)
			}
			if len(data.Files) != 1 || data.Files[0].Path != "a.ts" || data.Files[0].Additions != 2 {
				t.Fatalf("file change event = %+v", data)
			}
		}
	}
	if !foundFiles {
		t.Fatal("watched file changes did not emit timeline.fileChanges")
	}
}

func TestTimelineDetailTruncationAndErrors(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentClaude)
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUserMessage, UserMessageData{MessageID: "user-1", Text: "hi"}))
	largeOutput := strings.Repeat("a", timelineDetailMaxBytes+120)
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{ItemID: "t1", Name: "Bash", Title: "cat", Status: "running"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t1", Status: "success", Output: largeOutput}))
	manager, _ := newTimelineTestManager(t, tl, "session-1")
	first, err := manager.GetStepDetail(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "t1", "", 0)
	if err != nil {
		t.Fatalf("GetStepDetail first: %v", err)
	}
	if !first.Truncated || first.NextCursor == "" || len(first.Detail.Output) != timelineDetailMaxBytes {
		t.Fatalf("first page = len %d truncated %v cursor %q", len(first.Detail.Output), first.Truncated, first.NextCursor)
	}
	second, err := manager.GetStepDetail(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "t1", first.NextCursor, 0)
	if err != nil {
		t.Fatalf("GetStepDetail second: %v", err)
	}
	if second.Detail.Output != largeOutput[len(first.Detail.Output):] {
		t.Fatalf("second page mismatch: len %d", len(second.Detail.Output))
	}
	if second.Truncated || second.HasMore {
		t.Fatalf("second page should be final: %+v", second)
	}
	if _, err := manager.GetStepDetail(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "t1", "bad", 0); err == nil || timelineErrorCode(err) != "invalid_cursor" {
		t.Fatalf("invalid cursor error = %v", err)
	}
	if _, err := manager.GetTimeline(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "unknown", "", 0); err == nil || timelineErrorCode(err) != "unsupported_view" {
		t.Fatalf("unsupported view error = %v", err)
	}
	if _, err := manager.GetTimeline(TimelineTarget{TaskID: "task-1", SessionID: "missing"}, "compact", "", 0); err == nil || timelineErrorCode(err) != "agent_session_not_found" {
		t.Fatalf("missing session error = %v", err)
	}
	tl.Reset()
	if _, err := manager.GetStepDetail(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, "t1", "", 0); err == nil || timelineErrorCode(err) != "detail_expired" {
		t.Fatalf("expired detail error = %v", err)
	}
}

func TestTimelineHistoryTimestampsTurnsAndPagination(t *testing.T) {
	home := t.TempDir()
	directory := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	folder := filepath.Join(home, "projects", claudeProjectSlug(directory))
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	var builder strings.Builder
	start := time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC)
	for index := 0; index < 12; index++ {
		userTS := start.Add(time.Duration(index*10) * time.Second).Format(time.RFC3339)
		assistantTS := start.Add(time.Duration(index*10+2) * time.Second).Format(time.RFC3339)
		userLine := map[string]any{
			"type": "user", "uuid": "u" + strconv.Itoa(index), "timestamp": userTS,
			"message": map[string]any{"role": "user", "content": "问题 " + strconv.Itoa(index)},
		}
		assistantLine := map[string]any{
			"type": "assistant", "uuid": "a" + strconv.Itoa(index), "timestamp": assistantTS,
			"message": map[string]any{"id": "m" + strconv.Itoa(index), "role": "assistant", "content": []any{
				map[string]any{"type": "thinking", "thinking": "思考 " + strconv.Itoa(index)},
				map[string]any{"type": "text", "text": "回答 " + strconv.Itoa(index)},
			}},
		}
		for _, line := range []map[string]any{userLine, assistantLine} {
			data, _ := json.Marshal(line)
			builder.Write(data)
			builder.WriteByte('\n')
		}
	}
	if err := os.WriteFile(filepath.Join(folder, "sess-1.jsonl"), []byte(builder.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	manager := NewManager(nil)
	manager.SetTaskDirectoryResolver(func(taskID string) (string, error) { return directory, nil })
	target := TimelineTarget{TaskID: "task-1", Agent: AgentClaude, SessionRef: "sess-1"}
	first, err := manager.GetTimeline(target, TimelineViewCompact, "", 5)
	if err != nil {
		t.Fatalf("GetTimeline: %v", err)
	}
	if len(first.Turns) != 5 || !first.HasMore || first.NextCursor != "7" {
		t.Fatalf("first page = %d turns, hasMore=%v cursor=%q", len(first.Turns), first.HasMore, first.NextCursor)
	}
	if first.Turns[0].ID != "u7" || first.Turns[4].ID != "u11" {
		t.Fatalf("first page turn ids = %s..%s", first.Turns[0].ID, first.Turns[4].ID)
	}
	if first.Turns[0].DurationMS == nil || *first.Turns[0].DurationMS != 2000 {
		t.Fatalf("turn duration = %v, want 2000", first.Turns[0].DurationMS)
	}
	if !first.Turns[0].Entries[1].Final {
		t.Fatalf("history last assistant should be final: %+v", first.Turns[0].Entries)
	}
	if first.Turns[0].StepsSummary == nil || first.Turns[0].StepsSummary.StepCount != 1 {
		t.Fatalf("history steps summary = %+v", first.Turns[0].StepsSummary)
	}
	steps, err := manager.GetTurnSteps(target, "u11", "", 0)
	if err != nil || len(steps.Steps) != 1 || steps.Steps[0].Kind != "reasoning" {
		t.Fatalf("history steps = %+v, err=%v", steps, err)
	}
	detail, err := manager.GetStepDetail(target, steps.Steps[0].ID, "", 0)
	if err != nil || detail.Detail.Text != "思考 11" {
		t.Fatalf("history detail = %+v, err=%v", detail.Detail, err)
	}
	second, err := manager.GetTimeline(target, TimelineViewCompact, first.NextCursor, 5)
	if err != nil || len(second.Turns) != 5 || second.NextCursor != "2" {
		t.Fatalf("second page = %+v err=%v", second, err)
	}
	third, err := manager.GetTimeline(target, TimelineViewCompact, second.NextCursor, 5)
	if err != nil || len(third.Turns) != 2 || third.HasMore {
		t.Fatalf("third page = %+v err=%v", third, err)
	}
	if _, err := manager.GetTimeline(target, TimelineViewCompact, "99", 5); err == nil || timelineErrorCode(err) != "invalid_cursor" {
		t.Fatalf("invalid cursor error = %v", err)
	}
	missing := TimelineTarget{TaskID: "task-1", Agent: AgentClaude, SessionRef: "missing"}
	if _, err := manager.GetTimeline(missing, TimelineViewCompact, "", 5); err == nil || timelineErrorCode(err) != "session_history_not_found" {
		t.Fatalf("missing history error = %v", err)
	}
}

func TestTimelineMergeHistoryAndLiveTurns(t *testing.T) {
	home := t.TempDir()
	directory := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", home)
	folder := filepath.Join(home, "projects", claudeProjectSlug(directory))
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	lines := []map[string]any{
		{"type": "user", "uuid": "u1", "timestamp": "2026-01-01T10:00:00Z", "message": map[string]any{"role": "user", "content": "历史问题"}},
		{"type": "assistant", "uuid": "a1", "timestamp": "2026-01-01T10:00:03Z", "message": map[string]any{"id": "m1", "role": "assistant", "content": []any{map[string]any{"type": "text", "text": "历史回答"}}}},
	}
	var builder strings.Builder
	for _, line := range lines {
		data, _ := json.Marshal(line)
		builder.Write(data)
		builder.WriteByte('\n')
	}
	if err := os.WriteFile(filepath.Join(folder, "sess-1.jsonl"), []byte(builder.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	tl := newTimeline("task-1", "session-1", AgentClaude)
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUserMessage, UserMessageData{MessageID: "u1", Text: "历史问题-实时副本"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventMessageCompleted, MessageCompletedData{ItemID: "m1", Text: "历史回答"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventTurnCompleted, TurnEventData{Status: "completed"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUserMessage, UserMessageData{MessageID: "u2", Text: "新问题"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventMessageCompleted, MessageCompletedData{ItemID: "m2", Text: "新回答"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventTurnCompleted, TurnEventData{Status: "completed"}))
	manager, session := newTimelineTestManager(t, tl, "session-1")
	session.Directory = directory
	session.sessionRef = "sess-1"
	page, err := manager.GetTimeline(TimelineTarget{TaskID: "task-1", SessionID: "session-1"}, TimelineViewCompact, "", 0)
	if err != nil {
		t.Fatalf("GetTimeline: %v", err)
	}
	if len(page.Turns) != 2 {
		t.Fatalf("merged turns = %d, want 2", len(page.Turns))
	}
	if page.Turns[0].ID != "u1" || page.Turns[0].Entries[0].Text != "历史问题-实时副本" {
		t.Fatalf("live turn should replace history turn: %+v", page.Turns[0].Entries)
	}
	if page.Turns[1].ID != "u2" || page.Turns[1].Entries[0].Text != "新问题" {
		t.Fatalf("second turn = %+v", page.Turns[1])
	}
}

func TestTimelineMergeHistoryAndLiveByNativeRef(t *testing.T) {
	history := []*rawTimelineTurn{
		{
			ID: "native-u1", Status: "completed",
			Items: []*timelineRawItem{{ID: "native-u1", TurnID: "native-u1", Kind: "user", Text: "重复问题"}},
		},
	}
	live := []*rawTimelineTurn{
		{
			ID: "client-u1", Status: "completed",
			Items: []*timelineRawItem{{ID: "client-u1", TurnID: "client-u1", Kind: "user", Text: "重复问题", NativeRef: "native-u1"}},
		},
	}
	merged := mergeTimelineTurns(history, live)
	if len(merged) != 1 {
		t.Fatalf("merged turns = %d, want 1: %+v", len(merged), merged)
	}
	if merged[0].ID != "client-u1" {
		t.Fatalf("live turn should replace history turn: %+v", merged[0])
	}
	// Codex 原生用户消息标识与实时定位不一致时，按相同内容与相近时间对齐。
	codexHistory := []*rawTimelineTurn{
		{ID: "native-c1", Status: "completed", StartedAt: 1000, Items: []*timelineRawItem{{ID: "native-c1", TurnID: "native-c1", Kind: "user", Text: "运行 ls"}}},
	}
	codexLive := []*rawTimelineTurn{
		{ID: "client-c1", Status: "failed", StartedAt: 2500, Items: []*timelineRawItem{{ID: "client-c1", TurnID: "client-c1", Kind: "user", Text: "运行 ls", NativeRef: "turn-different"}}},
	}
	merged = mergeTimelineTurns(codexHistory, codexLive)
	if len(merged) != 1 || merged[0].ID != "client-c1" {
		t.Fatalf("content/time merge = %+v, want live turn only", merged)
	}
	// 时间相距较远且内容相同时视为新的用户消息，不覆盖旧历史轮次。
	farLive := []*rawTimelineTurn{
		{ID: "client-c2", Status: "completed", StartedAt: int64(timelineTurnMatchWindowMS) + 5000, Items: []*timelineRawItem{{ID: "client-c2", TurnID: "client-c2", Kind: "user", Text: "运行 ls", NativeRef: "turn-other"}}},
	}
	merged = mergeTimelineTurns(codexHistory, farLive)
	if len(merged) != 2 || merged[0].ID != "native-c1" || merged[1].ID != "client-c2" {
		t.Fatalf("far live turn should append: %+v", merged)
	}
}

func TestTimelineUserMessageKeepsStableTurnID(t *testing.T) {
	// 启动通知先创建临时轮次，再收到用户消息时不能改轮次 ID。
	withNotice := newTimeline("task-1", "session-1", AgentCodex)
	noticeOutputs := withNotice.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventNotice, NoticeEventData{
		Kind: "config-warning", Level: "warning", Text: "配置警告",
	}))
	if len(noticeOutputs) != 2 || noticeOutputs[0].Type != "timeline.turn" || noticeOutputs[1].Type != "timeline.entry" {
		t.Fatalf("notice outputs = %+v", noticeOutputs)
	}
	var noticeTurnID string
	withNotice.WithTurns(func(turns []*rawTimelineTurn, _ uint64, _ TimelineSessionState) {
		if len(turns) != 1 || turns[0].Status != "completed" {
			t.Fatalf("notice turns = %+v, want 1 completed turn", turns)
		}
		noticeTurnID = turns[0].ID
	})
	userOutputs := withNotice.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventUserMessage, UserMessageData{
		MessageID: "client-msg-1", Text: "你好",
	}))
	if len(userOutputs) != 1 || userOutputs[0].Type != "timeline.turn" {
		t.Fatalf("user outputs = %+v", userOutputs)
	}
	var eventData TimelineTurnEventData
	if err := json.Unmarshal(userOutputs[0].Data, &eventData); err != nil {
		t.Fatal(err)
	}
	if eventData.TurnID != noticeTurnID || noticeTurnID == "" {
		t.Fatalf("turn ID changed after notice: got %q, want %q", eventData.TurnID, noticeTurnID)
	}
	withNotice.WithTurns(func(turns []*rawTimelineTurn, _ uint64, _ TimelineSessionState) {
		if len(turns) != 1 || len(turns[0].Items) != 2 {
			t.Fatalf("turns after user message = %+v", turns)
		}
	})

	// turn/started 先创建临时轮次，随后用户消息沿用该轮次 ID。
	withTurnStart := newTimeline("task-2", "session-2", AgentCodex)
	withTurnStart.Apply(timelineTestEvent(t, "task-2", "session-2", AgentCodex, EventTurnStarted, TurnEventData{TurnID: "codex-turn-1"}))
	outputs := withTurnStart.Apply(timelineTestEvent(t, "task-2", "session-2", AgentCodex, EventUserMessage, UserMessageData{
		MessageID: "client-msg-2", Text: "继续",
	}))
	if len(outputs) != 1 || outputs[0].Type != "timeline.turn" {
		t.Fatalf("user outputs after turn/started = %+v", outputs)
	}
	eventData = TimelineTurnEventData{}
	if err := json.Unmarshal(outputs[0].Data, &eventData); err != nil {
		t.Fatal(err)
	}
	if eventData.TurnID != "codex-turn-1" {
		t.Fatalf("turn ID = %q, want codex-turn-1", eventData.TurnID)
	}
	if eventData.Entry == nil || eventData.Entry.Kind != "user" || eventData.Entry.ID != "client-msg-2" {
		t.Fatalf("user entry = %+v", eventData.Entry)
	}
}

func TestTimelinePassThroughEventsAndPlanState(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentClaude)
	outputs := tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventPlan, PlanState{Steps: []PlanStep{{ID: "1", Text: "步骤", Status: "pending"}}}))
	if len(outputs) != 1 || outputs[0].Type != EventPlan {
		t.Fatalf("plan pass-through = %+v", outputs)
	}
	outputs = tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventTask, TaskEventData{Tasks: []TaskEntry{{ID: "bg1", Status: "running"}}}))
	if len(outputs) != 1 || outputs[0].Type != EventTask {
		t.Fatalf("task pass-through = %+v", outputs)
	}
	var state TimelineSessionState
	tl.WithTurns(func(_ []*rawTimelineTurn, _ uint64, snapshot TimelineSessionState) { state = snapshot })
	if state.Plan == nil || len(state.Plan.Steps) != 1 || len(state.Tasks) != 1 {
		t.Fatalf("snapshot state = %+v", state)
	}
	var timelineErr *TimelineError
	_, err := (&Manager{}).GetTimeline(TimelineTarget{TaskID: "task-1", Agent: "unknown", SessionRef: "s1"}, TimelineViewCompact, "", 0)
	if !errors.As(err, &timelineErr) || timelineErr.Code != "unsupported_agent" {
		t.Fatalf("unsupported agent error = %v", err)
	}
}

func TestTimelineConcurrentReadsAreConsistent(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentClaude)
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUserMessage, UserMessageData{MessageID: "user-1", Text: "并发"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventReasoningComplete, MessageCompletedData{ItemID: "r1", Text: "思考"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolStarted, ToolEventData{ItemID: "t1", Name: "Bash", Title: "ls", Status: "running"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventToolCompleted, ToolEventData{ItemID: "t1", Status: "success", Output: "ok"}))
	manager, _ := newTimelineTestManager(t, tl, "session-1")
	target := TimelineTarget{TaskID: "task-1", SessionID: "session-1"}
	errCh := make(chan error, 30)
	for index := 0; index < 10; index++ {
		go func() {
			page, err := manager.GetTimeline(target, TimelineViewCompact, "", 0)
			if err != nil || len(page.Turns) != 1 || page.Turns[0].StepsSummary.StepCount != 2 {
				errCh <- errors.New("timeline mismatch")
				return
			}
			errCh <- nil
		}()
		go func() {
			page, err := manager.GetTurnSteps(target, "user-1", "", 0)
			if err != nil || len(page.Steps) != 2 {
				errCh <- errors.New("steps mismatch")
				return
			}
			errCh <- nil
		}()
		go func() {
			page, err := manager.GetStepDetail(target, "t1", "", 0)
			if err != nil || page.Detail.Output != "ok" {
				errCh <- errors.New("detail mismatch")
				return
			}
			errCh <- nil
		}()
	}
	for index := 0; index < 30; index++ {
		if err := <-errCh; err != nil {
			t.Fatal(err)
		}
	}
}

func TestTimelineUsageSnapshotMerge(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentClaude)
	used, maxTokens := int64(100), int64(1000)
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUsage, UsageData{Source: "claude", ContextUsed: &used, ContextMax: &maxTokens}))
	cost := 1.25
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUsage, UsageData{Source: "claude", CostUSD: &cost}))
	var state TimelineSessionState
	tl.WithTurns(func(_ []*rawTimelineTurn, _ uint64, snapshot TimelineSessionState) { state = snapshot })
	if state.Usage == nil || state.Usage.ContextUsed == nil || *state.Usage.ContextUsed != 100 || state.Usage.ContextPercentage == nil || *state.Usage.ContextPercentage != 10 || state.Usage.CostUSD == nil || *state.Usage.CostUSD != 1.25 {
		t.Fatalf("usage snapshot = %+v", state.Usage)
	}
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentClaude, EventUsage, UsageData{Source: "claude", Reset: true}))
	tl.WithTurns(func(_ []*rawTimelineTurn, _ uint64, snapshot TimelineSessionState) { state = snapshot })
	if state.Usage == nil || state.Usage.CostUSD != nil || state.Usage.ContextUsed != nil || state.Usage.Source != "claude" {
		t.Fatalf("usage after reset = %+v", state.Usage)
	}
}

func TestTimelineCardEventsOutsideTurnKeepCompletedTurn(t *testing.T) {
	tl := newTimeline("task-1", "session-1", AgentCodex)
	outputs := tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventCompaction, CompactionEventData{State: "completed"}))
	turns := tl.SnapshotTurns()
	if len(turns) != 1 || turns[0].Status != "completed" {
		t.Fatalf("turns after idle compaction = %+v", turns)
	}
	hasTurnEvent := false
	for _, out := range outputs {
		if out.Type == "timeline.turn" {
			hasTurnEvent = true
		}
	}
	if !hasTurnEvent {
		t.Fatalf("outputs = %+v, want timeline.turn for new completed turn", outputs)
	}

	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventUserMessage, UserMessageData{MessageID: "user-1", Text: "继续"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventTurnCompleted, TurnEventData{Status: "completed"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventError, ErrorEventData{Message: "回合外错误"}))
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventNotice, NoticeEventData{Kind: "review", Level: "info", Text: "代码审查完成"}))
	turns = tl.SnapshotTurns()
	if len(turns) != 1 {
		t.Fatalf("turns = %d, want 1 (cards attach to existing turn)", len(turns))
	}
	last := turns[0]
	if last.Status != "completed" {
		t.Fatalf("last turn status = %q, want completed", last.Status)
	}
	var kinds []string
	for _, item := range last.Items {
		kinds = append(kinds, item.Kind)
	}
	if strings.Join(kinds, ",") != "compaction,user,error,notice" {
		t.Fatalf("turn kinds = %v", kinds)
	}
}

func TestCodexFailedTurnErrorBelongsToCompletedTurn(t *testing.T) {
	session, _ := newTestSession(AgentCodex)
	session.ID = "session-1"
	tl := newTimeline("task-1", "session-1", AgentCodex)
	session.timeline = tl
	session.titleResolved = true
	session.working = true
	session.currentTurnID = "turn-1"
	tl.Apply(timelineTestEvent(t, "task-1", "session-1", AgentCodex, EventUserMessage, UserMessageData{MessageID: "user-1", Text: "帮我修复"}))
	session.handleCodexTurnCompleted([]byte(`{"threadId":"thread-main","turn":{"id":"turn-1","status":"failed","error":{"message":"上游网关错误"}}}`))
	turns := tl.SnapshotTurns()
	if len(turns) != 1 {
		t.Fatalf("turns = %d, want 1 (no ghost running turn)", len(turns))
	}
	if turns[0].Status != "failed" {
		t.Fatalf("turn status = %q, want failed", turns[0].Status)
	}
	foundError := false
	for _, item := range turns[0].Items {
		if item.Kind == "error" && strings.Contains(item.Entry.Text, "上游网关错误") {
			foundError = true
		}
	}
	if !foundError {
		t.Fatalf("failed turn missing error entry: %+v", turns[0].Items)
	}
}
