package desktopapi

import (
	"fmt"
	"sort"
	"strings"

	"taskai/internal/agent"
	"taskai/internal/application"
	"taskai/internal/remote"
	"taskai/internal/settings"
	"taskai/internal/terminal"
)

const localClientID = "local"

type sessionKey struct {
	Kind      string
	TaskID    string
	SessionID string
}

// SessionCatalogEntry 是跨端可见的终端或代理会话条目。
type SessionCatalogEntry struct {
	Kind       string `json:"kind"`
	TaskID     string `json:"taskId"`
	SessionID  string `json:"sessionId"`
	Name       string `json:"name,omitempty"`
	Agent      string `json:"agent,omitempty"`
	OwnerID    string `json:"ownerId"`
	OwnerLabel string `json:"ownerLabel"`
	Owned      bool   `json:"owned"`
	State      string `json:"state"`
	SessionRef string `json:"sessionRef,omitempty"`
	Command    string `json:"command,omitempty"`
	Columns    uint16 `json:"columns,omitempty"`
	Rows       uint16 `json:"rows,omitempty"`
}

// ownedClientID 把空客户端标识归一为本机 PC。
func ownedClientID(clientID string) string {
	if strings.TrimSpace(clientID) == "" {
		return localClientID
	}
	return clientID
}

// setSessionOwner 在内存注册表中记录会话归属，用于会话移除后的退出事件路由。
func (app *App) setSessionOwner(kind, taskID, sessionID, owner string) {
	app.sessionOwnerMu.Lock()
	if app.sessionOwners == nil {
		app.sessionOwners = make(map[sessionKey]string)
	}
	app.sessionOwners[sessionKey{Kind: kind, TaskID: taskID, SessionID: sessionID}] = ownedClientID(owner)
	app.sessionOwnerMu.Unlock()
}

// deleteSessionOwner 删除会话归属记录。
func (app *App) deleteSessionOwner(kind, taskID, sessionID string) {
	app.sessionOwnerMu.Lock()
	delete(app.sessionOwners, sessionKey{Kind: kind, TaskID: taskID, SessionID: sessionID})
	app.sessionOwnerMu.Unlock()
}

// deleteSessionOwnersByClient 删除指定客户端的全部归属记录。
func (app *App) deleteSessionOwnersByClient(clientID string) {
	app.sessionOwnerMu.Lock()
	for key, owner := range app.sessionOwners {
		if owner == clientID {
			delete(app.sessionOwners, key)
		}
	}
	app.sessionOwnerMu.Unlock()
}

// sessionOwner 返回会话当前所有者，优先读取管理器中仍存在的会话。
func (app *App) sessionOwner(kind, taskID, sessionID string) (string, bool) {
	var managerOwner string
	var managerFound bool
	switch kind {
	case "terminal":
		if app.terminals != nil {
			managerOwner, managerFound = app.terminals.Owner(taskID, sessionID)
		}
	case "agent":
		if app.agents != nil {
			managerOwner, managerFound = app.agents.Owner(taskID, sessionID)
		}
	}
	if managerFound {
		return ownedClientID(managerOwner), true
	}
	app.sessionOwnerMu.RLock()
	owner, found := app.sessionOwners[sessionKey{Kind: kind, TaskID: taskID, SessionID: sessionID}]
	app.sessionOwnerMu.RUnlock()
	if !found {
		return "", false
	}
	return ownedClientID(owner), true
}

// ownerLabel 返回所有者的展示名称。
func (app *App) ownerLabel(owner string) string {
	owner = ownedClientID(owner)
	if owner == localClientID {
		return "PC"
	}
	if app.remoteStore != nil {
		if label := app.remoteStore.DeviceLabel(owner); label != "" {
			return label
		}
	}
	return "远程设备"
}

// ensureSessionOwner 校验调用方是否为会话所有者。
func (app *App) ensureSessionOwner(kind, taskID, sessionID, clientID string) error {
	owner, found := app.sessionOwner(kind, taskID, sessionID)
	if !found {
		return nil
	}
	if owner != ownedClientID(clientID) {
		return remote.NewError(403, "session_not_owned", "该会话属于其它设备，需要先转移所有权")
	}
	return nil
}

// sessionKindLabel 返回会话类型的中文名称。
func sessionKindLabel(kind string) string {
	if kind == "terminal" {
		return "终端"
	}
	return "代理会话"
}

// closeSessionsOwnedBy 在设备会话失效时关闭其拥有的终端和代理会话。
func (app *App) closeSessionsOwnedBy(clientID string) {
	if clientID == "" || clientID == localClientID {
		return
	}
	if app.terminals != nil {
		_ = app.terminals.CloseOwnedBy(clientID)
	}
	if app.agents != nil {
		_ = app.agents.CloseOwnedBy(clientID)
	}
	app.deleteSessionOwnersByClient(clientID)
	app.publishSessionCatalogEvent()
}

// broadcastEvent 把共享事件同时发送给 PC 和所有远程客户端。
func (app *App) broadcastEvent(name string, payload any) {
	app.publishEvent(name, payload)
	if app.remoteServer != nil {
		app.remoteServer.Broadcast(name, payload)
	}
}

// publishOwnedEvent 只把会话内容事件发给会话所有者。
func (app *App) publishOwnedEvent(owner, name string, payload any) {
	owner = ownedClientID(owner)
	if owner == localClientID {
		app.publishEvent(name, payload)
		return
	}
	if app.remoteServer != nil {
		app.remoteServer.SendToClient(owner, name, payload)
	}
}

// publishSessionCatalogEvent 通知所有客户端刷新会话目录。
func (app *App) publishSessionCatalogEvent() {
	app.broadcastEvent("session-catalog:event", map[string]any{})
}

// publishTaskCatalogEvent 通知所有客户端刷新任务列表。
func (app *App) publishTaskCatalogEvent() {
	app.broadcastEvent("task-catalog:event", map[string]any{})
}

// ListSessionCatalog 返回所有客户端的活动终端和代理会话条目。
func (app *App) ListSessionCatalog() ([]SessionCatalogEntry, error) {
	return app.listSessionCatalogAs(localClientID)
}

// listSessionCatalogAs 返回以指定客户端视角标注是否拥有的会话目录。
func (app *App) listSessionCatalogAs(clientID string) ([]SessionCatalogEntry, error) {
	clientID = ownedClientID(clientID)
	entries := make([]SessionCatalogEntry, 0)
	if app.terminals != nil {
		for _, info := range app.terminals.List() {
			owner, _ := app.sessionOwner("terminal", info.TaskID, info.ID)
			name := strings.TrimSpace(info.Command)
			if name == "" {
				name = info.ID
			}
			entries = append(entries, SessionCatalogEntry{
				Kind:       "terminal",
				TaskID:     info.TaskID,
				SessionID:  info.ID,
				Name:       name,
				OwnerID:    owner,
				OwnerLabel: app.ownerLabel(owner),
				Owned:      owner == clientID,
				State:      string(info.State),
				Command:    info.Command,
				Columns:    info.Columns,
				Rows:       info.Rows,
			})
		}
	}
	if app.agents != nil {
		for _, info := range app.agents.List() {
			owner, _ := app.sessionOwner("agent", info.TaskID, info.ID)
			name := strings.TrimSpace(info.Title)
			if name == "" {
				name = info.Agent
			}
			state := string(info.State)
			if app.agents.HasPendingApprovals(info.TaskID, info.ID) {
				state = "waiting-approval"
			}
			entries = append(entries, SessionCatalogEntry{
				Kind:       "agent",
				TaskID:     info.TaskID,
				SessionID:  info.ID,
				Name:       name,
				Agent:      info.Agent,
				OwnerID:    owner,
				OwnerLabel: app.ownerLabel(owner),
				Owned:      owner == clientID,
				State:      state,
				SessionRef: info.SessionRef,
				Command:    info.Command,
			})
		}
	}
	sort.SliceStable(entries, func(left, right int) bool {
		if entries[left].TaskID != entries[right].TaskID {
			return entries[left].TaskID < entries[right].TaskID
		}
		if entries[left].Kind != entries[right].Kind {
			return entries[left].Kind < entries[right].Kind
		}
		return entries[left].SessionID < entries[right].SessionID
	})
	return entries, nil
}

// TransferSessionOwnership 由 PC 发起所有权转移；expectedOwner 非空时校验并发冲突。
func (app *App) TransferSessionOwnership(kind, taskID, sessionID, expectedOwner string) error {
	return app.transferSessionOwnershipAs(localClientID, kind, taskID, sessionID, expectedOwner)
}

// transferSessionOwnershipAs 原子地把会话所有权切换到请求客户端。
func (app *App) transferSessionOwnershipAs(clientID, kind, taskID, sessionID, expectedOwner string) error {
	clientID = ownedClientID(clientID)
	expectedOwner = strings.TrimSpace(expectedOwner)
	app.sessionTransferMu.Lock()
	defer app.sessionTransferMu.Unlock()
	owner, found := app.sessionOwner(kind, taskID, sessionID)
	if !found {
		return remote.Errorf(404, "session_not_found", "%s不存在或已结束", sessionKindLabel(kind))
	}
	if expectedOwner != "" && expectedOwner != owner {
		return remote.NewError(409, "ownership_changed", "会话所有权已变更，请刷新列表")
	}
	if owner == clientID {
		return nil
	}
	switch kind {
	case "terminal":
		if err := app.terminals.SetOwner(taskID, sessionID, clientID); err != nil {
			if strings.Contains(err.Error(), "已结束") {
				return remote.NewError(409, "session_ended", "终端已结束，不能转移所有权")
			}
			return remote.NewError(404, "session_not_found", "终端不存在或已结束")
		}
	case "agent":
		if err := app.agents.SetOwner(taskID, sessionID, clientID); err != nil {
			return remote.NewError(404, "session_not_found", "代理会话不存在或已结束")
		}
	default:
		return remote.NewError(400, "invalid_session_kind", "不支持的会话类型")
	}
	app.setSessionOwner(kind, taskID, sessionID, clientID)
	app.publishOwnedEvent(owner, "session-transferred:event", map[string]any{
		"kind":          kind,
		"taskId":        taskID,
		"sessionId":     sessionID,
		"previousOwner": owner,
		"ownerId":       clientID,
		"ownerLabel":    app.ownerLabel(clientID),
	})
	app.publishSessionCatalogEvent()
	return nil
}

// GetTerminalSnapshot 返回 PC 视角的终端输出与行列数快照。
func (app *App) GetTerminalSnapshot(taskID, terminalID string) (terminal.Snapshot, error) {
	return app.getTerminalSnapshotAs(localClientID, taskID, terminalID)
}

// getTerminalSnapshotAs 校验所有者后返回终端快照。
func (app *App) getTerminalSnapshotAs(clientID, taskID, terminalID string) (terminal.Snapshot, error) {
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return terminal.Snapshot{}, err
	}
	snapshot, found := app.terminals.Snapshot(taskID, terminalID)
	if !found {
		return terminal.Snapshot{}, remote.NewError(404, "terminal_not_found", "终端不存在或已结束")
	}
	return snapshot, nil
}

// GetAgentSessionSnapshot 返回 PC 视角的代理会话事件回放快照。
func (app *App) GetAgentSessionSnapshot(taskID, sessionID string) (agent.SessionSnapshot, error) {
	return app.getAgentSessionSnapshotAs(localClientID, taskID, sessionID)
}

// getAgentSessionSnapshotAs 校验所有者后返回代理会话快照。
func (app *App) getAgentSessionSnapshotAs(clientID, taskID, sessionID string) (agent.SessionSnapshot, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return agent.SessionSnapshot{}, err
	}
	snapshot, found := app.agents.Snapshot(taskID, sessionID)
	if !found {
		return agent.SessionSnapshot{}, remote.NewError(404, "agent_session_not_found", "代理会话不存在或已结束")
	}
	return snapshot, nil
}

// createTerminalAs 为指定客户端创建终端并登记归属。
func (app *App) createTerminalAs(clientID, taskID string, columns, rows uint16) (terminal.Info, error) {
	clientID = ownedClientID(clientID)
	_, directory, shellPath, err := app.taskOperationContext(taskID)
	if err != nil {
		return terminal.Info{}, err
	}
	environment, unregister := app.terminalStatusEnvironmentBuilder(taskID)
	created, err := app.terminals.CreateWithEnvironmentBuilderForOwner(clientID, taskID, directory, shellPath, environment, columns, rows)
	if err != nil {
		unregister()
		return terminal.Info{}, err
	}
	app.setSessionOwner("terminal", taskID, created.ID, clientID)
	app.publishSessionCatalogEvent()
	return created, nil
}

// createCommandTerminalAs 为指定客户端创建命令终端并登记归属。
func (app *App) createCommandTerminalAs(clientID, taskID, command string, arguments []string, columns, rows uint16) (terminal.Info, error) {
	clientID = ownedClientID(clientID)
	command = strings.TrimSpace(command)
	if command == "" {
		return terminal.Info{}, fmt.Errorf("任务命令不能为空")
	}
	_, directory, shellPath, err := app.taskOperationContext(taskID)
	if err != nil {
		return terminal.Info{}, err
	}
	environment, unregister := app.terminalStatusEnvironmentBuilder(taskID)
	created, err := app.terminals.CreateCommandWithEnvironmentBuilderForOwner(clientID, taskID, directory, shellPath, command, arguments, environment, columns, rows)
	if err != nil {
		unregister()
		return terminal.Info{}, err
	}
	app.setSessionOwner("terminal", taskID, created.ID, clientID)
	app.publishSessionCatalogEvent()
	return created, nil
}

// executeTaskMenuCommandAs 为指定客户端执行任务菜单命令，创建的终端归属该客户端。
func (app *App) executeTaskMenuCommandAs(clientID, taskID, itemID string, columns, rows uint16) (application.TaskMenuCommandResult, error) {
	clientID = ownedClientID(clientID)
	invocation, item, err := app.taskMenuCommand(taskID, itemID)
	if err != nil {
		return application.TaskMenuCommandResult{}, err
	}
	if err := app.runTaskScript(invocation, item.BeforeScript); err != nil {
		return application.TaskMenuCommandResult{}, fmt.Errorf("执行前置脚本: %w", err)
	}
	if item.ShowTerminal {
		environment, unregister := app.terminalStatusEnvironmentBuilder(taskID)
		created, err := app.terminals.CreateCommandWithEnvironmentBuilderForOwner(
			clientID,
			taskID,
			invocation.directory,
			invocation.shellPath,
			invocation.command,
			invocation.arguments,
			environment,
			columns,
			rows,
		)
		if err != nil {
			unregister()
			return application.TaskMenuCommandResult{}, err
		}
		app.setSessionOwner("terminal", taskID, created.ID, clientID)
		app.publishSessionCatalogEvent()
		afterScript := cloneTaskScript(item.AfterScript)
		app.terminals.OnExit(taskID, created.ID, func() { app.runAfterScript(invocation, afterScript) })
		return application.TaskMenuCommandResult{Terminal: &created}, nil
	}
	process, err := app.commandStarter(invocation.directory, invocation.shellPath, invocation.command, invocation.arguments, app.taskCommandEnvironment(invocation.taskID))
	if err != nil {
		return application.TaskMenuCommandResult{}, err
	}
	afterScript := cloneTaskScript(item.AfterScript)
	go func() {
		_ = process.Wait()
		app.runAfterScript(invocation, afterScript)
	}()
	return application.TaskMenuCommandResult{}, nil
}

// writeTerminalAs 校验归属后向终端写入输入。
func (app *App) writeTerminalAs(clientID, taskID, terminalID, data string) error {
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return err
	}
	return app.terminals.Write(taskID, terminalID, data)
}

// writeTerminalFilePathsAs 校验归属后向终端写入拖入文件的路径。
func (app *App) writeTerminalFilePathsAs(clientID, taskID, terminalID string, paths []string) error {
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return err
	}
	return app.terminals.WriteFilePaths(taskID, terminalID, paths)
}

// resizeTerminalAs 校验归属后调整终端行列数。
func (app *App) resizeTerminalAs(clientID, taskID, terminalID string, columns, rows uint16) error {
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return err
	}
	return app.terminals.Resize(taskID, terminalID, columns, rows)
}

// closeTerminalAs 校验归属后关闭终端并清理归属记录。
func (app *App) closeTerminalAs(clientID, taskID, terminalID string) error {
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return err
	}
	if err := app.terminals.Close(taskID, terminalID); err != nil {
		return err
	}
	app.realtime.RemoveTerminal(taskID, terminalID)
	app.deleteSessionOwner("terminal", taskID, terminalID)
	app.publishSessionCatalogEvent()
	return nil
}

// reportTerminalTitleActivityAs 校验归属后上报终端标题活动。
func (app *App) reportTerminalTitleActivityAs(clientID, taskID, terminalID string) bool {
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return false
	}
	return app.realtime.ReportTitleActivity(taskID, terminalID)
}

// reportTerminalVisualActivityAs 校验归属后上报终端输出活动。
func (app *App) reportTerminalVisualActivityAs(clientID, taskID, terminalID string) bool {
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return false
	}
	return app.realtime.ReportOutputActivity(taskID, terminalID)
}

// selectTerminalAs 按客户端记录当前查看的终端。
func (app *App) selectTerminalAs(clientID, taskID, terminalID string) error {
	clientID = ownedClientID(clientID)
	if err := app.ensureSessionOwner("terminal", taskID, terminalID, clientID); err != nil {
		return err
	}
	app.realtime.SelectTerminalFor(clientID, taskID, terminalID)
	return nil
}

// clearSelectedTerminalAs 清除指定客户端的终端选中状态。
func (app *App) clearSelectedTerminalAs(clientID string) {
	app.realtime.ClearSelectionFor(ownedClientID(clientID))
}

// startAgentChatAs 为指定客户端启动代理会话。
func (app *App) startAgentChatAs(clientID, taskID, agentKind, command string) (agent.SessionInfo, error) {
	clientID = ownedClientID(clientID)
	_, directory, _, err := app.taskOperationContext(taskID)
	if err != nil {
		return agent.SessionInfo{}, err
	}
	current, err := app.GetSettings()
	if err != nil {
		return agent.SessionInfo{}, err
	}
	info, err := app.agents.StartWithOwner(clientID, taskID, directory, agentKind, current.AgentChatPermissionMode, current.AgentModels[agentKind], current.AgentEfforts[agentKind], command)
	if err != nil {
		return agent.SessionInfo{}, err
	}
	app.setSessionOwner("agent", taskID, info.ID, clientID)
	app.publishSessionCatalogEvent()
	return info, nil
}

// resumeAgentChatAs 恢复历史会话；若同 sessionRef 正在其他设备运行则拒绝重复启动。
func (app *App) resumeAgentChatAs(clientID, taskID, agentKind, sessionRef, command string) (agent.SessionInfo, error) {
	clientID = ownedClientID(clientID)
	sessionRef = strings.TrimSpace(sessionRef)
	if sessionRef == "" {
		return agent.SessionInfo{}, fmt.Errorf("恢复会话的 ID 不能为空")
	}
	if live, found := app.agents.FindBySessionRef(taskID, sessionRef); found {
		owner, _ := app.sessionOwner("agent", taskID, live.ID)
		if owner != clientID {
			return agent.SessionInfo{}, remote.NewError(409, "session_running_elsewhere", "该会话正在其他设备运行，需要先转移所有权")
		}
		return live, nil
	}
	_, directory, _, err := app.taskOperationContext(taskID)
	if err != nil {
		return agent.SessionInfo{}, err
	}
	current, err := app.GetSettings()
	if err != nil {
		return agent.SessionInfo{}, err
	}
	info, err := app.agents.ResumeWithOwner(clientID, taskID, directory, agentKind, current.AgentChatPermissionMode, sessionRef, command)
	if err != nil {
		return agent.SessionInfo{}, err
	}
	app.setSessionOwner("agent", taskID, info.ID, clientID)
	app.publishSessionCatalogEvent()
	return info, nil
}

// forkAgentChatAs 校验归属后复制代理会话。
func (app *App) forkAgentChatAs(clientID, taskID, sessionID string) (agent.SessionInfo, error) {
	clientID = ownedClientID(clientID)
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return agent.SessionInfo{}, err
	}
	info, err := app.agents.ForkWithOwner(clientID, taskID, sessionID)
	if err != nil {
		return agent.SessionInfo{}, err
	}
	app.setSessionOwner("agent", taskID, info.ID, clientID)
	app.publishSessionCatalogEvent()
	return info, nil
}

// askAgentSideQuestionAs 校验归属后发起旁问。
func (app *App) askAgentSideQuestionAs(clientID, taskID, sessionID, question string, history []agent.SideQuestionTurn) (string, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return "", err
	}
	return app.agents.AskSideQuestion(taskID, sessionID, question, history)
}

// readAgentSessionHistoryAs 读取原生会话历史；正在他人设备运行的会话禁止读取。
func (app *App) readAgentSessionHistoryAs(clientID, taskID, agentKind, sessionRef, cursor string) (agent.HistoryPage, error) {
	clientID = ownedClientID(clientID)
	if live, found := app.agents.FindBySessionRef(taskID, sessionRef); found {
		owner, _ := app.sessionOwner("agent", taskID, live.ID)
		if owner != clientID {
			return agent.HistoryPage{}, remote.NewError(403, "session_not_owned", "该会话属于其它设备，需要先转移所有权")
		}
	}
	_, directory, _, err := app.taskOperationContext(taskID)
	if err != nil {
		return agent.HistoryPage{}, err
	}
	return agent.ReadExternalHistory(directory, agentKind, sessionRef, cursor)
}

// getAgentSessionAs 校验归属后返回代理会话信息。
func (app *App) getAgentSessionAs(clientID, taskID, sessionID string) (agent.SessionInfo, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return agent.SessionInfo{}, err
	}
	info, found := app.agents.Get(taskID, sessionID)
	if !found {
		return agent.SessionInfo{}, fmt.Errorf("代理会话不存在")
	}
	return info, nil
}

// sendAgentMessageAs 校验归属后发送用户消息。
func (app *App) sendAgentMessageAs(clientID, taskID, sessionID string, parts []agent.InputPart) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.Send(taskID, sessionID, parts)
}

// planAgentTruncateAs 校验归属后返回消息截断计划。
func (app *App) planAgentTruncateAs(clientID, taskID, sessionID, messageID string) (agent.TruncatePlan, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return agent.TruncatePlan{}, err
	}
	return app.agents.PlanTruncate(taskID, sessionID, messageID)
}

// truncateAgentChatAs 校验归属后截断会话消息。
func (app *App) truncateAgentChatAs(clientID, taskID, sessionID, messageID string) (agent.HistoryPage, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return agent.HistoryPage{}, err
	}
	return app.agents.Truncate(taskID, sessionID, messageID)
}

// validateAgentMessageAttachmentsAs 校验归属后检查附件是否仍可用。
func (app *App) validateAgentMessageAttachmentsAs(clientID, taskID, sessionID string, attachmentIDs []string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.ValidateAttachments(taskID, sessionID, attachmentIDs)
}

// steerAgentMessageAs 校验归属后向执行中的回合附加消息。
func (app *App) steerAgentMessageAs(clientID, taskID, sessionID string, parts []agent.InputPart) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.Steer(taskID, sessionID, parts)
}

// interruptAgentTurnAs 校验归属后中断当前回合。
func (app *App) interruptAgentTurnAs(clientID, taskID, sessionID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.Interrupt(taskID, sessionID)
}

// setAgentPermissionModeAs 校验归属后切换会话权限模式。
func (app *App) setAgentPermissionModeAs(clientID, taskID, sessionID, mode string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	info, found := app.agents.Get(taskID, sessionID)
	if !found {
		return fmt.Errorf("代理会话不存在")
	}
	parsed := settings.AgentChatPermissionMode(mode)
	if !settings.AgentChatPermissionModeSupported(info.Agent, parsed) {
		return fmt.Errorf("不支持的代理权限模式: %q", mode)
	}
	return app.agents.SetMode(taskID, sessionID, parsed)
}

// setAgentModelAs 校验归属后切换模型并保存偏好。
func (app *App) setAgentModelAs(clientID, taskID, sessionID, model string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	before, _ := app.agents.Get(taskID, sessionID)
	if err := app.agents.SetModel(taskID, sessionID, model); err != nil {
		return err
	}
	info, found := app.agents.Get(taskID, sessionID)
	if !found {
		return nil
	}
	if info.Model != "" {
		_ = app.repository.SaveAgentModelPreference(info.Agent, info.Model)
	}
	if before.Effort != "" && info.Effort == "" {
		_ = app.repository.SaveAgentEffortPreference(info.Agent, "")
	}
	return nil
}

// setAgentEffortAs 校验归属后切换思考等级并保存偏好。
func (app *App) setAgentEffortAs(clientID, taskID, sessionID, effort string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	if err := app.agents.SetEffort(taskID, sessionID, effort); err != nil {
		return err
	}
	info, found := app.agents.Get(taskID, sessionID)
	if !found {
		return nil
	}
	_ = app.repository.SaveAgentEffortPreference(info.Agent, info.Effort)
	return nil
}

// respondAgentApprovalAs 校验归属后处理审批请求。
func (app *App) respondAgentApprovalAs(clientID, taskID, sessionID, requestID, decision string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.RespondApproval(taskID, sessionID, requestID, agent.ApprovalDecision(decision))
}

// answerAgentQuestionAs 校验归属后回答代理提问。
func (app *App) answerAgentQuestionAs(clientID, taskID, sessionID, requestID string, answers []agent.QuestionAnswer) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.AnswerQuestion(taskID, sessionID, requestID, answers)
}

// closeAgentChatAs 校验归属后关闭代理会话并清理归属记录。
func (app *App) closeAgentChatAs(clientID, taskID, sessionID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	if err := app.agents.Close(taskID, sessionID); err != nil {
		return err
	}
	app.deleteSessionOwner("agent", taskID, sessionID)
	app.publishSessionCatalogEvent()
	return nil
}

// addAgentAttachmentPathsAs 校验归属后从服务器路径添加附件。
func (app *App) addAgentAttachmentPathsAs(clientID, taskID, sessionID string, paths []string) ([]agent.Attachment, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return nil, err
	}
	return app.agents.AddAttachments(taskID, sessionID, paths)
}

// addAgentAttachmentDataAs 校验归属后从上传数据添加附件。
func (app *App) addAgentAttachmentDataAs(clientID, taskID, sessionID, name, mediaType, data string) ([]agent.Attachment, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return nil, err
	}
	return app.agents.AddAttachmentData(taskID, sessionID, name, mediaType, data)
}

// removeAgentAttachmentAs 校验归属后移除附件。
func (app *App) removeAgentAttachmentAs(clientID, taskID, sessionID, attachmentID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.RemoveAttachment(taskID, sessionID, attachmentID)
}

// compactAgentChatAs 校验归属后压缩代理会话，instruction 为可选压缩说明。
func (app *App) compactAgentChatAs(clientID, taskID, sessionID, instruction string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.Compact(taskID, sessionID, instruction)
}

// stopAgentChatBackgroundTaskAs 校验归属后停止后台任务。
func (app *App) stopAgentChatBackgroundTaskAs(clientID, taskID, sessionID, backgroundTaskID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.StopTask(taskID, sessionID, backgroundTaskID)
}

// agentCatalogEvent 判断代理事件是否需要刷新跨端会话目录。
func agentCatalogEvent(eventType string) bool {
	switch eventType {
	case agent.EventSessionReady, agent.EventSessionState, agent.EventSessionTitle,
		agent.EventTurnStarted, agent.EventTurnCompleted, agent.EventApprovalRequested,
		agent.EventApprovalResolved, agent.EventQuestionRequested, agent.EventQuestionAnswered,
		agent.EventElicitation, agent.EventElicitationDone,
		agent.EventExited, agent.EventCommandsUpdated, agent.EventError:
		return true
	default:
		return false
	}
}

// rewindAgentChatFilesAs 校验归属后还原 Claude 会话文件。
func (app *App) rewindAgentChatFilesAs(clientID, taskID, sessionID, messageID string) (agent.RewindFilesResult, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return agent.RewindFilesResult{}, err
	}
	return app.agents.RewindFiles(taskID, sessionID, messageID)
}

// refreshAgentChatMCPAs 校验归属后刷新 MCP 服务状态。
func (app *App) refreshAgentChatMCPAs(clientID, taskID, sessionID string) ([]agent.MCPServerStatus, error) {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return nil, err
	}
	return app.agents.RefreshMCP(taskID, sessionID)
}

// respondAgentChatElicitationAs 校验归属后响应 MCP 授权请求。
func (app *App) respondAgentChatElicitationAs(clientID, taskID, sessionID, requestID, action string, content map[string]any) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	err := app.agents.RespondElicitation(taskID, sessionID, requestID, action, content)
	if err != nil && strings.Contains(err.Error(), "授权请求不存在") {
		return remote.NewError(404, "not_found", err.Error())
	}
	return err
}

// startAgentChatReviewAs 校验归属后启动 Codex 代码审查。
func (app *App) startAgentChatReviewAs(clientID, taskID, sessionID string, target agent.ReviewTarget) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.StartReview(taskID, sessionID, target)
}

// renameAgentChatAs 校验归属后重命名 Codex 会话。
func (app *App) renameAgentChatAs(clientID, taskID, sessionID, name string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.RenameThread(taskID, sessionID, name)
}

// archiveAgentChatAs 校验归属后归档 Codex 会话并清理归属记录。
func (app *App) archiveAgentChatAs(clientID, taskID, sessionID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	if err := app.agents.ArchiveThread(taskID, sessionID); err != nil {
		return err
	}
	app.deleteSessionOwner("agent", taskID, sessionID)
	app.publishSessionCatalogEvent()
	return nil
}

// deleteAgentChatAs 校验归属后删除 Codex 会话并清理归属记录。
func (app *App) deleteAgentChatAs(clientID, taskID, sessionID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	if err := app.agents.DeleteThread(taskID, sessionID); err != nil {
		return err
	}
	app.deleteSessionOwner("agent", taskID, sessionID)
	app.publishSessionCatalogEvent()
	return nil
}

// setAgentChatGoalAs 校验归属后设置 Codex 会话目标。
func (app *App) setAgentChatGoalAs(clientID, taskID, sessionID, objective string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.SetGoal(taskID, sessionID, objective)
}

// clearAgentChatGoalAs 校验归属后清除 Codex 会话目标。
func (app *App) clearAgentChatGoalAs(clientID, taskID, sessionID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.ClearGoal(taskID, sessionID)
}

// refreshAgentChatSkillsAs 校验归属后刷新 Codex 技能列表。
func (app *App) refreshAgentChatSkillsAs(clientID, taskID, sessionID string) error {
	if err := app.ensureSessionOwner("agent", taskID, sessionID, clientID); err != nil {
		return err
	}
	return app.agents.RefreshSkills(taskID, sessionID)
}
