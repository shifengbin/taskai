package privilege

import "time"

const (
	SocketFileName = "privilege.sock"
	HelperDirName  = "bin"
	HelperName     = "taskai-pkexec"
	PKExecName     = "pkexec"

	EnvSocket         = "TASKAI_PRIVILEGE_SOCKET"
	EnvToken          = "TASKAI_PRIVILEGE_TOKEN"
	EnvTaskID         = "TASKAI_TASK_ID"
	EnvAgentSessionID = "TASKAI_AGENT_SESSION_ID"
	EnvAgentKind      = "TASKAI_AGENT_KIND"

	EventRequested = "task-privilege:requested"
	EventResolved  = "task-privilege:resolved"

	ResponseMethod = "RespondPrivilegeRequest"

	DefaultPromptTimeout = 5 * time.Minute
	MaxMessageBytes      = 64 * 1024
)

const (
	DefaultPromptTitle   = "需要管理员权限"
	DefaultPromptMessage = "请输入系统登录密码以授权执行命令"
)

// AuthRequest 是授权命令通过本机 socket 发给 TaskAI 的授权请求，不包含密码。
type AuthRequest struct {
	Token          string `json:"token"`
	TaskID         string `json:"taskId,omitempty"`
	AgentSessionID string `json:"agentSessionId,omitempty"`
	Agent          string `json:"agent,omitempty"`
	Command        string `json:"command"`
	Cwd            string `json:"cwd,omitempty"`
	Error          string `json:"error,omitempty"`
}

// AuthResponse 是 TaskAI 返回给授权命令的本次授权结果；密码仅通过本机 socket 传输。
type AuthResponse struct {
	Password  string `json:"password,omitempty"`
	Cancelled bool   `json:"cancelled,omitempty"`
	Error     string `json:"error,omitempty"`
}

// RequestEvent 是发给客户端界面的授权提示事件，不包含密码。
type RequestEvent struct {
	RequestID string `json:"requestId"`
	Command   string `json:"command"`
	Message   string `json:"message,omitempty"`
	Error     string `json:"error,omitempty"`
	TaskID    string `json:"taskId,omitempty"`
	SessionID string `json:"sessionId,omitempty"`
	Agent     string `json:"agent,omitempty"`
}

// ResolvedEvent 是授权提示结束事件，不包含密码。
type ResolvedEvent struct {
	RequestID string `json:"requestId"`
	Cancelled bool   `json:"cancelled,omitempty"`
	Error     string `json:"error,omitempty"`
	TaskID    string `json:"taskId,omitempty"`
	SessionID string `json:"sessionId,omitempty"`
	Agent     string `json:"agent,omitempty"`
}
