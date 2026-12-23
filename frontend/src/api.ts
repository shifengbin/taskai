import {
  ClearSelectedTerminal,
  CloseTerminal,
	CreateTask,
	CreateTaskWithExtraInfo,
	CreateTaskWithExtraInfoAndLifecycleChains,
	CreateTaskWithExtraInfoAndTemplateFields,
	CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains,
	CopyLifecycleCommandChain,
	CopyLifecyclePreset,
	CreateCommandTerminal,
	CreateTerminal,
	DeleteTasks,
	DetectShells,
	ExecuteTaskMenuCommand,
	FinishTask,
	GetGitLabImportDefaults,
	GetSettings,
	GetUpdateState,
	GetLifecycleCommandInput,
	ImportGitLabProjects,
	DeleteExtraInfoCatalogue,
	DeleteExtraInfo,
	DeleteExtraInfoTemplate,
	DeleteLifecycleCommand,
	DeleteLifecycleCommandChain,
	DeleteLifecyclePreset,
	DeleteQuickInput,
  HasRunningTasks,
	HasTaskGitWorkspace,
	ListTasks,
	ListAgentSessionHistory,
	ListExtraInfoCatalogues,
	ListExtraInfos,
	ListExtraInfoTemplates,
	ListGitLabProjects,
	ListLifecycleCommandChains,
	ListLifecycleCommands,
	ListLifecyclePresets,
	ListQuickInputs,
	ListTaskGitRepositories,
	ListTerminalFonts,
	OpenTaskFolder,
	OpenUpdateReleasePage,
	PrepareQuit,
	LaunchDownloadedUpdate,
	PublishTaskGitRepository,
	ReorderTasks,
	ReorderQuickInputs,
	ReportTerminalTitleActivity,
	ReportTerminalVisualActivity,
  ResizeTerminal,
  RunTaskCommand,
	SaveSettings,
	SaveExtraInfoCatalogue,
	SaveExtraInfo,
	SaveExtraInfoTemplate,
	SaveGitLabImportDefaults,
	SaveLifecycleCommand,
	SaveLifecycleCommandChain,
	SaveLifecyclePreset,
	SaveQuickInput,
	SaveDefaultLifecyclePreset,
	SelectTerminal,
	SetTaskShelved,
	StartTask,
	StartUpdateDownload,
	SyncTaskGitRepository,
	CommitTaskGitRepository,
	RetryTaskLifecycleCommandChain,
	UpdateTask,
	UpdateTaskWithExtraInfo,
	UpdateTaskWithExtraInfoAndLifecycleChains,
	UpdateTaskWithExtraInfoAndTemplateFields,
	UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains,
  WriteTerminal,
  WriteTerminalFilePaths,
	AddAgentAttachmentPaths,
	AddAgentAttachmentData,
	AnswerAgentQuestion,
	AskAgentSideQuestion,
	CheckAgentAttachmentPaths,
	CloseAgentChat,
	CompactAgentChat,
	ForkAgentChat,
	GetAgentChatBackgroundBaseURL,
	GetAgentSession,
	InterruptAgentTurn,
	RemoveAgentAttachment,
	RespondAgentApproval,
	SelectAgentAttachments,
	SelectAgentChatBackground,
	SendAgentMessage,
	SetAgentPermissionMode,
	SetAgentModel,
	SetAgentEffort,
	StartAgentChat,
	SteerAgentMessage,
	ReadAgentSessionHistory,
	ResumeAgentChat,
	PlanAgentTruncate,
	TruncateAgentChat,
	ValidateAgentMessageAttachments,
	GetRemoteAccessState,
	SetRemoteAccessPassword,
	BeginRemoteAccessTOTPBinding,
	ConfirmRemoteAccessTOTPBinding,
	DeleteRemoteAccessTOTPBinding,
	RevokeRemoteAccessDevice,
	RevokeAllRemoteAccessDevices,
	TestRemoteAccessOrigin,
	ListSessionCatalog,
	TransferSessionOwnership,
	GetTerminalSnapshot,
	GetAgentSessionSnapshot,
	ListServerDirectories,
} from '../wailsjs/go/main/App'
import {agent as agentModel} from '../wailsjs/go/models'
import {settings as settingsModel} from '../wailsjs/go/models'
import {task as taskModel} from '../wailsjs/go/models'
import {quickinput as quickInputModel} from '../wailsjs/go/models'
import {gitlab as gitLabModel} from '../wailsjs/go/models'
import {EventsOff, EventsOn, Quit} from '../wailsjs/runtime/runtime'
import type {AgentChatPermissionMode, AgentKind, ExtraInfo, ExtraInfoTemplate, GitLabCloneURLMode, GitLabConnectionDefaults, GitLabImportResult, GitLabProject, GitLabProjectListResult, LifecycleCommand, LifecycleCommandChain, LifecycleHook, LifecyclePreset, QuickInput, RealtimeStatusEvent, SettingsRecord, TaskExtraInfo, TaskGitRepository, TaskMenuCommandResult, TaskRecord, TaskTemplateValues, TerminalEvent, TerminalFontCandidate, TerminalRecord, UpdateState} from './types'
import type {AgentAttachment, AgentAttachmentPathCheck, AgentEvent, AgentHistoryPage, AgentHistorySummary, AgentInputPart, AgentQuestionAnswer, AgentSessionInfo, AgentSideQuestionHistory, AgentTruncatePlan} from './agent-chat'
import {normalizeTerminalTheme} from './terminal-theme'
import {getRemoteConnectionState, isRemoteMode, remoteInvoke, remoteLogin, remoteLogout, setRemoteAuthFailureListener, subscribeRemoteConnection, subscribeRemoteEvent, type RemoteConnectionState} from './transport'
import type {AgentSessionSnapshot, RemoteAccessState, RemoteTOTPBinding, ServerDirectoryListing, SessionCatalogEntry, TerminalSnapshot} from './remote-types'

// call 按当前运行环境调用本地 Wails 绑定或远程白名单 RPC。
function call<T>(method: string, args: unknown[], local: () => T | Promise<T>): Promise<T> {
  if (isRemoteMode()) {
    return remoteInvoke(method, args) as Promise<T>
  }
  try {
    return Promise.resolve(local())
  } catch (error) {
    return Promise.reject(error)
  }
}

// rejectRemoteUnsupported 拒绝在远程客户端执行桌面专属操作。
function rejectRemoteUnsupported<T>(message: string): Promise<T> {
  return Promise.reject(new Error(message))
}

// onEvent 订阅本地 Wails 事件或远程 WebSocket 事件。
function onEvent<T>(name: string, listener: (payload: T) => void): () => void {
  if (isRemoteMode()) {
    return subscribeRemoteEvent(name, listener as (data: unknown) => void)
  }
  EventsOn(name, listener)
  return () => EventsOff(name)
}

export const api = {
  createTask: (title: string, description: string, color: string) => call('CreateTask', [title, description, color], () => CreateTask(title, description, color) as Promise<TaskRecord>),
	createTaskWithExtraInfo: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[]) => call('CreateTaskWithExtraInfo', [title, description, color, extraInfo], () => CreateTaskWithExtraInfo(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item))) as Promise<TaskRecord>),
	createTaskWithExtraInfoAndLifecycleChains: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[], chains: Partial<Record<LifecycleHook, string>>) => call('CreateTaskWithExtraInfoAndLifecycleChains', [title, description, color, extraInfo, chains], () => CreateTaskWithExtraInfoAndLifecycleChains(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), chains) as Promise<TaskRecord>),
	createTaskWithExtraInfoAndTemplateFields: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues) => call('CreateTaskWithExtraInfoAndTemplateFields', [title, description, color, extraInfo, templateFields], () => CreateTaskWithExtraInfoAndTemplateFields(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields) as Promise<TaskRecord>),
	createTaskWithExtraInfoTemplateFieldsAndLifecycleChains: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues, chains: Partial<Record<LifecycleHook, string>>) => call('CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains', [title, description, color, extraInfo, templateFields, chains], () => CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields, chains) as Promise<TaskRecord>),
  updateTask: (taskID: string, title: string, description: string, color: string) => call('UpdateTask', [taskID, title, description, color], () => UpdateTask(taskID, title, description, color) as Promise<TaskRecord>),
	updateTaskWithExtraInfo: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[]) => call('UpdateTaskWithExtraInfo', [taskID, title, description, color, extraInfo], () => UpdateTaskWithExtraInfo(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item))) as Promise<TaskRecord>),
	updateTaskWithExtraInfoAndLifecycleChains: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[], chains: Partial<Record<LifecycleHook, string>>) => call('UpdateTaskWithExtraInfoAndLifecycleChains', [taskID, title, description, color, extraInfo, chains], () => UpdateTaskWithExtraInfoAndLifecycleChains(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), chains) as Promise<TaskRecord>),
	updateTaskWithExtraInfoAndTemplateFields: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues) => call('UpdateTaskWithExtraInfoAndTemplateFields', [taskID, title, description, color, extraInfo, templateFields], () => UpdateTaskWithExtraInfoAndTemplateFields(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields) as Promise<TaskRecord>),
	updateTaskWithExtraInfoTemplateFieldsAndLifecycleChains: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues, chains: Partial<Record<LifecycleHook, string>>) => call('UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains', [taskID, title, description, color, extraInfo, templateFields, chains], () => UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields, chains) as Promise<TaskRecord>),
  listTasks: () => call('ListTasks', [], () => ListTasks() as Promise<TaskRecord[]>).then((tasks) => Array.isArray(tasks) ? tasks : []),
	deleteTasks: (taskIDs: string[]) => call('DeleteTasks', [taskIDs], () => DeleteTasks(taskIDs) as Promise<TaskRecord[]>),
	listExtraInfoTemplates: async () => {
		if (isRemoteMode()) {
			const templates = await remoteInvoke('ListExtraInfoTemplates', [])
			return Array.isArray(templates) ? templates as ExtraInfoTemplate[] : []
		}
		const templates = await ListExtraInfoTemplates()
		return Array.isArray(templates) ? templates as unknown as ExtraInfoTemplate[] : []
	},
	listExtraInfoCatalogues: async () => {
		if (isRemoteMode()) {
			const catalogues = await remoteInvoke('ListExtraInfoCatalogues', [])
			return Array.isArray(catalogues) ? catalogues as string[] : []
		}
		const catalogues = await ListExtraInfoCatalogues()
		return Array.isArray(catalogues) ? catalogues as string[] : []
	},
	saveExtraInfoCatalogue: (name: string) => call('SaveExtraInfoCatalogue', [name], () => SaveExtraInfoCatalogue(name)),
	deleteExtraInfoCatalogue: (name: string) => call('DeleteExtraInfoCatalogue', [name], () => DeleteExtraInfoCatalogue(name)),
	saveExtraInfoTemplate: (template: ExtraInfoTemplate) => call('SaveExtraInfoTemplate', [template], () => SaveExtraInfoTemplate(taskModel.ExtraInfoTemplate.createFrom(template)) as unknown as Promise<ExtraInfoTemplate>),
	deleteExtraInfoTemplate: (templateID: string) => call('DeleteExtraInfoTemplate', [templateID], () => DeleteExtraInfoTemplate(templateID)),
	listExtraInfos: async () => {
		if (isRemoteMode()) {
			const infos = await remoteInvoke('ListExtraInfos', [])
			return Array.isArray(infos) ? infos as ExtraInfo[] : []
		}
		const infos = await ListExtraInfos()
		return Array.isArray(infos) ? infos as ExtraInfo[] : []
	},
	saveExtraInfo: (info: ExtraInfo) => call('SaveExtraInfo', [info], () => SaveExtraInfo(taskModel.ExtraInfo.createFrom(info)) as unknown as Promise<ExtraInfo>),
	deleteExtraInfo: (infoID: string) => call('DeleteExtraInfo', [infoID], () => DeleteExtraInfo(infoID)),
	getGitLabImportDefaults: () => call('GetGitLabImportDefaults', [], () => GetGitLabImportDefaults() as unknown as Promise<GitLabConnectionDefaults>),
	saveGitLabImportDefaults: (address: string, username: string, token: string) => call('SaveGitLabImportDefaults', [address, username, token], () => SaveGitLabImportDefaults(address, username, token)),
	listGitLabProjects: (address: string, username: string, token: string) => call('ListGitLabProjects', [address, username, token], () => ListGitLabProjects(address, username, token) as unknown as Promise<GitLabProjectListResult>),
	importGitLabProjects: (projects: GitLabProject[], mode: GitLabCloneURLMode) => call('ImportGitLabProjects', [projects, mode], () => ImportGitLabProjects(projects.map((project) => gitLabModel.Project.createFrom(project)), mode) as unknown as Promise<GitLabImportResult>),
	listQuickInputs: async () => {
		if (isRemoteMode()) {
			const inputs = await remoteInvoke('ListQuickInputs', [])
			return Array.isArray(inputs) ? inputs as QuickInput[] : []
		}
		const inputs = await ListQuickInputs()
		return Array.isArray(inputs) ? inputs as unknown as QuickInput[] : []
	},
	listTaskGitRepositories: async (taskID: string) => {
		if (isRemoteMode()) {
			const repositories = await remoteInvoke('ListTaskGitRepositories', [taskID])
			return Array.isArray(repositories) ? repositories as TaskGitRepository[] : []
		}
		const repositories = await ListTaskGitRepositories(taskID)
		return Array.isArray(repositories) ? repositories as unknown as TaskGitRepository[] : []
	},
	hasTaskGitWorkspace: (taskID: string) => call('HasTaskGitWorkspace', [taskID], () => HasTaskGitWorkspace(taskID)),
	commitTaskGitRepository: (taskID: string, repositoryPath: string, message: string) => call('CommitTaskGitRepository', [taskID, repositoryPath, message], () => CommitTaskGitRepository(taskID, repositoryPath, message) as unknown as Promise<TaskGitRepository>),
	publishTaskGitRepository: (taskID: string, repositoryPath: string) => call('PublishTaskGitRepository', [taskID, repositoryPath], () => PublishTaskGitRepository(taskID, repositoryPath) as unknown as Promise<TaskGitRepository>),
	syncTaskGitRepository: (taskID: string, repositoryPath: string) => call('SyncTaskGitRepository', [taskID, repositoryPath], () => SyncTaskGitRepository(taskID, repositoryPath) as unknown as Promise<TaskGitRepository>),
	saveQuickInput: (input: QuickInput) => call('SaveQuickInput', [input], () => SaveQuickInput(quickInputModel.QuickInput.createFrom(input)) as unknown as Promise<QuickInput>),
	deleteQuickInput: (inputID: string) => call('DeleteQuickInput', [inputID], () => DeleteQuickInput(inputID)),
	reorderQuickInputs: (inputIDs: string[]) => call('ReorderQuickInputs', [inputIDs], () => ReorderQuickInputs(inputIDs) as unknown as Promise<QuickInput[]>),
	listLifecycleCommands: async () => {
		if (isRemoteMode()) {
			const commands = await remoteInvoke('ListLifecycleCommands', [])
			return Array.isArray(commands) ? commands as LifecycleCommand[] : []
		}
		const commands = await ListLifecycleCommands()
		return Array.isArray(commands) ? commands as LifecycleCommand[] : []
	},
	saveLifecycleCommand: (command: LifecycleCommand) => call('SaveLifecycleCommand', [command], () => SaveLifecycleCommand(command) as Promise<LifecycleCommand>),
	deleteLifecycleCommand: (commandID: string) => call('DeleteLifecycleCommand', [commandID], () => DeleteLifecycleCommand(commandID)),
	listLifecycleCommandChains: async () => {
		if (isRemoteMode()) {
			const chains = await remoteInvoke('ListLifecycleCommandChains', [])
			return Array.isArray(chains) ? chains as LifecycleCommandChain[] : []
		}
		const chains = await ListLifecycleCommandChains()
		return Array.isArray(chains) ? chains as LifecycleCommandChain[] : []
	},
	saveLifecycleCommandChain: (chain: LifecycleCommandChain) => call('SaveLifecycleCommandChain', [chain], () => SaveLifecycleCommandChain(settingsModel.LifecycleCommandChain.createFrom(chain)) as Promise<LifecycleCommandChain>),
	copyLifecycleCommandChain: (chainID: string) => call('CopyLifecycleCommandChain', [chainID], () => CopyLifecycleCommandChain(chainID) as Promise<LifecycleCommandChain>),
	deleteLifecycleCommandChain: (chainID: string) => call('DeleteLifecycleCommandChain', [chainID], () => DeleteLifecycleCommandChain(chainID)),
	listLifecyclePresets: async () => {
		if (isRemoteMode()) {
			const presets = await remoteInvoke('ListLifecyclePresets', [])
			return Array.isArray(presets) ? presets as LifecyclePreset[] : []
		}
		const presets = await ListLifecyclePresets()
		return Array.isArray(presets) ? presets as LifecyclePreset[] : []
	},
	saveLifecyclePreset: (preset: LifecyclePreset) => call('SaveLifecyclePreset', [preset], () => SaveLifecyclePreset(settingsModel.LifecyclePreset.createFrom(preset)) as Promise<LifecyclePreset>),
	copyLifecyclePreset: (presetID: string) => call('CopyLifecyclePreset', [presetID], () => CopyLifecyclePreset(presetID) as Promise<LifecyclePreset>),
	deleteLifecyclePreset: (presetID: string) => call('DeleteLifecyclePreset', [presetID], () => DeleteLifecyclePreset(presetID)),
	saveDefaultLifecyclePreset: (presetID: string) => call('SaveDefaultLifecyclePreset', [presetID], () => SaveDefaultLifecyclePreset(presetID) as Promise<SettingsRecord>),
	reorderTasks: (status: TaskRecord['status'], taskIDs: string[]) => call('ReorderTasks', [status, taskIDs], () => ReorderTasks(status, taskIDs) as Promise<TaskRecord[]>),
	setTaskShelved: (taskID: string, shelved: boolean) => call('SetTaskShelved', [taskID, shelved], () => SetTaskShelved(taskID, shelved) as Promise<TaskRecord[]>),
	startTask: (taskID: string) => call('StartTask', [taskID], () => StartTask(taskID) as Promise<TaskRecord>),
	retryTaskLifecycleCommandChain: (taskID: string) => call('RetryTaskLifecycleCommandChain', [taskID], () => RetryTaskLifecycleCommandChain(taskID) as Promise<TaskRecord>),
  finishTask: (taskID: string) => call('FinishTask', [taskID], () => FinishTask(taskID) as Promise<TaskRecord>),
	getSettings: () => call('GetSettings', [], () => GetSettings() as Promise<SettingsRecord>),
	listTerminalFonts: async () => {
		if (isRemoteMode()) {
			const candidates = await remoteInvoke('ListTerminalFonts', [])
			return Array.isArray(candidates) ? candidates as TerminalFontCandidate[] : []
		}
		const candidates = await ListTerminalFonts()
		return Array.isArray(candidates) ? candidates as unknown as TerminalFontCandidate[] : []
	},
	getLifecycleCommandInput: (taskID: string) => call('GetLifecycleCommandInput', [taskID], () => GetLifecycleCommandInput(taskID)),
	saveSettings: (settings: SettingsRecord) => {
		const payload = settingsModel.Settings.createFrom({...settings, terminalTheme: normalizeTerminalTheme(settings.terminalTheme)})
		delete (payload as {lifecycleCommands?: unknown}).lifecycleCommands
		delete (payload as {lifecycleChains?: unknown}).lifecycleChains
		delete (payload as {lifecyclePresets?: unknown}).lifecyclePresets
		delete (payload as {defaultLifecyclePresetId?: unknown}).defaultLifecyclePresetId
		if (settings.taskTemplates !== undefined) {
			Object.assign(payload, {
				taskTemplates: settings.taskTemplates,
				activeTaskTemplateId: settings.activeTaskTemplateId ?? '',
			})
		} else {
			delete (payload as {taskTemplates?: unknown}).taskTemplates
			delete (payload as {activeTaskTemplateId?: unknown}).activeTaskTemplateId
		}
		return call('SaveSettings', [payload], () => SaveSettings(payload) as Promise<SettingsRecord>)
	},
	detectShells: () => call('DetectShells', [], () => DetectShells() as Promise<string[]>),
	getUpdateState: () => call('GetUpdateState', [], () => GetUpdateState() as Promise<UpdateState>),
	startUpdateDownload: () => isRemoteMode() ? rejectRemoteUnsupported<void>('桌面程序更新只能在 PC 上操作') : StartUpdateDownload(),
	openUpdateReleasePage: () => isRemoteMode() ? rejectRemoteUnsupported<void>('桌面程序更新只能在 PC 上操作') : OpenUpdateReleasePage(),
	launchDownloadedUpdate: () => isRemoteMode() ? rejectRemoteUnsupported<void>('桌面程序更新只能在 PC 上操作') : LaunchDownloadedUpdate(),
  createTerminal: (taskID: string, columns: number, rows: number) => call('CreateTerminal', [taskID, columns, rows], () => CreateTerminal(taskID, columns, rows) as Promise<TerminalRecord>),
  createCommandTerminal: (taskID: string, command: string, arguments_: string[], columns: number, rows: number) => call('CreateCommandTerminal', [taskID, command, arguments_, columns, rows], () => CreateCommandTerminal(taskID, command, arguments_, columns, rows) as Promise<TerminalRecord>),
	executeTaskMenuCommand: (taskID: string, itemID: string, columns: number, rows: number) => call('ExecuteTaskMenuCommand', [taskID, itemID, columns, rows], () => ExecuteTaskMenuCommand(taskID, itemID, columns, rows) as Promise<TaskMenuCommandResult>),
	startAgentChat: (taskID: string, agent: AgentKind, command = '') => call('StartAgentChat', [taskID, agent, command], () => StartAgentChat(taskID, agent, command) as Promise<AgentSessionInfo>),
	resumeAgentChat: (taskID: string, agent: AgentKind, sessionRef: string, command = '') => call('ResumeAgentChat', [taskID, agent, sessionRef, command], () => ResumeAgentChat(taskID, agent, sessionRef, command) as Promise<AgentSessionInfo>),
	listAgentSessionHistory: (taskID: string) => call('ListAgentSessionHistory', [taskID], () => ListAgentSessionHistory(taskID) as Promise<AgentHistorySummary[]>),
	readAgentSessionHistory: (taskID: string, agent: AgentKind, sessionRef: string, cursor = '') => call('ReadAgentSessionHistory', [taskID, agent, sessionRef, cursor], () => ReadAgentSessionHistory(taskID, agent, sessionRef, cursor) as Promise<AgentHistoryPage>),
	checkAgentAttachmentPaths: (paths: string[]) => isRemoteMode() ? Promise.resolve([]) : CheckAgentAttachmentPaths(paths) as Promise<AgentAttachmentPathCheck[]>,
	getAgentSession: (taskID: string, sessionID: string) => call('GetAgentSession', [taskID, sessionID], () => GetAgentSession(taskID, sessionID) as Promise<AgentSessionInfo>),
	sendAgentMessage: (taskID: string, sessionID: string, parts: AgentInputPart[]) => call('SendAgentMessage', [taskID, sessionID, parts], () => SendAgentMessage(taskID, sessionID, parts.map((part) => agentModel.InputPart.createFrom(part)))),
	steerAgentMessage: (taskID: string, sessionID: string, parts: AgentInputPart[]) => call('SteerAgentMessage', [taskID, sessionID, parts], () => SteerAgentMessage(taskID, sessionID, parts.map((part) => agentModel.InputPart.createFrom(part)))),
	askAgentSideQuestion: (taskID: string, sessionID: string, question: string, history: AgentSideQuestionHistory[]) => call('AskAgentSideQuestion', [taskID, sessionID, question, history], () => AskAgentSideQuestion(taskID, sessionID, question, history.map((item) => agentModel.SideQuestionTurn.createFrom(item))) as Promise<string>),
	forkAgentChat: (taskID: string, sessionID: string) => call('ForkAgentChat', [taskID, sessionID], () => ForkAgentChat(taskID, sessionID) as Promise<AgentSessionInfo>),
	interruptAgentTurn: (taskID: string, sessionID: string) => call('InterruptAgentTurn', [taskID, sessionID], () => InterruptAgentTurn(taskID, sessionID)),
	setAgentPermissionMode: (taskID: string, sessionID: string, mode: AgentChatPermissionMode) => call('SetAgentPermissionMode', [taskID, sessionID, mode], () => SetAgentPermissionMode(taskID, sessionID, mode)),
	setAgentModel: (taskID: string, sessionID: string, model: string) => call('SetAgentModel', [taskID, sessionID, model], () => SetAgentModel(taskID, sessionID, model)),
	setAgentEffort: (taskID: string, sessionID: string, effort: string) => call('SetAgentEffort', [taskID, sessionID, effort], () => SetAgentEffort(taskID, sessionID, effort)),
	respondAgentApproval: (taskID: string, sessionID: string, requestID: string, decision: string) => call('RespondAgentApproval', [taskID, sessionID, requestID, decision], () => RespondAgentApproval(taskID, sessionID, requestID, decision)),
	answerAgentQuestion: (taskID: string, sessionID: string, requestID: string, answers: AgentQuestionAnswer[]) => call('AnswerAgentQuestion', [taskID, sessionID, requestID, answers], () => AnswerAgentQuestion(taskID, sessionID, requestID, answers.map((answer) => agentModel.QuestionAnswer.createFrom(answer)))),
	closeAgentChat: (taskID: string, sessionID: string) => call('CloseAgentChat', [taskID, sessionID], () => CloseAgentChat(taskID, sessionID)),
	planAgentTruncate: (taskID: string, sessionID: string, messageID: string) => call('PlanAgentTruncate', [taskID, sessionID, messageID], () => PlanAgentTruncate(taskID, sessionID, messageID) as Promise<AgentTruncatePlan>),
	truncateAgentChat: (taskID: string, sessionID: string, messageID: string) => call('TruncateAgentChat', [taskID, sessionID, messageID], () => TruncateAgentChat(taskID, sessionID, messageID) as Promise<AgentHistoryPage>),
	validateAgentMessageAttachments: (taskID: string, sessionID: string, attachmentIDs: string[]) => call('ValidateAgentMessageAttachments', [taskID, sessionID, attachmentIDs], () => ValidateAgentMessageAttachments(taskID, sessionID, attachmentIDs)),
	compactAgentChat: (taskID: string, sessionID: string) => call('CompactAgentChat', [taskID, sessionID], () => CompactAgentChat(taskID, sessionID)),
	selectAgentAttachments: async (taskID: string, sessionID: string) => isRemoteMode() ? rejectRemoteUnsupported<AgentAttachment[]>('远程客户端请使用本地文件上传') : SelectAgentAttachments(taskID, sessionID) as Promise<AgentAttachment[]>,
	selectAgentChatBackground: () => isRemoteMode() ? rejectRemoteUnsupported<string>('更换聊天背景只能在 PC 上操作') : SelectAgentChatBackground() as Promise<string>,
	getAgentChatBackgroundBaseURL: () => isRemoteMode() ? Promise.resolve('') : GetAgentChatBackgroundBaseURL() as Promise<string>,
	addAgentAttachmentPaths: async (taskID: string, sessionID: string, paths: string[]) => call('AddAgentAttachmentPaths', [taskID, sessionID, paths], () => AddAgentAttachmentPaths(taskID, sessionID, paths) as Promise<AgentAttachment[]>),
	addAgentAttachmentData: async (taskID: string, sessionID: string, name: string, mediaType: string, data: string) => call('AddAgentAttachmentData', [taskID, sessionID, name, mediaType, data], () => AddAgentAttachmentData(taskID, sessionID, name, mediaType, data) as Promise<AgentAttachment[]>),
	removeAgentAttachment: (taskID: string, sessionID: string, attachmentID: string) => call('RemoveAgentAttachment', [taskID, sessionID, attachmentID], () => RemoveAgentAttachment(taskID, sessionID, attachmentID)),
	onAgentEvent(listener: (event: AgentEvent) => void) {
		return onEvent('task-agent:event', listener)
	},
  openTaskFolder: (taskID: string) => isRemoteMode() ? rejectRemoteUnsupported<void>('打开任务文件夹只能在 PC 上操作') : OpenTaskFolder(taskID),
  runTaskCommand: (taskID: string, command: string, arguments_: string[]) => call('RunTaskCommand', [taskID, command, arguments_], () => RunTaskCommand(taskID, command, arguments_)),
  writeTerminal: (taskID: string, terminalID: string, data: string) => call('WriteTerminal', [taskID, terminalID, data], () => WriteTerminal(taskID, terminalID, data)),
  writeTerminalFilePaths: (taskID: string, terminalID: string, paths: string[]) => isRemoteMode() ? rejectRemoteUnsupported<void>('终端拖入文件路径只能在 PC 上操作') : WriteTerminalFilePaths(taskID, terminalID, paths),
  resizeTerminal: (taskID: string, terminalID: string, columns: number, rows: number) => call('ResizeTerminal', [taskID, terminalID, columns, rows], () => ResizeTerminal(taskID, terminalID, columns, rows)),
	closeTerminal: (taskID: string, terminalID: string) => call('CloseTerminal', [taskID, terminalID], () => CloseTerminal(taskID, terminalID)),
	reportTerminalTitleActivity: (taskID: string, terminalID: string) => call('ReportTerminalTitleActivity', [taskID, terminalID], () => ReportTerminalTitleActivity(taskID, terminalID)),
	reportTerminalVisualActivity: (taskID: string, terminalID: string) => call('ReportTerminalVisualActivity', [taskID, terminalID], () => ReportTerminalVisualActivity(taskID, terminalID)),
	selectTerminal: (taskID: string, terminalID: string) => call('SelectTerminal', [taskID, terminalID], () => SelectTerminal(taskID, terminalID)),
	clearSelectedTerminal: () => call('ClearSelectedTerminal', [], () => ClearSelectedTerminal()),
  hasRunningTasks: () => isRemoteMode() ? Promise.resolve(false) : HasRunningTasks(),
  prepareQuit: () => isRemoteMode() ? rejectRemoteUnsupported<void>('退出桌面应用只能在 PC 上操作') : PrepareQuit(),
  quit: () => isRemoteMode() ? remoteLogout() : Quit(),
  onTerminalEvent(listener: (event: TerminalEvent) => void) {
    return onEvent('task-terminal:event', listener)
  },
	onRealtimeStatusEvent(listener: (event: RealtimeStatusEvent) => void) {
		return onEvent('task-realtime-status:event', listener)
	},
	onRealtimeStatusError(listener: (message: string) => void) {
		return onEvent('task-realtime-status:error', listener)
	},
  onCloseRequested(listener: () => void) {
		return onEvent('application:close-requested', listener)
  },
	onTaskScriptError(listener: (message: string) => void) {
		return onEvent('task-script:error', listener)
	},
	onLifecycleEvent(listener: (task: TaskRecord) => void) {
		return onEvent('task-lifecycle:event', listener)
	},
	onUpdateState(listener: (state: UpdateState) => void) {
		return onEvent('updater:state-changed', listener)
	},
	onTaskCatalogEvent(listener: () => void) {
		return onEvent('task-catalog:event', listener)
	},
	onSessionCatalogEvent(listener: () => void) {
		return onEvent('session-catalog:event', listener)
	},
	onSessionTransferredEvent(listener: (event: SessionTransferredEvent) => void) {
		return onEvent('session-transferred:event', listener)
	},
	onReconnected(listener: () => void) {
		return onEvent('taskai:reconnected', listener)
	},
	isRemoteClient: () => isRemoteMode(),
	remoteConnectionState: () => getRemoteConnectionState(),
	onRemoteConnectionState(listener: (state: RemoteConnectionState) => void) {
		if (!isRemoteMode()) {
			return () => {}
		}
		return subscribeRemoteConnection(listener)
	},
	setRemoteAuthFailureListener,
	loginRemote: remoteLogin,
	logoutRemote: remoteLogout,
	getRemoteAccessState: () => call('GetRemoteAccessState', [], () => GetRemoteAccessState() as Promise<RemoteAccessState>),
	setRemoteAccessPassword: (newPassword: string) => call('SetRemoteAccessPassword', [newPassword], () => SetRemoteAccessPassword(newPassword)),
	beginRemoteAccessTOTPBinding: () => call('BeginRemoteAccessTOTPBinding', [], () => BeginRemoteAccessTOTPBinding() as Promise<RemoteTOTPBinding>),
	confirmRemoteAccessTOTPBinding: (code: string) => call('ConfirmRemoteAccessTOTPBinding', [code], () => ConfirmRemoteAccessTOTPBinding(code)),
	deleteRemoteAccessTOTPBinding: () => call('DeleteRemoteAccessTOTPBinding', [], () => DeleteRemoteAccessTOTPBinding()),
	revokeRemoteAccessDevice: (deviceID: string) => call('RevokeRemoteAccessDevice', [deviceID], () => RevokeRemoteAccessDevice(deviceID)),
	revokeAllRemoteAccessDevices: () => call('RevokeAllRemoteAccessDevices', [], () => RevokeAllRemoteAccessDevices()),
	testRemoteAccessOrigin: (origin: string) => call('TestRemoteAccessOrigin', [origin], () => TestRemoteAccessOrigin(origin)),
	listSessionCatalog: () => call('ListSessionCatalog', [], () => ListSessionCatalog() as Promise<SessionCatalogEntry[]>).then((entries) => Array.isArray(entries) ? entries : []),
	transferSessionOwnership: (kind: 'terminal' | 'agent', taskID: string, sessionID: string, expectedOwner: string) =>
		call('TransferSessionOwnership', [kind, taskID, sessionID, expectedOwner], () => TransferSessionOwnership(kind, taskID, sessionID, expectedOwner)),
	getTerminalSnapshot: (taskID: string, terminalID: string) => call('GetTerminalSnapshot', [taskID, terminalID], () => GetTerminalSnapshot(taskID, terminalID) as Promise<TerminalSnapshot>),
	getAgentSessionSnapshot: (taskID: string, sessionID: string) => call('GetAgentSessionSnapshot', [taskID, sessionID], () => GetAgentSessionSnapshot(taskID, sessionID) as Promise<AgentSessionSnapshot>),
	listServerDirectories: (path: string) => call('ListServerDirectories', [path], () => ListServerDirectories(path) as Promise<ServerDirectoryListing>),
}

export interface SessionTransferredEvent {
	kind: 'terminal' | 'agent'
	taskId: string
	sessionId: string
	previousOwner: string
	ownerId: string
	ownerLabel: string
}
