package terminal

import (
	"errors"
	"fmt"
	"io"
	"sort"
	"strings"
	"sync"
	"unicode/utf8"
)

const maxOutputBufferBytes = 512 * 1024

var ErrTaskClosing = errors.New("任务正在结束，不能新增终端")

type Manager struct {
	backend Backend
	publish func(Event)

	mu            sync.Mutex
	sessions      map[string]map[string]*managedSession
	exited        map[string]map[string]*exitedSession
	closed        map[string]map[string]bool
	exitReasons   map[string]map[string]ExitReason
	exitCallbacks map[string]map[string][]func()
	closingTasks  map[string]bool
}

type managedSession struct {
	info            Info
	owner           string
	command         string
	shellPath       string
	session         Session
	done            chan struct{}
	outputChunks    []string
	outputSize      int
	outputTruncated bool
	seq             uint64
}

type exitedSession struct {
	info      Info
	owner     string
	output    string
	seq       uint64
	truncated bool
}

type TerminalEnvironmentBuilder func(terminalID string) []string

func NewManager(backend Backend, publish func(Event)) *Manager {
	if publish == nil {
		publish = func(Event) {}
	}
	return &Manager{
		backend:       backend,
		publish:       publish,
		sessions:      make(map[string]map[string]*managedSession),
		exited:        make(map[string]map[string]*exitedSession),
		closed:        make(map[string]map[string]bool),
		exitReasons:   make(map[string]map[string]ExitReason),
		exitCallbacks: make(map[string]map[string][]func()),
		closingTasks:  make(map[string]bool),
	}
}

func (manager *Manager) Create(taskID, directory, shellPath string, columns, rows uint16) (Info, error) {
	return manager.CreateWithEnvironment(taskID, directory, shellPath, nil, columns, rows)
}

func (manager *Manager) CreateWithEnvironment(taskID, directory, shellPath string, environment []string, columns, rows uint16) (Info, error) {
	return manager.create(StartRequest{
		TaskID:      taskID,
		Directory:   directory,
		ShellPath:   shellPath,
		Environment: append([]string(nil), environment...),
		Columns:     columns,
		Rows:        rows,
	})
}

func (manager *Manager) CreateWithEnvironmentBuilder(taskID, directory, shellPath string, environment TerminalEnvironmentBuilder, columns, rows uint16) (Info, error) {
	return manager.CreateWithEnvironmentBuilderForOwner("", taskID, directory, shellPath, environment, columns, rows)
}

// CreateWithEnvironmentBuilderForOwner 创建并登记指定客户端拥有的终端。
func (manager *Manager) CreateWithEnvironmentBuilderForOwner(owner, taskID, directory, shellPath string, environment TerminalEnvironmentBuilder, columns, rows uint16) (Info, error) {
	return manager.createWithEnvironmentBuilder(owner, StartRequest{
		TaskID:    taskID,
		Directory: directory,
		ShellPath: shellPath,
		Columns:   columns,
		Rows:      rows,
	}, environment)
}

func (manager *Manager) CreateCommand(taskID, directory, shellPath, command string, arguments []string, columns, rows uint16) (Info, error) {
	return manager.CreateCommandWithEnvironment(taskID, directory, shellPath, command, arguments, nil, columns, rows)
}

func (manager *Manager) CreateCommandWithEnvironment(taskID, directory, shellPath, command string, arguments, environment []string, columns, rows uint16) (Info, error) {
	return manager.create(StartRequest{
		TaskID:      taskID,
		Directory:   directory,
		ShellPath:   shellPath,
		Command:     command,
		Arguments:   append([]string(nil), arguments...),
		Environment: append([]string(nil), environment...),
		Columns:     columns,
		Rows:        rows,
	})
}

func (manager *Manager) CreateCommandWithEnvironmentBuilder(taskID, directory, shellPath, command string, arguments []string, environment TerminalEnvironmentBuilder, columns, rows uint16) (Info, error) {
	return manager.CreateCommandWithEnvironmentBuilderForOwner("", taskID, directory, shellPath, command, arguments, environment, columns, rows)
}

// CreateCommandWithEnvironmentBuilderForOwner 创建并登记指定客户端拥有的命令终端。
func (manager *Manager) CreateCommandWithEnvironmentBuilderForOwner(owner, taskID, directory, shellPath, command string, arguments []string, environment TerminalEnvironmentBuilder, columns, rows uint16) (Info, error) {
	return manager.createWithEnvironmentBuilder(owner, StartRequest{
		TaskID:    taskID,
		Directory: directory,
		ShellPath: shellPath,
		Command:   command,
		Arguments: append([]string(nil), arguments...),
		Columns:   columns,
		Rows:      rows,
	}, environment)
}

func (manager *Manager) create(request StartRequest) (Info, error) {
	return manager.createWithEnvironmentBuilder("", request, nil)
}

func (manager *Manager) createWithEnvironmentBuilder(owner string, request StartRequest, environment TerminalEnvironmentBuilder) (Info, error) {
	if request.TaskID == "" {
		return Info{}, fmt.Errorf("任务 ID 不能为空")
	}
	if request.Directory == "" {
		return Info{}, fmt.Errorf("终端工作目录不能为空")
	}

	manager.mu.Lock()
	defer manager.mu.Unlock()
	if manager.closingTasks[request.TaskID] {
		return Info{}, ErrTaskClosing
	}

	request.Columns = normalizedDimension(request.Columns, 80)
	request.Rows = normalizedDimension(request.Rows, 24)
	request.ID = sessionID(request.ID)
	if environment != nil {
		request.Environment = append([]string(nil), environment(request.ID)...)
	}
	session, err := manager.backend.Start(request)
	if err != nil {
		return Info{}, err
	}

	command := request.Command
	if command == "" {
		command = request.ShellPath
	}
	info := Info{
		ID:      request.ID,
		TaskID:  request.TaskID,
		State:   StateActive,
		Command: command,
		Columns: request.Columns,
		Rows:    request.Rows,
	}
	managed := &managedSession{info: info, owner: owner, command: command, shellPath: request.ShellPath, session: session, done: make(chan struct{})}
	if manager.sessions[request.TaskID] == nil {
		manager.sessions[request.TaskID] = make(map[string]*managedSession)
	}
	if _, exists := manager.sessions[request.TaskID][info.ID]; exists {
		_ = session.Close()
		return Info{}, fmt.Errorf("终端 ID 重复")
	}
	manager.sessions[request.TaskID][info.ID] = managed
	go manager.watch(managed)

	return info, nil
}

func (manager *Manager) ListActive(taskID string) []ActiveSession {
	manager.mu.Lock()
	defer manager.mu.Unlock()

	byID := manager.sessions[taskID]
	items := make([]ActiveSession, 0, len(byID))
	for _, managed := range byID {
		items = append(items, ActiveSession{ID: managed.info.ID, Command: managed.command})
	}
	sort.Slice(items, func(left, right int) bool { return items[left].ID < items[right].ID })
	return items
}

// List 返回所有活动终端的当前信息，按任务和终端标识排序。
func (manager *Manager) List() []Info {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	items := make([]Info, 0)
	for _, byID := range manager.sessions {
		for _, managed := range byID {
			items = append(items, managed.info)
		}
	}
	sort.Slice(items, func(left, right int) bool {
		if items[left].TaskID != items[right].TaskID {
			return items[left].TaskID < items[right].TaskID
		}
		return items[left].ID < items[right].ID
	})
	return items
}

// Owner 返回活动终端或异常退出快照的所属客户端。
func (manager *Manager) Owner(taskID, terminalID string) (string, bool) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	if managed := manager.sessions[taskID][terminalID]; managed != nil {
		return managed.owner, true
	}
	if snapshot := manager.exited[taskID][terminalID]; snapshot != nil {
		return snapshot.owner, true
	}
	return "", false
}

// SetOwner 修改活动终端的所有者；已结束的终端不能转移。
func (manager *Manager) SetOwner(taskID, terminalID, owner string) error {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	managed := manager.sessions[taskID][terminalID]
	if managed == nil {
		if manager.exited[taskID][terminalID] != nil {
			return fmt.Errorf("终端已结束，不能转移所有权")
		}
		return fmt.Errorf("终端不存在或不属于当前任务")
	}
	managed.owner = owner
	return nil
}

// Snapshot 返回终端当前输出缓冲、行列数与序号。
func (manager *Manager) Snapshot(taskID, terminalID string) (Snapshot, bool) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	if managed := manager.sessions[taskID][terminalID]; managed != nil {
		return Snapshot{
			Info:      managed.info,
			Output:    strings.Join(managed.outputChunks, ""),
			Seq:       managed.seq,
			Truncated: managed.outputTruncated,
		}, true
	}
	if snapshot := manager.exited[taskID][terminalID]; snapshot != nil {
		return Snapshot{
			Info:      snapshot.info,
			Output:    snapshot.output,
			Seq:       snapshot.seq,
			Truncated: snapshot.truncated,
		}, true
	}
	return Snapshot{}, false
}

// CloseOwnedBy 关闭指定客户端拥有的所有活动终端并清理其异常退出快照。
func (manager *Manager) CloseOwnedBy(owner string) error {
	manager.mu.Lock()
	var sessions []*managedSession
	for taskID, byID := range manager.sessions {
		for terminalID, managed := range byID {
			if managed.owner == owner {
				manager.setExitReasonLocked(taskID, terminalID, ExitReasonClosed)
				sessions = append(sessions, managed)
			}
		}
	}
	for taskID, byID := range manager.exited {
		for terminalID, snapshot := range byID {
			if snapshot.owner == owner {
				delete(byID, terminalID)
			}
		}
		if len(byID) == 0 {
			delete(manager.exited, taskID)
		}
	}
	manager.mu.Unlock()
	return closeSessions(sessions)
}

func (manager *Manager) Write(taskID, terminalID, data string) error {
	managed, err := manager.session(taskID, terminalID)
	if err != nil {
		return err
	}
	_, err = managed.session.Write([]byte(data))
	return err
}

func (manager *Manager) WriteFilePaths(taskID, terminalID string, paths []string) error {
	managed, err := manager.session(taskID, terminalID)
	if err != nil {
		return err
	}
	data, err := formatDroppedFilePaths(managed.shellPath, paths)
	if err != nil {
		return err
	}
	_, err = managed.session.Write([]byte(data))
	return err
}

func (manager *Manager) Resize(taskID, terminalID string, columns, rows uint16) error {
	managed, err := manager.session(taskID, terminalID)
	if err != nil {
		return err
	}
	nextColumns := normalizedDimension(columns, 80)
	nextRows := normalizedDimension(rows, 24)
	if err := managed.session.Resize(nextColumns, nextRows); err != nil {
		return err
	}
	manager.mu.Lock()
	managed.info.Columns = nextColumns
	managed.info.Rows = nextRows
	manager.mu.Unlock()
	return nil
}

func (manager *Manager) Close(taskID, terminalID string) error {
	manager.mu.Lock()
	managed := manager.sessions[taskID][terminalID]
	alreadyClosed := manager.closed[taskID][terminalID]
	if managed != nil {
		manager.setExitReasonLocked(taskID, terminalID, ExitReasonClosed)
	}
	if managed == nil && alreadyClosed {
		manager.removeExitedLocked(taskID, terminalID)
	}
	manager.mu.Unlock()
	if managed == nil {
		if alreadyClosed {
			return nil
		}
		return fmt.Errorf("终端不存在或不属于当前任务")
	}
	if err := managed.session.Close(); err != nil {
		manager.clearExitReason(taskID, terminalID, ExitReasonClosed)
		return err
	}
	<-managed.done
	return nil
}

func (manager *Manager) OnExit(taskID, terminalID string, callback func()) {
	if callback == nil {
		return
	}
	manager.mu.Lock()
	if manager.closed[taskID][terminalID] {
		manager.mu.Unlock()
		go callback()
		return
	}
	if manager.sessions[taskID][terminalID] == nil {
		manager.mu.Unlock()
		return
	}
	if manager.exitCallbacks[taskID] == nil {
		manager.exitCallbacks[taskID] = make(map[string][]func())
	}
	manager.exitCallbacks[taskID][terminalID] = append(manager.exitCallbacks[taskID][terminalID], callback)
	manager.mu.Unlock()
}

// CloseTask prevents new sessions, closes every existing session and waits for output pumps to stop.
// The task remains blocked after a successful call because its owner is about to remove the workspace.
func (manager *Manager) CloseTask(taskID string) error {
	manager.mu.Lock()
	if manager.closingTasks[taskID] {
		manager.mu.Unlock()
		return ErrTaskClosing
	}
	manager.closingTasks[taskID] = true
	sessions := manager.taskSessionsLocked(taskID)
	for _, managed := range sessions {
		manager.setExitReasonLocked(taskID, managed.info.ID, ExitReasonTaskEnded)
	}
	manager.mu.Unlock()

	if err := closeSessions(sessions); err != nil {
		manager.mu.Lock()
		delete(manager.closingTasks, taskID)
		for _, managed := range sessions {
			manager.clearExitReasonLocked(taskID, managed.info.ID, ExitReasonTaskEnded)
		}
		manager.mu.Unlock()
		return err
	}
	manager.mu.Lock()
	delete(manager.exited, taskID)
	manager.mu.Unlock()
	return nil
}

// ReopenTask is used only when the task lifecycle cannot finish cleanup and must remain runnable.
func (manager *Manager) ReopenTask(taskID string) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	delete(manager.closingTasks, taskID)
}

func (manager *Manager) CloseAll() error {
	manager.mu.Lock()
	all := make([]*managedSession, 0)
	for taskID := range manager.sessions {
		manager.closingTasks[taskID] = true
		sessions := manager.taskSessionsLocked(taskID)
		for _, managed := range sessions {
			manager.setExitReasonLocked(taskID, managed.info.ID, ExitReasonApplicationShutdown)
		}
		all = append(all, sessions...)
	}
	manager.exited = make(map[string]map[string]*exitedSession)
	manager.mu.Unlock()
	return closeSessions(all)
}

func (manager *Manager) session(taskID, terminalID string) (*managedSession, error) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	managed := manager.sessions[taskID][terminalID]
	if managed == nil {
		return nil, fmt.Errorf("终端不存在或不属于当前任务")
	}
	return managed, nil
}

func (manager *Manager) taskSessionsLocked(taskID string) []*managedSession {
	byID := manager.sessions[taskID]
	sessions := make([]*managedSession, 0, len(byID))
	for _, managed := range byID {
		sessions = append(sessions, managed)
	}
	return sessions
}

func (manager *Manager) watch(managed *managedSession) {
	defer func() {
		exitResult, waitErr := managed.session.Wait()
		manager.mu.Lock()
		if byID := manager.sessions[managed.info.TaskID]; byID != nil {
			delete(byID, managed.info.ID)
			if len(byID) == 0 {
				delete(manager.sessions, managed.info.TaskID)
			}
		}
		if manager.closed[managed.info.TaskID] == nil {
			manager.closed[managed.info.TaskID] = make(map[string]bool)
		}
		manager.closed[managed.info.TaskID][managed.info.ID] = true
		exitReason := manager.exitReasonLocked(managed.info.TaskID, managed.info.ID, exitResult, waitErr)
		manager.clearExitReasonLocked(managed.info.TaskID, managed.info.ID, exitReason)
		managed.seq++
		seq := managed.seq
		if exitReason == ExitReasonUnexpected {
			manager.retainExitedLocked(managed)
		}
		callbacks := manager.exitCallbacks[managed.info.TaskID][managed.info.ID]
		delete(manager.exitCallbacks[managed.info.TaskID], managed.info.ID)
		if len(manager.exitCallbacks[managed.info.TaskID]) == 0 {
			delete(manager.exitCallbacks, managed.info.TaskID)
		}
		manager.mu.Unlock()
		manager.publish(Event{TaskID: managed.info.TaskID, TerminalID: managed.info.ID, Type: "exited", ExitCode: exitResult.ExitCode, ExitReason: exitReason, Seq: seq})
		for _, callback := range callbacks {
			go callback()
		}
		close(managed.done)
	}()

	buffer := make([]byte, 4096)
	output := terminalOutputFramer{}
	for {
		count, err := managed.session.Read(buffer)
		if count > 0 {
			manager.publishOutput(managed, output.write(buffer[:count]))
		}
		if err != nil {
			manager.publishOutput(managed, output.flush())
			if !errors.Is(err, io.EOF) && !isExpectedTerminalReadError(err) {
				manager.publish(manager.nextEvent(managed, Event{TaskID: managed.info.TaskID, TerminalID: managed.info.ID, Type: "error", Data: err.Error()}))
			}
			return
		}
	}
}

// nextEvent 为终端事件分配单调序号，保证快照与实时事件可去重。
func (manager *Manager) nextEvent(managed *managedSession, event Event) Event {
	manager.mu.Lock()
	managed.seq++
	event.Seq = managed.seq
	manager.mu.Unlock()
	return event
}

// publishOutput 记录输出缓冲并分配序号后发布输出事件。
func (manager *Manager) publishOutput(managed *managedSession, data string) {
	if data == "" {
		return
	}
	manager.mu.Lock()
	appendOutputBufferLocked(managed, data)
	managed.seq++
	event := Event{TaskID: managed.info.TaskID, TerminalID: managed.info.ID, Type: "output", Data: data, Seq: managed.seq}
	manager.mu.Unlock()
	manager.publish(event)
}

// appendOutputBufferLocked 按完整事件块淘汰旧输出，保留最近约 512KiB 内容。
func appendOutputBufferLocked(managed *managedSession, data string) {
	if len(data) >= maxOutputBufferBytes {
		tail := data[len(data)-maxOutputBufferBytes:]
		for len(tail) > 0 && !utf8.FullRuneInString(tail) {
			tail = tail[1:]
		}
		managed.outputChunks = []string{tail}
		managed.outputSize = len(tail)
		managed.outputTruncated = true
		return
	}
	managed.outputChunks = append(managed.outputChunks, data)
	managed.outputSize += len(data)
	for managed.outputSize > maxOutputBufferBytes && len(managed.outputChunks) > 0 {
		removed := managed.outputChunks[0]
		managed.outputChunks = managed.outputChunks[1:]
		managed.outputSize -= len(removed)
		managed.outputTruncated = true
	}
}

// retainExitedLocked 保存异常退出终端的只读输出快照，调用方需持有锁。
func (manager *Manager) retainExitedLocked(managed *managedSession) {
	info := managed.info
	info.State = StateExited
	if manager.exited[managed.info.TaskID] == nil {
		manager.exited[managed.info.TaskID] = make(map[string]*exitedSession)
	}
	manager.exited[managed.info.TaskID][managed.info.ID] = &exitedSession{
		info:      info,
		owner:     managed.owner,
		output:    strings.Join(managed.outputChunks, ""),
		seq:       managed.seq,
		truncated: managed.outputTruncated,
	}
}

// removeExitedLocked 删除异常退出快照，调用方需持有锁。
func (manager *Manager) removeExitedLocked(taskID, terminalID string) {
	byID := manager.exited[taskID]
	if byID == nil {
		return
	}
	delete(byID, terminalID)
	if len(byID) == 0 {
		delete(manager.exited, taskID)
	}
}

type terminalOutputFramer struct {
	pending []byte
}

func (framer *terminalOutputFramer) write(data []byte) string {
	combined := append(append([]byte(nil), framer.pending...), data...)
	framer.pending = framer.pending[:0]
	output := make([]byte, 0, len(combined))
	for len(combined) > 0 {
		if !utf8.FullRune(combined) {
			framer.pending = append(framer.pending, combined...)
			break
		}
		runeValue, size := utf8.DecodeRune(combined)
		if runeValue == utf8.RuneError && size == 1 {
			output = append(output, string(utf8.RuneError)...)
		} else {
			output = append(output, combined[:size]...)
		}
		combined = combined[size:]
	}
	return string(output)
}

func (framer *terminalOutputFramer) flush() string {
	if len(framer.pending) == 0 {
		return ""
	}
	framer.pending = framer.pending[:0]
	return string(utf8.RuneError)
}

func (manager *Manager) setExitReasonLocked(taskID, terminalID string, reason ExitReason) {
	if manager.exitReasons[taskID] == nil {
		manager.exitReasons[taskID] = make(map[string]ExitReason)
	}
	manager.exitReasons[taskID][terminalID] = reason
}

func (manager *Manager) exitReasonLocked(taskID, terminalID string, exitResult ExitResult, waitErr error) ExitReason {
	reason := manager.exitReasons[taskID][terminalID]
	if reason != "" {
		return reason
	}
	if waitErr == nil && exitResult.ExitCode != nil && *exitResult.ExitCode == 0 {
		return ExitReasonNormal
	}
	return ExitReasonUnexpected
}

func (manager *Manager) clearExitReason(taskID, terminalID string, reason ExitReason) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	manager.clearExitReasonLocked(taskID, terminalID, reason)
}

func (manager *Manager) clearExitReasonLocked(taskID, terminalID string, reason ExitReason) {
	byID := manager.exitReasons[taskID]
	if byID == nil || byID[terminalID] != reason {
		return
	}
	delete(byID, terminalID)
	if len(byID) == 0 {
		delete(manager.exitReasons, taskID)
	}
}

func closeSessions(sessions []*managedSession) error {
	var firstError error
	for _, managed := range sessions {
		if err := managed.session.Close(); err != nil && firstError == nil {
			firstError = err
		}
	}
	if firstError != nil {
		return firstError
	}
	for _, managed := range sessions {
		<-managed.done
	}
	return nil
}

func normalizedDimension(value, fallback uint16) uint16 {
	if value == 0 {
		return fallback
	}
	return value
}
