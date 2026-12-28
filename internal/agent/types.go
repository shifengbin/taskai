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
	EventCompaction        = "compaction.state"
	EventUsage             = "usage.updated"
	EventNotice            = "notice"
	EventPlan              = "plan.updated"
	EventTask              = "task.updated"
	EventMCP               = "mcp.updated"
	EventElicitation       = "elicitation.requested"
	EventElicitationDone   = "elicitation.resolved"
	EventGoal              = "goal.updated"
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
	DecisionAllowOnce         ApprovalDecision = "allow-once"
	DecisionAllowSession      ApprovalDecision = "allow-session"
	DecisionDeny              ApprovalDecision = "deny"
	DecisionDenyInterrupt     ApprovalDecision = "deny-interrupt"
	DecisionAllowExecPolicy   ApprovalDecision = "allow-execpolicy"
	DecisionAllowNetwork      ApprovalDecision = "allow-network"
	DecisionPlanApproveAuto   ApprovalDecision = "plan-approve-auto"
	DecisionPlanApproveManual ApprovalDecision = "plan-approve-manual"
	DecisionPlanContinue      ApprovalDecision = "plan-continue"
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
	ItemID          string `json:"itemId"`
	Text            string `json:"text"`
	ParentToolUseID string `json:"parentToolUseId,omitempty"`
}

type MessageCompletedData struct {
	ItemID          string `json:"itemId"`
	Text            string `json:"text"`
	ParentToolUseID string `json:"parentToolUseId,omitempty"`
}

// ToolImage 是工具结果中可展示的图片，DataURL 可以是 data URL 或 http(s) 地址。
type ToolImage struct {
	MediaType string `json:"mediaType,omitempty"`
	DataURL   string `json:"dataUrl"`
	Name      string `json:"name,omitempty"`
}

type ToolEventData struct {
	ItemID          string          `json:"itemId"`
	Name            string          `json:"name,omitempty"`
	Title           string          `json:"title,omitempty"`
	Status          string          `json:"status,omitempty"`
	Input           json.RawMessage `json:"input,omitempty"`
	Output          string          `json:"output,omitempty"`
	OutputDelta     string          `json:"outputDelta,omitempty"`
	Diff            string          `json:"diff,omitempty"`
	Error           string          `json:"error,omitempty"`
	ExitCode        *int            `json:"exitCode,omitempty"`
	DurationMS      int64           `json:"durationMs,omitempty"`
	FilePath        string          `json:"filePath,omitempty"`
	Additions       int             `json:"additions,omitempty"`
	Deletions       int             `json:"deletions,omitempty"`
	Images          []ToolImage     `json:"images,omitempty"`
	ImagesOmitted   int             `json:"imagesOmitted,omitempty"`
	ParentToolUseID string          `json:"parentToolUseId,omitempty"`
}

// CompactionEventData 是上下文压缩状态或边界事件的数据。
// State 取值：started（压缩中）、idle（压缩结束但无边界）、completed（压缩边界）、failed（压缩失败）。
type CompactionEventData struct {
	State     string `json:"state"`
	Trigger   string `json:"trigger,omitempty"`
	PreTokens *int   `json:"preTokens,omitempty"`
	Error     string `json:"error,omitempty"`
}

// TokenUsageBreakdown 是一组 token 用量明细，字段为空表示未知。
type TokenUsageBreakdown struct {
	InputTokens              *int64 `json:"inputTokens,omitempty"`
	OutputTokens             *int64 `json:"outputTokens,omitempty"`
	CachedInputTokens        *int64 `json:"cachedInputTokens,omitempty"`
	CacheCreationInputTokens *int64 `json:"cacheCreationInputTokens,omitempty"`
	ReasoningTokens          *int64 `json:"reasoningTokens,omitempty"`
	TotalTokens              *int64 `json:"totalTokens,omitempty"`
}

// UsageCategory 是上下文占用分类。
type UsageCategory struct {
	Name   string `json:"name"`
	Tokens int64  `json:"tokens"`
}

// ModelUsage 是单个模型的用量与估算费用。
type ModelUsage struct {
	InputTokens              *int64   `json:"inputTokens,omitempty"`
	OutputTokens             *int64   `json:"outputTokens,omitempty"`
	CachedInputTokens        *int64   `json:"cachedInputTokens,omitempty"`
	CacheCreationInputTokens *int64   `json:"cacheCreationInputTokens,omitempty"`
	CostUSD                  *float64 `json:"costUsd,omitempty"`
}

// RateLimitEntry 是一次限额窗口的用量信息。
type RateLimitEntry struct {
	Kind               string   `json:"kind,omitempty"`
	Scope              string   `json:"scope,omitempty"`
	Name               string   `json:"name,omitempty"`
	UsedPercent        *float64 `json:"usedPercent,omitempty"`
	WindowDurationMins *int64   `json:"windowDurationMins,omitempty"`
	ResetsAt           *int64   `json:"resetsAt,omitempty"`
	Status             string   `json:"status,omitempty"`
	Severity           string   `json:"severity,omitempty"`
}

// UsageData 是归一化后的用量事件数据；未携带的字段由前端保留旧值。
// Reset 为 true 时表示会话重置，先清空累计费用、累计 token 和上下文数据（保留限额）。
type UsageData struct {
	Source            string                `json:"source,omitempty"`
	Reset             bool                  `json:"reset,omitempty"`
	ContextUsed       *int64                `json:"contextUsed,omitempty"`
	ContextMax        *int64                `json:"contextMax,omitempty"`
	ContextPercentage *float64              `json:"contextPercentage,omitempty"`
	Categories        []UsageCategory       `json:"categories,omitempty"`
	Last              *TokenUsageBreakdown  `json:"last,omitempty"`
	Total             *TokenUsageBreakdown  `json:"total,omitempty"`
	CostUSD           *float64              `json:"costUsd,omitempty"`
	ModelUsage        map[string]ModelUsage `json:"modelUsage,omitempty"`
	Turns             *int                  `json:"turns,omitempty"`
	DurationMS        *int64                `json:"durationMs,omitempty"`
	Limits            []RateLimitEntry      `json:"limits,omitempty"`
}

// PlanStep 是计划或待办中的一个步骤。
type PlanStep struct {
	ID     string `json:"id"`
	Text   string `json:"text"`
	Status string `json:"status"` // pending | in_progress | completed
}

// PlanState 是归一化后的计划或待办快照；事件携带完整快照，前端直接替换。
type PlanState struct {
	Steps       []PlanStep `json:"steps,omitempty"`
	Explanation string     `json:"explanation,omitempty"`
	Text        string     `json:"text,omitempty"`
	Draft       bool       `json:"draft,omitempty"`
}

// NoticeEventData 是模型路由、限额、任务通知和配置提示等非错误提示的数据。
type NoticeEventData struct {
	Kind       string `json:"kind"`
	Level      string `json:"level"`
	Text       string `json:"text"`
	Details    string `json:"details,omitempty"`
	Key        string `json:"key,omitempty"`
	TaskID     string `json:"taskId,omitempty"`
	ToolUseID  string `json:"toolUseId,omitempty"`
	Status     string `json:"status,omitempty"`
	Summary    string `json:"summary,omitempty"`
	OutputFile string `json:"outputFile,omitempty"`
	DurationMS *int64 `json:"durationMs,omitempty"`
}

// TaskEntry 是后台任务或子代理任务的统一状态。
type TaskEntry struct {
	ID             string `json:"id"`
	Kind           string `json:"kind,omitempty"` // subagent | background | workflow | other
	Description    string `json:"description,omitempty"`
	SubagentType   string `json:"subagentType,omitempty"`
	Status         string `json:"status,omitempty"` // pending | running | stopping | completed | failed | stopped
	IsBackgrounded bool   `json:"isBackgrounded,omitempty"`
	ParentID       string `json:"parentId,omitempty"`
	ToolUseID      string `json:"toolUseId,omitempty"`
	Stoppable      bool   `json:"stoppable,omitempty"`
	Summary        string `json:"summary,omitempty"`
	Error          string `json:"error,omitempty"`
	LastToolName   string `json:"lastToolName,omitempty"`
	Tokens         *int64 `json:"tokens,omitempty"`
	ToolUses       *int64 `json:"toolUses,omitempty"`
	DurationMS     *int64 `json:"durationMs,omitempty"`
	OutputFile     string `json:"outputFile,omitempty"`
}

// TaskEventData 是 task.updated 事件的完整任务快照。
type TaskEventData struct {
	Tasks []TaskEntry `json:"tasks"`
}

type TurnEventData struct {
	TurnID string          `json:"turnId,omitempty"`
	Status string          `json:"status,omitempty"`
	Error  string          `json:"error,omitempty"`
	Usage  json.RawMessage `json:"usage,omitempty"`
	Queued bool            `json:"queued,omitempty"`
}

type ApprovalEventData struct {
	RequestID               string          `json:"requestId"`
	Kind                    string          `json:"kind"`
	Title                   string          `json:"title"`
	Description             string          `json:"description,omitempty"`
	ToolName                string          `json:"toolName,omitempty"`
	Input                   json.RawMessage `json:"input,omitempty"`
	Options                 []string        `json:"options"`
	AllowSession            bool            `json:"allowSession"`
	Cwd                     string          `json:"cwd,omitempty"`
	CommandActions          json.RawMessage `json:"commandActions,omitempty"`
	ApprovalKind            string          `json:"approvalKind,omitempty"`
	GrantRoot               string          `json:"grantRoot,omitempty"`
	Permissions             json.RawMessage `json:"permissions,omitempty"`
	BlockedPath             string          `json:"blockedPath,omitempty"`
	DecisionReason          string          `json:"decisionReason,omitempty"`
	AgentID                 string          `json:"agentId,omitempty"`
	ToolUseID               string          `json:"toolUseId,omitempty"`
	ExecPolicyAmendment     []string        `json:"execPolicyAmendment,omitempty"`
	NetworkPolicyAmendments json.RawMessage `json:"networkPolicyAmendments,omitempty"`
	Plan                    string          `json:"plan,omitempty"`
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

// MCPServerStatus 是两个代理统一的 MCP 服务状态条目。
type MCPServerStatus struct {
	Name       string `json:"name"`
	Status     string `json:"status"`
	AuthStatus string `json:"authStatus,omitempty"`
	ToolCount  *int   `json:"toolCount,omitempty"`
	Error      string `json:"error,omitempty"`
	URL        string `json:"url,omitempty"`
}

// MCPEventData 是 mcp.updated 事件的完整服务列表。
type MCPEventData struct {
	Servers []MCPServerStatus `json:"servers"`
}

// ElicitationOption 是表单枚举字段的可选项。
type ElicitationOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// ElicitationField 是 MCP 表单授权 schema 解析后的单个字段。
type ElicitationField struct {
	Name        string              `json:"name"`
	Title       string              `json:"title,omitempty"`
	Description string              `json:"description,omitempty"`
	Type        string              `json:"type"` // string | number | integer | boolean | enum | multiSelect
	Required    bool                `json:"required,omitempty"`
	Options     []ElicitationOption `json:"options,omitempty"`
}

// ElicitationSchema 是 MCP 表单授权请求的字段列表。
type ElicitationSchema struct {
	Fields []ElicitationField `json:"fields"`
}

// ElicitationEventData 是 Codex MCP 授权请求事件的数据。
// Mode 取值：form（表单）、url（链接）、unsupported（无法解析的表单模式）。
type ElicitationEventData struct {
	RequestID     string             `json:"requestId"`
	ServerName    string             `json:"serverName,omitempty"`
	Message       string             `json:"message,omitempty"`
	Mode          string             `json:"mode"`
	Schema        *ElicitationSchema `json:"schema,omitempty"`
	URL           string             `json:"url,omitempty"`
	ElicitationID string             `json:"elicitationId,omitempty"`
}

// ElicitationResolvedData 是 MCP 授权处理完成事件的数据。
type ElicitationResolvedData struct {
	RequestID string `json:"requestId"`
	Action    string `json:"action"`
}

// GoalState 是 Codex 会话目标的当前状态。
type GoalState struct {
	ThreadID        string `json:"threadId,omitempty"`
	Objective       string `json:"objective"`
	Status          string `json:"status"`
	TokensUsed      int64  `json:"tokensUsed,omitempty"`
	TokenBudget     *int64 `json:"tokenBudget,omitempty"`
	TimeUsedSeconds int64  `json:"timeUsedSeconds,omitempty"`
	UpdatedAt       int64  `json:"updatedAt,omitempty"`
}

// GoalEventData 是 goal.updated 事件的数据；Goal 为空表示目标已清除。
type GoalEventData struct {
	Goal *GoalState `json:"goal,omitempty"`
}

// RewindFilesResult 是 Claude 文件检查点还原的结果摘要。
type RewindFilesResult struct {
	CanRewind    bool     `json:"canRewind"`
	FilesChanged []string `json:"filesChanged,omitempty"`
	Insertions   int      `json:"insertions"`
	Deletions    int      `json:"deletions"`
	SkippedLinks int      `json:"skippedLinks"`
}

// ReviewTarget 是 Codex 代码审查目标，按协议支持四种类型。
type ReviewTarget struct {
	Type         string `json:"type"` // uncommittedChanges | baseBranch | commit | custom
	Branch       string `json:"branch,omitempty"`
	SHA          string `json:"sha,omitempty"`
	Title        string `json:"title,omitempty"`
	Instructions string `json:"instructions,omitempty"`
}
