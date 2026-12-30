package agent

import (
	"fmt"
	"path/filepath"
	"testing"
)

// 验证首轮带技能、后两轮普通问答的接管顺序。
func TestCodexTransferOrder(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rollout.jsonl")
	var lines []string
	var live []*rawTimelineTurn
	for index, question := range []string{"检查", "再看一次", "继续"} {
		ref := fmt.Sprintf("turn-%d", index)
		lines = append(lines, fmt.Sprintf(`{"type":"event_msg","payload":{"type":"task_started","turn_id":%q}}`, ref),
			fmt.Sprintf(`{"type":"response_item","payload":{"type":"message","role":"user","id":"msg-%d","content":[{"type":"input_text","text":%q}]}}`, index, question))
		if index == 0 {
			lines = append(lines, `{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"u1","content":[{"type":"skill","name":"review"},{"type":"text","text":"检查"}]}}}`)
		}
		lines = append(lines, fmt.Sprintf(`{"type":"response_item","payload":{"type":"message","role":"assistant","id":"a%d","content":[{"type":"output_text","text":"回答%d"}]}}`, index, index))
		turn := newRawTimelineTurn("local-"+ref, int64(index+1))
		turn.Items = []*timelineRawItem{{Kind: "user", Text: question, NativeRef: ref}, {Kind: "assistant", ID: fmt.Sprintf("a%d", index), Text: fmt.Sprintf("回答%d", index)}}
		live = append(live, turn)
	}
	writeHistoryFixture(t, path, lines...)
	items, _, err := parseCodexHistory(historySource{files: []string{path}})
	if err != nil {
		t.Fatal(err)
	}
	merged := mergeTimelineTurns(buildRawTurnFromHistoryItems(items), live)
	var order []string
	for _, turn := range merged {
		order = append(order, turn.Items[0].Text)
	}
	if len(merged) != 3 || merged[2].Items[len(merged[2].Items)-1].Text != "回答2" {
		t.Fatalf("接管后顺序 %v", order)
	}
}

// 验证跨页时按原生轮次区分同文提问，保留历史独有回答与实时审批。
func TestCodexTransferPaging(t *testing.T) {
	var items []HistoryItem
	for index := 1; index <= 11; index++ {
		ref := fmt.Sprintf("turn-%d", index)
		items = append(items, HistoryItem{ID: "msg-" + ref, Kind: "user", Text: "继续", Timestamp: int64(index * 100), codexTurnID: ref})
	}
	items = append(items, HistoryItem{Kind: "user", ID: "steer", Text: "补充", codexTurnID: "turn-11"}, HistoryItem{Kind: "assistant", ID: "answer", Text: "已完成"})
	history := buildRawTurnFromHistoryItems(items)
	if len(history) != 11 || history[10].Items[1].ID != "steer" {
		t.Fatal("同轮追加消息未保留")
	}
	middle := newRawTimelineTurn("middle", 150)
	middle.codexTurnID = "other"
	middle.Items = []*timelineRawItem{{Kind: "user", Text: "继续"}}
	last := newRawTimelineTurn("local", 1100)
	last.codexTurnID = "turn-11"
	last.Items = []*timelineRawItem{{Kind: "user", Text: "继续"}, {Kind: "user", Text: "补充"}, {Kind: "approval", ID: "pending"}}
	merged := mergeTimelineTurns(history, []*rawTimelineTurn{middle, last})
	recent, cursor, _, err := paginateRawTurns(merged, "", 10)
	if err != nil || len(recent) != 10 || recent[9].ID != "local" || len(recent[9].Items) != 4 {
		t.Fatalf("最近一页 %v %v", recent, err)
	}
	older, _, more, err := paginateRawTurns(merged, cursor, 10)
	if err != nil || more || len(older) != 2 || older[1] != middle || len(last.Items) != 3 || history[10].Items[2].TurnID != "msg-turn-11" {
		t.Fatal("分页顺序或共享缓存异常")
	}
}

// 验证新会话尚无文件与恢复已有会话读取失败的区别。
func TestCodexTransferMissingHistory(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	timeline := newTimeline("task-1", "session-1", AgentCodex)
	manager, session := newTimelineTestManager(t, timeline, "session-1")
	session.Agent = AgentCodex
	session.Directory = t.TempDir()
	session.sessionRef = "native-1"
	target := TimelineTarget{TaskID: "task-1", SessionID: "session-1"}
	page, err := manager.GetTimeline(target, TimelineViewCompact, "", 0)
	if err != nil || len(page.Turns) != 0 {
		t.Fatalf("新会话 %v", err)
	}
	timeline.Apply(timelineTestEvent(t, target.TaskID, target.SessionID, AgentCodex, EventUserMessage, UserMessageData{Text: "你好"}))
	page, err = manager.GetTimeline(target, TimelineViewCompact, "", 0)
	if err != nil || len(page.Turns) != 1 {
		t.Fatalf("实时轮次 %v", err)
	}
	session.resumeRef = session.sessionRef
	if _, err = manager.GetTimeline(target, TimelineViewCompact, "", 0); err == nil {
		t.Fatal("恢复历史失败应提示错误")
	}
}

// 验证转移所有权时回复增量不丢失，并在接回后沿用原轮次。
func TestCodexTransferWhileStreaming(t *testing.T) {
	timeline := newTimeline("task-1", "session-1", AgentCodex)
	manager, session := newTimelineTestManager(t, timeline, "session-1")
	session.Agent = AgentCodex
	target := TimelineTarget{TaskID: "task-1", SessionID: "session-1"}
	timeline.Apply(timelineTestEvent(t, target.TaskID, target.SessionID, AgentCodex, EventUserMessage, UserMessageData{MessageID: "initial", NativeRef: "turn-1", Text: "继续"}))
	for _, stage := range []struct{ owner, delta, want string }{{"phone", "正在", "正在"}, {"local", "回复", "正在回复"}} {
		timeline.Apply(timelineTestEvent(t, target.TaskID, target.SessionID, AgentCodex, EventMessageDelta, MessageDeltaData{ItemID: "stream", Text: stage.delta}))
		if err := manager.SetOwner(target.TaskID, target.SessionID, stage.owner); err != nil {
			t.Fatal(err)
		}
		page, err := manager.GetTimeline(target, TimelineViewCompact, "", 0)
		if err != nil || len(page.Turns) != 1 || page.Turns[0].ID != "initial" || len(page.Turns[0].Entries) != 2 || page.Turns[0].Entries[1].Text != stage.want {
			t.Fatalf("接管回复不完整 %v %v", page, err)
		}
	}
}
