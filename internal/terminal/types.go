package terminal

import "io"

type State string

const (
	StateActive State = "active"
	StateExited State = "exited"
)

type StartRequest struct {
	ID          string
	TaskID      string
	Directory   string
	ShellPath   string
	Command     string
	Arguments   []string
	Environment []string
	Columns     uint16
	Rows        uint16
}

type Session interface {
	io.ReadWriteCloser
	ID() string
	Resize(columns, rows uint16) error
	Wait() (ExitResult, error)
}

type ExitResult struct {
	ExitCode *int
}

func exitResultFromCode(exitCode int) ExitResult {
	if exitCode < 0 {
		return ExitResult{}
	}
	return ExitResult{ExitCode: &exitCode}
}

type Backend interface {
	Start(StartRequest) (Session, error)
}

type Event struct {
	TaskID     string     `json:"taskId"`
	TerminalID string     `json:"terminalId"`
	Type       string     `json:"type"`
	Data       string     `json:"data,omitempty"`
	ExitCode   *int       `json:"exitCode,omitempty"`
	ExitReason ExitReason `json:"exitReason,omitempty"`
	Seq        uint64     `json:"seq,omitempty"`
}

type ExitReason string

const (
	ExitReasonNormal              ExitReason = "normal"
	ExitReasonUnexpected          ExitReason = "unexpected"
	ExitReasonClosed              ExitReason = "closed"
	ExitReasonTaskEnded           ExitReason = "task-ended"
	ExitReasonApplicationShutdown ExitReason = "application-shutdown"
)

type Info struct {
	ID      string `json:"id"`
	TaskID  string `json:"taskId"`
	State   State  `json:"state"`
	Command string `json:"command,omitempty"`
	Columns uint16 `json:"columns,omitempty"`
	Rows    uint16 `json:"rows,omitempty"`
}

// Snapshot 是终端输出与当前行列数的快照，用于所有权转移或重连接回。
type Snapshot struct {
	Info      Info   `json:"info"`
	Output    string `json:"output"`
	Seq       uint64 `json:"seq"`
	Truncated bool   `json:"truncated,omitempty"`
}

type ActiveSession struct {
	ID      string
	Command string
}
