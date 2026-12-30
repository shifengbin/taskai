package agent

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	TimelineViewCompact  = "compact"
	TimelineViewDetailed = "detailed"

	timelineTurnsPerPage    = 10
	timelineMaxTurnsPerPage = 50
	timelineStepsPerPage    = 100
	timelineDetailMaxBytes  = 64 * 1024
	timelinePreviewRunes    = 100
	timelineSummaryRunes    = 30
)

// TimelineError 是时间线接口返回的可读业务错误。
type TimelineError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (e *TimelineError) Error() string { return e.Message }

func newTimelineError(code, message string) error {
	return &TimelineError{Code: code, Message: message}
}

// TimelineTarget 指定时间线读取目标：活动会话使用 TaskID + SessionID，历史会话使用 TaskID + Agent + SessionRef。
type TimelineTarget struct {
	TaskID     string `json:"taskId"`
	SessionID  string `json:"sessionId,omitempty"`
	Agent      string `json:"agent,omitempty"`
	SessionRef string `json:"sessionRef,omitempty"`
}

type TimelineLatestStep struct {
	StepID string `json:"stepId"`
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Status string `json:"status"`
}

type TimelineStepsSummary struct {
	StepCount   int                 `json:"stepCount"`
	DurationMS  *int64              `json:"durationMs,omitempty"`
	Status      string              `json:"status,omitempty"`
	LatestStep  *TimelineLatestStep `json:"latestStep,omitempty"`
	FailedCount int                 `json:"failedCount,omitempty"`
}

type TimelineFileChangesSummary struct {
	FileCount int `json:"fileCount"`
	Additions int `json:"additions"`
	Deletions int `json:"deletions"`
}

type TimelineFileChange struct {
	Path      string `json:"path"`
	Additions int    `json:"additions"`
	Deletions int    `json:"deletions"`
}

// TimelineEntry 是时间线中的一个展示条目；精简视图只包含消息、交互卡片和汇总，详细视图包含分组条目。
type TimelineEntry struct {
	ID               string                  `json:"id"`
	Kind             string                  `json:"kind"`
	Text             string                  `json:"text,omitempty"`
	Preview          string                  `json:"preview,omitempty"`
	PreviewTruncated bool                    `json:"previewTruncated,omitempty"`
	Streaming        bool                    `json:"streaming,omitempty"`
	Final            bool                    `json:"final,omitempty"`
	Name             string                  `json:"name,omitempty"`
	Title            string                  `json:"title,omitempty"`
	Summary          string                  `json:"summary,omitempty"`
	Status           string                  `json:"status,omitempty"`
	FileChange       bool                    `json:"fileChange,omitempty"`
	FilePath         string                  `json:"filePath,omitempty"`
	Additions        *int                    `json:"additions,omitempty"`
	Deletions        *int                    `json:"deletions,omitempty"`
	ExitCode         *int                    `json:"exitCode,omitempty"`
	DurationMS       *int64                  `json:"durationMs,omitempty"`
	ParentToolUseID  string                  `json:"parentToolUseId,omitempty"`
	Children         []TimelineEntry         `json:"children,omitempty"`
	StepIDs          []string                `json:"stepIds,omitempty"`
	Attachments      []UserMessageAttachment `json:"attachments,omitempty"`
	NativeRef        string                  `json:"nativeRef,omitempty"`
	Resolved         bool                    `json:"resolved,omitempty"`
	Decision         string                  `json:"decision,omitempty"`
	Submitted        bool                    `json:"submitted,omitempty"`
	ElicitationAction string                 `json:"elicitationAction,omitempty"`
	Approval         *ApprovalEventData      `json:"approval,omitempty"`
	Questions        []Question              `json:"questions,omitempty"`
	Elicitation      *ElicitationEventData   `json:"elicitation,omitempty"`
	Notice           *NoticeEventData        `json:"notice,omitempty"`
	Compaction       *CompactionEventData    `json:"compaction,omitempty"`
}

type TimelineTurn struct {
	ID           string                      `json:"id"`
	Status       string                      `json:"status,omitempty"`
	StartedAt    int64                       `json:"startedAt,omitempty"`
	DurationMS   *int64                      `json:"durationMs,omitempty"`
	Entries      []TimelineEntry             `json:"entries,omitempty"`
	StepsSummary *TimelineStepsSummary       `json:"stepsSummary,omitempty"`
	FileChanges  *TimelineFileChangesSummary `json:"fileChanges,omitempty"`
}

type TimelineSessionState struct {
	Title       string                         `json:"title,omitempty"`
	State       State                          `json:"state,omitempty"`
	Mode        string                         `json:"mode,omitempty"`
	SessionRef  string                         `json:"sessionRef,omitempty"`
	Model       string                         `json:"model,omitempty"`
	Models      []ModelInfo                    `json:"models,omitempty"`
	Commands    []Command                      `json:"commands,omitempty"`
	Skills      []Skill                        `json:"skills,omitempty"`
	Effort      string                         `json:"effort"`
	ReadOnly    bool                           `json:"readOnly,omitempty"`
	Compacting  bool                           `json:"compacting,omitempty"`
	Plan        *PlanState                     `json:"plan,omitempty"`
	Tasks       []TaskEntry                    `json:"tasks,omitempty"`
	MCPServers  []MCPServerStatus              `json:"mcpServers,omitempty"`
	Goal        *GoalState                     `json:"goal,omitempty"`
	Usage       *UsageData                     `json:"usage,omitempty"`
	ReadOnlyErr string                         `json:"readOnlyError,omitempty"`
}

type TimelinePage struct {
	View       string               `json:"view"`
	Info       *SessionInfo         `json:"info,omitempty"`
	State      TimelineSessionState `json:"state"`
	Turns      []TimelineTurn       `json:"turns"`
	NextCursor string               `json:"nextCursor,omitempty"`
	HasMore    bool                 `json:"hasMore,omitempty"`
	Seq        uint64               `json:"seq"`
	Plan       *PlanState           `json:"plan,omitempty"`
}

type TimelineStep struct {
	ID         string         `json:"id"`
	TurnID     string         `json:"turnId,omitempty"`
	Kind       string         `json:"kind"`
	Name       string         `json:"name,omitempty"`
	Title      string         `json:"title,omitempty"`
	Summary    string         `json:"summary,omitempty"`
	Status     string         `json:"status,omitempty"`
	Preview    string         `json:"preview,omitempty"`
	PreviewTruncated bool     `json:"previewTruncated,omitempty"`
	Streaming  bool           `json:"streaming,omitempty"`
	FileChange bool           `json:"fileChange,omitempty"`
	FilePath   string         `json:"filePath,omitempty"`
	Additions  *int           `json:"additions,omitempty"`
	Deletions  *int           `json:"deletions,omitempty"`
	ExitCode   *int           `json:"exitCode,omitempty"`
	DurationMS *int64         `json:"durationMs,omitempty"`
	ParentStepID string       `json:"parentStepId,omitempty"`
	Children   []TimelineStep `json:"children,omitempty"`
}

type TimelineStepListPage struct {
	TurnID     string         `json:"turnId"`
	Steps      []TimelineStep `json:"steps"`
	NextCursor string         `json:"nextCursor,omitempty"`
	HasMore    bool           `json:"hasMore,omitempty"`
}

type TimelineStepDetail struct {
	StepID         string                `json:"stepId"`
	TurnID         string                `json:"turnId,omitempty"`
	Kind           string                `json:"kind"`
	Name           string                `json:"name,omitempty"`
	Title          string                `json:"title,omitempty"`
	Summary        string                `json:"summary,omitempty"`
	Status         string                `json:"status,omitempty"`
	Text           string                `json:"text,omitempty"`
	Input          json.RawMessage       `json:"input,omitempty"`
	Output         string                `json:"output,omitempty"`
	Diff           string                `json:"diff,omitempty"`
	Error          string                `json:"error,omitempty"`
	Images         []ToolImage           `json:"images,omitempty"`
	ImagesOmitted  int                   `json:"imagesOmitted,omitempty"`
	ExitCode       *int                  `json:"exitCode,omitempty"`
	DurationMS     *int64                `json:"durationMs,omitempty"`
	FilePath       string                `json:"filePath,omitempty"`
	Additions      *int                  `json:"additions,omitempty"`
	Deletions      *int                  `json:"deletions,omitempty"`
	Children       []TimelineStepDetail  `json:"children,omitempty"`
	SubEntries     []TimelineEntry       `json:"subEntries,omitempty"`
}

type TimelineDetailPage struct {
	Detail     TimelineStepDetail `json:"detail"`
	NextCursor string             `json:"nextCursor,omitempty"`
	HasMore    bool               `json:"hasMore,omitempty"`
	Truncated  bool               `json:"truncated,omitempty"`
	Seq        uint64             `json:"seq,omitempty"`
}

type TimelineFileChangesPage struct {
	TurnID     string                      `json:"turnId"`
	Files      []TimelineFileChange        `json:"files"`
	Summary    TimelineFileChangesSummary  `json:"summary"`
	Seq        uint64                      `json:"seq,omitempty"`
}

type TimelineWatch struct {
	TurnIDs           []string `json:"turnIds,omitempty"`
	StepIDs           []string `json:"stepIds,omitempty"`
	FileChangeTurnIDs []string `json:"fileChangeTurnIds,omitempty"`
}

type TimelineTurnEventData struct {
	TurnID           string                      `json:"turnId"`
	Status           string                      `json:"status,omitempty"`
	StartedAt        int64                       `json:"startedAt,omitempty"`
	DurationMS       *int64                      `json:"durationMs,omitempty"`
	FinalAssistantID string                      `json:"finalAssistantId,omitempty"`
	Entry            *TimelineEntry              `json:"entry,omitempty"`
	StepsSummary     *TimelineStepsSummary       `json:"stepsSummary,omitempty"`
	FileChanges      *TimelineFileChangesSummary `json:"fileChanges,omitempty"`
}

type TimelineMessageEventData struct {
	TurnID    string `json:"turnId"`
	MessageID string `json:"messageId"`
	Text      string `json:"text"`
	Streaming bool   `json:"streaming,omitempty"`
	Final     bool   `json:"final,omitempty"`
}

type TimelineSummaryEventData struct {
	TurnID       string                      `json:"turnId"`
	StepsSummary TimelineStepsSummary       `json:"stepsSummary"`
	FileChanges  *TimelineFileChangesSummary `json:"fileChanges,omitempty"`
	Status       string                      `json:"status,omitempty"`
}

type TimelineEntryEventData struct {
	TurnID string        `json:"turnId"`
	Entry  TimelineEntry `json:"entry"`
}

type TimelineEntriesEventData struct {
	TurnID  string          `json:"turnId"`
	Entries []TimelineEntry `json:"entries"`
}

type TimelineDetailEventData struct {
	TurnID       string         `json:"turnId"`
	StepID       string         `json:"stepId"`
	ParentStepID string         `json:"parentStepId,omitempty"`
	Kind         string         `json:"kind"`
	TextDelta    string         `json:"textDelta,omitempty"`
	Tool         *ToolEventData `json:"tool,omitempty"`
	SubEntries   []TimelineEntry `json:"subEntries,omitempty"`
	Done         bool           `json:"done,omitempty"`
}

type TimelineFileChangesEventData struct {
	TurnID  string                     `json:"turnId"`
	Files   []TimelineFileChange       `json:"files"`
	Summary TimelineFileChangesSummary `json:"summary"`
}

type timelineStep struct {
	ID               string
	TurnID           string
	Kind             string
	Name             string
	Title            string
	Summary          string
	Status           string
	Text             string
	Preview          string
	PreviewTruncated bool
	Streaming        bool
	Input            json.RawMessage
	Output           string
	Diff             string
	Error            string
	ExitCode         *int
	DurationMS       *int64
	FilePath         string
	Additions        *int
	Deletions        *int
	Images           []ToolImage
	ImagesOmitted    int
	ParentStepID     string
	SubSteps         []*timelineStep
	SubEntries       []TimelineEntry
	StartedAt        int64
	EndedAt          int64
}

type timelineRawItem struct {
	ID          string
	TurnID      string
	Kind        string
	Text        string
	Streaming   bool
	Final       bool
	Attachments []UserMessageAttachment
	NativeRef   string
	Step        *timelineStep
	Entry       TimelineEntry
}

type rawTimelineTurn struct {
	codexTurnID   string
	codexSkill    bool

	ID           string
	Status       string
	StartedAt    int64
	EndedAt      int64
	DurationMS   *int64
	Items        []*timelineRawItem
	assistantByID map[string]*timelineRawItem
	stepByID     map[string]*timelineStep
	stepItemByID map[string]*timelineRawItem
	cardByID     map[string]*timelineRawItem
	lastStepID   string
	lastSummary  string
	lastEntries  string
}

func newRawTimelineTurn(id string, startedAt int64) *rawTimelineTurn {
	return &rawTimelineTurn{
		ID:           id,
		Status:       "running",
		StartedAt:    startedAt,
		assistantByID: make(map[string]*timelineRawItem),
		stepByID:     make(map[string]*timelineStep),
		stepItemByID: make(map[string]*timelineRawItem),
		cardByID:     make(map[string]*timelineRawItem),
	}
}

// Timeline 保存单个活动会话的实时时间线状态和展开订阅。
type Timeline struct {
	mu                sync.Mutex
	taskID            string
	sessionID         string
	agent             string
	turns             []*rawTimelineTurn
	byID              map[string]*rawTimelineTurn
	active            *rawTimelineTurn
	stepsByID         map[string]*timelineStep
	watchedTurnIDs    map[string]bool
	watchedStepIDs    map[string]bool
	watchedFileTurns  map[string]bool
	seq               uint64
	compacting        bool
	plan              *PlanState
	tasks             []TaskEntry
	mcpServers        []MCPServerStatus
	goal              *GoalState
	usage             *UsageData
}

func newTimeline(taskID, sessionID, agent string) *Timeline {
	return &Timeline{
		taskID:           taskID,
		sessionID:        sessionID,
		agent:            agent,
		byID:             make(map[string]*rawTimelineTurn),
		stepsByID:        make(map[string]*timelineStep),
		watchedTurnIDs:   make(map[string]bool),
		watchedStepIDs:   make(map[string]bool),
		watchedFileTurns: make(map[string]bool),
	}
}

func (t *Timeline) Reset() {
	if t == nil {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.turns = nil
	t.byID = make(map[string]*rawTimelineTurn)
	t.active = nil
	t.stepsByID = make(map[string]*timelineStep)
	t.watchedTurnIDs = make(map[string]bool)
	t.watchedStepIDs = make(map[string]bool)
	t.watchedFileTurns = make(map[string]bool)
	t.compacting = false
	t.plan = nil
	t.tasks = nil
	t.mcpServers = nil
	t.goal = nil
	t.usage = nil
}

func (t *Timeline) Seq() uint64 {
	if t == nil {
		return 0
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.seq
}

func (t *Timeline) SetWatch(watch TimelineWatch) {
	if t == nil {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.watchedTurnIDs = stringSet(watch.TurnIDs)
	t.watchedStepIDs = stringSet(watch.StepIDs)
	t.watchedFileTurns = stringSet(watch.FileChangeTurnIDs)
}

func (t *Timeline) IsWatched(turnID, stepID string) bool {
	if t == nil {
		return false
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if turnID != "" && t.watchedTurnIDs[turnID] {
		return true
	}
	return stepID != "" && t.watchedStepIDs[stepID]
}

func stringSet(values []string) map[string]bool {
	result := make(map[string]bool, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" {
			result[value] = true
		}
	}
	return result
}

// Apply 将一条内部归一化事件应用到实时时间线，返回需要推送给客户端的视图层事件。
func (t *Timeline) Apply(event Event) []Event {
	if t == nil {
		return nil
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	outputs := t.applyLocked(event)
	for index := range outputs {
		t.seq++
		outputs[index].Seq = t.seq
		if outputs[index].TaskID == "" {
			outputs[index].TaskID = t.taskID
		}
		if outputs[index].SessionID == "" {
			outputs[index].SessionID = t.sessionID
		}
		if outputs[index].Agent == "" {
			outputs[index].Agent = t.agent
		}
	}
	return outputs
}

func (t *Timeline) makeEvent(eventType string, data any) Event {
	payload, err := json.Marshal(data)
	if err != nil {
		return Event{}
	}
	return Event{TaskID: t.taskID, SessionID: t.sessionID, Agent: t.agent, Type: eventType, Data: payload}
}

func (t *Timeline) makePassThrough(event Event) Event {
	return Event{TaskID: event.TaskID, SessionID: event.SessionID, Agent: event.Agent, Type: event.Type, Data: append(json.RawMessage(nil), event.Data...)}
}

func (t *Timeline) applyLocked(event Event) []Event {
	outputs := make([]Event, 0, 3)
	now := time.Now().UnixMilli()
	switch event.Type {
	case EventSessionReady, EventSessionState, EventSessionTitle, EventCommandsUpdated, EventRequestError:
		return append(outputs, t.makePassThrough(event))
	case EventUsage:
		var data UsageData
		if json.Unmarshal(event.Data, &data) == nil {
			t.usage = mergeTimelineUsage(t.usage, data)
		}
		return append(outputs, t.makePassThrough(event))
	case EventPlan:
		var data PlanState
		if json.Unmarshal(event.Data, &data) == nil {
			if len(data.Steps) == 0 && strings.TrimSpace(data.Explanation) == "" && strings.TrimSpace(data.Text) == "" {
				t.plan = nil
			} else {
				copy := data
				t.plan = &copy
			}
		}
		return append(outputs, t.makePassThrough(event))
	case EventTask:
		var data TaskEventData
		if json.Unmarshal(event.Data, &data) == nil {
			t.tasks = append([]TaskEntry(nil), data.Tasks...)
		}
		return append(outputs, t.makePassThrough(event))
	case EventMCP:
		var data MCPEventData
		if json.Unmarshal(event.Data, &data) == nil {
			t.mcpServers = append([]MCPServerStatus(nil), data.Servers...)
		}
		return append(outputs, t.makePassThrough(event))
	case EventGoal:
		var data GoalEventData
		if json.Unmarshal(event.Data, &data) == nil {
			t.goal = data.Goal
		}
		return append(outputs, t.makePassThrough(event))
	case EventExited:
		if t.active != nil && t.active.Status == "running" {
			t.active.Status = "interrupted"
			t.active.EndedAt = now
			t.active.DurationMS = int64Ptr(maxInt64(0, now-t.active.StartedAt))
			outputs = append(outputs, t.makeTurnEvent(t.active, ""))
		}
		outputs = append(outputs, t.makePassThrough(event))
		return outputs
	case EventUserMessage:
		var data UserMessageData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		return t.applyUserMessage(data, now)
	case EventMessageDelta:
		var data MessageDeltaData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.ParentToolUseID != "" {
			t.applySubagentMessage(data.ItemID, "assistant", data.Text, data.ParentToolUseID, now)
			return t.applySubagentDetailOutput(data.ParentToolUseID, now)
		}
		item := t.findOrCreateAssistant(data.ItemID, now)
		if item == nil {
			return nil
		}
		item.Text += data.Text
		item.Streaming = true
		return append(outputs, t.makeEvent("timeline.message.delta", TimelineMessageEventData{
			TurnID: t.turnIDForItem(item), MessageID: item.ID, Text: data.Text, Streaming: true,
		}))
	case EventMessageCompleted:
		var data MessageCompletedData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.ParentToolUseID != "" {
			t.applySubagentMessage(data.ItemID, "assistant", data.Text, data.ParentToolUseID, now)
			return t.applySubagentDetailOutput(data.ParentToolUseID, now)
		}
		item := t.findAssistantForComplete(data.ItemID)
		if item == nil {
			item = t.findOrCreateAssistant(data.ItemID, now)
		}
		if item == nil {
			return nil
		}
		if data.Text != "" || item.Text == "" {
			item.Text = data.Text
		}
		item.Streaming = false
		return append(outputs, t.makeEvent("timeline.message.completed", TimelineMessageEventData{
			TurnID: t.turnIDForItem(item), MessageID: item.ID, Text: item.Text, Streaming: false, Final: item.Final,
		}))
	case EventReasoningDelta:
		var data MessageDeltaData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.ParentToolUseID != "" {
			t.applySubagentStepDelta(data.ItemID, "reasoning", data.Text, data.ParentToolUseID)
			return t.applySubagentDetailOutput(data.ParentToolUseID, now)
		}
		step, turn := t.findOrCreateReasoningStep(data.ItemID, now)
		if step == nil {
			return nil
		}
		step.Text += data.Text
		step.Streaming = true
		step.updateReasoningPreview()
		outputs = append(outputs, t.maybeDetailEvent(turn, step, TimelineDetailEventData{
			TurnID: turn.ID, StepID: step.ID, Kind: step.Kind, TextDelta: data.Text,
		}, now))
		outputs = appendDetailedEntriesIfChanged(outputs, t, turn)
		outputs = appendSummaryIfChanged(outputs, t, turn, now)
		return compactEvents(outputs)
	case EventReasoningComplete:
		var data MessageCompletedData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.ParentToolUseID != "" {
			t.applySubagentStepComplete(data.ItemID, "reasoning", data.Text, data.ParentToolUseID)
			return t.applySubagentDetailOutput(data.ParentToolUseID, now)
		}
		step, turn := t.findReasoningForComplete(data.ItemID)
		if step == nil {
			step, turn = t.findOrCreateReasoningStep(data.ItemID, now)
		}
		if step == nil {
			return nil
		}
		if data.Text != "" || step.Text == "" {
			step.Text = data.Text
		}
		step.Streaming = false
		if step.Status == "" || step.Status == "running" {
			step.Status = "success"
		}
		step.EndedAt = now
		step.updateReasoningPreview()
		outputs = append(outputs, t.maybeDetailEvent(turn, step, TimelineDetailEventData{
			TurnID: turn.ID, StepID: step.ID, Kind: step.Kind, Done: true,
		}, now))
		outputs = appendDetailedEntriesIfChanged(outputs, t, turn)
		outputs = appendSummaryIfChanged(outputs, t, turn, now)
		return compactEvents(outputs)
	case EventToolStarted:
		var data ToolEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.ParentToolUseID != "" {
			t.applySubagentTool(data, false, now)
			return t.applySubagentDetailOutput(data.ParentToolUseID, now)
		}
		step, turn := t.findOrCreateToolStep(data.ItemID, now)
		if step == nil {
			return nil
		}
		t.applyToolFields(step, data, false, now)
		outputs = append(outputs, t.maybeDetailEvent(turn, step, TimelineDetailEventData{
			TurnID: turn.ID, StepID: step.ID, Kind: step.Kind, Tool: &data,
		}, now))
		outputs = appendDetailedEntriesIfChanged(outputs, t, turn)
		outputs = appendSummaryIfChanged(outputs, t, turn, now)
		return compactEvents(outputs)
	case EventToolUpdated:
		var data ToolEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.ParentToolUseID != "" {
			t.applySubagentTool(data, false, now)
			return t.applySubagentDetailOutput(data.ParentToolUseID, now)
		}
		step, turn := t.findOrCreateToolStep(data.ItemID, now)
		if step == nil {
			return nil
		}
		t.applyToolFields(step, data, false, now)
		outputs = append(outputs, t.maybeDetailEvent(turn, step, TimelineDetailEventData{
			TurnID: turn.ID, StepID: step.ID, Kind: step.Kind, Tool: &data,
		}, now))
		outputs = appendDetailedEntriesIfChanged(outputs, t, turn)
		outputs = appendSummaryIfChanged(outputs, t, turn, now)
		return compactEvents(outputs)
	case EventToolCompleted:
		var data ToolEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.ParentToolUseID != "" {
			t.applySubagentTool(data, true, now)
			return t.applySubagentDetailOutput(data.ParentToolUseID, now)
		}
		step, turn := t.findOrCreateToolStep(data.ItemID, now)
		if step == nil {
			return nil
		}
		t.applyToolFields(step, data, true, now)
		outputs = append(outputs, t.maybeDetailEvent(turn, step, TimelineDetailEventData{
			TurnID: turn.ID, StepID: step.ID, Kind: step.Kind, Tool: &data, Done: true,
		}, now))
		outputs = appendDetailedEntriesIfChanged(outputs, t, turn)
		outputs = appendSummaryIfChanged(outputs, t, turn, now)
		return compactEvents(outputs)
	case EventTurnStarted:
		var data TurnEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if t.active == nil || t.active.Status != "running" {
			turn := newRawTimelineTurn(nonEmpty(data.TurnID, "turn-"+strconv.FormatUint(event.Seq, 10)), now)
			t.addTurn(turn)
			t.active = turn
			outputs = append(outputs, t.makeTurnEvent(turn, ""))
		}
		return outputs
	case EventTurnCompleted:
		var data TurnEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		turn := t.active
		if turn == nil {
			return nil
		}
		if data.Queued {
			return nil
		}
		status := "completed"
		if strings.TrimSpace(data.Error) != "" || strings.EqualFold(data.Status, "failed") {
			status = "failed"
		}
		turn.Status = status
		turn.EndedAt = now
		turn.DurationMS = int64Ptr(maxInt64(0, now-turn.StartedAt))
		finalID := ""
		for index := len(turn.Items) - 1; index >= 0; index-- {
			item := turn.Items[index]
			if item.Kind == "assistant" {
				item.Final = true
				finalID = item.ID
				break
			}
		}
		t.active = nil
		outputs = appendDetailedEntriesIfChanged(outputs, t, turn)
		outputs = append(outputs, t.makeTurnEvent(turn, finalID))
		return outputs
	case EventApprovalRequested:
		var data ApprovalEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		entry := TimelineEntry{
			ID: data.RequestID, Kind: "approval", Title: data.Title, Approval: &data,
		}
		outputs = t.appendCardEntry(outputs, data.RequestID, entry, now)
		return outputs
	case EventApprovalResolved:
		var data ResolutionEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		outputs = t.resolveCardEntry(outputs, data.RequestID, "approval", func(entry *TimelineEntry) {
			entry.Resolved = true
			entry.Decision = data.Decision
		}, now)
		return outputs
	case EventQuestionRequested:
		var data QuestionEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		entry := TimelineEntry{ID: data.RequestID, Kind: "question", Questions: data.Questions}
		outputs = t.appendCardEntry(outputs, "", entry, now)
		return outputs
	case EventQuestionAnswered:
		var data ResolutionEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		outputs = t.resolveCardEntry(outputs, data.RequestID, "question", func(entry *TimelineEntry) {
			entry.Submitted = true
			entry.Resolved = true
		}, now)
		return outputs
	case EventElicitation:
		var data ElicitationEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		entry := TimelineEntry{ID: data.RequestID, Kind: "elicitation", Elicitation: &data}
		outputs = t.appendCardEntry(outputs, "", entry, now)
		return outputs
	case EventElicitationDone:
		var data ElicitationResolvedData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		outputs = t.resolveCardEntry(outputs, data.RequestID, "elicitation", func(entry *TimelineEntry) {
			entry.Resolved = true
			entry.ElicitationAction = data.Action
		}, now)
		return outputs
	case EventNotice:
		var data NoticeEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		if data.Kind == "task-notification" {
			return nil
		}
		entry := TimelineEntry{ID: fmt.Sprintf("notice-%d", event.Seq), Kind: "notice", Notice: &data}
		if strings.TrimSpace(data.Text) == "" && strings.TrimSpace(data.Details) == "" {
			return nil
		}
		return t.appendCardEntry(outputs, "", entry, now)
	case EventError:
		var data ErrorEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		message := agentErrorText(t.agent, data.Message)
		if strings.TrimSpace(message) == "" {
			message = "代理发生错误"
		}
		entry := TimelineEntry{ID: fmt.Sprintf("error-%d", event.Seq), Kind: "error", Text: message, Status: "error"}
		return t.appendCardEntry(outputs, "", entry, now)
	case EventCompaction:
		var data CompactionEventData
		if json.Unmarshal(event.Data, &data) != nil {
			return nil
		}
		outputs = append(outputs, t.makePassThrough(event))
		switch data.State {
		case "started":
			t.compacting = true
		case "idle":
			t.compacting = false
		case "completed", "failed":
			t.compacting = false
			value := data
			entry := TimelineEntry{ID: fmt.Sprintf("compaction-%d", event.Seq), Kind: "compaction", Compaction: &value}
			outputs = t.appendCardEntry(outputs, "", entry, now)
		}
		return outputs
	default:
		return nil
	}
}

func (t *Timeline) addTurn(turn *rawTimelineTurn) {
	if turn == nil {
		return
	}
	if _, found := t.byID[turn.ID]; found && turn.ID != "" {
		// 同一轮次重复创建时复用已有轮次。
		existing := t.byID[turn.ID]
		if existing != t.active && t.active != nil && existing == t.active {
			return
		}
	}
	t.turns = append(t.turns, turn)
	if turn.ID != "" {
		t.byID[turn.ID] = turn
	}
}

func (t *Timeline) ensureActiveTurn(now int64) *rawTimelineTurn {
	if t.active == nil {
		turn := newRawTimelineTurn(fmt.Sprintf("turn-%d", now), now)
		t.addTurn(turn)
		t.active = turn
	}
	return t.active
}

func (t *Timeline) applyUserMessage(data UserMessageData, now int64) []Event {
	messageID := strings.TrimSpace(data.MessageID)
	if messageID == "" {
		messageID = fmt.Sprintf("user-%d", now)
	}
	turn := t.active
	if turn == nil || turn.Status != "running" {
		// 启动通知等卡片先创建的已完成轮次在首个用户消息到达时复用，避免把启动通知拆成单独轮次。
		if turn == nil && len(t.turns) > 0 && !rawTurnHasUserItem(t.turns[len(t.turns)-1]) {
			turn = t.turns[len(t.turns)-1]
			turn.Status = "running"
			turn.EndedAt = 0
			turn.DurationMS = nil
			t.active = turn
		} else {
			turn = newRawTimelineTurn(messageID, now)
			t.addTurn(turn)
			t.active = turn
		}
	}
	if t.agent == AgentCodex && data.NativeRef != "" {
		turn.codexTurnID = data.NativeRef
	}
	// 已有运行中轮次（例如启动通知或 turn/started 已创建）保持原轮次 ID，客户端按用户消息 ID 合并去重。
	item := &timelineRawItem{
		ID: messageID, TurnID: turn.ID, Kind: "user", Text: data.Text,
		Attachments: data.Attachments, NativeRef: data.NativeRef,
	}
	turn.Items = append(turn.Items, item)
	entry := projectRawItem(item, false)
	event := t.makeEvent("timeline.turn", TimelineTurnEventData{
		TurnID: turn.ID, Status: turn.Status, StartedAt: turn.StartedAt,
		Entry: &entry, StepsSummary: t.stepsSummary(turn, now), FileChanges: t.turnFileChanges(turn),
	})
	return []Event{event}
}

func (t *Timeline) currentTurnForItems(now int64) *rawTimelineTurn {
	if t.active != nil {
		return t.active
	}
	return t.ensureActiveTurn(now)
}

func rawTurnHasUserItem(turn *rawTimelineTurn) bool {
	if turn == nil {
		return false
	}
	for _, item := range turn.Items {
		if item != nil && item.Kind == "user" {
			return true
		}
	}
	return false
}

func (t *Timeline) turnIDForItem(item *timelineRawItem) string {
	if item == nil {
		return ""
	}
	if item.TurnID != "" {
		return item.TurnID
	}
	if t.active != nil {
		return t.active.ID
	}
	return ""
}

func (t *Timeline) addItem(turn *rawTimelineTurn, item *timelineRawItem) {
	item.TurnID = turn.ID
	turn.Items = append(turn.Items, item)
}

func (t *Timeline) findOrCreateAssistant(id string, now int64) *timelineRawItem {
	turn := t.currentTurnForItems(now)
	if item, found := turn.assistantByID[id]; found {
		return item
	}
	item := &timelineRawItem{ID: id, TurnID: turn.ID, Kind: "assistant"}
	t.addItem(turn, item)
	turn.assistantByID[id] = item
	return item
}

func (t *Timeline) findAssistantForComplete(id string) *timelineRawItem {
	turn := t.active
	if turn == nil {
		return nil
	}
	if item, found := turn.assistantByID[id]; found {
		return item
	}
	// Claude 流式增量和完成事件可能使用不同 itemID，按内容前缀回退到最后一个流式消息。
	for index := len(turn.Items) - 1; index >= 0; index-- {
		item := turn.Items[index]
		if item.Kind != "assistant" {
			continue
		}
		if item.Streaming {
			return item
		}
	}
	return nil
}

func (t *Timeline) findOrCreateReasoningStep(id string, now int64) (*timelineStep, *rawTimelineTurn) {
	turn := t.currentTurnForItems(now)
	if step, found := turn.stepByID[id]; found {
		return step, turn
	}
	step := &timelineStep{ID: id, TurnID: turn.ID, Kind: "reasoning", Status: "running", Streaming: true, StartedAt: now}
	if existing, found := t.stepsByID[id]; found {
		return existing, t.turnByID(existing.TurnID, now)
	}
	t.stepsByID[id] = step
	item := &timelineRawItem{ID: id, TurnID: turn.ID, Kind: "reasoning", Step: step}
	t.addItem(turn, item)
	turn.stepByID[id] = step
	turn.stepItemByID[id] = item
	turn.lastStepID = id
	return step, turn
}

func (t *Timeline) findReasoningForComplete(id string) (*timelineStep, *rawTimelineTurn) {
	turn := t.active
	if turn == nil {
		return nil, nil
	}
	if step, found := turn.stepByID[id]; found && step.Kind == "reasoning" {
		return step, turn
	}
	for index := len(turn.Items) - 1; index >= 0; index-- {
		item := turn.Items[index]
		if item.Step != nil && item.Step.Kind == "reasoning" && item.Step.Streaming {
			return item.Step, turn
		}
	}
	return nil, turn
}

func (t *Timeline) findOrCreateToolStep(id string, now int64) (*timelineStep, *rawTimelineTurn) {
	turn := t.currentTurnForItems(now)
	if step, found := turn.stepByID[id]; found {
		return step, turn
	}
	if existing, found := t.stepsByID[id]; found {
		return existing, t.turnByID(existing.TurnID, now)
	}
	step := &timelineStep{ID: id, TurnID: turn.ID, Kind: "tool", Status: "running", StartedAt: now}
	t.stepsByID[id] = step
	item := &timelineRawItem{ID: id, TurnID: turn.ID, Kind: "tool", Step: step}
	t.addItem(turn, item)
	turn.stepByID[id] = step
	turn.stepItemByID[id] = item
	turn.lastStepID = id
	return step, turn
}

func (t *Timeline) turnByID(id string, now int64) *rawTimelineTurn {
	if turn, found := t.byID[id]; found {
		return turn
	}
	return t.ensureActiveTurn(now)
}

func (t *Timeline) applyToolFields(step *timelineStep, data ToolEventData, completed bool, now int64) {
	if step.Status == "" || step.Status == "running" {
		if data.Status != "" {
			step.Status = normalizeTimelineToolStatus(data.Status, false)
		}
	}
	if completed {
		step.Status = normalizeTimelineToolStatus(data.Status, true)
		step.EndedAt = now
	}
	if data.Name != "" {
		step.Name = data.Name
	}
	if data.Title != "" {
		step.Title = data.Title
	}
	if len(data.Input) > 0 {
		step.Input = append(json.RawMessage(nil), data.Input...)
	}
	if data.OutputDelta != "" {
		step.Output += data.OutputDelta
	}
	if data.Output != "" || (completed && data.OutputDelta == "") {
		if data.Output != "" {
			step.Output = data.Output
		}
	}
	if data.Diff != "" {
		step.Diff = data.Diff
	}
	if data.FilePath != "" {
		step.FilePath = data.FilePath
	}
	if data.Diff != "" {
		additions, deletions := countDiffLines(data.Diff)
		if data.Additions > 0 {
			step.Additions = intPtr(data.Additions)
		} else {
			step.Additions = intPtr(additions)
		}
		if data.Deletions > 0 {
			step.Deletions = intPtr(data.Deletions)
		} else {
			step.Deletions = intPtr(deletions)
		}
	} else {
		if data.Additions > 0 {
			step.Additions = intPtr(data.Additions)
		}
		if data.Deletions > 0 {
			step.Deletions = intPtr(data.Deletions)
		}
	}
	if data.Error != "" {
		step.Error = data.Error
	}
	if data.ExitCode != nil {
		value := *data.ExitCode
		step.ExitCode = &value
	}
	if data.DurationMS > 0 {
		value := data.DurationMS
		step.DurationMS = &value
	}
	if len(data.Images) > 0 {
		step.Images = append([]ToolImage(nil), data.Images...)
	}
	if data.ImagesOmitted > 0 {
		step.ImagesOmitted = data.ImagesOmitted
	}
	step.Summary = toolStepSummary(step)
	step.updateReasoningPreview()
}

func normalizeTimelineToolStatus(status string, completed bool) string {
	lower := strings.ToLower(strings.TrimSpace(status))
	if !completed {
		switch lower {
		case "inprogress", "running", "in_progress":
			return "running"
		case "failed", "declined", "error":
			return "error"
		case "interrupted", "stopped":
			return "stopped"
		}
		return "running"
	}
	switch lower {
	case "failed", "declined", "error":
		return "error"
	case "interrupted", "stopped":
		return "stopped"
	case "inprogress", "running", "in_progress":
		return "running"
	default:
		return "success"
	}
}

func (step *timelineStep) updateReasoningPreview() {
	if step.Kind != "reasoning" {
		if step.Summary == "" {
			step.Summary = toolStepSummary(step)
		}
		return
	}
	preview, truncated := oneLinePreview(step.Text, timelinePreviewRunes)
	step.Preview = preview
	step.PreviewTruncated = truncated
	if step.Summary == "" || step.PreviewTruncated {
		step.Summary = preview
	}
}

func (t *Timeline) applySubagentStepDelta(parentID, kind, text, parentToolUseID string) {
	parent, turn := t.findOrCreateToolStep(parentToolUseID, time.Now().UnixMilli())
	if parent == nil {
		return
	}
	child := t.findOrCreateSubStep(parent, "sub:"+kind+":"+parentToolUseID+":"+parentID, kind)
	child.Text += text
	child.Streaming = true
	child.updateReasoningPreview()
	_ = turn
}

func (t *Timeline) applySubagentStepComplete(parentID, kind, text, parentToolUseID string) {
	parent, _ := t.findOrCreateToolStep(parentToolUseID, time.Now().UnixMilli())
	if parent == nil {
		return
	}
	child := t.findOrCreateSubStep(parent, "sub:"+kind+":"+parentToolUseID+":"+parentID, kind)
	if text != "" || child.Text == "" {
		child.Text = text
	}
	child.Streaming = false
	child.Status = "success"
	child.updateReasoningPreview()
}

func (t *Timeline) applySubagentMessage(id, kind, text, parentToolUseID string, now int64) {
	parent, turn := t.findOrCreateToolStep(parentToolUseID, now)
	if parent == nil {
		return
	}
	entry := TimelineEntry{ID: id, Kind: kind, Text: text}
	parent.SubEntries = append(parent.SubEntries, entry)
	_ = turn
}

func (t *Timeline) applySubagentTool(data ToolEventData, completed bool, now int64) {
	parent, _ := t.findOrCreateToolStep(data.ParentToolUseID, now)
	if parent == nil {
		return
	}
	child := t.findOrCreateSubStep(parent, "sub:tool:"+data.ParentToolUseID+":"+data.ItemID, "tool")
	t.applyToolFields(child, data, completed, now)
}

func (t *Timeline) findOrCreateSubStep(parent *timelineStep, id, kind string) *timelineStep {
	for _, child := range parent.SubSteps {
		if child.ID == id {
			return child
		}
	}
	child := &timelineStep{ID: id, TurnID: parent.TurnID, Kind: kind, Status: "running", ParentStepID: parent.ID, StartedAt: time.Now().UnixMilli()}
	parent.SubSteps = append(parent.SubSteps, child)
	t.stepsByID[id] = child
	return child
}

func (t *Timeline) applySubagentDetailOutput(parentID string, now int64) []Event {
	step, turn := t.findOrCreateToolStep(parentID, now)
	if step == nil {
		return nil
	}
	if !t.isWatchedLocked(turn.ID, parentID) {
		return nil
	}
	event := t.makeEvent("timeline.detail", TimelineDetailEventData{
		TurnID: turn.ID, StepID: parentID, Kind: "tool", Done: true,
		SubEntries: subagentEntriesToToolOutput(step),
	})
	// 子代理详细内容通过详情接口获取，这里只通知前端刷新展开中的父步骤。
	return []Event{event}
}

func subagentEntriesToToolOutput(step *timelineStep) []TimelineEntry {
	if step == nil {
		return nil
	}
	return append([]TimelineEntry(nil), step.SubEntries...)
}

func (t *Timeline) appendCardEntry(outputs []Event, id string, entry TimelineEntry, now int64) []Event {
	// 卡片条目优先归属活动轮次或最后一个已有轮次，避免回合外事件新建一直运行中的空轮次。
	turn := t.active
	if turn == nil && len(t.turns) > 0 {
		turn = t.turns[len(t.turns)-1]
	}
	if turn == nil {
		turn = newRawTimelineTurn(fmt.Sprintf("turn-%d", now), now)
		turn.Status = "completed"
		t.addTurn(turn)
		outputs = append(outputs, t.makeTurnEvent(turn, ""))
	}
	key := entry.ID
	if key == "" {
		key = id
	}
	item := &timelineRawItem{ID: key, TurnID: turn.ID, Kind: entry.Kind, Entry: entry}
	t.addItem(turn, item)
	if key != "" {
		turn.cardByID[key] = item
	}
	return append(outputs, t.makeEvent("timeline.entry", TimelineEntryEventData{TurnID: turn.ID, Entry: entry}))
}

func (t *Timeline) resolveCardEntry(outputs []Event, requestID, kind string, update func(*TimelineEntry), now int64) []Event {
	if requestID == "" {
		return outputs
	}
	var turn *rawTimelineTurn
	var item *timelineRawItem
	if t.active != nil {
		if found, ok := t.active.cardByID[requestID]; ok {
			turn = t.active
			item = found
		}
	}
	if item == nil {
		for index := len(t.turns) - 1; index >= 0; index-- {
			if found, ok := t.turns[index].cardByID[requestID]; ok {
				turn = t.turns[index]
				item = found
				break
			}
		}
	}
	if turn == nil || item == nil {
		return outputs
	}
	update(&item.Entry)
	if item.Entry.Kind != "" {
		item.Kind = item.Entry.Kind
	}
	return append(outputs, t.makeEvent("timeline.entry", TimelineEntryEventData{TurnID: turn.ID, Entry: item.Entry}))
}

func (t *Timeline) maybeDetailEvent(turn *rawTimelineTurn, step *timelineStep, data TimelineDetailEventData, now int64) Event {
	event := t.makeEvent("timeline.detail", data)
	if !t.isWatchedLocked(turn.ID, step.ID) {
		return Event{}
	}
	if data.Tool != nil {
		if t.watchedFileTurns[turn.ID] {
			// 文件更改订阅由摘要事件单独更新，详情增量仍按步骤 ID 控制。
		}
	}
	_ = now
	return event
}

func (t *Timeline) isWatchedLocked(turnID, stepID string) bool {
	if t.watchedTurnIDs[turnID] {
		return true
	}
	return stepID != "" && t.watchedStepIDs[stepID]
}

func compactEvents(events []Event) []Event {
	result := events[:0]
	for _, event := range events {
		if event.Type != "" {
			result = append(result, event)
		}
	}
	return result
}

func appendDetailedEntriesIfChanged(outputs []Event, t *Timeline, turn *rawTimelineTurn) []Event {
	if turn == nil {
		return outputs
	}
	entries := projectDetailedEntries(turn)
	payload, err := json.Marshal(entries)
	if err != nil {
		return outputs
	}
	signature := string(payload)
	if signature == turn.lastEntries {
		return outputs
	}
	turn.lastEntries = signature
	return append(outputs, t.makeEvent("timeline.entries", TimelineEntriesEventData{TurnID: turn.ID, Entries: entries}))
}

func appendSummaryIfChanged(outputs []Event, t *Timeline, turn *rawTimelineTurn, now int64) []Event {
	if turn == nil {
		return outputs
	}
	summary := t.stepsSummary(turn, now)
	files := t.turnFileChanges(turn)
	signature := timelineSummarySignature(summary, files, turn.Status)
	if signature == turn.lastSummary {
		return outputs
	}
	turn.lastSummary = signature
	outputs = append(outputs, t.makeEvent("timeline.summary", TimelineSummaryEventData{
		TurnID: turn.ID, StepsSummary: *summary, FileChanges: files, Status: turn.Status,
	}))
	if t.watchedFileTurns[turn.ID] {
		outputs = append(outputs, t.makeEvent("timeline.fileChanges", TimelineFileChangesEventData{
			TurnID: turn.ID, Files: t.turnFileList(turn), Summary: fileChangesSummary(turn),
		}))
	}
	return outputs
}

func timelineSummarySignature(summary *TimelineStepsSummary, files *TimelineFileChangesSummary, status string) string {
	if summary == nil {
		return status
	}
	latest := ""
	if summary.LatestStep != nil {
		latest = summary.LatestStep.StepID + "|" + summary.LatestStep.Kind + "|" + summary.LatestStep.Title + "|" + summary.LatestStep.Status
	}
	fileSig := ""
	if files != nil {
		fileSig = fmt.Sprintf("%d|%d|%d", files.FileCount, files.Additions, files.Deletions)
	}
	return fmt.Sprintf("%s|%d|%d|%s|%s", status, summary.StepCount, summary.FailedCount, latest, fileSig)
}

func (t *Timeline) makeTurnEvent(turn *rawTimelineTurn, finalAssistantID string) Event {
	duration := turn.DurationMS
	if duration == nil && turn.StartedAt > 0 && turn.EndedAt > 0 {
		duration = int64Ptr(maxInt64(0, turn.EndedAt-turn.StartedAt))
	}
	return t.makeEvent("timeline.turn", TimelineTurnEventData{
		TurnID:           turn.ID,
		Status:           turn.Status,
		StartedAt:        turn.StartedAt,
		DurationMS:       duration,
		FinalAssistantID: finalAssistantID,
		StepsSummary:     t.stepsSummary(turn, time.Now().UnixMilli()),
		FileChanges:      t.turnFileChanges(turn),
	})
}

func (t *Timeline) stepsSummary(turn *rawTimelineTurn, now int64) *TimelineStepsSummary {
	if turn == nil {
		return &TimelineStepsSummary{}
	}
	summary := &TimelineStepsSummary{StepCount: 0, Status: turn.Status}
	var latest *timelineStep
	for _, item := range turn.Items {
		if item.Step == nil || item.Step.ParentStepID != "" {
			continue
		}
		step := item.Step
		summary.StepCount++
		if step.Kind == "tool" && isFailedTimelineStatus(step.Status) {
			summary.FailedCount++
		}
		if latest == nil || step.ID == turn.lastStepID {
			latest = step
		}
	}
	if latest == nil && turn.lastStepID != "" {
		latest = turn.stepByID[turn.lastStepID]
	}
	if latest != nil {
		summary.LatestStep = &TimelineLatestStep{
			StepID: latest.ID,
			Kind:   latest.Kind,
			Title:  stepDisplayTitle(latest),
			Status: latest.Status,
		}
	}
	if turn.Status == "running" {
		if turn.StartedAt > 0 {
			summary.DurationMS = int64Ptr(maxInt64(0, now-turn.StartedAt))
		}
	} else if turn.DurationMS != nil {
		value := *turn.DurationMS
		summary.DurationMS = &value
	}
	return summary
}

func isFailedTimelineStatus(status string) bool {
	switch normalizeTimelineToolStatus(status, true) {
	case "error":
		return true
	default:
		return false
	}
}

func stepDisplayTitle(step *timelineStep) string {
	if step == nil {
		return ""
	}
	if strings.TrimSpace(step.Summary) != "" {
		return step.Summary
	}
	if strings.TrimSpace(step.Title) != "" {
		return step.Title
	}
	if strings.TrimSpace(step.Name) != "" {
		return step.Name
	}
	return step.Kind
}

func (t *Timeline) turnFileChanges(turn *rawTimelineTurn) *TimelineFileChangesSummary {
	if turn == nil {
		return nil
	}
	files := t.turnFileList(turn)
	if len(files) == 0 {
		return nil
	}
	summary := TimelineFileChangesSummary{FileCount: len(files)}
	for _, file := range files {
		summary.Additions += file.Additions
		summary.Deletions += file.Deletions
	}
	return &summary
}

func fileChangesSummary(turn *rawTimelineTurn) TimelineFileChangesSummary {
	if turn == nil {
		return TimelineFileChangesSummary{}
	}
	files := turnFileListFromSteps(turn)
	if len(files) == 0 {
		return TimelineFileChangesSummary{}
	}
	summary := TimelineFileChangesSummary{FileCount: len(files)}
	for _, file := range files {
		summary.Additions += file.Additions
		summary.Deletions += file.Deletions
	}
	return summary
}

func (t *Timeline) turnFileList(turn *rawTimelineTurn) []TimelineFileChange {
	return turnFileListFromSteps(turn)
}

func turnFileListFromSteps(turn *rawTimelineTurn) []TimelineFileChange {
	if turn == nil {
		return nil
	}
	order := make([]string, 0)
	totals := make(map[string]*TimelineFileChange)
	for _, item := range turn.Items {
		if item.Step == nil || item.Step.Kind != "tool" || item.Step.ParentStepID != "" {
			continue
		}
		for _, change := range stepFileChanges(item.Step) {
			if strings.TrimSpace(change.Path) == "" {
				continue
			}
			entry, found := totals[change.Path]
			if !found {
				entry = &TimelineFileChange{Path: change.Path}
				totals[change.Path] = entry
				order = append(order, change.Path)
			}
			entry.Additions += change.Additions
			entry.Deletions += change.Deletions
		}
	}
	result := make([]TimelineFileChange, 0, len(order))
	for _, path := range order {
		result = append(result, *totals[path])
	}
	return result
}

func stepFileChanges(step *timelineStep) []TimelineFileChange {
	if step == nil || step.Kind != "tool" {
		return nil
	}
	diff := strings.TrimSpace(step.Diff)
	hasDiff := diff != ""
	isFileChange := hasDiff || step.Name == "file-change" || (step.FilePath != "" && (step.Additions != nil || step.Deletions != nil))
	if !isFileChange {
		return nil
	}
	parsed := parseDiffFileChanges(step.Diff)
	if len(parsed) > 0 {
		if len(parsed) == 1 {
			if step.Additions != nil {
				parsed[0].Additions = *step.Additions
			}
			if step.Deletions != nil {
				parsed[0].Deletions = *step.Deletions
			}
			if step.FilePath != "" {
				parsed[0].Path = step.FilePath
			}
			if parsed[0].Path == "" {
				parsed[0].Path = step.FilePath
				if parsed[0].Path == "" {
					parsed[0].Path = step.Title
				}
			}
		}
		return parsed
	}
	path := step.FilePath
	if strings.TrimSpace(path) == "" {
		path = step.Title
	}
	if strings.TrimSpace(path) == "" {
		path = "未命名文件"
	}
	additions, deletions := 0, 0
	if step.Additions != nil {
		additions = *step.Additions
	} else if hasDiff {
		additions, deletions = countDiffLines(step.Diff)
	}
	if step.Deletions != nil {
		deletions = *step.Deletions
	}
	return []TimelineFileChange{{Path: path, Additions: additions, Deletions: deletions}}
}

func parseDiffFileChanges(diff string) []TimelineFileChange {
	if strings.TrimSpace(diff) == "" {
		return nil
	}
	lines := strings.Split(diff, "\n")
	result := make([]TimelineFileChange, 0)
	current := TimelineFileChange{}
	flush := func() {
		if current.Path != "" || current.Additions > 0 || current.Deletions > 0 {
			result = append(result, current)
		}
		current = TimelineFileChange{}
	}
	hasHeader := false
	for _, line := range lines {
		switch {
		case strings.HasPrefix(line, "diff --git "):
			flush()
			hasHeader = true
			parts := strings.Fields(line)
			if len(parts) >= 4 {
				current.Path = cleanDiffPath(parts[len(parts)-1])
			}
		case strings.HasPrefix(line, "--- "):
			// 新的文件段开始时刷新上一段（保留旧路径等待 +++ 行覆盖）。
			if current.Path != "" || current.Additions > 0 || current.Deletions > 0 {
				flush()
			}
			hasHeader = true
			if current.Path == "" {
				current.Path = cleanDiffPath(strings.TrimSpace(strings.TrimPrefix(line, "--- ")))
			}
		case strings.HasPrefix(line, "+++ "):
			hasHeader = true
			path := cleanDiffPath(strings.TrimSpace(strings.TrimPrefix(line, "+++ ")))
			if path != "" {
				current.Path = path
			}
		case strings.HasPrefix(line, "+++"), strings.HasPrefix(line, "---"):
			continue
		case strings.HasPrefix(line, "+"):
			current.Additions++
		case strings.HasPrefix(line, "-"):
			current.Deletions++
		}
	}
	flush()
	if !hasHeader {
		return nil
	}
	filtered := result[:0]
	for _, entry := range result {
		if strings.TrimSpace(entry.Path) == "" || entry.Path == "/dev/null" || entry.Path == "dev/null" {
			continue
		}
		filtered = append(filtered, entry)
	}
	return filtered
}

func cleanDiffPath(path string) string {
	path = strings.TrimSpace(path)
	path = strings.Trim(path, "\"")
	if path == "/dev/null" || path == "dev/null" {
		return ""
	}
	if strings.HasPrefix(path, "a/") || strings.HasPrefix(path, "b/") {
		path = path[2:]
	}
	return path
}

func countDiffLines(diff string) (int, int) {
	additions, deletions := 0, 0
	for _, line := range strings.Split(diff, "\n") {
		if strings.HasPrefix(line, "+++") || strings.HasPrefix(line, "---") {
			continue
		}
		switch {
		case strings.HasPrefix(line, "+"):
			additions++
		case strings.HasPrefix(line, "-"):
			deletions++
		}
	}
	return additions, deletions
}

func toolStepSummary(step *timelineStep) string {
	if step == nil {
		return ""
	}
	if len(step.Input) > 0 {
		var input map[string]any
		if json.Unmarshal(step.Input, &input) == nil {
			if description, ok := input["description"].(string); ok && strings.TrimSpace(description) != "" {
				return oneLine(strings.TrimSpace(description), 120)
			}
			for _, key := range []string{"command", "file_path", "pattern"} {
				if value, ok := input[key].(string); ok && strings.TrimSpace(value) != "" {
					return oneLine(strings.TrimSpace(value), timelineSummaryRunes)
				}
			}
		}
	}
	for _, value := range []string{step.Title, step.FilePath, step.Name} {
		if strings.TrimSpace(value) != "" {
			return oneLine(strings.TrimSpace(value), timelineSummaryRunes)
		}
	}
	return "工具"
}

func oneLine(value string, limit int) string {
	single := strings.Join(strings.Fields(value), " ")
	runes := []rune(single)
	if len(runes) > limit {
		return string(runes[:limit]) + "…"
	}
	return single
}

func oneLinePreview(value string, limit int) (string, bool) {
	single := strings.Join(strings.Fields(value), " ")
	runes := []rune(single)
	if len(runes) > limit {
		return string(runes[:limit]) + "…", true
	}
	return single, false
}

func intPtr(value int) *int       { return &value }
func int64Ptr(value int64) *int64 { return &value }

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

func nonEmpty(value, fallback string) string {
	if strings.TrimSpace(value) != "" {
		return strings.TrimSpace(value)
	}
	return fallback
}

func (t *Timeline) snapshotTurnsLocked() []*rawTimelineTurn {
	turns := make([]*rawTimelineTurn, len(t.turns))
	copy(turns, t.turns)
	return turns
}

func (t *Timeline) SnapshotTurns() []*rawTimelineTurn {
	if t == nil {
		return nil
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.snapshotTurnsLocked()
}

// WithTurns 在时间线锁内读取轮次快照，避免与实时事件更新竞态。
func (t *Timeline) WithTurns(fn func(turns []*rawTimelineTurn, seq uint64, state TimelineSessionState)) {
	if t == nil {
		fn(nil, 0, TimelineSessionState{})
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	state := TimelineSessionState{
		Compacting: t.compacting,
		Plan:       clonePlanState(t.plan),
		Tasks:      append([]TaskEntry(nil), t.tasks...),
		MCPServers: append([]MCPServerStatus(nil), t.mcpServers...),
		Goal:       cloneGoalState(t.goal),
		Usage:      cloneUsageData(t.usage),
	}
	fn(t.snapshotTurnsLocked(), t.seq, state)
}

// TurnSteps 返回活动时间线中指定轮次的步骤分页；轮次不存在时返回 false。
func (t *Timeline) TurnSteps(turnID, cursor string, limit int) (TimelineStepListPage, bool, error) {
	if t == nil {
		return TimelineStepListPage{}, false, nil
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	turn := t.byID[turnID]
	if turn == nil {
		return TimelineStepListPage{}, false, nil
	}
	steps := collectTurnSteps(turn)
	paged, next, hasMore, err := paginateSteps(steps, cursor, limit)
	if err != nil {
		return TimelineStepListPage{}, true, err
	}
	out := TimelineStepListPage{TurnID: turnID, NextCursor: next, HasMore: hasMore}
	for _, step := range paged {
		out.Steps = append(out.Steps, projectTimelineStep(step))
	}
	return out, true, nil
}

// TurnFileChanges 返回活动时间线中指定轮次按路径合并后的文件更改；轮次不存在时返回 false。
func (t *Timeline) TurnFileChanges(turnID string) (TimelineFileChangesPage, bool) {
	if t == nil {
		return TimelineFileChangesPage{}, false
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	turn := t.byID[turnID]
	if turn == nil {
		return TimelineFileChangesPage{}, false
	}
	files := turnFileListFromSteps(turn)
	summary := TimelineFileChangesSummary{FileCount: len(files)}
	for _, file := range files {
		summary.Additions += file.Additions
		summary.Deletions += file.Deletions
	}
	return TimelineFileChangesPage{TurnID: turnID, Files: files, Summary: summary}, true
}

// FindStepDetail 在活动时间线内构建步骤详情副本；步骤不存在时返回 false。
func (t *Timeline) FindStepDetail(stepID string) (TimelineStepDetail, string, bool) {
	if t == nil {
		return TimelineStepDetail{}, "", false
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	step, found := t.stepsByID[stepID]
	if !found {
		return TimelineStepDetail{}, "", false
	}
	return buildStepDetail(step), step.TurnID, true
}

func clonePlanState(plan *PlanState) *PlanState {
	if plan == nil {
		return nil
	}
	copy := *plan
	copy.Steps = append([]PlanStep(nil), plan.Steps...)
	return &copy
}

func cloneGoalState(goal *GoalState) *GoalState {
	if goal == nil {
		return nil
	}
	copy := *goal
	return &copy
}

func cloneUsageData(usage *UsageData) *UsageData {
	if usage == nil {
		return nil
	}
	copy := *usage
	copy.Categories = append([]UsageCategory(nil), usage.Categories...)
	copy.Limits = append([]RateLimitEntry(nil), usage.Limits...)
	if usage.ModelUsage != nil {
		copy.ModelUsage = make(map[string]ModelUsage, len(usage.ModelUsage))
		for key, value := range usage.ModelUsage {
			copy.ModelUsage[key] = value
		}
	}
	return &copy
}

// mergeTimelineUsage 按与客户端一致的规则合并增量用量事件，供时间线快照恢复面板。
func mergeTimelineUsage(current *UsageData, data UsageData) *UsageData {
	var next UsageData
	if data.Reset {
		next = UsageData{Source: data.Source, Limits: append([]RateLimitEntry(nil), currentLimits(current)...)}
		if next.Source == "" && current != nil {
			next.Source = current.Source
		}
	} else if current != nil {
		next = *cloneUsageData(current)
	}
	if data.Source != "" {
		next.Source = data.Source
	}
	if data.ContextUsed != nil {
		value := *data.ContextUsed
		next.ContextUsed = &value
	}
	if data.ContextMax != nil {
		value := *data.ContextMax
		next.ContextMax = &value
	}
	if data.ContextPercentage != nil {
		value := *data.ContextPercentage
		next.ContextPercentage = &value
	}
	if data.Categories != nil {
		next.Categories = append([]UsageCategory(nil), data.Categories...)
	}
	if data.Last != nil {
		value := *data.Last
		next.Last = &value
	}
	if data.Total != nil {
		value := *data.Total
		next.Total = &value
	}
	if data.CostUSD != nil {
		value := *data.CostUSD
		next.CostUSD = &value
	}
	if data.ModelUsage != nil {
		next.ModelUsage = make(map[string]ModelUsage, len(data.ModelUsage))
		for key, value := range data.ModelUsage {
			next.ModelUsage[key] = value
		}
	}
	if data.Turns != nil {
		value := *data.Turns
		next.Turns = &value
	}
	if data.DurationMS != nil {
		value := *data.DurationMS
		next.DurationMS = &value
	}
	if data.Limits != nil {
		next.Limits = mergeTimelineLimits(next.Limits, data.Limits)
	}
	if next.ContextPercentage == nil && next.ContextUsed != nil && next.ContextMax != nil && *next.ContextMax > 0 {
		value := float64(*next.ContextUsed) / float64(*next.ContextMax) * 100
		next.ContextPercentage = &value
	}
	if current == nil && !data.Reset && next.Source == "" && next.ContextUsed == nil && next.Last == nil && next.Total == nil && next.CostUSD == nil && next.ModelUsage == nil && len(next.Limits) == 0 {
		return nil
	}
	return &next
}

func currentLimits(current *UsageData) []RateLimitEntry {
	if current == nil {
		return nil
	}
	return current.Limits
}

func mergeTimelineLimits(current, incoming []RateLimitEntry) []RateLimitEntry {
	result := append([]RateLimitEntry(nil), current...)
	for _, entry := range incoming {
		replaced := false
		for index := range result {
			if result[index].Kind == entry.Kind && result[index].Scope == entry.Scope && result[index].Name == entry.Name {
				result[index] = entry
				replaced = true
				break
			}
		}
		if !replaced {
			result = append(result, entry)
		}
	}
	return result
}

func paginateSteps(steps []*timelineStep, cursor string, limit int) ([]*timelineStep, string, bool, error) {
	if limit <= 0 {
		limit = timelineStepsPerPage
	}
	total := len(steps)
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
	return steps[start:end], next, start > 0, nil
}

func (t *Timeline) LookupStep(stepID string) (*timelineStep, *rawTimelineTurn) {
	if t == nil {
		return nil, nil
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	step, found := t.stepsByID[stepID]
	if !found {
		return nil, nil
	}
	for _, turn := range t.turns {
		if turn.ID == step.TurnID {
			return step, turn
		}
	}
	return step, nil
}

func timelineErrorCode(err error) string {
	var timelineErr *TimelineError
	if errors.As(err, &timelineErr) {
		return timelineErr.Code
	}
	return ""
}

// projectRawItem 把内部条目投影为对外展示条目；detail 视图保留工具/思考轻量信息。
func projectRawItem(item *timelineRawItem, detailed bool) TimelineEntry {
	if item == nil {
		return TimelineEntry{}
	}
	switch item.Kind {
	case "user":
		return TimelineEntry{ID: item.ID, Kind: "user", Text: item.Text, Attachments: append([]UserMessageAttachment(nil), item.Attachments...), NativeRef: item.NativeRef}
	case "assistant":
		return TimelineEntry{ID: item.ID, Kind: "assistant", Text: item.Text, Streaming: item.Streaming, Final: item.Final}
	case "reasoning":
		step := item.Step
		if step == nil {
			return TimelineEntry{ID: item.ID, Kind: "reasoning"}
		}
		return lightStepEntry(step, detailed)
	case "tool":
		step := item.Step
		if step == nil {
			return TimelineEntry{ID: item.ID, Kind: "tool"}
		}
		return lightStepEntry(step, detailed)
	default:
		entry := item.Entry
		if entry.ID == "" {
			entry.ID = item.ID
		}
		if entry.Kind == "" {
			entry.Kind = item.Kind
		}
		return entry
	}
}

func lightStepEntry(step *timelineStep, detailed bool) TimelineEntry {
	entry := TimelineEntry{
		ID: step.ID, Kind: step.Kind, Name: step.Name, Title: step.Title, Summary: step.Summary,
		Status: step.Status, Preview: step.Preview, PreviewTruncated: step.PreviewTruncated,
		Streaming: step.Streaming, FileChange: len(stepFileChanges(step)) > 0,
		FilePath: step.FilePath, Additions: step.Additions, Deletions: step.Deletions,
		ExitCode: step.ExitCode, DurationMS: step.DurationMS, ParentToolUseID: step.ParentStepID,
	}
	if !detailed {
		entry.Preview = ""
		entry.Summary = ""
	}
	if len(step.SubEntries) > 0 {
		entry.Children = append(entry.Children, step.SubEntries...)
	}
	if len(step.SubSteps) > 0 {
		for _, child := range step.SubSteps {
			entry.Children = append(entry.Children, lightStepEntry(child, detailed))
		}
	}
	return entry
}

// projectTimelineTurn 按视图粒度投影一个轮次。
func projectTimelineTurn(raw *rawTimelineTurn, view string, now int64) TimelineTurn {
	if raw == nil {
		return TimelineTurn{}
	}
	turn := TimelineTurn{
		ID:         raw.ID,
		Status:     raw.Status,
		StartedAt:  raw.StartedAt,
		DurationMS: effectiveTurnDuration(raw, now),
	}
	if view == TimelineViewCompact {
		for _, item := range raw.Items {
			switch item.Kind {
			case "user", "assistant", "approval", "question", "elicitation", "error", "notice", "compaction":
				turn.Entries = append(turn.Entries, projectRawItem(item, false))
			}
		}
	} else {
		turn.Entries = projectDetailedEntries(raw)
	}
	turn.StepsSummary = buildStepsSummary(raw, now)
	if files := turnFileChangesForRaw(raw); files != nil {
		turn.FileChanges = files
	}
	return turn
}

func effectiveTurnDuration(raw *rawTimelineTurn, now int64) *int64 {
	if raw == nil {
		return nil
	}
	if raw.DurationMS != nil {
		value := *raw.DurationMS
		return &value
	}
	if raw.StartedAt > 0 && raw.EndedAt > 0 {
		value := maxInt64(0, raw.EndedAt-raw.StartedAt)
		return &value
	}
	if raw.Status == "running" && raw.StartedAt > 0 {
		value := maxInt64(0, now-raw.StartedAt)
		return &value
	}
	return nil
}

func buildStepsSummary(raw *rawTimelineTurn, now int64) *TimelineStepsSummary {
	if raw == nil {
		return &TimelineStepsSummary{}
	}
	summary := &TimelineStepsSummary{StepCount: 0, Status: raw.Status, DurationMS: effectiveTurnDuration(raw, now)}
	var latest *timelineStep
	for _, item := range raw.Items {
		if item.Step == nil || item.Step.ParentStepID != "" {
			continue
		}
		step := item.Step
		summary.StepCount++
		if step.Kind == "tool" && isFailedTimelineStatus(step.Status) {
			summary.FailedCount++
		}
		latest = step
	}
	if raw.lastStepID != "" {
		if step := raw.stepByID[raw.lastStepID]; step != nil && step.ParentStepID == "" {
			latest = step
		}
	}
	if latest != nil {
		summary.LatestStep = &TimelineLatestStep{StepID: latest.ID, Kind: latest.Kind, Title: stepDisplayTitle(latest), Status: latest.Status}
	}
	return summary
}

func turnFileChangesForRaw(raw *rawTimelineTurn) *TimelineFileChangesSummary {
	if raw == nil {
		return nil
	}
	files := turnFileListFromSteps(raw)
	if len(files) == 0 {
		return nil
	}
	summary := &TimelineFileChangesSummary{FileCount: len(files)}
	for _, file := range files {
		summary.Additions += file.Additions
		summary.Deletions += file.Deletions
	}
	return summary
}

// projectDetailedEntries 在后端完成详细样式的分组，客户端只按条目渲染。
func projectDetailedEntries(raw *rawTimelineTurn) []TimelineEntry {
	entries := make([]TimelineEntry, 0, len(raw.Items))
	index := 0
	for index < len(raw.Items) {
		item := raw.Items[index]
		if item.Kind == "reasoning" {
			reasonings := make([]*timelineRawItem, 0)
			for index < len(raw.Items) && raw.Items[index].Kind == "reasoning" {
				reasonings = append(reasonings, raw.Items[index])
				index++
			}
			tools := make([]*timelineRawItem, 0)
			for index < len(raw.Items) && raw.Items[index].Kind == "tool" && !rawItemIsFileChange(raw.Items[index]) {
				tools = append(tools, raw.Items[index])
				index++
			}
			entries = append(entries, buildThinkingToolsEntry(reasonings, tools))
			continue
		}
		if item.Kind == "tool" {
			if rawItemIsFileChange(item) {
				entries = append(entries, lightStepEntry(item.Step, true))
				index++
				continue
			}
			tools := make([]*timelineRawItem, 0)
			for index < len(raw.Items) && raw.Items[index].Kind == "tool" && !rawItemIsFileChange(raw.Items[index]) {
				tools = append(tools, raw.Items[index])
				index++
			}
			if len(tools) == 1 {
				entries = append(entries, lightStepEntry(tools[0].Step, true))
			} else if len(tools) > 1 {
				children := make([]TimelineEntry, 0, len(tools))
				for _, tool := range tools {
					children = append(children, lightStepEntry(tool.Step, true))
				}
				entries = append(entries, TimelineEntry{ID: "tool-group-" + tools[0].ID, Kind: "tool-group", Children: children})
			}
			continue
		}
		entries = append(entries, projectRawItem(item, true))
		index++
	}
	return entries
}

func rawItemIsFileChange(item *timelineRawItem) bool {
	return item != nil && item.Step != nil && len(stepFileChanges(item.Step)) > 0
}

func buildThinkingToolsEntry(reasonings, tools []*timelineRawItem) TimelineEntry {
	entry := TimelineEntry{Kind: "thinking-tools"}
	if len(reasonings) > 0 {
		entry.ID = "thinking-" + reasonings[0].ID
		previewParts := make([]string, 0, len(reasonings))
		streaming := false
		stepIDs := make([]string, 0, len(reasonings))
		for _, reasoning := range reasonings {
			if reasoning.Step == nil {
				continue
			}
			stepIDs = append(stepIDs, reasoning.Step.ID)
			streaming = streaming || reasoning.Step.Streaming
			if strings.TrimSpace(reasoning.Step.Preview) != "" {
				previewParts = append(previewParts, reasoning.Step.Preview)
			}
		}
		entry.StepIDs = stepIDs
		entry.Preview, entry.PreviewTruncated = oneLinePreview(strings.Join(previewParts, "\n\n"), timelinePreviewRunes)
		entry.Streaming = streaming
	}
	for _, tool := range tools {
		if tool.Step == nil {
			continue
		}
		entry.Children = append(entry.Children, lightStepEntry(tool.Step, true))
	}
	return entry
}

func buildRawTurnFromHistoryItems(items []HistoryItem) []*rawTimelineTurn {
	turns := make([]*rawTimelineTurn, 0)
	var current *rawTimelineTurn
	startTurn := func(id string, startedAt int64) *rawTimelineTurn {
		turn := newRawTimelineTurn(id, startedAt)
		turn.Status = "completed"
		turns = append(turns, turn)
		current = turn
		return turn
	}
	turnIndex := 0
	for _, item := range items {
		if item.Kind == "user" {
			if current == nil || item.codexTurnID == "" || item.codexTurnID != current.codexTurnID {
				startTurn(nonEmpty(item.ID, fmt.Sprintf("turn-%d", turnIndex)), item.Timestamp)
				current.codexTurnID = item.codexTurnID
				current.codexSkill = item.codexSkill
				turnIndex++
			}
			raw := projectHistoryItemToRaw(item, current.ID)
			current.Items = append(current.Items, raw)
			current.StartedAt = minPositive(current.StartedAt, item.Timestamp)
			current.EndedAt = maxPositive(current.EndedAt, item.Timestamp)
			continue
		}
		if current == nil {
			startTurn(fmt.Sprintf("turn-%d", turnIndex), item.Timestamp)
			turnIndex++
		}
		raw := projectHistoryItemToRaw(item, current.ID)
		current.Items = append(current.Items, raw)
		current.StartedAt = minPositive(current.StartedAt, item.Timestamp)
		current.EndedAt = maxPositive(current.EndedAt, item.Timestamp)
		if raw.Step != nil {
			current.stepByID[raw.Step.ID] = raw.Step
			current.stepItemByID[raw.Step.ID] = raw
			if raw.Step.ParentStepID == "" {
				current.lastStepID = raw.Step.ID
			}
		}
		if raw.Kind == "assistant" {
			current.assistantByID[raw.ID] = raw
		}
		if raw.Kind == "approval" || raw.Kind == "question" || raw.Kind == "elicitation" {
			current.cardByID[raw.ID] = raw
		}
	}
	for _, turn := range turns {
		if turn.StartedAt > 0 && turn.EndedAt > 0 {
			turn.DurationMS = int64Ptr(maxInt64(0, turn.EndedAt-turn.StartedAt))
		}
		for index := len(turn.Items) - 1; index >= 0; index-- {
			if turn.Items[index].Kind == "assistant" {
				turn.Items[index].Final = true
				break
			}
		}
	}
	return turns
}

func projectHistoryItemToRaw(item HistoryItem, turnID string) *timelineRawItem {
	switch item.Kind {
	case "user":
		return &timelineRawItem{ID: item.ID, TurnID: turnID, Kind: "user", Text: item.Text}
	case "assistant":
		return &timelineRawItem{ID: item.ID, TurnID: turnID, Kind: "assistant", Text: item.Text}
	case "reasoning":
		step := &timelineStep{
			ID: item.ID, TurnID: turnID, Kind: "reasoning", Status: "success", Text: item.Text,
			StartedAt: item.Timestamp, EndedAt: item.Timestamp,
		}
		step.updateReasoningPreview()
		return &timelineRawItem{ID: item.ID, TurnID: turnID, Kind: "reasoning", Step: step}
	case "tool":
		step := &timelineStep{
			ID: item.ID, TurnID: turnID, Kind: "tool", Name: item.Name, Title: item.Title,
			Status: normalizeTimelineToolStatus(item.Status, true), Output: item.Output, Error: item.Error,
			ExitCode: item.ExitCode, DurationMS: item.DurationMS, FilePath: item.FilePath,
			Diff: item.Diff, Additions: item.Additions, Deletions: item.Deletions,
			StartedAt: item.Timestamp, EndedAt: item.Timestamp,
		}
		if item.Input != nil {
			if raw, err := json.Marshal(item.Input); err == nil {
				step.Input = raw
			}
		}
		if step.Status == "" {
			step.Status = "success"
		}
		step.Summary = toolStepSummary(step)
		return &timelineRawItem{ID: item.ID, TurnID: turnID, Kind: "tool", Step: step}
	case "compaction":
		return &timelineRawItem{ID: item.ID, TurnID: turnID, Kind: "compaction", Entry: TimelineEntry{ID: item.ID, Kind: "compaction", Compaction: item.Compaction}}
	default:
		return &timelineRawItem{ID: item.ID, TurnID: turnID, Kind: item.Kind, Text: item.Text}
	}
}

func minPositive(current, value int64) int64 {
	if value <= 0 {
		return current
	}
	if current <= 0 || value < current {
		return value
	}
	return current
}

func maxPositive(current, value int64) int64 {
	if value > current {
		return value
	}
	return current
}

// projectHistoryTurns 把内部历史轮次投影为对外视图。
func projectHistoryTurns(rawTurns []*rawTimelineTurn, view string, now int64) []TimelineTurn {
	result := make([]TimelineTurn, 0, len(rawTurns))
	for _, raw := range rawTurns {
		result = append(result, projectTimelineTurn(raw, view, now))
	}
	return result
}

func findRawTurn(turns []*rawTimelineTurn, turnID string) *rawTimelineTurn {
	for _, turn := range turns {
		if turn.ID == turnID {
			return turn
		}
	}
	return nil
}

func findRawStep(turns []*rawTimelineTurn, stepID string) (*timelineStep, *rawTimelineTurn) {
	for _, turn := range turns {
		if step, found := turn.stepByID[stepID]; found {
			return step, turn
		}
		for _, item := range turn.Items {
			if item.Step != nil {
				if step := findStepRecursive(item.Step, stepID); step != nil {
					return step, turn
				}
			}
		}
	}
	return nil, nil
}

func findStepRecursive(step *timelineStep, stepID string) *timelineStep {
	if step == nil {
		return nil
	}
	if step.ID == stepID {
		return step
	}
	for _, child := range step.SubSteps {
		if found := findStepRecursive(child, stepID); found != nil {
			return found
		}
	}
	return nil
}

func collectTurnSteps(turn *rawTimelineTurn) []*timelineStep {
	if turn == nil {
		return nil
	}
	steps := make([]*timelineStep, 0)
	for _, item := range turn.Items {
		if item.Step != nil && item.Step.ParentStepID == "" {
			steps = append(steps, item.Step)
		}
	}
	return steps
}

func projectTimelineStep(step *timelineStep) TimelineStep {
	if step == nil {
		return TimelineStep{}
	}
	out := TimelineStep{
		ID: step.ID, TurnID: step.TurnID, Kind: step.Kind, Name: step.Name, Title: step.Title,
		Summary: step.Summary, Status: step.Status, Preview: step.Preview,
		PreviewTruncated: step.PreviewTruncated, Streaming: step.Streaming,
		FileChange: len(stepFileChanges(step)) > 0, FilePath: step.FilePath,
		Additions: step.Additions, Deletions: step.Deletions, ExitCode: step.ExitCode,
		DurationMS: step.DurationMS, ParentStepID: step.ParentStepID,
	}
	if out.Status == "" {
		out.Status = "success"
	}
	for _, child := range step.SubSteps {
		out.Children = append(out.Children, projectTimelineStep(child))
	}
	for _, entry := range step.SubEntries {
		child := TimelineStep{ID: entry.ID, TurnID: step.TurnID, Kind: entry.Kind, Summary: entry.Text, Status: "success", ParentStepID: step.ID}
		out.Children = append(out.Children, child)
	}
	return out
}

func buildStepDetail(step *timelineStep) TimelineStepDetail {
	if step == nil {
		return TimelineStepDetail{}
	}
	out := TimelineStepDetail{
		StepID: step.ID, TurnID: step.TurnID, Kind: step.Kind, Name: step.Name, Title: step.Title,
		Summary: step.Summary, Status: step.Status, Text: step.Text, Input: append(json.RawMessage(nil), step.Input...),
		Output: step.Output, Diff: step.Diff, Error: step.Error, Images: append([]ToolImage(nil), step.Images...),
		ImagesOmitted: step.ImagesOmitted, ExitCode: step.ExitCode, DurationMS: step.DurationMS,
		FilePath: step.FilePath, Additions: step.Additions, Deletions: step.Deletions,
		SubEntries: append([]TimelineEntry(nil), step.SubEntries...),
	}
	for _, child := range step.SubSteps {
		out.Children = append(out.Children, buildStepDetail(child))
	}
	return out
}

// truncateStepDetail 按单次上限截断详情的大文本字段，并返回继续加载游标。
func truncateStepDetail(detail TimelineStepDetail, cursor string, limit int) (TimelineStepDetail, string, bool, error) {
	if limit <= 0 {
		limit = timelineDetailMaxBytes
	}
	if limit < 64 {
		limit = 64
	}
	names := []string{"text", "output", "diff"}
	get := func(name string) string {
		switch name {
		case "text":
			return detail.Text
		case "output":
			return detail.Output
		case "diff":
			return detail.Diff
		}
		return ""
	}
	set := func(dst *TimelineStepDetail, name, value string) {
		switch name {
		case "text":
			dst.Text = value
		case "output":
			dst.Output = value
		case "diff":
			dst.Diff = value
		}
	}
	startIndex := 0
	offset := 0
	if strings.TrimSpace(cursor) != "" {
		parts := strings.SplitN(cursor, ":", 2)
		if len(parts) != 2 {
			return TimelineStepDetail{}, "", false, newTimelineError("invalid_cursor", "游标无效")
		}
		fieldIndex := -1
		for index, name := range names {
			if name == parts[0] {
				fieldIndex = index
				break
			}
		}
		if fieldIndex < 0 {
			return TimelineStepDetail{}, "", false, newTimelineError("invalid_cursor", "游标无效")
		}
		parsed, err := strconv.Atoi(parts[1])
		if err != nil || parsed < 0 || parsed > len(get(parts[0])) {
			return TimelineStepDetail{}, "", false, newTimelineError("invalid_cursor", "游标无效")
		}
		startIndex = fieldIndex
		offset = parsed
	}
	out := detail
	out.Text, out.Output, out.Diff = "", "", ""
	budget := limit
	nextCursor := ""
	truncated := false
	for index := startIndex; index < len(names); index++ {
		value := get(names[index])
		if value == "" {
			continue
		}
		begin := 0
		if index == startIndex {
			begin = offset
		}
		if begin > len(value) {
			return TimelineStepDetail{}, "", false, newTimelineError("invalid_cursor", "游标无效")
		}
		remaining := value[begin:]
		if remaining == "" {
			continue
		}
		if len(remaining) <= budget {
			set(&out, names[index], remaining)
			budget -= len(remaining)
			continue
		}
		if budget <= 0 {
			nextCursor = fmt.Sprintf("%s:%d", names[index], begin)
			truncated = true
			break
		}
		cut := utf8Cut(remaining, budget)
		if cut <= 0 {
			nextCursor = fmt.Sprintf("%s:%d", names[index], begin)
			truncated = true
			break
		}
		set(&out, names[index], remaining[:cut])
		nextCursor = fmt.Sprintf("%s:%d", names[index], begin+cut)
		truncated = true
		break
	}
	return out, nextCursor, truncated, nil
}

func utf8Cut(value string, limit int) int {
	if limit >= len(value) {
		return len(value)
	}
	cut := limit
	for cut > 0 && !utf8.RuneStart(value[cut]) {
		cut--
	}
	return cut
}

func agentErrorText(agentKind, message string) string {
	if agentKind == AgentCodex && (strings.Contains(strings.ToLower(message), "upstream gateway error") || strings.Contains(strings.ToLower(message), "stream disconnected before completion")) {
		return message + "\n\n提示：这是 Codex 上游模型网关返回的错误，不是聊天记录加载失败。可以重新发送，或在会话标题栏切换模型后再试。"
	}
	return message
}
