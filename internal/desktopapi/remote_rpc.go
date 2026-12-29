package desktopapi

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"taskai/internal/remote"
	"taskai/internal/settings"
)

type rpcHandler func(args json.RawMessage) (any, error)

// ServerDirectoryEntry 是服务器目录浏览接口返回的目录条目。
type ServerDirectoryEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// ServerDirectoryListing 是服务器目录列表响应。
type ServerDirectoryListing struct {
	Path        string                 `json:"path"`
	Parent      string                 `json:"parent,omitempty"`
	Directories []ServerDirectoryEntry `json:"directories"`
}

// decodeRPCArgs 严格按位置解码远程调用参数。
func decodeRPCArgs(raw json.RawMessage, targets ...any) error {
	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return remote.NewError(400, "invalid_arguments", "请求参数格式不正确")
	}
	if len(items) != len(targets) {
		return remote.Errorf(400, "invalid_arguments", "请求参数数量不正确，期望 %d 个", len(targets))
	}
	for index := range targets {
		if err := json.Unmarshal(items[index], targets[index]); err != nil {
			return remote.NewError(400, "invalid_arguments", "请求参数格式不正确")
		}
	}
	return nil
}

func rpc0[R any](fn func() (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		if err := decodeRPCArgs(raw); err != nil {
			return nil, err
		}
		return fn()
	}
}

func rpc1[A any, R any](fn func(A) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		if err := decodeRPCArgs(raw, &a); err != nil {
			return nil, err
		}
		return fn(a)
	}
}

func rpc2[A, B any, R any](fn func(A, B) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		if err := decodeRPCArgs(raw, &a, &b); err != nil {
			return nil, err
		}
		return fn(a, b)
	}
}

func rpc3[A, B, C any, R any](fn func(A, B, C) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		if err := decodeRPCArgs(raw, &a, &b, &c); err != nil {
			return nil, err
		}
		return fn(a, b, c)
	}
}

func rpc4[A, B, C, D any, R any](fn func(A, B, C, D) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		if err := decodeRPCArgs(raw, &a, &b, &c, &d); err != nil {
			return nil, err
		}
		return fn(a, b, c, d)
	}
}

func rpc5[A, B, C, D, E any, R any](fn func(A, B, C, D, E) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		var e E
		if err := decodeRPCArgs(raw, &a, &b, &c, &d, &e); err != nil {
			return nil, err
		}
		return fn(a, b, c, d, e)
	}
}

func rpc6[A, B, C, D, E, F any, R any](fn func(A, B, C, D, E, F) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		var e E
		var f F
		if err := decodeRPCArgs(raw, &a, &b, &c, &d, &e, &f); err != nil {
			return nil, err
		}
		return fn(a, b, c, d, e, f)
	}
}

func rpc7[A, B, C, D, E, F, G any, R any](fn func(A, B, C, D, E, F, G) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		var e E
		var f F
		var g G
		if err := decodeRPCArgs(raw, &a, &b, &c, &d, &e, &f, &g); err != nil {
			return nil, err
		}
		return fn(a, b, c, d, e, f, g)
	}
}

func rpcVoid0(fn func() error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		if err := decodeRPCArgs(raw); err != nil {
			return nil, err
		}
		return nil, fn()
	}
}

func rpcVoid1[A any](fn func(A) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		if err := decodeRPCArgs(raw, &a); err != nil {
			return nil, err
		}
		return nil, fn(a)
	}
}

func rpcVoid2[A, B any](fn func(A, B) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		if err := decodeRPCArgs(raw, &a, &b); err != nil {
			return nil, err
		}
		return nil, fn(a, b)
	}
}

func rpcVoid3[A, B, C any](fn func(A, B, C) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		if err := decodeRPCArgs(raw, &a, &b, &c); err != nil {
			return nil, err
		}
		return nil, fn(a, b, c)
	}
}

func rpcClient0[R any](clientID string, fn func(string) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		if err := decodeRPCArgs(raw); err != nil {
			return nil, err
		}
		return fn(clientID)
	}
}

func rpcClient1[A any, R any](clientID string, fn func(string, A) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		if err := decodeRPCArgs(raw, &a); err != nil {
			return nil, err
		}
		return fn(clientID, a)
	}
}

func rpcClient2[A, B any, R any](clientID string, fn func(string, A, B) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		if err := decodeRPCArgs(raw, &a, &b); err != nil {
			return nil, err
		}
		return fn(clientID, a, b)
	}
}

func rpcClient3[A, B, C any, R any](clientID string, fn func(string, A, B, C) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		if err := decodeRPCArgs(raw, &a, &b, &c); err != nil {
			return nil, err
		}
		return fn(clientID, a, b, c)
	}
}

func rpcClient4[A, B, C, D any, R any](clientID string, fn func(string, A, B, C, D) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		if err := decodeRPCArgs(raw, &a, &b, &c, &d); err != nil {
			return nil, err
		}
		return fn(clientID, a, b, c, d)
	}
}

func rpcClient5[A, B, C, D, E any, R any](clientID string, fn func(string, A, B, C, D, E) (R, error)) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		var e E
		if err := decodeRPCArgs(raw, &a, &b, &c, &d, &e); err != nil {
			return nil, err
		}
		return fn(clientID, a, b, c, d, e)
	}
}

func rpcVoidClient0(clientID string, fn func(string) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		if err := decodeRPCArgs(raw); err != nil {
			return nil, err
		}
		return nil, fn(clientID)
	}
}

func rpcVoidClient1[A any](clientID string, fn func(string, A) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		if err := decodeRPCArgs(raw, &a); err != nil {
			return nil, err
		}
		return nil, fn(clientID, a)
	}
}

func rpcVoidClient2[A, B any](clientID string, fn func(string, A, B) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		if err := decodeRPCArgs(raw, &a, &b); err != nil {
			return nil, err
		}
		return nil, fn(clientID, a, b)
	}
}

func rpcVoidClient3[A, B, C any](clientID string, fn func(string, A, B, C) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		if err := decodeRPCArgs(raw, &a, &b, &c); err != nil {
			return nil, err
		}
		return nil, fn(clientID, a, b, c)
	}
}

func rpcVoidClient4[A, B, C, D any](clientID string, fn func(string, A, B, C, D) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		if err := decodeRPCArgs(raw, &a, &b, &c, &d); err != nil {
			return nil, err
		}
		return nil, fn(clientID, a, b, c, d)
	}
}

func rpcVoidClient5[A, B, C, D, E any](clientID string, fn func(string, A, B, C, D, E) error) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var a A
		var b B
		var c C
		var d D
		var e E
		if err := decodeRPCArgs(raw, &a, &b, &c, &d, &e); err != nil {
			return nil, err
		}
		return nil, fn(clientID, a, b, c, d, e)
	}
}

// invokeRemoteRPC 是远程服务的方法白名单调度入口。
func (app *App) invokeRemoteRPC(_ context.Context, client remote.Client, method string, args json.RawMessage) (any, error) {
	clientID := client.DeviceID
	handlers := map[string]rpcHandler{
		// 任务
		"CreateTask":                                              rpc3(app.CreateTask),
		"CreateTaskWithExtraInfo":                                 rpc4(app.CreateTaskWithExtraInfo),
		"CreateTaskWithExtraInfoAndLifecycleChains":               rpc5(app.CreateTaskWithExtraInfoAndLifecycleChains),
		"CreateTaskWithExtraInfoAndTemplateFields":                rpc5(app.CreateTaskWithExtraInfoAndTemplateFields),
		"CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains": rpc6(app.CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains),
		"UpdateTask":                                              rpc4(app.UpdateTask),
		"UpdateTaskWithExtraInfo":                                 rpc5(app.UpdateTaskWithExtraInfo),
		"UpdateTaskWithExtraInfoAndLifecycleChains":               rpc6(app.UpdateTaskWithExtraInfoAndLifecycleChains),
		"UpdateTaskWithExtraInfoAndTemplateFields":                rpc6(app.UpdateTaskWithExtraInfoAndTemplateFields),
		"UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains": rpc7(app.UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains),
		"ListTasks":                      rpc0(app.ListTasks),
		"DeleteTasks":                    rpc1(app.DeleteTasks),
		"GetLifecycleCommandInput":       rpc1(app.GetLifecycleCommandInput),
		"ReorderTasks":                   rpc2(app.ReorderTasks),
		"SetTaskShelved":                 rpc2(app.SetTaskShelved),
		"StartTask":                      rpc1(app.StartTask),
		"FinishTask":                     rpc1(app.FinishTask),
		"RetryTaskLifecycleCommandChain": rpc1(app.RetryTaskLifecycleCommandChain),
		"ListExtraInfoTemplates":         rpc0(app.ListExtraInfoTemplates),
		"ListExtraInfoCatalogues":        rpc0(app.ListExtraInfoCatalogues),
		"SaveExtraInfoCatalogue":         rpc1(app.SaveExtraInfoCatalogue),
		"DeleteExtraInfoCatalogue":       rpcVoid1(app.DeleteExtraInfoCatalogue),
		"SaveExtraInfoTemplate":          rpc1(app.SaveExtraInfoTemplate),
		"DeleteExtraInfoTemplate":        rpcVoid1(app.DeleteExtraInfoTemplate),
		"ListExtraInfos":                 rpc0(app.ListExtraInfos),
		"SaveExtraInfo":                  rpc1(app.SaveExtraInfo),
		"DeleteExtraInfo":                rpcVoid1(app.DeleteExtraInfo),
		"GetGitLabImportDefaults":        rpc0(app.GetGitLabImportDefaults),
		"SaveGitLabImportDefaults":       rpcVoid3(app.SaveGitLabImportDefaults),
		"ListGitLabProjects":             rpc3(app.ListGitLabProjects),
		"ImportGitLabProjects":           rpc2(app.ImportGitLabProjects),
		"ListQuickInputs":                rpc0(app.ListQuickInputs),
		"SaveQuickInput":                 rpc1(app.SaveQuickInput),
		"DeleteQuickInput":               rpcVoid1(app.DeleteQuickInput),
		"ReorderQuickInputs":             rpc1(app.ReorderQuickInputs),
		"ListLifecycleCommands":          rpc0(app.ListLifecycleCommands),
		"SaveLifecycleCommand":           rpc1(app.SaveLifecycleCommand),
		"DeleteLifecycleCommand":         rpcVoid1(app.DeleteLifecycleCommand),
		"ListLifecycleCommandChains":     rpc0(app.ListLifecycleCommandChains),
		"SaveLifecycleCommandChain":      rpc1(app.SaveLifecycleCommandChain),
		"CopyLifecycleCommandChain":      rpc1(app.CopyLifecycleCommandChain),
		"DeleteLifecycleCommandChain":    rpcVoid1(app.DeleteLifecycleCommandChain),
		"ListLifecyclePresets":           rpc0(app.ListLifecyclePresets),
		"SaveLifecyclePreset":            rpc1(app.SaveLifecyclePreset),
		"CopyLifecyclePreset":            rpc1(app.CopyLifecyclePreset),
		"DeleteLifecyclePreset":          rpcVoid1(app.DeleteLifecyclePreset),
		"SaveDefaultLifecyclePreset":     rpc1(app.SaveDefaultLifecyclePreset),
		"GetSettings":                    app.remoteGetSettingsHandler,
		"DetectShells":                   func(json.RawMessage) (any, error) { return app.DetectShells(), nil },
		"ListTerminalFonts":              func(json.RawMessage) (any, error) { return app.ListTerminalFonts(), nil },
		"SaveSettings":                   app.remoteSaveSettingsHandler,
		"ListTaskGitRepositories":        rpc1(app.ListTaskGitRepositories),
		"HasTaskGitWorkspace": func(raw json.RawMessage) (any, error) {
			var taskID string
			if err := decodeRPCArgs(raw, &taskID); err != nil {
				return nil, err
			}
			return app.HasTaskGitWorkspace(taskID), nil
		},
		"CommitTaskGitRepository":  rpc3(app.CommitTaskGitRepository),
		"PublishTaskGitRepository": rpc2(app.PublishTaskGitRepository),
		"SyncTaskGitRepository":    rpc2(app.SyncTaskGitRepository),
		"RunTaskCommand":           rpcVoid3(app.RunTaskCommand),
		// 终端
		"CreateTerminal":               rpcClient3(clientID, app.createTerminalAs),
		"CreateCommandTerminal":        rpcClient5(clientID, app.createCommandTerminalAs),
		"ExecuteTaskMenuCommand":       rpcClient4(clientID, app.executeTaskMenuCommandAs),
		"WriteTerminal":                rpcVoidClient3(clientID, app.writeTerminalAs),
		"ResizeTerminal":               rpcVoidClient4(clientID, app.resizeTerminalAs),
		"CloseTerminal":                rpcVoidClient2(clientID, app.closeTerminalAs),
		"ReportTerminalTitleActivity":  app.remoteBoolReportHandler(clientID, app.reportTerminalTitleActivityAs),
		"ReportTerminalVisualActivity": app.remoteBoolReportHandler(clientID, app.reportTerminalVisualActivityAs),
		"SelectTerminal":               rpcVoidClient2(clientID, app.selectTerminalAs),
		"ClearSelectedTerminal":        rpcVoidClient0(clientID, func(id string) error { app.clearSelectedTerminalAs(id); return nil }),
		"GetTerminalSnapshot":          rpcClient2(clientID, app.getTerminalSnapshotAs),
		// Agent
		"StartAgentChat":                  rpcClient3(clientID, app.startAgentChatAs),
		"ResumeAgentChat":                 rpcClient4(clientID, app.resumeAgentChatAs),
		"ListAgentSessionHistory":         rpc1(app.ListAgentSessionHistory),
		"GetAgentCatalog":                 rpc0(app.GetAgentCatalog),
		"GetAgentTimeline":                rpcClient4(clientID, app.getAgentTimelineAs),
		"GetAgentTurnSteps":               rpcClient4(clientID, app.getAgentTurnStepsAs),
		"GetAgentStepDetail":              rpcClient4(clientID, app.getAgentStepDetailAs),
		"GetAgentTurnFileChanges":         rpcClient2(clientID, app.getAgentTurnFileChangesAs),
		"SetAgentDetailWatch":             rpcVoidClient3(clientID, app.setAgentDetailWatchAs),
		"GetAgentSession":                 rpcClient2(clientID, app.getAgentSessionAs),
		"SendAgentMessage":                rpcVoidClient3(clientID, app.sendAgentMessageAs),
		"SteerAgentMessage":               rpcVoidClient3(clientID, app.steerAgentMessageAs),
		"AskAgentSideQuestion":            rpcClient4(clientID, app.askAgentSideQuestionAs),
		"ForkAgentChat":                   rpcClient2(clientID, app.forkAgentChatAs),
		"InterruptAgentTurn":              rpcVoidClient2(clientID, app.interruptAgentTurnAs),
		"SetAgentPermissionMode":          rpcVoidClient3(clientID, app.setAgentPermissionModeAs),
		"SetAgentModel":                   rpcVoidClient3(clientID, app.setAgentModelAs),
		"SetAgentEffort":                  rpcVoidClient3(clientID, app.setAgentEffortAs),
		"RespondAgentApproval":            rpcVoidClient4(clientID, app.respondAgentApprovalAs),
		"RespondPrivilegeRequest":         rpcVoidClient3(clientID, app.respondPrivilegeRequestAs),
		"AnswerAgentQuestion":             rpcVoidClient4(clientID, app.answerAgentQuestionAs),
		"CloseAgentChat":                  rpcVoidClient2(clientID, app.closeAgentChatAs),
		"PlanAgentTruncate":               rpcClient3(clientID, app.planAgentTruncateAs),
		"TruncateAgentChat":               rpcClient3(clientID, app.truncateAgentChatAs),
		"ValidateAgentMessageAttachments": rpcVoidClient3(clientID, app.validateAgentMessageAttachmentsAs),
		"AddAgentAttachmentData":          rpcClient5(clientID, app.addAgentAttachmentDataAs),
		"RemoveAgentAttachment":           rpcVoidClient3(clientID, app.removeAgentAttachmentAs),
		"CompactAgentChat":                rpcVoidClient3(clientID, app.compactAgentChatAs),
		"StopAgentChatBackgroundTask":     rpcVoidClient3(clientID, app.stopAgentChatBackgroundTaskAs),
		"RewindAgentChatFiles":            rpcClient3(clientID, app.rewindAgentChatFilesAs),
		"RefreshAgentChatMCP":             rpcClient2(clientID, app.refreshAgentChatMCPAs),
		"RespondAgentChatElicitation":     rpcVoidClient5(clientID, app.respondAgentChatElicitationAs),
		"StartAgentChatReview":            rpcVoidClient3(clientID, app.startAgentChatReviewAs),
		"RenameAgentChat":                 rpcVoidClient3(clientID, app.renameAgentChatAs),
		"ArchiveAgentChat":                rpcVoidClient2(clientID, app.archiveAgentChatAs),
		"DeleteAgentChat":                 rpcVoidClient2(clientID, app.deleteAgentChatAs),
		"SetAgentChatGoal":                rpcVoidClient3(clientID, app.setAgentChatGoalAs),
		"ClearAgentChatGoal":              rpcVoidClient2(clientID, app.clearAgentChatGoalAs),
		"RefreshAgentChatSkills":          rpcVoidClient2(clientID, app.refreshAgentChatSkillsAs),
		"ResolveAgentFileLink":            rpc2(app.resolveAgentFileLinkRemote),
		// 会话目录、所有权与服务器目录
		"ListSessionCatalog":       rpcClient0(clientID, app.listSessionCatalogAs),
		"TransferSessionOwnership": rpcVoidClient4(clientID, app.transferSessionOwnershipAs),
		"ListServerDirectories":    rpc1(app.ListServerDirectories),
	}
	handler, found := handlers[method]
	if !found {
		return nil, remote.NewError(403, "method_not_allowed", "该操作不支持远程调用")
	}
	return handler(args)
}

// remoteBoolReportHandler 适配只返回布尔值的终端活动上报方法。
func (app *App) remoteBoolReportHandler(clientID string, fn func(string, string, string) bool) rpcHandler {
	return func(raw json.RawMessage) (any, error) {
		var taskID string
		var terminalID string
		if err := decodeRPCArgs(raw, &taskID, &terminalID); err != nil {
			return nil, err
		}
		return fn(clientID, taskID, terminalID), nil
	}
}

// remoteGetSettingsHandler 返回远程共享设置，不暴露 PC 本机的显示外观和聊天背景。
func (app *App) remoteGetSettingsHandler(json.RawMessage) (any, error) {
	current, err := app.GetSettings()
	if err != nil {
		return nil, err
	}
	return resetRemoteClientAppearance(current), nil
}

// remoteSaveSettingsHandler 拒绝远程客户端修改远程访问管理字段，并保留服务端本机外观和聊天背景。
func (app *App) remoteSaveSettingsHandler(raw json.RawMessage) (any, error) {
	var next settings.Settings
	if err := decodeRPCArgs(raw, &next); err != nil {
		return nil, err
	}
	current, err := app.loadSettings()
	if err != nil {
		return nil, err
	}
	if next.RemoteAccessEnabled != current.RemoteAccessEnabled ||
		next.RemoteAccessPort != current.RemoteAccessPort ||
		strings.TrimSpace(next.RemoteAccessPublicOrigin) != current.RemoteAccessPublicOrigin {
		return nil, remote.NewError(403, "remote_settings_protected", "远程访问设置只能在本机修改")
	}
	next = preserveRemoteClientAppearance(current, next)
	saved, err := app.SaveSettings(next)
	if err != nil {
		return nil, err
	}
	return resetRemoteClientAppearance(saved), nil
}

// resetRemoteClientAppearance 把仅属于本端的显示外观和聊天背景重置为默认值。
func resetRemoteClientAppearance(current settings.Settings) settings.Settings {
	current.ColorScheme = settings.DefaultColorScheme
	current.AgentChatDisplayStyle = settings.AgentChatDisplayStyleUnset
	current.TerminalFontFamily = ""
	current.TerminalFontSize = settings.DefaultTerminalFontSize
	current.TerminalTheme = settings.DefaultTerminalTheme()
	current.AgentChatBackground = ""
	return current
}

// preserveRemoteClientAppearance 用服务端当前值覆盖远程提交的显示外观和聊天背景。
func preserveRemoteClientAppearance(current, next settings.Settings) settings.Settings {
	next.ColorScheme = current.ColorScheme
	next.AgentChatDisplayStyle = current.AgentChatDisplayStyle
	next.TerminalFontFamily = current.TerminalFontFamily
	next.TerminalFontSize = current.TerminalFontSize
	next.TerminalTheme = current.TerminalTheme
	next.AgentChatBackground = current.AgentChatBackground
	return next
}

// ListServerDirectories 列出服务器上指定目录的子目录，仅返回目录不返回文件。
func (app *App) ListServerDirectories(path string) (ServerDirectoryListing, error) {
	trimmed := strings.TrimSpace(path)
	if trimmed == "" {
		home, err := app.homeDirectory()
		if err != nil || strings.TrimSpace(home) == "" {
			return ServerDirectoryListing{}, remote.NewError(500, "home_unavailable", "无法确定服务器主目录")
		}
		trimmed = home
	}
	absolute, err := filepath.Abs(trimmed)
	if err != nil {
		return ServerDirectoryListing{}, remote.NewError(400, "invalid_directory", "目录路径不正确")
	}
	absolute = filepath.Clean(absolute)
	info, err := os.Stat(absolute)
	if err != nil {
		return ServerDirectoryListing{}, remote.NewError(404, "directory_not_found", "目录不存在或无法访问")
	}
	if !info.IsDir() {
		return ServerDirectoryListing{}, remote.NewError(400, "not_a_directory", "路径不是目录")
	}
	entries, err := os.ReadDir(absolute)
	if err != nil {
		return ServerDirectoryListing{}, remote.NewError(403, "directory_unreadable", "无法读取目录")
	}
	directories := make([]ServerDirectoryEntry, 0, len(entries))
	for _, entry := range entries {
		fullPath := filepath.Join(absolute, entry.Name())
		isDirectory := entry.IsDir()
		if !isDirectory && entry.Type()&os.ModeSymlink != 0 {
			if targetInfo, statErr := os.Stat(fullPath); statErr == nil && targetInfo.IsDir() {
				isDirectory = true
			}
		}
		if isDirectory {
			directories = append(directories, ServerDirectoryEntry{Name: entry.Name(), Path: fullPath})
		}
	}
	sort.Slice(directories, func(left, right int) bool {
		return strings.ToLower(directories[left].Name) < strings.ToLower(directories[right].Name)
	})
	parent := filepath.Dir(absolute)
	if parent == absolute {
		parent = ""
	}
	return ServerDirectoryListing{Path: absolute, Parent: parent, Directories: directories}, nil
}
