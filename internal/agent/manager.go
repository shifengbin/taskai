package agent

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"taskai/internal/settings"
)

const (
	handshakeTimeout = 20 * time.Second
	closeTimeout     = 3 * time.Second
	maxBadLines      = 100
	maxBadLineStreak = 10
	maxStderrLines   = 50
	maxReplayEvents  = 1000
	maxReplayBytes   = 4 * 1024 * 1024
)

var (
	ErrSessionExited = errors.New("代理会话已退出")
	ErrTurnRunning   = errors.New("代理回合仍在执行")
	ErrTaskClosing   = errors.New("任务正在结束，不能新增代理会话")
)

// EnvironmentProvider 返回注入代理进程的额外环境变量。
type EnvironmentProvider func(taskID, sessionID, agentKind string) []string

type Manager struct {
	publish             func(Event)
	timelinePublish     func(Event)
	environmentProvider EnvironmentProvider
	taskDirectory       func(taskID string) (string, error)

	mu       sync.Mutex
	sessions map[string]*Session
	closing  map[string]bool
}

func NewManager(publish func(Event)) *Manager {
	if publish == nil {
		publish = func(Event) {}
	}
	return &Manager{
		publish:  publish,
		sessions: make(map[string]*Session),
		closing:  make(map[string]bool),
	}
}

// SetEnvironmentProvider 设置代理进程额外环境变量的提供函数。
func (manager *Manager) SetEnvironmentProvider(provider EnvironmentProvider) {
	manager.mu.Lock()
	manager.environmentProvider = provider
	manager.mu.Unlock()
}

// SetTimelinePublisher 设置时间线视图事件推送函数。
func (manager *Manager) SetTimelinePublisher(publish func(Event)) {
	manager.mu.Lock()
	manager.timelinePublish = publish
	manager.mu.Unlock()
}

// SetTaskDirectoryResolver 设置按任务 ID 解析操作目录的函数，用于读取历史会话时间线。
func (manager *Manager) SetTaskDirectoryResolver(resolver func(taskID string) (string, error)) {
	manager.mu.Lock()
	manager.taskDirectory = resolver
	manager.mu.Unlock()
}

func (manager *Manager) Start(taskID, directory, agentKind string, mode settings.AgentChatPermissionMode, model, effort, command string) (SessionInfo, error) {
	return manager.StartWithOwner("", taskID, directory, agentKind, mode, model, effort, command)
}

// StartWithOwner 创建归属于指定客户端的代理会话。
func (manager *Manager) StartWithOwner(owner, taskID, directory, agentKind string, mode settings.AgentChatPermissionMode, model, effort, command string) (SessionInfo, error) {
	return manager.startSession(owner, taskID, directory, agentKind, mode, model, effort, "", command, "")
}

func (manager *Manager) Resume(taskID, directory, agentKind string, mode settings.AgentChatPermissionMode, sessionRef, command string) (SessionInfo, error) {
	return manager.ResumeWithOwner("", taskID, directory, agentKind, mode, sessionRef, command)
}

// ResumeWithOwner 恢复会话并登记指定客户端为所有者。
func (manager *Manager) ResumeWithOwner(owner, taskID, directory, agentKind string, mode settings.AgentChatPermissionMode, sessionRef, command string) (SessionInfo, error) {
	sessionRef = strings.TrimSpace(sessionRef)
	if sessionRef == "" {
		return SessionInfo{}, errors.New("恢复会话的 ID 不能为空")
	}
	return manager.startSession(owner, taskID, directory, agentKind, mode, "", "", sessionRef, command, "")
}

// Fork 把当前会话复制成一个新的后台会话，原会话保持不变。
func (manager *Manager) Fork(taskID, sessionID string) (SessionInfo, error) {
	return manager.ForkWithOwner("", taskID, sessionID)
}

// ForkWithOwner 把当前会话复制为指定客户端拥有的新会话。
func (manager *Manager) ForkWithOwner(owner, taskID, sessionID string) (SessionInfo, error) {
	source := manager.session(taskID, sessionID)
	if source == nil {
		return SessionInfo{}, errors.New("代理会话不存在")
	}
	source.mu.Lock()
	agentKind := source.Agent
	directory := source.Directory
	mode := source.Mode
	model := source.model
	effort := source.effort
	command := source.Command
	sourceRef := source.sessionRef
	unavailable := source.closed || source.state == StateExited || strings.TrimSpace(sourceRef) == ""
	source.mu.Unlock()
	if !agentSupports(agentKind, func(capabilities AgentCapabilityFlags) bool { return capabilities.Fork }) {
		return SessionInfo{}, agentUnsupportedError(agentKind, "复制会话", "")
	}
	if unavailable || !sessionHasConversation(agentKind, directory, sourceRef) {
		return SessionInfo{}, errors.New("当前会话还没有可复制的内容，请先发送一条消息")
	}
	// Codex 由新会话进程自己执行 thread/fork，避免原进程持有的线程写入锁阻塞新进程恢复。
	return manager.startSession(owner, taskID, directory, agentKind, mode, model, effort, "", command, sourceRef)
}

// AskSideQuestion 在当前会话上发起旁问，不写入主会话记录。
func (manager *Manager) AskSideQuestion(taskID, sessionID, question string, history []SideQuestionTurn) (string, error) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return "", errors.New("代理会话不存在")
	}
	session.mu.Lock()
	agentKind := session.Agent
	session.mu.Unlock()
	if !agentSupports(agentKind, func(capabilities AgentCapabilityFlags) bool { return capabilities.SideQuestion }) {
		return "", agentUnsupportedError(agentKind, "旁问", "")
	}
	if agentKind == AgentCodex {
		return session.askCodexSideQuestion(question)
	}
	return session.AskSideQuestion(question, history)
}

func sessionHasConversation(agentKind, directory, sessionRef string) bool {
	page, err := ReadExternalHistory(directory, agentKind, sessionRef, "")
	if err != nil {
		return false
	}
	return len(page.Items) > 0
}

func (manager *Manager) startSession(owner, taskID, directory, agentKind string, mode settings.AgentChatPermissionMode, model, effort, resumeRef, command, forkRef string) (SessionInfo, error) {
	if strings.TrimSpace(taskID) == "" {
		return SessionInfo{}, errors.New("任务 ID 不能为空")
	}
	if strings.TrimSpace(directory) == "" {
		return SessionInfo{}, errors.New("代理工作目录不能为空")
	}
	if !IsRegisteredAgent(agentKind) {
		return SessionInfo{}, fmt.Errorf("不支持的代理类型: %q", agentKind)
	}
	if !agentPermissionModeSupported(agentKind, string(mode)) {
		return SessionInfo{}, fmt.Errorf("不支持的代理权限模式: %q", mode)
	}

	manager.mu.Lock()
	if manager.closing[taskID] {
		manager.mu.Unlock()
		return SessionInfo{}, ErrTaskClosing
	}
	sessionID := newSessionID()
	session := &Session{
		ID:                  sessionID,
		TaskID:              taskID,
		owner:               owner,
		Agent:               agentKind,
		Directory:           directory,
		Command:             strings.TrimSpace(command),
		Mode:                mode,
		model:               strings.TrimSpace(model),
		effort:              strings.TrimSpace(effort),
		resumeRef:           resumeRef,
		forkRef:             strings.TrimSpace(forkRef),
		publish:             manager.publish,
		timelinePublish:     manager.timelinePublish,
		environmentProvider: manager.environmentProvider,
		timeline:            newTimeline(taskID, sessionID, agentKind),
		state:               StateStarting,
		suppressAgentEvents: resumeRef != "" || strings.TrimSpace(forkRef) != "",
		done:                make(chan struct{}),
		pendingRPC:          make(map[string]chan rpcResponse),
		pendingApprovals:    make(map[string]pendingApproval),
		questionToolUses:    make(map[string]bool),
		pendingSteerUUIDs:   make(map[string]bool),
		messageLocators:     make(map[string]messageLocator),
		attachments:         make(map[string]Attachment),
	}
	attachmentDir, err := os.MkdirTemp("", "taskai-agent-"+session.ID+"-")
	if err != nil {
		manager.mu.Unlock()
		return SessionInfo{}, fmt.Errorf("创建附件临时目录失败: %w", err)
	}
	session.attachmentDir = attachmentDir
	manager.sessions[session.ID] = session
	manager.mu.Unlock()

	session.emit(EventSessionState, SessionStateData{State: StateStarting, Mode: string(mode)})
	if err := session.start(); err != nil {
		manager.remove(session.ID)
		session.cleanupAttachments()
		session.emit(EventError, ErrorEventData{Message: err.Error()})
		session.emit(EventExited, ExitedEventData{Reason: "start-failed"})
		return SessionInfo{}, err
	}
	return session.Info(), nil
}

func (manager *Manager) Get(taskID, sessionID string) (SessionInfo, bool) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return SessionInfo{}, false
	}
	return session.Info(), true
}

// List 返回所有活动代理会话的信息，按任务和会话标识排序。
func (manager *Manager) List() []SessionInfo {
	manager.mu.Lock()
	sessions := make([]*Session, 0, len(manager.sessions))
	for _, session := range manager.sessions {
		sessions = append(sessions, session)
	}
	manager.mu.Unlock()
	items := make([]SessionInfo, 0, len(sessions))
	for _, session := range sessions {
		items = append(items, session.Info())
	}
	sort.Slice(items, func(left, right int) bool {
		if items[left].TaskID != items[right].TaskID {
			return items[left].TaskID < items[right].TaskID
		}
		return items[left].ID < items[right].ID
	})
	return items
}

// Owner 返回指定活动会话的所有者客户端。
func (manager *Manager) Owner(taskID, sessionID string) (string, bool) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	session := manager.sessions[sessionID]
	if session == nil || session.TaskID != taskID {
		return "", false
	}
	return session.owner, true
}

// SetOwner 修改活动代理会话的所有者。
func (manager *Manager) SetOwner(taskID, sessionID, owner string) error {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	session := manager.sessions[sessionID]
	if session == nil || session.TaskID != taskID {
		return errors.New("代理会话不存在")
	}
	session.owner = owner
	return nil
}

// HasPendingApprovals 返回会话是否正在等待审批或回答提问。
func (manager *Manager) HasPendingApprovals(taskID, sessionID string) bool {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return false
	}
	session.mu.Lock()
	defer session.mu.Unlock()
	return len(session.pendingApprovals) > 0
}

// FindBySessionRef 查找任务下正在运行的原生会话记录对应的活动会话。
func (manager *Manager) FindBySessionRef(taskID, sessionRef string) (SessionInfo, bool) {
	sessionRef = strings.TrimSpace(sessionRef)
	if sessionRef == "" {
		return SessionInfo{}, false
	}
	manager.mu.Lock()
	candidates := make([]*Session, 0, len(manager.sessions))
	for _, session := range manager.sessions {
		if session.TaskID == taskID {
			candidates = append(candidates, session)
		}
	}
	manager.mu.Unlock()
	for _, session := range candidates {
		session.mu.Lock()
		matches := session.sessionRef == sessionRef
		session.mu.Unlock()
		if matches {
			return session.Info(), true
		}
	}
	return SessionInfo{}, false
}

// Snapshot 返回活动会话的事件回放快照与当前序号。
func (manager *Manager) Snapshot(taskID, sessionID string) (SessionSnapshot, bool) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return SessionSnapshot{}, false
	}
	session.replayMu.Lock()
	events := make([]Event, len(session.replayEvents))
	copy(events, session.replayEvents)
	seq := session.replaySeq
	truncated := session.replayTruncated
	session.replayMu.Unlock()
	return SessionSnapshot{
		Info:      session.Info(),
		Events:    events,
		Seq:       seq,
		Truncated: truncated,
	}, true
}

// CloseOwnedBy 关闭指定客户端拥有的全部代理会话。
func (manager *Manager) CloseOwnedBy(owner string) error {
	manager.mu.Lock()
	keys := make([][2]string, 0)
	for _, session := range manager.sessions {
		if session.owner == owner {
			keys = append(keys, [2]string{session.TaskID, session.ID})
		}
	}
	manager.mu.Unlock()
	var result error
	for _, key := range keys {
		if err := manager.Close(key[0], key[1]); err != nil {
			result = errors.Join(result, err)
		}
	}
	return result
}

func (manager *Manager) Send(taskID, sessionID string, parts []InputPart) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.Send(parts)
}

// Steer 把消息直接附加到正在执行的回合；会话空闲时等同于普通发送。
func (manager *Manager) Steer(taskID, sessionID string, parts []InputPart) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.Steer(parts)
}

func (manager *Manager) Interrupt(taskID, sessionID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.Interrupt()
}

func (manager *Manager) SetMode(taskID, sessionID string, mode settings.AgentChatPermissionMode) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.SetMode(mode)
}

func (manager *Manager) SetModel(taskID, sessionID, model string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.SetModel(model)
}

// SetEffort 调整会话的思考等级；空字符串表示回到模型默认等级。
func (manager *Manager) SetEffort(taskID, sessionID, effort string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.SetEffort(effort)
}

func (manager *Manager) RespondApproval(taskID, sessionID, requestID string, decision ApprovalDecision) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.RespondApproval(requestID, decision)
}

func (manager *Manager) AnswerQuestion(taskID, sessionID, requestID string, answers []QuestionAnswer) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.AnswerQuestion(requestID, answers)
}

func (manager *Manager) Close(taskID, sessionID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return nil
	}
	manager.remove(sessionID)
	return session.Close("closed")
}

func (manager *Manager) AddAttachments(taskID, sessionID string, paths []string) ([]Attachment, error) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return nil, errors.New("代理会话不存在")
	}
	added, err := session.addAttachments(paths)
	if err != nil {
		// Individual files are rejected without discarding the accepted ones.
		session.emit(EventError, ErrorEventData{Message: err.Error()})
	}
	return added, nil
}

func (manager *Manager) RemoveAttachment(taskID, sessionID, attachmentID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	return session.removeAttachment(attachmentID)
}

// StopTask 停止运行中的后台任务或子代理。
func (manager *Manager) StopTask(taskID, sessionID, backgroundTaskID string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.BackgroundTaskStop }) {
		return agentUnsupportedError(session.Agent, "停止后台任务", "")
	}
	return session.StopTask(backgroundTaskID)
}

// Compact 压缩上下文；instruction 为可选的压缩说明。
func (manager *Manager) Compact(taskID, sessionID, instruction string) error {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return errors.New("代理会话不存在")
	}
	if !agentSupports(session.Agent, func(capabilities AgentCapabilityFlags) bool { return capabilities.Compact }) {
		return agentUnsupportedError(session.Agent, "压缩上下文", "")
	}
	return session.Compact(instruction)
}

func (manager *Manager) CloseTask(taskID string) error {
	manager.mu.Lock()
	manager.closing[taskID] = true
	sessions := make([]*Session, 0, len(manager.sessions))
	for _, session := range manager.sessions {
		if session.TaskID == taskID {
			sessions = append(sessions, session)
		}
	}
	manager.mu.Unlock()

	var result error
	for _, session := range sessions {
		if err := session.Close("task-ended"); err != nil {
			result = errors.Join(result, err)
		}
		manager.remove(session.ID)
	}
	if result != nil {
		manager.ReopenTask(taskID)
	}
	return result
}

// ReopenTask allows a failed task finish to start agent sessions again.
func (manager *Manager) ReopenTask(taskID string) {
	manager.mu.Lock()
	delete(manager.closing, taskID)
	manager.mu.Unlock()
}

func (manager *Manager) CloseAll() error {
	manager.mu.Lock()
	sessions := make([]*Session, 0, len(manager.sessions))
	for _, session := range manager.sessions {
		sessions = append(sessions, session)
	}
	manager.mu.Unlock()

	var result error
	for _, session := range sessions {
		if err := session.Close("application-shutdown"); err != nil {
			result = errors.Join(result, err)
		}
		manager.remove(session.ID)
	}
	return result
}

func (manager *Manager) session(taskID, sessionID string) *Session {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	session := manager.sessions[sessionID]
	if session == nil || session.TaskID != taskID {
		return nil
	}
	return session
}

func (manager *Manager) remove(sessionID string) {
	manager.mu.Lock()
	session := manager.sessions[sessionID]
	delete(manager.sessions, sessionID)
	manager.mu.Unlock()
	if session != nil {
		session.mu.Lock()
		sessionRef := session.sessionRef
		session.mu.Unlock()
		if sessionRef != "" {
			ReleaseAgentHistory(session.Agent, sessionRef)
		}
	}
}

type Session struct {
	ID                  string
	TaskID              string
	owner               string
	Agent               string
	Directory           string
	Command             string
	Mode                settings.AgentChatPermissionMode
	publish             func(Event)
	timelinePublish     func(Event)
	environmentProvider EnvironmentProvider
	timeline            *Timeline
	emitMu              sync.Mutex
	resumeRef           string
	forkRef             string
	replayMu            sync.Mutex
	replayEvents        []Event
	replayBytes         int
	replaySeq           uint64
	replayTruncated     bool

	mu                      sync.Mutex
	state                   State
	sessionRef              string
	title                   string
	titleResolved           bool
	titleGenerating         bool
	firstMessage            string
	claudeTitleRequest      string
	claudeTitleSentAt       time.Time
	claudeTitleRequests     map[string]bool
	claudeTitleRetries      int
	pendingSideQuestions    map[string]chan sideQuestionResult
	pendingEffortChanges    map[string]*pendingEffortChange
	pendingModeChanges      map[string]*pendingModeChange
	pendingModeRequest      string
	permissionModeTimeout   time.Duration
	pendingRewinds          map[string]chan rewindFilesOutcome
	rewindTimeout           time.Duration
	pendingMCPStatus        map[string]chan claudeMCPStatusOutcome
	mcpStatusTimeout        time.Duration
	mcpServers              []MCPServerStatus
	codexSideThreadID       string
	codexSideAnswer         string
	codexSideDone           chan codexSideTurnResult
	codexTitleThreadID      string
	codexTitleText          string
	codexTitleDone          chan codexTitleResult
	codexReasoningSummaries map[string]bool
	codexRateLimits         *codexRateLimitSnapshot
	claudePlan              *claudePlanTracker
	claudeTasks             *taskTracker
	codexTasks              *taskTracker
	pendingTaskStops        map[string]string
	taskStopTimeout         time.Duration
	codexPlan               PlanState
	codexPlanItemID         string
	lastPlanJSON            string
	model                   string
	effort                  string
	commands                []Command
	skills                  []Skill
	models                  []ModelInfo
	working                 bool
	closed                  bool
	restarting              bool
	closeReason             string
	currentTurnID           string
	currentMessageID        string
	badLines                int
	badLineStreak           int
	suppressAgentEvents     bool
	stderrLines             []string
	pendingApprovals        map[string]pendingApproval
	questionToolUses        map[string]bool
	pendingSteers           int
	pendingSteerUUIDs       map[string]bool
	messageLocators         map[string]messageLocator
	interruptRequested      bool

	codexSideMu sync.Mutex
	truncateMu  sync.Mutex
	writeMu     sync.Mutex
	process     *process
	done        chan struct{}
	rpcMu       sync.Mutex
	pendingRPC  map[string]chan rpcResponse
	nextRPCID   int64

	attachmentDir  string
	contextModeDir string
	attachments    map[string]Attachment
}

// pendingEffortChange 记录一次等待 Claude 控制响应确认的思考等级调整。
type pendingEffortChange struct {
	previous string
	next     string
	handled  bool
}

// pendingModeChange 记录一次等待 Claude 控制响应确认的权限模式切换。
type pendingModeChange struct {
	previous settings.AgentChatPermissionMode
	next     settings.AgentChatPermissionMode
}

// messageLocator 记录前端消息标识对应的代理原生定位标识及是否属于执行中追加消息。
type messageLocator struct {
	nativeRef string
	midTurn   bool
}

type pendingApproval struct {
	RequestID    string
	Agent        string
	Kind         string
	Method       string
	ToolName     string
	Input        json.RawMessage
	Params       json.RawMessage
	RPCID        json.RawMessage
	Suggestions  []json.RawMessage
	AllowSession bool
	Mode         string
}

type rpcResponse struct {
	Result json.RawMessage
	Error  string
}

// sideQuestionResult 是 Claude 旁问控制请求的结果。
type sideQuestionResult struct {
	answer string
	err    error
}

// codexSideTurnResult 是 Codex 旁聊线程单个回合的结果。
type codexSideTurnResult struct {
	text string
	err  error
}

// codexTitleResult 是 Codex 临时标题线程生成的标题文本或失败信息。
type codexTitleResult struct {
	text string
	err  error
}

func (session *Session) Info() SessionInfo {
	session.mu.Lock()
	defer session.mu.Unlock()
	return SessionInfo{
		ID:         session.ID,
		TaskID:     session.TaskID,
		Agent:      session.Agent,
		Command:    session.Command,
		State:      session.state,
		Mode:       session.Mode,
		SessionRef: session.sessionRef,
		Title:      session.title,
		Model:      session.model,
		Models:     append([]ModelInfo(nil), session.models...),
		Commands:   append([]Command(nil), session.commands...),
		Skills:     append([]Skill(nil), session.skills...),
		Effort:     session.effort,
	}
}

// recordFirstMessageLocked 记录首条用户文本，作为标题生成提示；调用方需持有 session.mu。
func (session *Session) recordFirstMessageLocked(parts []InputPart) {
	if session.firstMessage != "" {
		return
	}
	texts := make([]string, 0, len(parts))
	for _, part := range parts {
		if part.Type == "text" && strings.TrimSpace(part.Text) != "" {
			texts = append(texts, strings.TrimSpace(part.Text))
		}
	}
	session.firstMessage = strings.Join(texts, "\n")
}

// setSessionTitle 更新自动标题并推送标题事件，返回标题是否发生变化。
func (session *Session) setSessionTitle(title string) bool {
	title = strings.TrimSpace(strings.ReplaceAll(title, "\n", " "))
	if title == "" {
		return false
	}
	session.mu.Lock()
	if session.closed || session.title == title {
		session.mu.Unlock()
		return false
	}
	session.title = title
	session.titleResolved = true
	session.mu.Unlock()
	session.emit(EventSessionTitle, SessionTitleData{Title: title})
	return true
}

func (session *Session) start() error {
	switch session.Agent {
	case AgentClaude:
		return session.startClaude()
	case AgentCodex:
		return session.startCodex()
	default:
		return fmt.Errorf("不支持的代理类型: %q", session.Agent)
	}
}

// executable 返回会话启动时使用的命令；未配置时使用代理默认命令。
func (session *Session) executable() string {
	if session.Command != "" {
		return session.Command
	}
	return session.Agent
}

func (session *Session) startPumps() {
	go session.readStdout()
	go session.readStderr()
	go session.waitProcess()
}

func (session *Session) readStdout() {
	for {
		line, err := session.process.stdout.ReadBytes('\n')
		line = bytes.TrimSpace(line)
		if len(line) > 0 {
			session.handleLine(line)
		}
		if err != nil {
			return
		}
	}
}

func (session *Session) readStderr() {
	for {
		line, err := session.process.stderr.ReadBytes('\n')
		trimmed := strings.TrimSpace(string(line))
		if trimmed != "" {
			session.mu.Lock()
			session.stderrLines = append(session.stderrLines, trimmed)
			if len(session.stderrLines) > maxStderrLines {
				session.stderrLines = session.stderrLines[len(session.stderrLines)-maxStderrLines:]
			}
			session.mu.Unlock()
		}
		if err != nil {
			return
		}
	}
}

func (session *Session) waitProcess() {
	waitErr := session.process.cmd.Wait()
	exitCode := session.process.cmd.ProcessState.ExitCode()

	session.mu.Lock()
	session.working = false
	restarting := session.restarting
	if restarting {
		session.state = StateStarting
		session.currentTurnID = ""
	} else {
		session.state = StateExited
		session.closed = true
	}
	reason := session.closeReason
	stderr := append([]string(nil), session.stderrLines...)
	session.mu.Unlock()

	close(session.done)
	if restarting {
		return
	}
	exit := ExitedEventData{ExitCode: &exitCode, Reason: reason}
	session.emit(EventExited, exit)
	if reason == "" && (waitErr != nil || exitCode != 0) {
		message := strings.TrimSpace(strings.Join(stderr, "\n"))
		if message == "" && waitErr != nil {
			message = waitErr.Error()
		}
		if message == "" {
			message = fmt.Sprintf("代理进程退出，退出码 %d", exitCode)
		}
		session.emit(EventError, ErrorEventData{Message: message})
	}
	session.cleanupAttachments()
}

func (session *Session) Send(parts []InputPart) error {
	session.mu.Lock()
	if session.state == StateExited || session.closed {
		session.mu.Unlock()
		return ErrSessionExited
	}
	if session.working {
		session.mu.Unlock()
		return ErrTurnRunning
	}
	session.working = true
	session.state = StateWorking
	session.suppressAgentEvents = false
	session.recordFirstMessageLocked(parts)
	mode := string(session.Mode)
	session.mu.Unlock()
	session.clearFinishedTasks()
	session.emit(EventSessionState, SessionStateData{State: StateWorking, Mode: mode})

	var err error
	if session.Agent == AgentClaude {
		err = session.sendClaude(parts)
	} else {
		err = session.sendCodex(parts)
	}
	if err != nil {
		session.finishTurn(StateIdle, "", err)
		return err
	}
	session.emitUserMessage(parts)
	return nil
}

// Steer 把消息附加到正在执行的回合；会话空闲时按普通消息发送。
func (session *Session) Steer(parts []InputPart) error {
	session.mu.Lock()
	if session.state == StateExited || session.closed {
		session.mu.Unlock()
		return ErrSessionExited
	}
	working := session.working
	agent := session.Agent
	session.mu.Unlock()
	if !working {
		return session.Send(parts)
	}
	var err error
	if agent == AgentCodex {
		err = session.steerCodex(parts)
	} else {
		err = session.steerClaude(parts)
	}
	if err == nil {
		session.emitUserMessage(parts)
	}
	return err
}

// emitUserMessage 在用户消息发送成功后发出规范化事件，供重连与所有权转移回放。
func (session *Session) emitUserMessage(parts []InputPart) {
	messageID := ""
	texts := make([]string, 0)
	attachmentIDs := make([]string, 0)
	for _, part := range parts {
		if messageID == "" && strings.TrimSpace(part.MessageID) != "" {
			messageID = strings.TrimSpace(part.MessageID)
		}
		switch part.Type {
		case "text":
			if part.Text != "" {
				texts = append(texts, part.Text)
			}
		case "attachment":
			if part.AttachmentID != "" {
				attachmentIDs = append(attachmentIDs, part.AttachmentID)
			}
		}
	}
	if messageID == "" {
		messageID = "user-" + randomHex(8)
	}
	var attachments []UserMessageAttachment
	nativeRef := ""
	session.mu.Lock()
	nativeRef = session.messageLocators[messageID].nativeRef
	for _, attachmentID := range attachmentIDs {
		if attachment, found := session.attachments[attachmentID]; found {
			item := UserMessageAttachment{
				ID: attachment.ID, Name: attachment.Name, Kind: attachment.Kind, Size: attachment.Size,
			}
			if attachment.Kind == AttachmentKindImage && attachment.PreviewDataURL != "" {
				item.PreviewDataURL = attachment.PreviewDataURL
			}
			attachments = append(attachments, item)
		}
	}
	session.mu.Unlock()
	payload := UserMessageData{MessageID: messageID, Text: strings.Join(texts, "\n"), Attachments: attachments, NativeRef: nativeRef}
	session.emit(EventUserMessage, payload)
}

// ensureContextModeDir 为第三方插件准备会话独立的临时数据目录。
func (session *Session) ensureContextModeDir() error {
	if session.attachmentDir == "" {
		return nil
	}
	directory := filepath.Join(session.attachmentDir, "context-mode")
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return fmt.Errorf("创建插件临时目录失败: %w", err)
	}
	session.mu.Lock()
	session.contextModeDir = directory
	session.mu.Unlock()
	return nil
}

// resetContextModeDir 在截断会话后清空插件临时数据，避免旧消息被外部索引重新读取。
func (session *Session) resetContextModeDir() error {
	session.mu.Lock()
	directory := session.contextModeDir
	session.mu.Unlock()
	if directory == "" && session.attachmentDir != "" {
		directory = filepath.Join(session.attachmentDir, "context-mode")
	}
	if directory == "" {
		return nil
	}
	if err := os.RemoveAll(directory); err != nil {
		return fmt.Errorf("清理插件临时目录失败: %w", err)
	}
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return fmt.Errorf("重建插件临时目录失败: %w", err)
	}
	session.mu.Lock()
	session.contextModeDir = directory
	session.mu.Unlock()
	return nil
}

// agentProcessEnvironment 返回代理进程需要的环境变量。
func (session *Session) agentProcessEnvironment() []string {
	session.mu.Lock()
	contextModeDir := session.contextModeDir
	provider := session.environmentProvider
	session.mu.Unlock()
	environment := []string{"TASKAI_TASK_ID=" + session.TaskID}
	if contextModeDir != "" {
		environment = append(environment, "CONTEXT_MODE_DATA_DIR="+contextModeDir)
	}
	if provider != nil {
		environment = append(environment, provider(session.TaskID, session.ID, session.Agent)...)
	}
	// Claude 新模型默认不提供任务跟踪工具，这里默认开启并保留用户或调用方已设置的值。
	if session.Agent == AgentClaude && os.Getenv("CLAUDE_CODE_ENABLE_TODO_TOOLS") == "" {
		configured := false
		for _, entry := range environment {
			if strings.HasPrefix(entry, "CLAUDE_CODE_ENABLE_TODO_TOOLS=") {
				configured = true
				break
			}
		}
		if !configured {
			environment = append(environment, "CLAUDE_CODE_ENABLE_TODO_TOOLS=1")
		}
	}
	// Claude 默认开启文件检查点，供消息编辑/删除前还原文件改动；保留已有设置。
	if session.Agent == AgentClaude && os.Getenv("CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING") == "" {
		configured := false
		for _, entry := range environment {
			if strings.HasPrefix(entry, "CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=") {
				configured = true
				break
			}
		}
		if !configured {
			environment = append(environment, "CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true")
		}
	}
	return environment
}

// inputMessageID 返回输入片段中携带的前端消息标识。
func inputMessageID(parts []InputPart) string {
	for _, part := range parts {
		if value := strings.TrimSpace(part.MessageID); value != "" {
			return value
		}
	}
	return ""
}

// recordMessageLocator 记录前端消息标识到代理原生定位标识的映射。
func (session *Session) recordMessageLocator(parts []InputPart, nativeRef string, midTurn bool) {
	messageID := inputMessageID(parts)
	nativeRef = strings.TrimSpace(nativeRef)
	if messageID == "" || nativeRef == "" {
		return
	}
	session.mu.Lock()
	if session.messageLocators == nil {
		session.messageLocators = make(map[string]messageLocator)
	}
	session.messageLocators[messageID] = messageLocator{nativeRef: nativeRef, midTurn: midTurn}
	session.mu.Unlock()
}

// messageLocator 返回消息对应的代理原生定位信息。
func (session *Session) messageLocator(messageID string) (string, bool) {
	session.mu.Lock()
	defer session.mu.Unlock()
	locator := session.messageLocators[strings.TrimSpace(messageID)]
	return locator.nativeRef, locator.midTurn
}

func (session *Session) Interrupt() error {
	session.mu.Lock()
	if session.state == StateExited || session.closed {
		session.mu.Unlock()
		return ErrSessionExited
	}
	agent := session.Agent
	turnID := session.currentTurnID
	if agent == AgentClaude {
		// 中断会放弃尚未开始的排队消息，避免会话一直停在执行中。
		session.pendingSteers = 0
		session.pendingSteerUUIDs = make(map[string]bool)
		if session.working {
			// 记录用户主动停止，CLI 随后返回的 error_during_execution 不应显示为错误。
			session.interruptRequested = true
		}
	}
	session.mu.Unlock()

	if agent == AgentClaude {
		if err := session.sendClaudeInterrupt(); err != nil {
			session.mu.Lock()
			session.interruptRequested = false
			session.mu.Unlock()
			return err
		}
		return nil
	}
	return session.sendCodexInterrupt(turnID)
}

// SetMode 切换会话权限模式；Claude 模式需等待 CLI 确认，失败时保留原模式。
func (session *Session) SetMode(mode settings.AgentChatPermissionMode) error {
	session.mu.Lock()
	if session.state == StateExited || session.closed {
		session.mu.Unlock()
		return ErrSessionExited
	}
	agent := session.Agent
	if !settings.AgentChatPermissionModeSupported(agent, mode) {
		session.mu.Unlock()
		return fmt.Errorf("不支持的代理权限模式: %q", mode)
	}
	if mode == session.Mode {
		session.mu.Unlock()
		return nil
	}
	if agent == AgentClaude {
		previous := session.Mode
		requestID := newSessionRef()
		change := &pendingModeChange{previous: previous, next: mode}
		if session.pendingModeChanges == nil {
			session.pendingModeChanges = make(map[string]*pendingModeChange)
		}
		// 连续切换只保留最后一次请求作为当前选择，旧请求响应到达时只清理。
		session.pendingModeChanges[requestID] = change
		session.pendingModeRequest = requestID
		session.mu.Unlock()
		if err := session.sendClaudePermissionMode(requestID, mode); err != nil {
			session.mu.Lock()
			if session.pendingModeChanges[requestID] == change {
				delete(session.pendingModeChanges, requestID)
			}
			if session.pendingModeRequest == requestID {
				session.pendingModeRequest = ""
			}
			session.mu.Unlock()
			return err
		}
		go session.waitClaudePermissionMode(requestID)
		return nil
	}
	session.Mode = mode
	state := session.state
	session.mu.Unlock()
	session.emit(EventSessionState, SessionStateData{State: state, Mode: string(mode)})
	return nil
}

// waitClaudePermissionMode 在超时且请求仍为最新选择时回滚模式并提示。
func (session *Session) waitClaudePermissionMode(requestID string) {
	timeout := session.permissionModeTimeout
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-timer.C:
		session.mu.Lock()
		change, found := session.pendingModeChanges[requestID]
		if !found {
			session.mu.Unlock()
			return
		}
		delete(session.pendingModeChanges, requestID)
		active := session.pendingModeRequest == requestID
		if active {
			session.pendingModeRequest = ""
		}
		closed := session.closed || session.state == StateExited
		session.mu.Unlock()
		if active && !closed {
			session.finishClaudePermissionMode(requestID, change, "切换权限模式超时")
		}
	case <-session.done:
		session.mu.Lock()
		delete(session.pendingModeChanges, requestID)
		if session.pendingModeRequest == requestID {
			session.pendingModeRequest = ""
		}
		session.mu.Unlock()
	}
}

// finishClaudePermissionMode 根据最新模式的确认结果更新模式，失败时回滚并发出提示。
func (session *Session) finishClaudePermissionMode(requestID string, change *pendingModeChange, failure string) {
	session.mu.Lock()
	if session.closed || session.state == StateExited {
		session.mu.Unlock()
		return
	}
	state := session.state
	if failure != "" {
		session.Mode = change.previous
		mode := string(change.previous)
		session.mu.Unlock()
		session.emit(EventSessionState, SessionStateData{State: state, Mode: mode})
		text := "切换权限模式失败：" + failure
		session.emit(EventNotice, NoticeEventData{
			Kind: "permission-mode", Level: "error", Text: text, Details: failure,
			Key: "permission-mode:" + requestID,
		})
		return
	}
	session.Mode = change.next
	mode := string(change.next)
	session.mu.Unlock()
	session.emit(EventSessionState, SessionStateData{State: state, Mode: mode})
}

func (session *Session) SetModel(model string) error {
	model = strings.TrimSpace(model)
	if model == "" {
		return errors.New("模型不能为空")
	}
	session.mu.Lock()
	if session.state == StateExited || session.closed {
		session.mu.Unlock()
		return ErrSessionExited
	}
	agent := session.Agent
	session.mu.Unlock()

	if agent == AgentClaude {
		if err := session.sendClaudeControl("set_model", map[string]any{"model": model}); err != nil {
			return err
		}
	}
	session.mu.Lock()
	session.model = model
	clearedEffort := false
	if session.effort != "" && !modelEffortSupported(session.models, model, session.effort) {
		session.effort = ""
		clearedEffort = true
	}
	session.mu.Unlock()
	if clearedEffort && agent == AgentClaude {
		_ = session.clearClaudeEffort()
	}
	session.emitCommandsUpdated()
	return nil
}

// modelEffortSupported 判断模型是否支持指定思考等级；空等级始终有效，找不到匹配模型时不支持明确等级。
func modelEffortSupported(models []ModelInfo, model, effort string) bool {
	if effort == "" {
		return true
	}
	candidate := strings.TrimSpace(model)
	if candidate == "" {
		candidate = "default"
	}
	for _, item := range models {
		if item.Value != candidate && (item.ResolvedModel == "" || item.ResolvedModel != candidate) {
			continue
		}
		if !item.SupportsEffort {
			return false
		}
		for _, level := range item.EffortLevels {
			if level.Value == effort {
				return true
			}
		}
		return false
	}
	return false
}

// emitCommandsUpdated 把当前命令、模型和思考等级推送给前端。
func (session *Session) emitCommandsUpdated() {
	session.mu.Lock()
	commands := append([]Command(nil), session.commands...)
	skills := append([]Skill(nil), session.skills...)
	models := append([]ModelInfo(nil), session.models...)
	model := session.model
	effort := session.effort
	session.mu.Unlock()
	session.emit(EventCommandsUpdated, CommandsEventData{
		Commands: commands, Skills: skills, Models: models, Model: model, Effort: effort,
	})
}

// SetEffort 调整会话的思考等级；空字符串表示回到模型默认等级。
func (session *Session) SetEffort(effort string) error {
	effort = strings.TrimSpace(effort)
	session.mu.Lock()
	if session.state == StateExited || session.closed {
		session.mu.Unlock()
		return ErrSessionExited
	}
	if !modelEffortSupported(session.models, session.model, effort) {
		session.mu.Unlock()
		return fmt.Errorf("当前模型不支持思考等级: %q", effort)
	}
	agent := session.Agent
	previous := session.effort
	if agent == AgentClaude {
		applyID := newSessionRef()
		thinkingID := newSessionRef()
		change := &pendingEffortChange{previous: previous, next: effort}
		if session.pendingEffortChanges == nil {
			session.pendingEffortChanges = make(map[string]*pendingEffortChange)
		}
		session.effort = effort
		session.pendingEffortChanges[applyID] = change
		session.pendingEffortChanges[thinkingID] = change
		session.mu.Unlock()
		rollback := func() {
			session.mu.Lock()
			if session.pendingEffortChanges[applyID] == change {
				delete(session.pendingEffortChanges, applyID)
			}
			if session.pendingEffortChanges[thinkingID] == change {
				delete(session.pendingEffortChanges, thinkingID)
			}
			if session.effort == effort {
				session.effort = previous
			}
			session.mu.Unlock()
		}
		if err := session.sendClaudeEffortControl(applyID, effort); err != nil {
			rollback()
			return err
		}
		if err := session.sendClaudeThinkingControl(thinkingID, effort); err != nil {
			rollback()
			_ = session.sendClaudeEffortControl(newSessionRef(), previous)
			_ = session.sendClaudeThinkingControl(newSessionRef(), previous)
			return err
		}
		session.emitCommandsUpdated()
		return nil
	}
	session.effort = effort
	session.mu.Unlock()
	session.emitCommandsUpdated()
	return nil
}

func (session *Session) RespondApproval(requestID string, decision ApprovalDecision) error {
	session.mu.Lock()
	pending, found := session.pendingApprovals[requestID]
	if !found {
		session.mu.Unlock()
		return errors.New("审批请求不存在或已处理")
	}
	delete(session.pendingApprovals, requestID)
	session.mu.Unlock()

	var err error
	if pending.Agent == AgentClaude {
		err = session.respondClaudeApproval(requestID, pending, decision)
	} else {
		err = session.respondCodexApproval(requestID, pending, decision)
	}
	if err != nil {
		// 响应失败或决策无效时恢复待处理状态，用户仍可改选其它决策。
		session.mu.Lock()
		if !session.closed {
			if _, exists := session.pendingApprovals[requestID]; !exists {
				session.pendingApprovals[requestID] = pending
			}
		}
		session.mu.Unlock()
		return err
	}
	session.emit(EventApprovalResolved, ResolutionEventData{RequestID: requestID, Decision: string(decision)})
	return nil
}

func (session *Session) AnswerQuestion(requestID string, answers []QuestionAnswer) error {
	session.mu.Lock()
	pending, found := session.pendingApprovals[requestID]
	if !found {
		session.mu.Unlock()
		return errors.New("问题请求不存在或已处理")
	}
	delete(session.pendingApprovals, requestID)
	session.mu.Unlock()
	var err error
	if pending.Agent == AgentClaude {
		err = session.respondClaudeQuestion(pending, answers)
	} else {
		err = session.respondCodexQuestion(requestID, pending, answers)
	}
	if err == nil {
		session.emit(EventQuestionAnswered, ResolutionEventData{RequestID: requestID})
	}
	return err
}

// Compact 压缩当前会话上下文；Claude 支持在命令后附带说明，Codex 会忽略说明并提示。
func (session *Session) Compact(instruction string) error {
	instruction = strings.TrimSpace(instruction)
	if session.Agent == AgentClaude {
		text := "/compact"
		if instruction != "" {
			text += " " + instruction
		}
		return session.Send([]InputPart{{Type: "text", Text: text}})
	}
	session.mu.Lock()
	threadID := session.sessionRef
	session.mu.Unlock()
	if threadID == "" {
		return errors.New("codex 线程尚未就绪")
	}
	if _, err := session.rpcRequest("thread/compact/start", map[string]any{"threadId": threadID}, handshakeTimeout); err != nil {
		return err
	}
	if instruction != "" {
		session.emit(EventNotice, NoticeEventData{
			Kind: "compact", Level: "warning",
			Text:    "Codex 不支持压缩说明，已忽略说明并执行普通压缩",
			Details: instruction, Key: "compact-instruction:" + instruction,
		})
	}
	return nil
}

func (session *Session) Close(reason string) error {
	session.mu.Lock()
	if session.closed {
		session.mu.Unlock()
		return nil
	}
	session.closeReason = reason
	pending := make([]pendingApproval, 0, len(session.pendingApprovals))
	for _, approval := range session.pendingApprovals {
		pending = append(pending, approval)
	}
	session.pendingApprovals = make(map[string]pendingApproval)
	session.pendingRewinds = make(map[string]chan rewindFilesOutcome)
	session.pendingMCPStatus = make(map[string]chan claudeMCPStatusOutcome)
	session.mu.Unlock()

	for _, approval := range pending {
		if approval.Agent == AgentClaude {
			_ = session.respondClaudeApproval(approval.RequestID, approval, DecisionDenyInterrupt)
			continue
		}
		if approval.Method == "mcpServer/elicitation/request" {
			_ = session.respondCodexElicitation(approval, "cancel", nil)
			continue
		}
		if approval.Method == "item/tool/requestUserInput" {
			_ = session.respondCodexQuestion(approval.RequestID, approval, nil)
			continue
		}
		_ = session.respondCodexApproval(approval.RequestID, approval, DecisionDenyInterrupt)
	}

	if session.Agent == AgentClaude {
		_ = session.sendClaudeInterrupt()
	} else if turnID := session.currentTurnIDValue(); turnID != "" {
		_ = session.sendCodexInterruptNoWait(turnID)
	}
	if session.process != nil {
		_ = session.process.closeStdin()
		select {
		case <-session.done:
		case <-time.After(closeTimeout):
			_ = session.process.kill()
		}
	}
	session.mu.Lock()
	session.closed = true
	session.state = StateExited
	session.working = false
	session.mu.Unlock()
	session.cleanupAttachments()
	return nil
}

func (session *Session) currentTurnIDValue() string {
	session.mu.Lock()
	defer session.mu.Unlock()
	return session.currentTurnID
}

func (session *Session) currentState() State {
	session.mu.Lock()
	defer session.mu.Unlock()
	return session.state
}

func (session *Session) finishTurn(state State, turnID string, err error) {
	session.mu.Lock()
	session.working = false
	session.state = state
	mode := string(session.Mode)
	session.mu.Unlock()
	data := TurnEventData{TurnID: turnID, Status: string(state)}
	if err != nil {
		data.Status = "failed"
		data.Error = err.Error()
	}
	session.clearFinishedTasks()
	session.emit(EventTurnCompleted, data)
	session.emit(EventSessionState, SessionStateData{State: state, Mode: mode})
}

func (session *Session) writeJSON(value any) error {
	payload, err := json.Marshal(value)
	if err != nil {
		return err
	}
	payload = append(payload, '\n')
	session.writeMu.Lock()
	defer session.writeMu.Unlock()
	if session.process == nil || session.process.stdin == nil {
		return ErrSessionExited
	}
	_, err = session.process.stdin.Write(payload)
	return err
}

func (session *Session) emit(eventType string, payload any) {
	session.emitMu.Lock()
	defer session.emitMu.Unlock()
	session.mu.Lock()
	suppress := session.suppressAgentEvents && suppressesResumedEvent(eventType)
	session.mu.Unlock()
	if suppress {
		return
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return
	}
	event := Event{
		TaskID:    session.TaskID,
		SessionID: session.ID,
		Agent:     session.Agent,
		Type:      eventType,
		Data:      data,
	}
	session.recordReplay(&event)
	if session.timeline != nil {
		for _, timelineEvent := range session.timeline.Apply(event) {
			if session.timelinePublish != nil {
				session.timelinePublish(timelineEvent)
			}
		}
	}
	session.publish(event)
}

// recordReplay 为事件分配序号并写入有上限的回放缓冲。
func (session *Session) recordReplay(event *Event) {
	session.replayMu.Lock()
	defer session.replayMu.Unlock()
	session.replaySeq++
	event.Seq = session.replaySeq
	if len(event.Data) > maxReplayBytes {
		session.replayEvents = nil
		session.replayBytes = 0
		session.replayTruncated = true
		return
	}
	session.replayEvents = append(session.replayEvents, *event)
	session.replayBytes += len(event.Data) + 64
	for len(session.replayEvents) > maxReplayEvents || session.replayBytes > maxReplayBytes {
		if len(session.replayEvents) <= 1 {
			break
		}
		session.replayBytes -= len(session.replayEvents[0].Data) + 64
		session.replayEvents = session.replayEvents[1:]
		session.replayTruncated = true
	}
}

// suppressesResumedEvent drops conversation events replayed by a resumed CLI
// before the first user message. The frontend already restored that history.
func suppressesResumedEvent(eventType string) bool {
	switch eventType {
	case EventMessageDelta, EventMessageCompleted, EventReasoningDelta, EventReasoningComplete,
		EventToolStarted, EventToolUpdated, EventToolCompleted, EventTurnStarted, EventTurnCompleted,
		EventApprovalRequested, EventQuestionRequested, EventError, EventRequestError:
		return true
	default:
		return false
	}
}

func (session *Session) emitTextDelta(eventType, itemID, text string) {
	session.emitTextDeltaWithParent(eventType, itemID, text, "")
}

func (session *Session) emitTextDeltaWithParent(eventType, itemID, text, parentToolUseID string) {
	if text == "" {
		return
	}
	for _, chunk := range chunkText(text, 60*1024) {
		session.emit(eventType, MessageDeltaData{ItemID: itemID, Text: chunk, ParentToolUseID: parentToolUseID})
	}
}

func (session *Session) noteBadLine(err error) {
	session.mu.Lock()
	session.badLines++
	session.badLineStreak++
	exceeded := session.badLines >= maxBadLines || session.badLineStreak >= maxBadLineStreak
	session.mu.Unlock()
	if exceeded {
		session.emit(EventError, ErrorEventData{Message: "代理协议输出无法解析: " + err.Error()})
		go func() { _ = session.Close("protocol-error") }()
	}
}

func (session *Session) noteGoodLine() {
	session.mu.Lock()
	session.badLineStreak = 0
	session.mu.Unlock()
}

func chunkText(text string, limit int) []string {
	if len(text) <= limit {
		return []string{text}
	}
	chunks := make([]string, 0, len(text)/limit+1)
	for len(text) > limit {
		cut := limit
		for cut > 0 && !isUTF8Start(text[cut]) {
			cut--
		}
		if cut == 0 {
			cut = limit
		}
		chunks = append(chunks, text[:cut])
		text = text[cut:]
	}
	if text != "" {
		chunks = append(chunks, text)
	}
	return chunks
}

func isUTF8Start(value byte) bool {
	return value&0xC0 != 0x80
}

func newSessionID() string {
	return "agent-" + randomHex(8)
}

func newSessionRef() string {
	value := make([]byte, 16)
	_, _ = rand.Read(value)
	value[6] = (value[6] & 0x0f) | 0x40
	value[8] = (value[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", value[0:4], value[4:6], value[6:8], value[8:10], value[10:16])
}

func randomHex(length int) string {
	value := make([]byte, length)
	_, _ = rand.Read(value)
	return hex.EncodeToString(value)
}
