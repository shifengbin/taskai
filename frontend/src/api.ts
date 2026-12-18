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
} from '../wailsjs/go/main/App'
import {agent as agentModel} from '../wailsjs/go/models'
import {settings as settingsModel} from '../wailsjs/go/models'
import {task as taskModel} from '../wailsjs/go/models'
import {quickinput as quickInputModel} from '../wailsjs/go/models'
import {gitlab as gitLabModel} from '../wailsjs/go/models'
import {EventsOff, EventsOn, Quit} from '../wailsjs/runtime/runtime'

import type {AgentChatPermissionMode, AgentKind, ExtraInfo, ExtraInfoTemplate, GitLabCloneURLMode, GitLabConnectionDefaults, GitLabImportResult, GitLabProject, GitLabProjectListResult, LifecycleCommand, LifecycleCommandChain, LifecycleHook, LifecyclePreset, QuickInput, RealtimeStatusEvent, SettingsRecord, TaskExtraInfo, TaskGitRepository, TaskMenuCommandResult, TaskRecord, TaskTemplateValues, TerminalEvent, TerminalFontCandidate, TerminalRecord, UpdateState} from './types'
import type {AgentAttachment, AgentAttachmentPathCheck, AgentEvent, AgentHistoryPage, AgentHistorySummary, AgentInputPart, AgentQuestionAnswer, AgentSessionInfo, AgentSideQuestionHistory} from './agent-chat'
import {normalizeTerminalTheme} from './terminal-theme'

export const api = {
  createTask: (title: string, description: string, color: string) => CreateTask(title, description, color) as Promise<TaskRecord>,
	createTaskWithExtraInfo: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[]) => CreateTaskWithExtraInfo(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item))) as Promise<TaskRecord>,
	createTaskWithExtraInfoAndLifecycleChains: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[], chains: Partial<Record<LifecycleHook, string>>) => CreateTaskWithExtraInfoAndLifecycleChains(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), chains) as Promise<TaskRecord>,
	createTaskWithExtraInfoAndTemplateFields: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues) => CreateTaskWithExtraInfoAndTemplateFields(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields) as Promise<TaskRecord>,
	createTaskWithExtraInfoTemplateFieldsAndLifecycleChains: (title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues, chains: Partial<Record<LifecycleHook, string>>) => CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains(title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields, chains) as Promise<TaskRecord>,
  updateTask: (taskID: string, title: string, description: string, color: string) => UpdateTask(taskID, title, description, color) as Promise<TaskRecord>,
	updateTaskWithExtraInfo: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[]) => UpdateTaskWithExtraInfo(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item))) as Promise<TaskRecord>,
	updateTaskWithExtraInfoAndLifecycleChains: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[], chains: Partial<Record<LifecycleHook, string>>) => UpdateTaskWithExtraInfoAndLifecycleChains(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), chains) as Promise<TaskRecord>,
	updateTaskWithExtraInfoAndTemplateFields: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues) => UpdateTaskWithExtraInfoAndTemplateFields(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields) as Promise<TaskRecord>,
	updateTaskWithExtraInfoTemplateFieldsAndLifecycleChains: (taskID: string, title: string, description: string, color: string, extraInfo: TaskExtraInfo[], templateFields: TaskTemplateValues, chains: Partial<Record<LifecycleHook, string>>) => UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains(taskID, title, description, color, extraInfo.map((item) => taskModel.TaskExtraInfo.createFrom(item)), templateFields, chains) as Promise<TaskRecord>,
  listTasks: () => ListTasks() as Promise<TaskRecord[]>,
	deleteTasks: (taskIDs: string[]) => DeleteTasks(taskIDs) as Promise<TaskRecord[]>,
	listExtraInfoTemplates: async () => {
		const templates = await ListExtraInfoTemplates()
		return Array.isArray(templates) ? templates as unknown as ExtraInfoTemplate[] : []
	},
	listExtraInfoCatalogues: async () => {
		const catalogues = await ListExtraInfoCatalogues()
		return Array.isArray(catalogues) ? catalogues as string[] : []
	},
	saveExtraInfoCatalogue: (name: string) => SaveExtraInfoCatalogue(name),
	deleteExtraInfoCatalogue: (name: string) => DeleteExtraInfoCatalogue(name),
	saveExtraInfoTemplate: (template: ExtraInfoTemplate) => SaveExtraInfoTemplate(taskModel.ExtraInfoTemplate.createFrom(template)) as unknown as Promise<ExtraInfoTemplate>,
	deleteExtraInfoTemplate: (templateID: string) => DeleteExtraInfoTemplate(templateID),
	listExtraInfos: async () => {
		const infos = await ListExtraInfos()
		return Array.isArray(infos) ? infos as ExtraInfo[] : []
	},
	saveExtraInfo: (info: ExtraInfo) => SaveExtraInfo(taskModel.ExtraInfo.createFrom(info)) as unknown as Promise<ExtraInfo>,
	deleteExtraInfo: (infoID: string) => DeleteExtraInfo(infoID),
	getGitLabImportDefaults: () => GetGitLabImportDefaults() as unknown as Promise<GitLabConnectionDefaults>,
	saveGitLabImportDefaults: (address: string, username: string, token: string) => SaveGitLabImportDefaults(address, username, token),
	listGitLabProjects: (address: string, username: string, token: string) => ListGitLabProjects(address, username, token) as unknown as Promise<GitLabProjectListResult>,
	importGitLabProjects: (projects: GitLabProject[], mode: GitLabCloneURLMode) => ImportGitLabProjects(projects.map((project) => gitLabModel.Project.createFrom(project)), mode) as unknown as Promise<GitLabImportResult>,
	listQuickInputs: async () => {
		const inputs = await ListQuickInputs()
		return Array.isArray(inputs) ? inputs as unknown as QuickInput[] : []
	},
	listTaskGitRepositories: async (taskID: string) => {
		const repositories = await ListTaskGitRepositories(taskID)
		return Array.isArray(repositories) ? repositories as unknown as TaskGitRepository[] : []
	},
	hasTaskGitWorkspace: (taskID: string) => HasTaskGitWorkspace(taskID),
	commitTaskGitRepository: (taskID: string, repositoryPath: string, message: string) => CommitTaskGitRepository(taskID, repositoryPath, message) as unknown as Promise<TaskGitRepository>,
	publishTaskGitRepository: (taskID: string, repositoryPath: string) => PublishTaskGitRepository(taskID, repositoryPath) as unknown as Promise<TaskGitRepository>,
	syncTaskGitRepository: (taskID: string, repositoryPath: string) => SyncTaskGitRepository(taskID, repositoryPath) as unknown as Promise<TaskGitRepository>,
	saveQuickInput: (input: QuickInput) => SaveQuickInput(quickInputModel.QuickInput.createFrom(input)) as unknown as Promise<QuickInput>,
	deleteQuickInput: (inputID: string) => DeleteQuickInput(inputID),
	reorderQuickInputs: (inputIDs: string[]) => ReorderQuickInputs(inputIDs) as unknown as Promise<QuickInput[]>,
	listLifecycleCommands: async () => {
		const commands = await ListLifecycleCommands()
		return Array.isArray(commands) ? commands as LifecycleCommand[] : []
	},
	saveLifecycleCommand: (command: LifecycleCommand) => SaveLifecycleCommand(command) as Promise<LifecycleCommand>,
	deleteLifecycleCommand: (commandID: string) => DeleteLifecycleCommand(commandID),
	listLifecycleCommandChains: async () => {
		const chains = await ListLifecycleCommandChains()
		return Array.isArray(chains) ? chains as LifecycleCommandChain[] : []
	},
	saveLifecycleCommandChain: (chain: LifecycleCommandChain) => SaveLifecycleCommandChain(settingsModel.LifecycleCommandChain.createFrom(chain)) as Promise<LifecycleCommandChain>,
	copyLifecycleCommandChain: (chainID: string) => CopyLifecycleCommandChain(chainID) as Promise<LifecycleCommandChain>,
	deleteLifecycleCommandChain: (chainID: string) => DeleteLifecycleCommandChain(chainID),
	listLifecyclePresets: async () => {
		const presets = await ListLifecyclePresets()
		return Array.isArray(presets) ? presets as LifecyclePreset[] : []
	},
	saveLifecyclePreset: (preset: LifecyclePreset) => SaveLifecyclePreset(settingsModel.LifecyclePreset.createFrom(preset)) as Promise<LifecyclePreset>,
	copyLifecyclePreset: (presetID: string) => CopyLifecyclePreset(presetID) as Promise<LifecyclePreset>,
	deleteLifecyclePreset: (presetID: string) => DeleteLifecyclePreset(presetID),
	saveDefaultLifecyclePreset: (presetID: string) => SaveDefaultLifecyclePreset(presetID) as Promise<SettingsRecord>,
	reorderTasks: (status: TaskRecord['status'], taskIDs: string[]) => ReorderTasks(status, taskIDs) as Promise<TaskRecord[]>,
	setTaskShelved: (taskID: string, shelved: boolean) => SetTaskShelved(taskID, shelved) as Promise<TaskRecord[]>,
	startTask: (taskID: string) => StartTask(taskID) as Promise<TaskRecord>,
	retryTaskLifecycleCommandChain: (taskID: string) => RetryTaskLifecycleCommandChain(taskID) as Promise<TaskRecord>,
  finishTask: (taskID: string) => FinishTask(taskID) as Promise<TaskRecord>,
	getSettings: () => GetSettings() as Promise<SettingsRecord>,
	listTerminalFonts: async () => {
		const candidates = await ListTerminalFonts()
		return Array.isArray(candidates) ? candidates as unknown as TerminalFontCandidate[] : []
	},
	getLifecycleCommandInput: (taskID: string) => GetLifecycleCommandInput(taskID),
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
		return SaveSettings(payload) as Promise<SettingsRecord>
	},
	detectShells: () => DetectShells() as Promise<string[]>,
	getUpdateState: () => GetUpdateState() as Promise<UpdateState>,
	startUpdateDownload: () => StartUpdateDownload(),
	openUpdateReleasePage: () => OpenUpdateReleasePage(),
	launchDownloadedUpdate: () => LaunchDownloadedUpdate(),
  createTerminal: (taskID: string, columns: number, rows: number) => CreateTerminal(taskID, columns, rows) as Promise<TerminalRecord>,
  createCommandTerminal: (taskID: string, command: string, arguments_: string[], columns: number, rows: number) => CreateCommandTerminal(taskID, command, arguments_, columns, rows) as Promise<TerminalRecord>,
	executeTaskMenuCommand: (taskID: string, itemID: string, columns: number, rows: number) => ExecuteTaskMenuCommand(taskID, itemID, columns, rows) as Promise<TaskMenuCommandResult>,
	startAgentChat: (taskID: string, agent: AgentKind, command = '') => StartAgentChat(taskID, agent, command) as Promise<AgentSessionInfo>,
	resumeAgentChat: (taskID: string, agent: AgentKind, sessionRef: string, command = '') => ResumeAgentChat(taskID, agent, sessionRef, command) as Promise<AgentSessionInfo>,
	listAgentSessionHistory: (taskID: string) => ListAgentSessionHistory(taskID) as Promise<AgentHistorySummary[]>,
	readAgentSessionHistory: (taskID: string, agent: AgentKind, sessionRef: string, cursor = '') => ReadAgentSessionHistory(taskID, agent, sessionRef, cursor) as Promise<AgentHistoryPage>,
	checkAgentAttachmentPaths: (paths: string[]) => CheckAgentAttachmentPaths(paths) as Promise<AgentAttachmentPathCheck[]>,
	getAgentSession: (taskID: string, sessionID: string) => GetAgentSession(taskID, sessionID) as Promise<AgentSessionInfo>,
	sendAgentMessage: (taskID: string, sessionID: string, parts: AgentInputPart[]) => SendAgentMessage(taskID, sessionID, parts.map((part) => agentModel.InputPart.createFrom(part))),
	steerAgentMessage: (taskID: string, sessionID: string, parts: AgentInputPart[]) => SteerAgentMessage(taskID, sessionID, parts.map((part) => agentModel.InputPart.createFrom(part))),
	askAgentSideQuestion: (taskID: string, sessionID: string, question: string, history: AgentSideQuestionHistory[]) => AskAgentSideQuestion(taskID, sessionID, question, history.map((item) => agentModel.SideQuestionTurn.createFrom(item))) as Promise<string>,
	forkAgentChat: (taskID: string, sessionID: string) => ForkAgentChat(taskID, sessionID) as Promise<AgentSessionInfo>,
	interruptAgentTurn: (taskID: string, sessionID: string) => InterruptAgentTurn(taskID, sessionID),
	setAgentPermissionMode: (taskID: string, sessionID: string, mode: AgentChatPermissionMode) => SetAgentPermissionMode(taskID, sessionID, mode),
	setAgentModel: (taskID: string, sessionID: string, model: string) => SetAgentModel(taskID, sessionID, model),
	setAgentEffort: (taskID: string, sessionID: string, effort: string) => SetAgentEffort(taskID, sessionID, effort),
	respondAgentApproval: (taskID: string, sessionID: string, requestID: string, decision: string) => RespondAgentApproval(taskID, sessionID, requestID, decision),
	answerAgentQuestion: (taskID: string, sessionID: string, requestID: string, answers: AgentQuestionAnswer[]) => AnswerAgentQuestion(taskID, sessionID, requestID, answers.map((answer) => agentModel.QuestionAnswer.createFrom(answer))),
	closeAgentChat: (taskID: string, sessionID: string) => CloseAgentChat(taskID, sessionID),
	compactAgentChat: (taskID: string, sessionID: string) => CompactAgentChat(taskID, sessionID),
	selectAgentAttachments: async (taskID: string, sessionID: string) => SelectAgentAttachments(taskID, sessionID) as Promise<AgentAttachment[]>,
	selectAgentChatBackground: () => SelectAgentChatBackground() as Promise<string>,
	getAgentChatBackgroundBaseURL: () => GetAgentChatBackgroundBaseURL() as Promise<string>,
	addAgentAttachmentPaths: async (taskID: string, sessionID: string, paths: string[]) => AddAgentAttachmentPaths(taskID, sessionID, paths) as Promise<AgentAttachment[]>,
	addAgentAttachmentData: async (taskID: string, sessionID: string, name: string, mediaType: string, data: string) => AddAgentAttachmentData(taskID, sessionID, name, mediaType, data) as Promise<AgentAttachment[]>,
	removeAgentAttachment: (taskID: string, sessionID: string, attachmentID: string) => RemoveAgentAttachment(taskID, sessionID, attachmentID),
	onAgentEvent(listener: (event: AgentEvent) => void) {
		EventsOn('task-agent:event', listener)
		return () => EventsOff('task-agent:event')
	},
  openTaskFolder: (taskID: string) => OpenTaskFolder(taskID),
  runTaskCommand: (taskID: string, command: string, arguments_: string[]) => RunTaskCommand(taskID, command, arguments_),
  writeTerminal: (taskID: string, terminalID: string, data: string) => WriteTerminal(taskID, terminalID, data),
  writeTerminalFilePaths: (taskID: string, terminalID: string, paths: string[]) => WriteTerminalFilePaths(taskID, terminalID, paths),
  resizeTerminal: (taskID: string, terminalID: string, columns: number, rows: number) => ResizeTerminal(taskID, terminalID, columns, rows),
	closeTerminal: (taskID: string, terminalID: string) => CloseTerminal(taskID, terminalID),
	reportTerminalTitleActivity: (taskID: string, terminalID: string) => ReportTerminalTitleActivity(taskID, terminalID),
	reportTerminalVisualActivity: (taskID: string, terminalID: string) => ReportTerminalVisualActivity(taskID, terminalID),
	selectTerminal: (taskID: string, terminalID: string) => SelectTerminal(taskID, terminalID),
	clearSelectedTerminal: () => ClearSelectedTerminal(),
  hasRunningTasks: () => HasRunningTasks(),
  prepareQuit: () => PrepareQuit(),
  quit: () => Quit(),
  onTerminalEvent(listener: (event: TerminalEvent) => void) {
    EventsOn('task-terminal:event', listener)
    return () => EventsOff('task-terminal:event')
  },
	onRealtimeStatusEvent(listener: (event: RealtimeStatusEvent) => void) {
		EventsOn('task-realtime-status:event', listener)
		return () => EventsOff('task-realtime-status:event')
	},
	onRealtimeStatusError(listener: (message: string) => void) {
		EventsOn('task-realtime-status:error', listener)
		return () => EventsOff('task-realtime-status:error')
	},
  onCloseRequested(listener: () => void) {
	EventsOn('application:close-requested', listener)
	return () => EventsOff('application:close-requested')
  },
	onTaskScriptError(listener: (message: string) => void) {
		EventsOn('task-script:error', listener)
		return () => EventsOff('task-script:error')
	},
	onLifecycleEvent(listener: (task: TaskRecord) => void) {
		EventsOn('task-lifecycle:event', listener)
		return () => EventsOff('task-lifecycle:event')
	},
	onUpdateState(listener: (state: UpdateState) => void) {
		EventsOn('updater:state-changed', listener)
		return () => EventsOff('updater:state-changed')
	},
}
