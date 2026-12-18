package agent

import (
	"encoding/json"
	"strings"
	"testing"

	"taskai/internal/settings"
)

func TestSessionEmitsUserMessageWithIDTextAndAttachment(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.state = StateIdle
	session.working = false
	session.process = &process{stdin: &memoryWriteCloser{}}
	parts := []InputPart{{Type: "text", Text: "看看这个", MessageID: "user-fixed-id"}}
	if err := session.Send(parts); err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	var userEvent *Event
	for index := range *events {
		if (*events)[index].Type == EventUserMessage {
			userEvent = &(*events)[index]
			break
		}
	}
	if userEvent == nil {
		t.Fatalf("发送消息后应发出 user.message 事件: %#v", eventTypes(*events))
	}
	if userEvent.Seq == 0 {
		t.Fatal("事件应带有递增序号")
	}
	var data UserMessageData
	if err := json.Unmarshal(userEvent.Data, &data); err != nil {
		t.Fatalf("解析 user.message 失败: %v", err)
	}
	if data.MessageID != "user-fixed-id" || data.Text != "看看这个" {
		t.Fatalf("用户消息数据 = %+v", data)
	}

	session.attachments = map[string]Attachment{
		"att-1": {ID: "att-1", Name: "截图.png", Kind: "image", Size: 128},
	}
	session.emitUserMessage([]InputPart{{Type: "text", Text: "附件消息", MessageID: "user-att"}, {Type: "attachment", AttachmentID: "att-1"}})
	attached := (*events)[len(*events)-1]
	if attached.Type != EventUserMessage {
		t.Fatalf("最后一个事件 = %q", attached.Type)
	}
	var attachedData UserMessageData
	if err := json.Unmarshal(attached.Data, &attachedData); err != nil {
		t.Fatalf("解析附件用户消息失败: %v", err)
	}
	if len(attachedData.Attachments) != 1 || attachedData.Attachments[0].ID != "att-1" || attachedData.Attachments[0].Name != "截图.png" {
		t.Fatalf("用户消息附件 = %+v", attachedData.Attachments)
	}
}

func TestSessionEmitsQuestionAnsweredEvent(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	buffer := &bufferWriteCloser{}
	session.process = &process{stdin: buffer}
	session.pendingApprovals["req-ask"] = pendingApproval{
		RequestID: "req-ask", Agent: AgentClaude, Kind: "question", Method: "can_use_tool", ToolName: "AskUserQuestion",
		Input: json.RawMessage(`{"questions":[{"question":"今天天气如何？","options":[{"label":"晴天"}]}]}`),
	}
	if err := session.AnswerQuestion("req-ask", []QuestionAnswer{{QuestionID: "今天天气如何？", Answers: []string{"晴天"}}}); err != nil {
		t.Fatalf("AnswerQuestion() error = %v", err)
	}
	var answerEvent *Event
	for index := range *events {
		if (*events)[index].Type == EventQuestionAnswered {
			answerEvent = &(*events)[index]
			break
		}
	}
	if answerEvent == nil {
		t.Fatalf("回答问题后应发出 question.answered 事件: %#v", eventTypes(*events))
	}
	var data ResolutionEventData
	if err := json.Unmarshal(answerEvent.Data, &data); err != nil || data.RequestID != "req-ask" {
		t.Fatalf("question.answered 数据 = %s", string(answerEvent.Data))
	}
}

func TestSessionReplaySnapshotIsBoundedAndOrdered(t *testing.T) {
	session, _ := newTestSession(AgentClaude)
	for index := 0; index < maxReplayEvents+5; index++ {
		session.emit(EventMessageDelta, MessageDeltaData{ItemID: "item-1", Text: "x"})
	}
	manager := NewManager(func(Event) {})
	manager.sessions[session.ID] = session
	defer manager.remove(session.ID)
	snapshot, found := manager.Snapshot(session.TaskID, session.ID)
	if !found {
		t.Fatal("活动会话应有快照")
	}
	if len(snapshot.Events) > maxReplayEvents {
		t.Fatalf("回放事件数量 = %d，超过上限 %d", len(snapshot.Events), maxReplayEvents)
	}
	if !snapshot.Truncated {
		t.Fatal("回放事件超过上限后应标记 truncated")
	}
	if snapshot.Seq != uint64(maxReplayEvents+5) {
		t.Fatalf("快照序号 = %d，期望 %d", snapshot.Seq, maxReplayEvents+5)
	}
	if snapshot.Events[0].Seq >= snapshot.Events[len(snapshot.Events)-1].Seq {
		t.Fatal("回放事件应按序号递增")
	}
	for index := 1; index < len(snapshot.Events); index++ {
		if snapshot.Events[index].Seq != snapshot.Events[index-1].Seq+1 {
			t.Fatalf("回放事件序号不连续: %d -> %d", snapshot.Events[index-1].Seq, snapshot.Events[index].Seq)
		}
	}
}

func TestManagerOwnershipListLookupAndCloseOwnedBy(t *testing.T) {
	manager := NewManager(func(Event) {})
	first, _ := newTestSession(AgentClaude)
	second, _ := newTestSession(AgentClaude)
	second.ID = "session-2"
	first.owner = "device-a"
	second.owner = "device-b"
	first.sessionRef = "ref-1"
	second.sessionRef = "ref-2"
	first.attachmentDir = t.TempDir()
	second.attachmentDir = t.TempDir()
	manager.sessions[first.ID] = first
	manager.sessions[second.ID] = second

	if owner, ok := manager.Owner(first.TaskID, first.ID); !ok || owner != "device-a" {
		t.Fatalf("所有者 = %q, %v", owner, ok)
	}
	if err := manager.SetOwner(first.TaskID, first.ID, "device-b"); err != nil {
		t.Fatalf("SetOwner() error = %v", err)
	}
	if owner, _ := manager.Owner(first.TaskID, first.ID); owner != "device-b" {
		t.Fatalf("转移后所有者 = %q", owner)
	}
	list := manager.List()
	if len(list) != 2 || list[0].ID != first.ID || list[1].ID != second.ID {
		t.Fatalf("会话列表 = %+v", list)
	}
	if info, found := manager.FindBySessionRef("task-1", "ref-2"); !found || info.ID != second.ID {
		t.Fatalf("按 sessionRef 查找 = %+v, %v", info, found)
	}
	if _, found := manager.FindBySessionRef("other-task", "ref-2"); found {
		t.Fatal("不应跨任务匹配 sessionRef")
	}
	if err := manager.CloseOwnedBy("device-b"); err != nil {
		t.Fatalf("CloseOwnedBy() error = %v", err)
	}
	if len(manager.List()) != 0 {
		t.Fatalf("关闭设备会话后仍残留: %+v", manager.List())
	}
}

func TestSessionUserMessageWithoutIDGeneratesID(t *testing.T) {
	session, events := newTestSession(AgentClaude)
	session.attachments = map[string]Attachment{}
	session.emitUserMessage([]InputPart{{Type: "text", Text: "你好"}})
	if len(*events) != 1 || (*events)[0].Type != EventUserMessage {
		t.Fatalf("事件 = %#v", eventTypes(*events))
	}
	var data UserMessageData
	if err := json.Unmarshal((*events)[0].Data, &data); err != nil {
		t.Fatalf("解析失败: %v", err)
	}
	if !strings.HasPrefix(data.MessageID, "user-") || data.Text != "你好" {
		t.Fatalf("用户消息 = %+v", data)
	}
}

func TestManagerOwnerUnsetDefaultsEmpty(t *testing.T) {
	manager := NewManager(func(Event) {})
	session, _ := newTestSession(AgentClaude)
	manager.sessions[session.ID] = session
	if owner, ok := manager.Owner(session.TaskID, session.ID); !ok || owner != "" {
		t.Fatalf("未设置所有者 = %q, %v", owner, ok)
	}
	_ = settings.AgentChatPermissionModeBypass
}
