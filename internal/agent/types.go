package agent

import (
	"encoding/json"

	"taskai/internal/settings"
)

const (
	AgentCodex  = settings.AgentKindCodex
	AgentClaude = settings.AgentKindClaude
)

type State string

const (
	StateStarting State = "starting"
	StateIdle     State = "idle"
	StateWorking  State = "working"
	StateExited   State = "exited"
)

const (
	EventSessionReady      = "session.ready"
	EventSessionState      = "session.state"
	EventSessionTitle      = "session.title"
	EventMessageDelta      = "message.delta"
	EventMessageCompleted  = "message.completed"
	EventReasoningDelta    = "reasoning.delta"
	EventReasoningComplete = "reasoning.completed"
	EventToolStarted       = "tool.started"
	EventToolUpdated       = "tool.updated"
	EventToolCompleted     = "tool.completed"
	EventTurnStarted       = "turn.started"
	EventTurnCompleted     = "turn.completed"
	EventApprovalRequested = "approval.requested"
	EventApprovalResolved  = "approval.resolved"
	EventQuestionRequested = "question.requested"
	EventQuestionAnswered  = "question.answered"
	EventUserMessage       = "user.message"
	EventError             = "error"
	EventExited            = "exited"
	EventCommandsUpdated   = "commands.updated"
	EventRequestError      = "request.error"
)

type Event struct {
	TaskID    string          `json:"taskId"`
	SessionID string          `json:"sessionId"`
	Agent     string          `json:"agent"`
	Type      string          `json:"type"`
	Data      json.RawMessage `json:"data,omitempty"`
	Seq       uint64          `json:"seq,omitempty"`
}

// SessionSnapshot 是活动会话的事件回放快照，用于所有权转移或重连接回。
type SessionSnapshot struct {
	Info      SessionInfo `json:"info"`
	Events    []Event     `json:"events"`
	Seq       uint64      `json:"seq"`
	Truncated bool        `json:"truncated,omitempty"`
}

type SessionInfo struct {
	ID         string                           `json:"id"`
	TaskID     string                           `json:"taskId"`
	Agent      string                           `json:"agent"`
	Command    string                           `json:"command,omitempty"`
	State      State                            `json:"state"`
	Mode       settings.AgentChatPermissionMode `json:"mode"`
	SessionRef string                           `json:"sessionRef,omitempty"`
	Title      string                           `json:"title,omitempty"`
	Model      string                           `json:"model,omitempty"`
	Models     []ModelInfo                      `json:"models,omitempty"`
	Commands   []Command                        `json:"commands,omitempty"`
	Skills     []Skill                          `json:"skills,omitempty"`
	Effort     string                           `json:"effort"`
}

// EffortLevel 是模型支持的一个思考等级选项。
type EffortLevel struct {
	Value       string `json:"value"`
	Description string `json:"description,omitempty"`
}

type ModelInfo struct {
	Value          string        `json:"value"`
	DisplayName    string        `json:"displayName"`
	Description    string        `json:"description,omitempty"`
	ResolvedModel  string        `json:"resolvedModel,omitempty"`
	SupportsEffort bool          `json:"supportsEffort,omitempty"`
	EffortLevels   []EffortLevel `json:"effortLevels,omitempty"`
}

type Command struct {
	Name         string `json:"name"`
	Description  string `json:"description,omitempty"`
	ArgumentHint string `json:"argumentHint,omitempty"`
	Builtin      bool   `json:"builtin,omitempty"`
	Kind         string `json:"kind"`
}

type Skill struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Path        string `json:"path,omitempty"`
}

type InputPart struct {
	Type         string `json:"type"`
	Text         string `json:"text,omitempty"`
	Name         string `json:"name,omitempty"`
	Path         string `json:"path,omitempty"`
	AttachmentID string `json:"attachmentId,omitempty"`
	MessageID    string `json:"messageId,omitempty"`
}

// UserMessageAttachment 是回放用户消息时携带的附件摘要。
type UserMessageAttachment struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Kind           string `json:"kind,omitempty"`
	Size           int64  `json:"size,omitempty"`
	PreviewDataURL string `json:"previewDataUrl,omitempty"`
}

// UserMessageData 是规范化后的用户消息事件数据。
type UserMessageData struct {
	MessageID   string                  `json:"messageId"`
	Text        string                  `json:"text,omitempty"`
	Attachments []UserMessageAttachment `json:"attachments,omitempty"`
	NativeRef   string                  `json:"nativeRef,omitempty"`
}

// ResolutionEventData 是审批或提问已处理的规范化事件数据。
type ResolutionEventData struct {
	RequestID string `json:"requestId"`
	Decision  string `json:"decision,omitempty"`
}

// SideQuestionTurn 是 Claude 旁问历史中的一轮问答。
type SideQuestionTurn struct {
	Question string `json:"question"`
	Response string `json:"response"`
}

type ApprovalDecision string

const (
	DecisionAllowOnce     ApprovalDecision = "allow-once"
	DecisionAllowSession  ApprovalDecision = "allow-session"
	DecisionDeny          ApprovalDecision = "deny"
	DecisionDenyInterrupt ApprovalDecision = "deny-interrupt"
)

type ApprovalRequest struct {
	ID          string          `json:"id"`
	Kind        string          `json:"kind"`
	Title       string          `json:"title"`
	Description string          `json:"description,omitempty"`
	ToolName    string          `json:"toolName,omitempty"`
	Input       json.RawMessage `json:"input,omitempty"`
	Options     []string        `json:"options"`
}

type Question struct {
	ID                 string   `json:"id"`
	Header             string   `json:"header,omitempty"`
	Question           string   `json:"question"`
	Options            []string `json:"options,omitempty"`
	OptionDescriptions []string `json:"optionDescriptions,omitempty"`
	MultiSelect        bool     `json:"multiSelect,omitempty"`
	Secret             bool     `json:"secret,omitempty"`
}

type QuestionAnswer struct {
	QuestionID string   `json:"questionId"`
	Answers    []string `json:"answers"`
}

type SessionReadyData struct {
	Model      string      `json:"model,omitempty"`
	SessionRef string      `json:"sessionRef,omitempty"`
	Mode       string      `json:"mode"`
	Models     []ModelInfo `json:"models,omitempty"`
	Commands   []Command   `json:"commands,omitempty"`
	Skills     []Skill     `json:"skills,omitempty"`
	Effort     string      `json:"effort"`
}

type SessionStateData struct {
	State State  `json:"state"`
	Mode  string `json:"mode,omitempty"`
}

// SessionTitleData 是会话自动标题更新事件的数据。
type SessionTitleData struct {
	Title string `json:"title"`
}

type MessageDeltaData struct {
	ItemID string `json:"itemId"`
	Text   string `json:"text"`
}

type MessageCompletedData struct {
	ItemID string `json:"itemId"`
	Text   string `json:"text"`
}

type ToolEventData struct {
	ItemID      string          `json:"itemId"`
	Name        string          `json:"name,omitempty"`
	Title       string          `json:"title,omitempty"`
	Status      string          `json:"status,omitempty"`
	Input       json.RawMessage `json:"input,omitempty"`
	Output      string          `json:"output,omitempty"`
	OutputDelta string          `json:"outputDelta,omitempty"`
	Diff        string          `json:"diff,omitempty"`
	Error       string          `json:"error,omitempty"`
	ExitCode    *int            `json:"exitCode,omitempty"`
	DurationMS  int64           `json:"durationMs,omitempty"`
	FilePath    string          `json:"filePath,omitempty"`
	Additions   int             `json:"additions,omitempty"`
	Deletions   int             `json:"deletions,omitempty"`
}

type TurnEventData struct {
	TurnID string          `json:"turnId,omitempty"`
	Status string          `json:"status,omitempty"`
	Error  string          `json:"error,omitempty"`
	Usage  json.RawMessage `json:"usage,omitempty"`
	Queued bool            `json:"queued,omitempty"`
}

type ApprovalEventData struct {
	RequestID   string          `json:"requestId"`
	Kind        string          `json:"kind"`
	Title       string          `json:"title"`
	Description string          `json:"description,omitempty"`
	ToolName    string          `json:"toolName,omitempty"`
	Input       json.RawMessage `json:"input,omitempty"`
	Options     []string        `json:"options"`
}

type QuestionEventData struct {
	RequestID string     `json:"requestId"`
	Questions []Question `json:"questions"`
}

type ErrorEventData struct {
	Message string `json:"message"`
	Code    string `json:"code,omitempty"`
}

// RequestErrorData 是模型请求失败并可能自动重试时的状态信息。
type RequestErrorData struct {
	Message    string `json:"message"`
	Attempt    int    `json:"attempt,omitempty"`
	MaxRetries int    `json:"maxRetries,omitempty"`
	Retrying   bool   `json:"retrying,omitempty"`
}

type ExitedEventData struct {
	ExitCode *int   `json:"exitCode,omitempty"`
	Reason   string `json:"reason,omitempty"`
}

type CommandsEventData struct {
	Commands []Command   `json:"commands,omitempty"`
	Skills   []Skill     `json:"skills,omitempty"`
	Models   []ModelInfo `json:"models,omitempty"`
	Model    string      `json:"model,omitempty"`
	Effort   string      `json:"effort"`
}
