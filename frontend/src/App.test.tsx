import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {readFileSync} from 'node:fs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {loadAgentHistory, saveAgentHistory} from './agent-history'
import {saveAgentOpenState} from './agent-session-state'
import {builtinAgentCatalog} from './test/agentCatalog'

class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return Array.from(this.values.keys())[index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, String(value)) }
}

const bindings = vi.hoisted(() => ({
  ClearSelectedTerminal: vi.fn(),
  CreateTask: vi.fn(),
	CreateTaskWithExtraInfo: vi.fn(),
	CreateTaskWithExtraInfoAndLifecycleChains: vi.fn(),
	CreateTaskWithExtraInfoAndTemplateFields: vi.fn(),
	CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains: vi.fn(),
	UpdateTask: vi.fn(),
	UpdateTaskWithExtraInfo: vi.fn(),
	UpdateTaskWithExtraInfoAndLifecycleChains: vi.fn(),
	UpdateTaskWithExtraInfoAndTemplateFields: vi.fn(),
	UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains: vi.fn(),
  ListTasks: vi.fn(),
	DeleteTasks: vi.fn(),
	ListExtraInfoCatalogues: vi.fn(),
	ListExtraInfoTemplates: vi.fn(),
	ListExtraInfos: vi.fn(),
	GetGitLabImportDefaults: vi.fn(),
	SaveGitLabImportDefaults: vi.fn(),
	ListGitLabProjects: vi.fn(),
	ImportGitLabProjects: vi.fn(),
	SaveExtraInfoCatalogue: vi.fn(),
	SaveExtraInfoTemplate: vi.fn(),
	SaveExtraInfo: vi.fn(),
	DeleteExtraInfoCatalogue: vi.fn(),
	DeleteExtraInfoTemplate: vi.fn(),
	DeleteExtraInfo: vi.fn(),
	ListQuickInputs: vi.fn(),
	SaveQuickInput: vi.fn(),
	DeleteQuickInput: vi.fn(),
	ReorderQuickInputs: vi.fn(),
	ListLifecycleCommands: vi.fn(),
	SaveLifecycleCommand: vi.fn(),
	DeleteLifecycleCommand: vi.fn(),
	ListLifecycleCommandChains: vi.fn(),
	SaveLifecycleCommandChain: vi.fn(),
	CopyLifecycleCommandChain: vi.fn(),
	CopyLifecyclePreset: vi.fn(),
	GetLifecycleCommandInput: vi.fn(),
	DeleteLifecycleCommandChain: vi.fn(),
	DeleteLifecyclePreset: vi.fn(),
	ListLifecyclePresets: vi.fn(),
	ListTerminalFonts: vi.fn(),
	HasTaskGitWorkspace: vi.fn(),
	ListTaskGitRepositories: vi.fn(),
	CommitTaskGitRepository: vi.fn(),
	PublishTaskGitRepository: vi.fn(),
	SyncTaskGitRepository: vi.fn(),
	SaveLifecyclePreset: vi.fn(),
	SaveDefaultLifecyclePreset: vi.fn(),
	ReorderTasks: vi.fn(),
	SetTaskShelved: vi.fn(),
	ReportTerminalTitleActivity: vi.fn(),
	ReportTerminalVisualActivity: vi.fn(),
  StartTask: vi.fn(),
	RetryTaskLifecycleCommandChain: vi.fn(),
  FinishTask: vi.fn(),
  GetSettings: vi.fn(),
  GetUpdateState: vi.fn(),
  SaveSettings: vi.fn(),
	SelectTerminal: vi.fn(),
  DetectShells: vi.fn(),
  CreateTerminal: vi.fn(),
  CreateCommandTerminal: vi.fn(),
  ExecuteTaskMenuCommand: vi.fn(),
  ResumeAgentChat: vi.fn(),
  AskAgentSideQuestion: vi.fn(),
  ForkAgentChat: vi.fn(),
  SetAgentModel: vi.fn(),
  SetAgentEffort: vi.fn(),
  SetAgentPermissionMode: vi.fn(),
  SendAgentMessage: vi.fn(),
  ListAgentSessionHistory: vi.fn(),
  ReadAgentSessionHistory: vi.fn(),
  GetAgentCatalog: vi.fn(),
  GetAgentTimeline: vi.fn(),
  GetAgentTurnSteps: vi.fn(),
  GetAgentStepDetail: vi.fn(),
  GetAgentTurnFileChanges: vi.fn(),
  SetAgentDetailWatch: vi.fn(),
  PlanAgentTruncate: vi.fn(),
  TruncateAgentChat: vi.fn(),
  ValidateAgentMessageAttachments: vi.fn(),
  CheckAgentAttachmentPaths: vi.fn(),
  SelectAgentChatBackground: vi.fn(),
  GetAgentChatBackgroundBaseURL: vi.fn(),
  OpenTaskFolder: vi.fn(),
  OpenUpdateReleasePage: vi.fn(),
  RunTaskCommand: vi.fn(),
  WriteTerminal: vi.fn(),
  ResizeTerminal: vi.fn(),
  CloseTerminal: vi.fn(),
  CloseAgentChat: vi.fn(),
  HasRunningTasks: vi.fn(),
  PrepareQuit: vi.fn(),
  LaunchDownloadedUpdate: vi.fn(),
	StartUpdateDownload: vi.fn(),
	SelectDirectory: vi.fn(),
  GetRemoteAccessState: vi.fn(),
  SetRemoteAccessPassword: vi.fn(),
  BeginRemoteAccessTOTPBinding: vi.fn(),
  ConfirmRemoteAccessTOTPBinding: vi.fn(),
  DeleteRemoteAccessTOTPBinding: vi.fn(),
  RevokeRemoteAccessDevice: vi.fn(),
  RevokeAllRemoteAccessDevices: vi.fn(),
  TestRemoteAccessOrigin: vi.fn(),
  ListSessionCatalog: vi.fn(),
  TransferSessionOwnership: vi.fn(),
  GetTerminalSnapshot: vi.fn(),
  GetAgentSessionSnapshot: vi.fn(),
  ListServerDirectories: vi.fn(),
  RespondPrivilegeRequest: vi.fn(),
}))
const runtime = vi.hoisted(() => ({
  ClipboardSetText: vi.fn(),
  ClipboardGetText: vi.fn().mockResolvedValue(''),
  BrowserOpenURL: vi.fn(),
  OnFileDrop: vi.fn(),
  OnFileDropOff: vi.fn(),
  EventsOn: vi.fn(),
  EventsOff: vi.fn(),
  Quit: vi.fn(),
}))
const terminalSessionRegistry = vi.hoisted(() => ({
  handleTerminalEvent: vi.fn(),
  replaySnapshot: vi.fn(),
  replayTransferredSnapshot: vi.fn(),
  disposeAll: vi.fn(),
  disposeTask: vi.fn(),
  dispose: vi.fn(),
  setFontSize: vi.fn(),
	setAppearance: vi.fn(),
}))
const terminalVisualActivity = vi.hoisted(() => vi.fn())

vi.mock('../wailsjs/go/main/App', () => bindings)
vi.mock('../wailsjs/runtime/runtime', () => runtime)
vi.mock('./terminal-session', () => ({
  TerminalSessionRegistry: class {
    handleTerminalEvent = terminalSessionRegistry.handleTerminalEvent
    replaySnapshot = terminalSessionRegistry.replaySnapshot
    replayTransferredSnapshot = terminalSessionRegistry.replayTransferredSnapshot
    disposeAll = terminalSessionRegistry.disposeAll
    disposeTask = terminalSessionRegistry.disposeTask
    dispose = terminalSessionRegistry.dispose
    setFontSize = terminalSessionRegistry.setFontSize
    setAppearance = terminalSessionRegistry.setAppearance

    constructor(_onWrite: unknown, _fontFamily: unknown, _fontSize: unknown, _theme: unknown, onVisualActivity: unknown) {
		terminalVisualActivity.mockImplementation(onVisualActivity as (taskID: string, terminalID: string) => void)
	}
  },
}))
vi.mock('./components/TerminalView', async () => {
  const {terminalDisplayName} = await vi.importActual<typeof import('./types')>('./types')
  return {
			TerminalView: ({terminal, notes = [], noteTemplate, clearNotesAfterAction = true, onAddNote, onClearNotes, onClearNotesAfterActionChange, onClose, onAliasChange}: {
      terminal: {title?: string, alias?: string}
      notes?: Array<{original: string, note: string}>
      noteTemplate?: {originalPrefix: string}
				clearNotesAfterAction?: boolean
      onAddNote?: (note: {original: string, note: string}) => void
      onClearNotes?: () => void
				onClearNotesAfterActionChange?: (clearNotesAfterAction: boolean) => void
				onClose?: () => void
      onAliasChange?: (alias: string | undefined) => void
    }) => <>
      <div>终端视图</div>
      <button type="button" onClick={() => onAliasChange?.('前端调试')}>设置右侧终端别名</button>
			<button type="button" onClick={() => onAddNote?.({original: '终端原文', note: '终端备注'})}>添加右侧终端备注</button>
			<button type="button" onClick={() => onClearNotes?.()}>清空右侧终端备注</button>
			<button type="button" onClick={() => onClearNotesAfterActionChange?.(!clearNotesAfterAction)}>切换右侧终端备注操作后清空</button>
			<button type="button" onClick={() => onClose?.()}>关闭右侧终端</button>
			<div data-testid="right-terminal-note-count">{`右侧终端备注 ${notes.length}`}</div>
			<div data-testid="right-terminal-note-template">{noteTemplate?.originalPrefix}</div>
			<div data-testid="right-terminal-note-clear-after-action">{clearNotesAfterAction ? '清空' : '保留'}</div>
      <div data-testid="terminal-view-title-container">
        <div data-testid="terminal-view-title" aria-label="右侧终端标题">{terminalDisplayName(terminal)}</div>
      </div>
    </>,
  }
})

const keepAlivePropsLog = vi.hoisted(() => ({entries: [] as Array<Record<string, unknown>>}))
vi.mock('./components/AgentChatView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./components/AgentChatView')>()
  return {
    ...actual,
    KeepAliveAgentChatView: (props: Record<string, unknown>) => {
      keepAlivePropsLog.entries.push(props)
      return actual.KeepAliveAgentChatView(props as unknown as Parameters<typeof actual.KeepAliveAgentChatView>[0])
    },
  }
})

import App from './App'
import type {TaskRecord} from './types'

function hiddenByDisplay(element: Element): boolean {
  let current: Element | null = element
  while (current) {
    if (current instanceof HTMLElement && current.style.display === 'none') {
      return true
    }
    current = current.parentElement
  }
  return false
}

function visibleChatTimelines(): HTMLElement[] {
  return screen.getAllByTestId('agent-chat-timeline').filter((timeline) => !hiddenByDisplay(timeline))
}

function visibleChatTimeline(): HTMLElement {
  const timelines = visibleChatTimelines()
  if (timelines.length !== 1) {
    throw new Error(`期望 1 个可见聊天时间线，实际 ${timelines.length} 个`)
  }
  return timelines[0]
}

function visibleChatInput(): HTMLElement {
  const inputs = screen.getAllByLabelText('代理聊天输入框').filter((element) => !hiddenByDisplay(element))
  if (inputs.length !== 1) {
    throw new Error(`期望 1 个可见聊天输入框，实际 ${inputs.length} 个`)
  }
  return inputs[0] as HTMLElement
}

async function findVisibleSideQuestionPanel(): Promise<HTMLElement> {
  const find = () => screen.queryAllByTestId('agent-side-question-panel').filter((element) => !hiddenByDisplay(element))
  await waitFor(() => expect(find()).toHaveLength(1))
  return find()[0]
}

const appStyles = readFileSync('src/App.css', 'utf8')

const fixedTaskMenuItems = [
  {id: 'system.edit-task', kind: 'edit-task', name: '编辑任务', showTerminal: false},
  {id: 'system.create-terminal', kind: 'create-terminal', name: '新增终端', showTerminal: false},
  {id: 'system.open-folder', kind: 'open-folder', name: '打开任务文件夹', showTerminal: false},
  {id: 'system.toggle-shelved', kind: 'toggle-shelved', name: '搁置任务', unshelveName: '取消搁置', showTerminal: false},
]

function mockBackgroundAgentSessions(background: string) {
  saveAgentOpenState({
    sessions: [
      {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-one', title: '会话一'},
      {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-two', title: '会话二'},
    ],
    selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-one'},
  })
  bindings.GetSettings.mockResolvedValue({
    agentChatDisplayStyle: 'detailed',
    workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    agentChatBackground: background,
  })
  bindings.ReadAgentSessionHistory.mockImplementation(async (_taskID: string, _agent: string, sessionRef: string) => ({
    items: [{
      id: sessionRef === 'ref-one' ? 'u1' : 'u2',
      kind: 'user',
      text: sessionRef === 'ref-one' ? '会话一历史' : '会话二历史',
    }],
    nextCursor: '',
    hasMore: false,
  }))
  bindings.ResumeAgentChat.mockImplementation(async (_taskID: string, _agent: string, sessionRef: string) => ({
    id: sessionRef === 'ref-one' ? 'session-one' : 'session-two',
    taskId: 'task-1',
    agent: 'claude',
    state: 'idle',
    mode: 'bypass',
    sessionRef,
    title: sessionRef === 'ref-one' ? '会话一' : '会话二',
  }))
}

function dispatchPointerEvent(target: Element, type: string, pointerId: number, clientX: number, clientY: number) {
  const event = new MouseEvent(type, {bubbles: true, cancelable: true, button: 0, clientX, clientY})
  Object.defineProperty(event, 'pointerId', {configurable: true, value: pointerId})
  fireEvent(target, event)
}

function historyPageToTimelinePage(page: any, target: any, view: 'compact' | 'detailed') {
  const turns: any[] = []
  let current: any
  for (const item of page?.items ?? []) {
    if (!current || item.kind === 'user') {
      current = {id: item.id ?? `turn-${turns.length}`, status: 'completed', entries: []}
      turns.push(current)
    }
    current.entries.push({
      id: item.id,
      kind: item.kind,
      text: item.text,
      title: item.title,
      name: item.name,
      status: item.status,
      filePath: item.filePath,
      additions: item.additions,
      deletions: item.deletions,
      approval: item.request,
      questions: item.questions,
      elicitation: item.elicitation,
      notice: item.notice,
      compaction: item.compaction,
      decision: item.decision,
      submitted: item.submitted,
    })
  }
  return {
    view,
    info: target?.sessionRef
      ? {
        id: target?.sessionId ?? `history-${target?.agent}-${target?.sessionRef}`,
        taskId: target?.taskId ?? '',
        agent: target?.agent ?? 'claude',
        sessionRef: target?.sessionRef,
      }
      : undefined,
    state: {plan: page?.plan, readOnly: false},
    turns,
    nextCursor: page?.nextCursor ?? '',
    hasMore: Boolean(page?.hasMore),
    seq: 0,
    plan: page?.plan,
  }
}

describe('App confirmation flows', () => {
  afterEach(cleanup)

  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {configurable: true, value: new MemoryStorage()})
    Object.values(bindings).forEach((mock) => mock.mockReset())
		Object.values(runtime).forEach((mock) => mock.mockReset())
    Object.values(terminalSessionRegistry).forEach((mock) => mock.mockReset())
    bindings.SaveSettings.mockImplementation(async (next) => next)
		bindings.ClearSelectedTerminal.mockResolvedValue(undefined)
		bindings.SelectTerminal.mockResolvedValue(undefined)
		bindings.ReportTerminalTitleActivity.mockResolvedValue(true)
		bindings.ReportTerminalVisualActivity.mockResolvedValue(true)
		runtime.ClipboardSetText.mockResolvedValue(true)
		bindings.ListExtraInfoCatalogues.mockResolvedValue([])
		bindings.ListExtraInfoTemplates.mockResolvedValue([])
		bindings.ListExtraInfos.mockResolvedValue([])
		bindings.GetGitLabImportDefaults.mockResolvedValue({address: '', username: '', token: ''})
		bindings.SaveGitLabImportDefaults.mockResolvedValue(undefined)
		bindings.ListGitLabProjects.mockResolvedValue({projects: [], usesPlainHttp: false})
		bindings.ImportGitLabProjects.mockResolvedValue({imported: 0, skipped: 0, infos: []})
		bindings.ListQuickInputs.mockResolvedValue([])
		bindings.ListLifecycleCommands.mockResolvedValue([])
		bindings.ListLifecycleCommandChains.mockResolvedValue([])
		bindings.ListLifecyclePresets.mockResolvedValue([])
	bindings.ListTerminalFonts.mockResolvedValue([{family: '', spacing: 'mono'}])
		bindings.HasTaskGitWorkspace.mockResolvedValue(false)
		bindings.ListSessionCatalog.mockResolvedValue([])
		bindings.GetAgentCatalog.mockResolvedValue(builtinAgentCatalog)
		bindings.GetAgentTimeline.mockImplementation(async (target: any, view: 'compact' | 'detailed', cursor = '') => {
			const page = await bindings.ReadAgentSessionHistory(target?.taskId ?? '', target?.agent ?? 'claude', target?.sessionRef ?? '', cursor ?? '')
			return historyPageToTimelinePage(page, target, view)
		})
		bindings.GetAgentTurnSteps.mockResolvedValue({turnId: '', steps: [], nextCursor: '', hasMore: false})
		bindings.GetAgentStepDetail.mockImplementation(async (_target: any, stepId: string) => ({
			detail: {stepId, kind: 'tool', status: 'success'}, nextCursor: '', hasMore: false, truncated: false, seq: 0,
		}))
		bindings.GetAgentTurnFileChanges.mockResolvedValue({turnId: '', files: [], summary: {fileCount: 0, additions: 0, deletions: 0}})
		bindings.SetAgentDetailWatch.mockResolvedValue(undefined)
		bindings.ListTaskGitRepositories.mockResolvedValue([])
		bindings.CommitTaskGitRepository.mockResolvedValue(undefined)
		bindings.PublishTaskGitRepository.mockResolvedValue(undefined)
		bindings.SyncTaskGitRepository.mockResolvedValue(undefined)
		bindings.SaveLifecyclePreset.mockImplementation(async (preset) => preset)
		bindings.CopyLifecyclePreset.mockResolvedValue(undefined)
		bindings.DeleteLifecyclePreset.mockResolvedValue(undefined)
		bindings.SaveDefaultLifecyclePreset.mockResolvedValue({defaultLifecyclePresetId: ''})
		bindings.DeleteTasks.mockResolvedValue([])
		bindings.SendAgentMessage.mockResolvedValue(undefined)
    bindings.ListTasks.mockResolvedValue([{
      id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
    }])
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    bindings.GetUpdateState.mockResolvedValue({status: 'idle'})
    bindings.GetAgentChatBackgroundBaseURL.mockResolvedValue('http://127.0.0.1:39000')
    bindings.DetectShells.mockResolvedValue(['/bin/sh', '/bin/zsh'])
    bindings.FinishTask.mockResolvedValue({
      id: 'task-1', title: '清理临时文件', description: '', status: 'completed', createdAt: '2026-07-22T00:00:00Z',
    })
  })

  it('启动时恢复退出前打开的聊天会话和消息', async () => {
    saveAgentHistory({
      taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1', title: '恢复的对话', mode: 'bypass', updatedAt: 1,
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1', title: '恢复的对话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '恢复的消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'restored-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-1',
    })

    render(<App/>)

    expect(await screen.findByText('恢复的消息')).toBeInTheDocument()
    expect(bindings.ResumeAgentChat).toHaveBeenCalledWith('task-1', 'claude', 'ref-1', '')
  })

  it('启动恢复会话时按设置的精简样式加载时间线', async () => {
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'compact',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    saveAgentHistory({
      taskId: 'task-1', agent: 'claude', sessionRef: 'ref-compact', title: '精简对话', mode: 'bypass', updatedAt: 1,
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-compact', title: '精简对话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-compact'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '精简恢复消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'restored-compact', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-compact',
    })

    render(<App/>)

    expect(await screen.findByText('精简恢复消息')).toBeInTheDocument()
    expect(bindings.GetAgentTimeline).toHaveBeenCalledWith(
      expect.objectContaining({taskId: 'task-1', sessionRef: 'ref-compact'}),
      'compact',
      '',
      0,
    )
  })

  it('启动恢复会话时使用后端原生标题覆盖旧的第一条消息标题', async () => {
    saveAgentHistory({
      taskId: 'task-1', agent: 'claude', sessionRef: 'ref-title', title: '旧的第一条消息占位', mode: 'bypass', updatedAt: 1,
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-title', title: '旧的第一条消息占位'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-title'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '标题恢复消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'restored-title', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-title', title: '后端原生标题',
    })

    render(<App/>)

    expect(await screen.findByText('标题恢复消息')).toBeInTheDocument()
    expect((await screen.findAllByText('后端原生标题')).length).toBeGreaterThan(0)
    expect(screen.queryByText('旧的第一条消息占位')).not.toBeInTheDocument()
    await waitFor(() => expect(loadAgentHistory('task-1', 'claude', 'ref-title')?.title).toBe('后端原生标题'), {timeout: 2000})
  })

  it('收到标题事件后保留手动标题，清空手动标题回退到自动标题并保存', async () => {
    const user = userEvent.setup()
    let agentEventListener: ((event: Record<string, unknown>) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-agent:event') {
        agentEventListener = listener as (event: Record<string, unknown>) => void
      }
    })
    saveAgentHistory({
      taskId: 'task-1', agent: 'claude', sessionRef: 'ref-alias', title: '第一条消息占位', alias: '用户标题', mode: 'bypass', updatedAt: 1,
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-alias', title: '第一条消息占位', alias: '用户标题'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-alias'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '别名会话消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'restored-alias', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-alias',
    })

    render(<App/>)

    expect(await screen.findByText('别名会话消息')).toBeInTheDocument()
    expect(screen.getAllByText('用户标题').length).toBeGreaterThan(0)
    if (!agentEventListener) {
      throw new Error('未注册代理事件监听器')
    }
    act(() => agentEventListener?.({
      taskId: 'task-1', sessionId: 'restored-alias', agent: 'claude', type: 'session.title', data: {title: '自动生成标题'},
    }))
    await waitFor(() => expect(loadAgentHistory('task-1', 'claude', 'ref-alias')?.title).toBe('自动生成标题'), {timeout: 2000})
    expect(screen.queryByText('自动生成标题')).not.toBeInTheDocument()

    const resumeCalls = bindings.ResumeAgentChat.mock.calls.length
    const sendCalls = bindings.SendAgentMessage.mock.calls.length
    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    fireEvent.doubleClick(within(taskTree).getByTitle('双击修改会话名称'))
    const input = await screen.findByLabelText('代理会话名称')
    await user.clear(input)
    await user.keyboard('{Enter}')

    expect((await screen.findAllByText('自动生成标题')).length).toBeGreaterThan(0)
    expect(bindings.ResumeAgentChat).toHaveBeenCalledTimes(resumeCalls)
    expect(bindings.SendAgentMessage).toHaveBeenCalledTimes(sendCalls)
  })

  it('/resume 历史列表显示后端原生标题而不是旧的本地占位标题', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockImplementation(async (_taskID, _agent, sessionRef) => ({
      items: [{id: sessionRef === 'ref-current' ? 'u1' : 'u2', kind: 'user', text: sessionRef === 'ref-current' ? '当前会话历史' : '外部历史'}],
      nextCursor: '',
      hasMore: false,
    }))
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'current-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-current',
    })
    saveAgentHistory({
      taskId: 'task-1', agent: 'codex', sessionRef: 'ref-ext', title: '旧的第一条消息占位', mode: 'bypass', updatedAt: 1,
    })
    bindings.ListAgentSessionHistory.mockResolvedValue([
      {agent: 'codex', sessionRef: 'ref-ext', cwd: '/tmp', title: 'Codex 线程标题', updatedAt: '2026-12-15T00:00:00Z'},
    ])

    render(<App/>)

    expect(await screen.findByText('当前会话历史')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/resume ')
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Codex 线程标题')).toBeInTheDocument()
    expect(within(dialog).queryByText('旧的第一条消息占位')).not.toBeInTheDocument()
  })

  it('发送第一条消息时不把消息内容当作会话标题', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-untitled', title: '旧的第一条消息标题'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-untitled'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '之前的消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'untitled-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-untitled',
    })

    render(<App/>)

    expect(await screen.findByText('之前的消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '这是第一条消息')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(bindings.SendAgentMessage).toHaveBeenCalled())

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    expect(within(taskTree).getByText('新会话')).toBeInTheDocument()
    expect(within(taskTree).queryByText('旧的第一条消息标题')).not.toBeInTheDocument()
    expect(within(taskTree).queryByText('这是第一条消息')).not.toBeInTheDocument()
  })

  it('/btw 在旁问面板显示答案并携带历史继续旁问', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-side'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-side'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '主会话消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'side-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-side',
    })
    bindings.AskAgentSideQuestion.mockResolvedValueOnce('TCP 三次握手').mockResolvedValueOnce('传输层')

    render(<App/>)

    expect(await screen.findByText('主会话消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/btw 之前问了什么？')
    await user.keyboard('{Enter}')
    expect(bindings.AskAgentSideQuestion).toHaveBeenCalledWith('task-1', 'side-session', '之前问了什么？', [])
    const panel = await screen.findByTestId('agent-side-question-panel')
    expect(await within(panel).findByText('TCP 三次握手')).toBeInTheDocument()
    const timeline = screen.getByTestId('agent-chat-timeline')
    expect(within(timeline).queryByText('之前问了什么？')).not.toBeInTheDocument()

    await user.type(input, '/btw 它发生在哪一层？')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(bindings.AskAgentSideQuestion).toHaveBeenCalledTimes(2))
    expect(bindings.AskAgentSideQuestion).toHaveBeenLastCalledWith(
      'task-1', 'side-session', '它发生在哪一层？',
      [expect.objectContaining({question: '之前问了什么？', response: 'TCP 三次握手'})],
    )
    expect(await within(panel).findByText('传输层')).toBeInTheDocument()
    const stored = Array.from({length: window.localStorage.length}, (_, index) => window.localStorage.getItem(window.localStorage.key(index) ?? '') ?? '')
    expect(stored.join('\n')).not.toContain('TCP 三次握手')

    await user.click(within(panel).getByLabelText('关闭旁问面板'))
    expect(screen.queryByTestId('agent-side-question-panel')).not.toBeInTheDocument()
    await user.type(input, '/btw')
    await user.keyboard('{Enter}{Enter}')
    expect(screen.getByTestId('agent-side-question-panel')).toBeInTheDocument()
  })

  it('旁问答案可在后台 fork 会话中用工具确认', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-side'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-side'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '主会话消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'side-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-side',
    })
    bindings.AskAgentSideQuestion.mockResolvedValue('初步答案')
    bindings.ForkAgentChat.mockResolvedValue({
      id: 'forked-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-forked',
    })

    render(<App/>)

    expect(await screen.findByText('主会话消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/btw 配置项在哪个文件？')
    await user.keyboard('{Enter}')
    const panel = await screen.findByTestId('agent-side-question-panel')
    expect(await within(panel).findByText('初步答案')).toBeInTheDocument()
    await user.click(within(panel).getByLabelText('在后台确认'))
    await waitFor(() => expect(bindings.ForkAgentChat).toHaveBeenCalledWith('task-1', 'side-session'))
    await waitFor(() => expect(bindings.SendAgentMessage).toHaveBeenCalledWith(
      'task-1', 'forked-session',
      [expect.objectContaining({type: 'text', text: '请使用工具读取相关文件确认这个旁问：配置项在哪个文件？\n之前的初步回答：初步答案'})],
    ))
  })

  it('/fork 带指令时创建后台会话、复制时间线并保持当前会话选中', async () => {
    const user = userEvent.setup()
    let agentEventListener: ((event: Record<string, unknown>) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-agent:event') {
        agentEventListener = listener as (event: Record<string, unknown>) => void
      }
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source', title: '分析项目结构'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '原始消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'source-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-source', title: '分析项目结构',
    })
    bindings.ForkAgentChat.mockResolvedValue({
      id: 'forked-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-forked',
    })

    render(<App/>)

    expect(await screen.findByText('原始消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/fork 检查登录测试')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(bindings.ForkAgentChat).toHaveBeenCalledWith('task-1', 'source-session'))
    await waitFor(() => expect(bindings.SendAgentMessage).toHaveBeenCalledWith(
      'task-1', 'forked-session', [expect.objectContaining({type: 'text', text: '检查登录测试'})],
    ))
    const currentTimeline = screen.getByTestId('agent-chat-timeline')
    expect(within(currentTimeline).getByText('原始消息')).toBeInTheDocument()
    expect(within(currentTimeline).queryByText('检查登录测试')).not.toBeInTheDocument()

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    expect(within(taskTree).getByText('分析项目结构')).toBeInTheDocument()
    await user.click(within(taskTree).getByRole('button', {name: /新会话/}))
    await waitFor(() => expect(within(visibleChatTimeline()).getByText('检查登录测试')).toBeInTheDocument())
    expect(within(visibleChatTimeline()).getByText('原始消息')).toBeInTheDocument()

    if (!agentEventListener) {
      throw new Error('未注册代理事件监听器')
    }
    act(() => agentEventListener?.({
      taskId: 'task-1', sessionId: 'forked-session', agent: 'claude', type: 'session.title', data: {title: '检查登录测试'},
    }))
    expect(within(taskTree).getAllByText('检查登录测试').length).toBeGreaterThan(0)
  })

  it('/fork 不带指令时继承标题副本且不自动发送消息', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '原始消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'source-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-source', title: '分析项目结构',
    })
    bindings.ForkAgentChat.mockResolvedValue({
      id: 'forked-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-forked',
    })

    render(<App/>)

    expect(await screen.findByText('原始消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/fork')
    await user.keyboard('{Enter}{Enter}')
    await waitFor(() => expect(bindings.ForkAgentChat).toHaveBeenCalledWith('task-1', 'source-session'))
    expect(bindings.SendAgentMessage).not.toHaveBeenCalled()
    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    expect(within(taskTree).getByText('分析项目结构 副本')).toBeInTheDocument()
    expect(within(screen.getByTestId('agent-chat-timeline')).getByText('原始消息')).toBeInTheDocument()
  })

  it('/fork 在当前标题为新会话时保持新会话标题', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '原始消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'source-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-source',
    })
    bindings.ForkAgentChat.mockResolvedValue({
      id: 'forked-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-forked',
    })

    render(<App/>)

    expect(await screen.findByText('原始消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/fork')
    await user.keyboard('{Enter}{Enter}')
    await waitFor(() => expect(bindings.ForkAgentChat).toHaveBeenCalled())
    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    expect(within(taskTree).queryByText(/副本/)).not.toBeInTheDocument()
    expect(within(taskTree).getAllByText('新会话').length).toBeGreaterThanOrEqual(2)
  })

  it('/fork 失败时显示错误且不新增会话', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-source'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '原始消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'source-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-source', title: '分析项目结构',
    })
    bindings.ForkAgentChat.mockRejectedValue(new Error('当前会话还没有可复制的内容，请先发送一条消息'))

    render(<App/>)

    expect(await screen.findByText('原始消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/fork')
    await user.keyboard('{Enter}{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('当前会话还没有可复制的内容，请先发送一条消息')
    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    expect(within(taskTree).getAllByText('分析项目结构').length).toBeGreaterThan(0)
    expect(within(taskTree).queryByText(/副本/)).not.toBeInTheDocument()
  })

  it('启动时恢复自建聊天项会话时传入启动命令', async () => {
    saveAgentHistory({
      taskId: 'task-1', agent: 'claude', sessionRef: 'ref-custom', command: '/opt/claude/bin/claude', mode: 'bypass', updatedAt: 1,
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-custom', command: '/opt/claude/bin/claude'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-custom'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '自建会话消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'restored-custom', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-custom', command: '/opt/claude/bin/claude',
    })

    render(<App/>)

    expect(await screen.findByText('自建会话消息')).toBeInTheDocument()
    expect(bindings.ResumeAgentChat).toHaveBeenCalledWith('task-1', 'claude', 'ref-custom', '/opt/claude/bin/claude')
  })

  it('从 /resume 列出并恢复同目录的原生会话', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockImplementation(async (_taskID, _agent, sessionRef) => ({
      items: [{id: sessionRef === 'ref-current' ? 'u1' : 'u2', kind: 'user', text: sessionRef === 'ref-current' ? '当前会话历史' : '外部历史'}],
      nextCursor: '',
      hasMore: false,
    }))
    bindings.ResumeAgentChat.mockImplementation(async (_taskID, _agent, sessionRef) => ({
      id: sessionRef === 'ref-current' ? 'current-session' : 'external-session',
      taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef,
    }))
    saveAgentHistory({
      taskId: 'task-1', agent: 'claude', sessionRef: 'ref-external', alias: '外部别名', mode: 'bypass', updatedAt: 1,
    })
    bindings.ListAgentSessionHistory.mockResolvedValue([
      {agent: 'claude', sessionRef: 'ref-current', cwd: '/tmp', title: '当前会话', updatedAt: '2026-12-07T00:00:00Z'},
      {agent: 'claude', sessionRef: 'ref-external', cwd: '/tmp', title: '外部会话', updatedAt: '2026-12-07T00:00:00Z'},
    ])

    render(<App/>)

    expect(await screen.findByText('当前会话历史')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/resume ')
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText('当前会话')).not.toBeInTheDocument()
    await user.click(within(dialog).getByText('外部别名'))

    expect(await screen.findByText('外部历史')).toBeInTheDocument()
    expect(bindings.ResumeAgentChat).toHaveBeenCalledWith('task-1', 'claude', 'ref-external', '')
    expect(bindings.ListAgentSessionHistory).toHaveBeenCalledWith('task-1')
  })

  it('加载更早的历史时使用游标并把旧消息插到时间线顶部', async () => {
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockImplementation(async (_taskID, _agent, _sessionRef, cursor) => (
      cursor === '50'
        ? {items: [{id: 'u0', kind: 'user', text: '更早的消息'}], nextCursor: '', hasMore: false}
        : {items: [{id: 'u1', kind: 'user', text: '新的消息'}], nextCursor: '50', hasMore: true}
    ))
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'current-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-current',
    })

    render(<App/>)

    expect(await screen.findByText('新的消息')).toBeInTheDocument()
    const timeline = await screen.findByTestId('agent-chat-timeline')
    timeline.scrollTop = 100
    fireEvent.scroll(timeline)
    timeline.scrollTop = 20
    fireEvent.scroll(timeline)

    expect(await screen.findByText('更早的消息')).toBeInTheDocument()
    expect(bindings.ReadAgentSessionHistory).toHaveBeenCalledWith('task-1', 'claude', 'ref-current', '50')
  })

  it('停止自动加载没有新消息且游标不前进的历史页', async () => {
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockImplementation(async (_taskID, _agent, _sessionRef, cursor) => (
      cursor === '50'
        ? {items: [], nextCursor: '50', hasMore: true}
        : {items: [{id: 'u1', kind: 'user', text: '当前消息'}], nextCursor: '50', hasMore: true}
    ))
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'current-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-current',
    })

    render(<App/>)

    expect(await screen.findByText('当前消息')).toBeInTheDocument()
    fireEvent.wheel(await screen.findByTestId('agent-chat-timeline'), {deltaY: -120})
    await waitFor(() => expect(bindings.ReadAgentSessionHistory).toHaveBeenCalledWith('task-1', 'claude', 'ref-current', '50'))
    await waitFor(() => expect(screen.queryByText('正在加载更早消息…')).not.toBeInTheDocument())

    fireEvent.wheel(screen.getByTestId('agent-chat-timeline'), {deltaY: -120})
    expect(bindings.ReadAgentSessionHistory).toHaveBeenCalledTimes(2)
  })

  it('清空 Claude 会话后不再自动加载更早消息', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '当前消息'}], nextCursor: '50', hasMore: true,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'current-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-current',
    })

    render(<App/>)

    const timeline = await screen.findByTestId('agent-chat-timeline')
    expect(timeline).toBeInTheDocument()
    expect(screen.queryByText('加载更早消息')).not.toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/clear ')
    await user.keyboard('{Enter}')

    expect(screen.queryByText('正在加载更早消息…')).not.toBeInTheDocument()
    fireEvent.wheel(screen.getByTestId('agent-chat-timeline'), {deltaY: -120})
    expect(bindings.ReadAgentSessionHistory).toHaveBeenCalledTimes(1)
    expect(bindings.SendAgentMessage).toHaveBeenCalledTimes(1)
  })

  it('清空 Claude 会话后隐藏计划面板', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '当前消息'}], nextCursor: '', hasMore: false,
      plan: {steps: [{id: 'step-1', text: '待办任务', status: 'pending'}]},
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'current-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-current',
    })

    render(<App/>)

    expect(await screen.findByTestId('agent-plan-panel')).toHaveTextContent('待办任务')
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/clear ')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByTestId('agent-plan-panel')).not.toBeInTheDocument())
  })

  it('恢复原生会话失败时保留只读历史', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockImplementation(async (_taskID, _agent, sessionRef) => ({
      items: [{id: sessionRef === 'ref-current' ? 'u1' : 'u2', kind: 'user', text: sessionRef === 'ref-current' ? '当前会话历史' : '打不开的历史'}],
      nextCursor: '',
      hasMore: false,
    }))
    bindings.ResumeAgentChat.mockImplementation(async (_taskID, _agent, sessionRef) => {
      if (sessionRef !== 'ref-current') {
        throw new Error('provider mismatch')
      }
      return {id: 'current-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef}
    })
    bindings.ListAgentSessionHistory.mockResolvedValue([
      {agent: 'codex', sessionRef: 'ref-external', cwd: '/tmp', title: '外部会话', updatedAt: '2026-12-07T00:00:00Z'},
    ])

    render(<App/>)

    expect(await screen.findByText('当前会话历史')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/resume ')
    await user.keyboard('{Enter}')
    await user.click(await screen.findByText('外部会话'))

    expect(await screen.findByTestId('agent-read-only-banner')).toHaveTextContent('provider mismatch')
    expect(screen.getByText('打不开的历史')).toBeInTheDocument()
  })

  it('启动时原生记录不存在的会话不再恢复', async () => {
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-missing'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-missing'},
    })
    bindings.ReadAgentSessionHistory.mockRejectedValue(new Error('会话记录不存在'))

    render(<App/>)

    expect(await screen.findByRole('tab', {name: /执行中/})).toBeInTheDocument()
    await waitFor(() => expect(bindings.ReadAgentSessionHistory).toHaveBeenCalledWith('task-1', 'claude', 'ref-missing', ''))
    expect(bindings.ResumeAgentChat).not.toHaveBeenCalled()
  })

  it('点击任务树的聊天代理项后自动聚焦输入框', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current', title: '当前会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-current'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '当前会话历史'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'current-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-current', title: '当前会话',
    })

    render(<App/>)

    expect(await screen.findByText('当前会话历史')).toBeInTheDocument()
    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const input = screen.getByLabelText('代理聊天输入框')
    input.blur()
    expect(input).not.toHaveFocus()
    await user.click(screen.getByRole('button', {name: /当前会话/}))
    expect(input).toHaveFocus()
  })

	it('结束任务在确认前不会调用后端，并在确认后执行', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await screen.findByText('清理临时文件')
    await user.click(screen.getByRole('button', {name: '结束'}))
    expect(screen.getByText('结束任务？')).toBeInTheDocument()
    expect(screen.getByText('确认后将结束“清理临时文件”并关闭其全部终端。结束后命令链会按该任务的配置执行。此操作无法撤销。')).toBeInTheDocument()
    expect(screen.queryByText(/删除其工作目录及所有内容/)).not.toBeInTheDocument()
    expect(bindings.FinishTask).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', {name: '取消'}))
    expect(bindings.FinishTask).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByText('结束任务？')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', {name: '结束'}))
    await user.click(screen.getByRole('button', {name: '结束任务'}))
    expect(bindings.FinishTask).toHaveBeenCalledWith('task-1')
    expect(terminalSessionRegistry.disposeTask).toHaveBeenCalledWith('task-1')
  })

	it('应用卸载时释放全部终端会话', async () => {
		const {unmount} = render(<App/>)

		await screen.findByRole('tab', {name: /执行中/})
		unmount()

		expect(terminalSessionRegistry.disposeAll).toHaveBeenCalledOnce()
	})

	it('在信息管理中管理可重复名称的快捷输入', async () => {
		const user = userEvent.setup()
		bindings.ListQuickInputs.mockResolvedValue([
			{id: 'quick-1', name: '部署', content: 'git status'},
			{id: 'quick-2', name: '部署', content: 'git push origin main'},
		])
		bindings.SaveQuickInput.mockImplementation(async (input) => ({...input, id: input.id || 'quick-3'}))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		expect(screen.getByRole('dialog', {name: '信息管理'})).toBeInTheDocument()
		expect(screen.getByRole('tab', {name: '额外信息管理'})).toHaveAttribute('data-state', 'active')
		await user.click(screen.getByRole('tab', {name: '快捷输入管理'}))
		expect(screen.getAllByText('部署')).toHaveLength(2)
		expect(screen.getByText('git push origin main')).toBeInTheDocument()

		await user.type(screen.getByRole('textbox', {name: '搜索快捷输入'}), 'push')
		expect(screen.queryByText('git status')).not.toBeInTheDocument()
		expect(screen.getByText('git push origin main')).toBeInTheDocument()

		await user.click(screen.getByRole('button', {name: '新增快捷输入'}))
		const editor = screen.getByRole('dialog', {name: '新增快捷输入'})
		await user.type(within(editor).getByRole('textbox', {name: '名称'}), '部署')
		await user.type(within(editor).getByRole('textbox', {name: '内容'}), 'npm run deploy')
		expect(within(editor).getByText('已用 14 个字符')).toBeInTheDocument()
		await user.click(within(editor).getByRole('button', {name: '保存快捷输入'}))

		await waitFor(() => expect(bindings.SaveQuickInput).toHaveBeenCalledWith({id: '', name: '部署', content: 'npm run deploy'}))
	})

	it('快捷输入为空时提示空状态，并校验名称和非空白内容', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('tab', {name: '快捷输入管理'}))
		expect(screen.getByText('暂无快捷输入。')).toBeInTheDocument()

		await user.click(screen.getByRole('button', {name: '新增快捷输入'}))
		const editor = screen.getByRole('dialog', {name: '新增快捷输入'})
		await user.click(within(editor).getByRole('button', {name: '保存快捷输入'}))
		expect(screen.getByText('快捷输入名称不能为空')).toBeInTheDocument()

		await user.type(within(editor).getByRole('textbox', {name: '名称'}), '状态')
		await user.type(within(editor).getByRole('textbox', {name: '内容'}), '   ')
		await user.click(within(editor).getByRole('button', {name: '保存快捷输入'}))
		expect(screen.getByText('快捷输入内容必须包含非空白字符')).toBeInTheDocument()
		expect(bindings.SaveQuickInput).not.toHaveBeenCalled()
	})

	it('编辑、排序和删除快捷输入均立即持久化', async () => {
		const user = userEvent.setup()
		const initialInputs = [
			{id: 'quick-1', name: '状态', content: 'git status'},
			{id: 'quick-2', name: '部署', content: 'git push origin main'},
		]
		bindings.ListQuickInputs.mockResolvedValue(initialInputs)
		bindings.SaveQuickInput.mockImplementation(async (input) => input)
		bindings.ReorderQuickInputs.mockImplementation(async (ids: string[]) => ids.map((id) => initialInputs.find((input) => input.id === id)!))
		bindings.DeleteQuickInput.mockResolvedValue(undefined)
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('tab', {name: '快捷输入管理'}))
		await user.click(screen.getAllByRole('button', {name: '编辑'})[0])
		const editor = screen.getByRole('dialog', {name: '编辑快捷输入'})
		await user.clear(within(editor).getByRole('textbox', {name: '内容'}))
		await user.type(within(editor).getByRole('textbox', {name: '内容'}), 'git diff')
		await user.click(within(editor).getByRole('button', {name: '保存快捷输入'}))
		await waitFor(() => expect(bindings.SaveQuickInput).toHaveBeenCalledWith({id: 'quick-1', name: '状态', content: 'git diff'}))

		await user.click(screen.getByRole('button', {name: '下移快捷输入 状态'}))
		await waitFor(() => expect(bindings.ReorderQuickInputs).toHaveBeenCalledWith(['quick-2', 'quick-1']))
		await user.click(screen.getByRole('button', {name: '删除快捷输入 部署'}))
		const confirmation = screen.getByRole('dialog', {name: '删除快捷输入？'})
		await user.click(within(confirmation).getByRole('button', {name: '删除快捷输入'}))
		await waitFor(() => expect(bindings.DeleteQuickInput).toHaveBeenCalledWith('quick-2'))
	})

	it('没有活动终端时阻止文件拖放的默认导航', () => {
		render(<App/>)

		const event = new Event('drop', {bubbles: true, cancelable: true})
		Object.defineProperty(event, 'dataTransfer', {value: {types: ['Files']}})
		document.dispatchEvent(event)

		expect(event.defaultPrevented).toBe(true)
	})

	it('未执行任务仅选择可删除记录，并在确认后批量删除', async () => {
		const user = userEvent.setup()
		const lockedTask: TaskRecord = {
			id: 'pending-locked', title: '等待重试的任务', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
			lifecycleExecution: {hook: 'beforeStart', chainId: 'prepare', currentIndex: 1, commandCount: 1, state: 'failed'},
		}
		const failedTask: TaskRecord = {
			id: 'pending-failed', title: '启动失败的任务', description: '', status: 'pending', createdAt: '2026-07-20T00:00:00Z',
			lifecycleExecution: {
				hook: 'beforeStart', chainId: 'prepare', currentIndex: 1, commandCount: 1, state: 'failed',
				workspaceRoot: '/tmp/workspaces', workspacePath: '/tmp/workspaces/pending-failed', workspaceOwnership: 'created',
			},
		}
		bindings.ListTasks.mockResolvedValue([
			{id: 'pending-1', title: '待执行任务', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z'},
			{id: 'pending-2', title: '待整理任务', description: '', status: 'pending', createdAt: '2026-07-21T00:00:00Z'},
			failedTask,
			lockedTask,
		])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems, activeTaskStatus: 'pending',
		})
		bindings.DeleteTasks.mockResolvedValue([lockedTask])
		render(<App/>)

		await screen.findByText('待执行任务')
		await user.click(screen.getByText('待执行任务'))
		expect(screen.getByRole('heading', {name: '待执行任务'})).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '选择未执行任务'}))
		expect(screen.getByRole('checkbox', {name: '选择任务 等待重试的任务'})).toBeDisabled()
		await user.click(screen.getByRole('button', {name: '全选未执行任务'}))
		expect(screen.getByRole('checkbox', {name: '选择任务 待执行任务'})).toBeChecked()
		expect(screen.getByRole('checkbox', {name: '选择任务 待整理任务'})).toBeChecked()
		expect(screen.getByRole('checkbox', {name: '选择任务 启动失败的任务'})).toBeChecked()

		await user.click(screen.getByRole('button', {name: '删除已选任务记录'}))
		expect(screen.getByText('删除 3 个任务记录？')).toBeInTheDocument()
		expect(screen.getByText('普通任务只会移除任务记录。启动失败任务仅会清理由 TaskAI 实际新建的工作目录；未创建或复用的目录不会处理。不会运行生命周期命令。此操作无法撤销。')).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '取消'}))
		expect(bindings.DeleteTasks).not.toHaveBeenCalled()
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

		await user.click(screen.getByRole('button', {name: '删除已选任务记录'}))
		await user.click(screen.getByRole('button', {name: '删除记录'}))
		await waitFor(() => expect(bindings.DeleteTasks).toHaveBeenCalledWith(['pending-1', 'pending-2', 'pending-failed']))
		await waitFor(() => expect(screen.queryByText('待执行任务')).not.toBeInTheDocument())
		expect(screen.getByText('等待重试的任务')).toBeInTheDocument()
		expect(screen.queryByText('已选 2 项')).not.toBeInTheDocument()
		expect(screen.getByText('从左侧选择任务，或创建一个新任务开始。')).toBeInTheDocument()
	})

	it('已完成任务可以全选并在确认后批量删除', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([
			{id: 'completed-1', title: '已归档任务', description: '', status: 'completed', createdAt: '2026-07-22T00:00:00Z'},
		])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems, activeTaskStatus: 'completed',
		})
		bindings.DeleteTasks.mockResolvedValue([])
		render(<App/>)

		await screen.findByText('已归档任务')
		await user.click(screen.getByRole('button', {name: '选择已完成任务'}))
		await user.click(screen.getByRole('button', {name: '全选已完成任务'}))
		await user.click(screen.getByRole('button', {name: '删除已选任务记录'}))
		await user.click(screen.getByRole('button', {name: '删除记录'}))

		await waitFor(() => expect(bindings.DeleteTasks).toHaveBeenCalledWith(['completed-1']))
		await waitFor(() => expect(screen.queryByText('已归档任务')).not.toBeInTheDocument())
		expect(screen.queryByText('已选 1 项')).not.toBeInTheDocument()
	})

	it('批量删除失败时保留已选任务并展示错误', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([
			{id: 'completed-1', title: '保留选择任务', description: '', status: 'completed', createdAt: '2026-07-22T00:00:00Z'},
		])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems, activeTaskStatus: 'completed',
		})
		bindings.DeleteTasks.mockRejectedValue(new Error('任务记录无法删除'))
		render(<App/>)

		await screen.findByText('保留选择任务')
		await user.click(screen.getByRole('button', {name: '选择已完成任务'}))
		await user.click(screen.getByRole('checkbox', {name: '选择任务 保留选择任务'}))
		await user.click(screen.getByRole('button', {name: '删除已选任务记录'}))
		await user.click(screen.getByRole('button', {name: '删除记录'}))

		expect(await screen.findByText('任务记录无法删除')).toBeInTheDocument()
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
		expect(screen.getByRole('checkbox', {name: '选择任务 保留选择任务'})).toBeChecked()
		expect(screen.getByText('已选 1 项')).toBeInTheDocument()
	})

	it('离开已完成标签时退出选择模式并清空已选任务', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([
			{id: 'pending-1', title: '待执行任务', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z'},
			{id: 'completed-1', title: '已完成任务', description: '', status: 'completed', createdAt: '2026-07-21T00:00:00Z'},
		])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems, activeTaskStatus: 'completed',
		})
		render(<App/>)

		await screen.findByText('已完成任务')
		await user.click(screen.getByRole('button', {name: '选择已完成任务'}))
		await user.click(screen.getByRole('checkbox', {name: '选择任务 已完成任务'}))
		expect(screen.getByText('已选 1 项')).toBeInTheDocument()
		await user.click(screen.getByRole('tab', {name: /未执行/}))
		await screen.findByText('待执行任务')
		await user.click(screen.getByRole('tab', {name: /已完成/}))

		await screen.findByText('已完成任务')
		expect(screen.getByRole('button', {name: '选择已完成任务'})).toBeInTheDocument()
		expect(screen.queryByRole('checkbox', {name: '选择任务 已完成任务'})).not.toBeInTheDocument()
	})

  it('任务详情展示额外信息和系统变量，并复制当前命令链输入', async () => {
    const user = userEvent.setup()
    bindings.ListTasks.mockResolvedValue([{
      id: 'task-1', title: '发布 API', description: '准备部署', status: 'running', createdAt: '2026-07-22T00:00:00Z',
      extraInfo: [{
        id: 'info-1', catalogue: 'git', displayName: 'API 服务',
        fields: [{key: 'name', displayName: '项目名称', value: 'API 服务'}, {key: 'repository', displayName: '仓库地址', value: 'git@example.com:team/api.git'}],
        parameters: [{key: 'branch', displayName: '仓库分支', required: false, value: 'main'}, {key: 'deploy', displayName: '允许部署', inputType: 'checkbox', required: false, value: 'true'}],
      }],
      templateFields: {environment: 'production'},
    }])
    bindings.GetLifecycleCommandInput.mockResolvedValue('{"id":"task-1"}')
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByText('发布 API'))

    expect(screen.getByText('额外信息')).toBeInTheDocument()
    expect(screen.getAllByText('API 服务')).toHaveLength(2)
    expect(screen.getByText('仓库地址')).toBeInTheDocument()
    expect(screen.getByText('git@example.com:team/api.git')).toBeInTheDocument()
    expect(screen.getByText('允许部署')).toBeInTheDocument()
    expect(screen.getByText('是')).toBeInTheDocument()
    expect(screen.getByText('TASKAI_TASK_ID')).toBeInTheDocument()
    expect(screen.getByText('TASKAI_TERMINAL_ID')).toBeInTheDocument()
    expect(screen.getByText('TASKAI_STATUS_API')).toBeInTheDocument()
		expect(screen.getByText('本机 HTTP 服务正在监听时，注入到之后新建的终端')).toBeInTheDocument()
    expect(screen.queryByText('TASKAI_ENVIRONMENT')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '复制当前命令链输入 JSON'}))
    expect(bindings.GetLifecycleCommandInput).toHaveBeenCalledWith('task-1')
    expect(runtime.ClipboardSetText).toHaveBeenCalledWith('{"id":"task-1"}')
    expect(await screen.findByText('已复制当前命令链输入 JSON')).toBeInTheDocument()
    const successToast = screen.getByText('已复制当前命令链输入 JSON').closest('[role="alert"]') as HTMLElement
    expect(successToast).toHaveAttribute('data-severity', 'success')

    await user.click(within(successToast).getByRole('button', {name: '关闭'}))
    expect(screen.queryAllByRole('alert').some((alert) => alert.textContent?.trim() === '')).toBe(false)
  })

	it('任务详情在 Git 标签中按仓库显示独立提交操作', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([{
			id: 'task-git', title: '管理多个仓库', description: '', status: 'running', createdAt: '2026-08-12T00:00:00Z', workspacePath: '/tmp/workspaces/task-git',
		}])
		bindings.ListTaskGitRepositories.mockResolvedValue([
			{path: 'api', branch: 'feature/api', remote: 'origin', dirty: true, action: 'commit'},
			{path: 'web', branch: 'main', remote: 'origin', dirty: false, remoteBranchExists: false, action: 'publish'},
			{path: 'operations', branch: 'main', remote: 'origin', dirty: false, remoteBranchExists: true, synchronized: true, action: 'sync'},
		])
		bindings.HasTaskGitWorkspace.mockResolvedValue(true)
		bindings.CommitTaskGitRepository.mockResolvedValue({path: 'api', branch: 'feature/api', remote: 'origin', dirty: false, remoteBranchExists: true, action: 'sync'})
		render(<App/>)

		await user.click(await screen.findByRole('tab', {name: /执行中/}))
		await user.click(await screen.findByText('管理多个仓库'))
		expect(screen.getByRole('tab', {name: '项目信息'})).toHaveAttribute('data-state', 'active')
		await user.click(await screen.findByRole('tab', {name: 'Git'}))

		const apiRepository = await screen.findByTestId('task-git-repository-api')
		const webRepository = screen.getByTestId('task-git-repository-web')
		const operationsRepository = screen.getByTestId('task-git-repository-operations')
		expect(within(apiRepository).getByText('feature/api')).toBeInTheDocument()
		expect(within(apiRepository).getByRole('button', {name: '提交'})).toBeInTheDocument()
		expect(within(webRepository).getByRole('button', {name: '发布分支'})).toBeInTheDocument()
		expect(within(operationsRepository).getByRole('button', {name: '同步远程'})).toBeDisabled()

		await user.type(within(apiRepository).getByRole('textbox', {name: '提交信息'}), '保存 API 改动')
		await user.click(within(apiRepository).getByRole('button', {name: '提交'}))
		await waitFor(() => expect(bindings.CommitTaskGitRepository).toHaveBeenCalledWith('task-git', 'api', '保存 API 改动'))
		await waitFor(() => expect(within(apiRepository).getByRole('button', {name: '同步远程'})).toBeInTheDocument())
		expect(within(webRepository).getByRole('button', {name: '发布分支'})).toBeInTheDocument()
	})

	it('任务目录尚未创建时不显示 Git 标签', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([{
			id: 'task-without-directory', title: '尚未创建目录', description: '', status: 'running', createdAt: '2026-08-12T00:00:00Z', workspacePath: '/tmp/workspaces/task-without-directory',
		}])
		render(<App/>)

		await user.click(await screen.findByRole('tab', {name: /执行中/}))
		await user.click(screen.getByText('尚未创建目录'))

		await waitFor(() => expect(bindings.HasTaskGitWorkspace).toHaveBeenCalledWith('task-without-directory'))
		expect(screen.queryByRole('tab', {name: 'Git'})).not.toBeInTheDocument()
		expect(bindings.ListTaskGitRepositories).not.toHaveBeenCalled()
	})

	it('从 Git 标签切换到未创建工作目录的任务时显示项目信息', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([
			{id: 'task-git', title: '有 Git 的任务', description: 'Git 任务描述', status: 'running', createdAt: '2026-08-12T00:00:00Z', workspacePath: '/tmp/workspaces/task-git'},
			{id: 'task-without-directory', title: '未创建目录的任务', description: '未创建目录任务描述', status: 'running', createdAt: '2026-08-12T00:00:00Z', workspacePath: '/tmp/workspaces/task-without-directory'},
		])
		bindings.HasTaskGitWorkspace.mockImplementation(async (taskID) => taskID === 'task-git')
		render(<App/>)

		await user.click(await screen.findByRole('tab', {name: /执行中/}))
		await user.click(screen.getByText('有 Git 的任务'))
		await user.click(await screen.findByRole('tab', {name: 'Git'}))
		await user.click(screen.getByText('未创建目录的任务'))

		await waitFor(() => expect(screen.getByRole('tab', {name: '项目信息'})).toHaveAttribute('data-state', 'active'))
		const taskDetail = document.querySelector('.taskai-task-detail')
		expect(taskDetail).not.toBeNull()
		expect(within(taskDetail as HTMLElement).getByText('未创建目录任务描述')).toBeInTheDocument()
		expect(screen.queryByRole('tab', {name: 'Git'})).not.toBeInTheDocument()
	})

  it('复制当前命令链输入失败时不写入剪贴板', async () => {
    const user = userEvent.setup()
    bindings.GetLifecycleCommandInput.mockRejectedValue(new Error('任务不存在'))
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByText('清理临时文件'))
    await user.click(screen.getByRole('button', {name: '复制当前命令链输入 JSON'}))

    expect(await screen.findByText('任务不存在')).toBeInTheDocument()
    expect(screen.getByText('任务不存在').closest('[role="alert"]')).toHaveAttribute('data-severity', 'error')
    expect(runtime.ClipboardSetText).not.toHaveBeenCalled()
  })

  it('任务详情展示模板字段和环境变量', async () => {
    const user = userEvent.setup()
    bindings.ListTasks.mockResolvedValue([{
      id: 'task-1', title: '发布 API', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
      templateFields: {environment: 'production', deploy: true, note: '仅供参考'},
    }])
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskTemplateId: 'release',
      taskTemplates: [{
        id: 'release', name: '发布配置', fields: [
          {key: 'environment', displayName: '运行环境', inputType: 'string', required: true, defaultValue: 'development', injectEnvironment: true},
          {key: 'deploy', displayName: '允许部署', inputType: 'bool', required: false, defaultValue: false, injectEnvironment: true},
          {key: 'note', displayName: '内部备注', inputType: 'string', required: false, defaultValue: '', injectEnvironment: false},
        ],
      }],
    })
		bindings.GetUpdateState.mockResolvedValue({status: 'idle'})
		bindings.GetAgentChatBackgroundBaseURL.mockResolvedValue('http://127.0.0.1:39000')
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByText('发布 API'))

    expect(screen.getByText('任务模板')).toBeInTheDocument()
    expect(screen.getByText('发布配置')).toBeInTheDocument()
    expect(screen.getByText('运行环境')).toBeInTheDocument()
    expect(screen.getByText('production')).toBeInTheDocument()
    expect(screen.getByText('TASKAI_ENVIRONMENT=production')).toBeInTheDocument()
    expect(screen.getByText('TASKAI_DEPLOY=true')).toBeInTheDocument()
    expect(screen.getByText('不生成环境变量')).toBeInTheDocument()
    expect(screen.getAllByText('仅自定义生命周期 Shell 命令').length).toBeGreaterThan(0)
  })

  it('任务详情在未启用模板时显示模板空状态', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByText('清理临时文件'))

    expect(screen.getByText('未启用任务模板')).toBeInTheDocument()
  })

  it('暗色任务详情使用高对比栏目标题并占满右侧区域', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'dark', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByText('清理临时文件'))

    const sectionTitle = screen.getByText('任务模板')
    expect(sectionTitle).toHaveClass('taskai-detail-section__title')
    expect(sectionTitle.closest('.taskai-task-detail')).toHaveStyle({maxWidth: 'none', width: '100%'})
  })

  it('结束执行中的任务后保持当前任务标签', async () => {
    const user = userEvent.setup()
    let resolveFinishTask: ((task: TaskRecord) => void) | undefined
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'running',
    })
    bindings.FinishTask.mockImplementation(() => new Promise<TaskRecord>((resolve) => { resolveFinishTask = resolve }))
    render(<App/>)

    const runningTab = await screen.findByRole('tab', {name: /执行中/})
    await user.click(screen.getByRole('button', {name: '结束'}))
    await user.click(screen.getByRole('button', {name: '结束任务'}))
    await waitFor(() => expect(bindings.FinishTask).toHaveBeenCalledWith('task-1'))
    if (!resolveFinishTask) {
      throw new Error('结束任务绑定未等待返回')
    }
    const finishTaskResolver = resolveFinishTask

    await act(async () => {
      finishTaskResolver({
        id: 'task-1', title: '清理临时文件', description: '', status: 'completed', createdAt: '2026-07-22T00:00:00Z',
      })
      await Promise.resolve()
    })

    await waitFor(() => expect(screen.queryByRole('dialog', {name: '结束任务？'})).not.toBeInTheDocument())
    expect(runningTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', {name: /已完成/})).toHaveAttribute('aria-selected', 'false')
    expect(bindings.SaveSettings).not.toHaveBeenCalledWith(expect.objectContaining({activeTaskStatus: 'completed'}))
  })

  it('生命周期事件结束任务后保持当前任务标签', async () => {
    const user = userEvent.setup()
    let lifecycleEventListener: ((task: TaskRecord) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-lifecycle:event') {
        lifecycleEventListener = listener
      }
    })
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'running',
    })
    render(<App/>)

    const runningTab = await screen.findByRole('tab', {name: /执行中/})
    await user.click(screen.getByText('清理临时文件'))
    if (!lifecycleEventListener) {
      throw new Error('未注册生命周期事件监听器')
    }

    act(() => lifecycleEventListener?.({
      id: 'task-1', title: '清理临时文件', description: '', status: 'completed', createdAt: '2026-07-22T00:00:00Z',
    }))

    expect(runningTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', {name: /已完成/})).toHaveAttribute('aria-selected', 'false')
    expect(bindings.SaveSettings).not.toHaveBeenCalledWith(expect.objectContaining({activeTaskStatus: 'completed'}))
  })

  it('开始任务后切换到执行中并突出目标任务', async () => {
    const user = userEvent.setup()
    bindings.ListTasks.mockResolvedValue([{
      id: 'task-1', title: '清理临时文件', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
    }])
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'pending',
    })
    bindings.StartTask.mockResolvedValue({
      id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '执行'}))

    await waitFor(() => expect(screen.getByRole('tab', {name: /执行中/})).toHaveAttribute('aria-selected', 'true'))
    expect(within(screen.getByRole('navigation', {name: '任务和终端'})).getByText('清理临时文件').closest('[data-task-id]')).toHaveAttribute('data-task-start-feedback', 'flash')
    expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({activeTaskStatus: 'running'}))
  })

  it('开始结果仍为未执行时不切换任务标签或显示反馈', async () => {
    const user = userEvent.setup()
    bindings.ListTasks.mockResolvedValue([{
      id: 'task-1', title: '清理临时文件', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
    }])
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'pending',
    })
    bindings.StartTask.mockResolvedValue({
      id: 'task-1', title: '清理临时文件', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '执行'}))
    await waitFor(() => expect(bindings.StartTask).toHaveBeenCalledWith('task-1'))

    expect(screen.getByRole('tab', {name: /未执行/})).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', {name: /执行中/})).toHaveAttribute('aria-selected', 'false')
    expect(within(screen.getByRole('navigation', {name: '任务和终端'})).getByText('清理临时文件').closest('[data-task-id]')).not.toHaveAttribute('data-task-start-feedback')
    expect(bindings.SaveSettings).not.toHaveBeenCalledWith(expect.objectContaining({activeTaskStatus: 'running'}))
  })

  it('开始任务失败时不切换任务标签或显示反馈', async () => {
    const user = userEvent.setup()
    bindings.ListTasks.mockResolvedValue([{
      id: 'task-1', title: '清理临时文件', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
    }])
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'pending',
    })
    bindings.StartTask.mockRejectedValue(new Error('启动失败'))
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '执行'}))

    expect(await screen.findByText('启动失败')).toBeInTheDocument()
    expect(screen.getByRole('tab', {name: /未执行/})).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', {name: /执行中/})).toHaveAttribute('aria-selected', 'false')
    expect(within(screen.getByRole('navigation', {name: '任务和终端'})).getByText('清理临时文件').closest('[data-task-id]')).not.toHaveAttribute('data-task-start-feedback')
    expect(bindings.SaveSettings).not.toHaveBeenCalledWith(expect.objectContaining({activeTaskStatus: 'running'}))
  })

  it('顶部工具栏不显示应用退出按钮', async () => {
    render(<App/>)

    await screen.findByRole('navigation', {name: '任务和终端'})

    expect(screen.queryByRole('button', {name: '退出应用'})).not.toBeInTheDocument()
  })

  it('恢复上次选中的任务标签，并在切换后持久化选择', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'running',
    })
    render(<App/>)

    const runningTab = await screen.findByRole('tab', {name: /执行中/})
    expect(runningTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('清理临时文件')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', {name: /已完成/}))
    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({activeTaskStatus: 'completed'})))
  })

  it('从任务操作菜单搁置任务后使用完整列表刷新任务树', async () => {
    const user = userEvent.setup()
    bindings.SetTaskShelved.mockResolvedValue([{
      id: 'task-1', title: '清理临时文件', description: '', status: 'running', shelved: true, createdAt: '2026-07-22T00:00:00Z',
    }])
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(await screen.findByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '搁置任务'}))

    expect(bindings.SetTaskShelved).toHaveBeenCalledWith('task-1', true)
    expect(await screen.findByRole('button', {name: '展开已搁置任务'})).toHaveTextContent('已搁置 (1)')
  })

  it('指针拖动任务条目后持久化同状态内的新顺序', async () => {
    bindings.ListTasks.mockResolvedValue([
      {id: 'task-1', title: '先处理的任务', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z'},
      {id: 'task-2', title: '后处理的任务', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z'},
    ])
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'running',
    })
    bindings.ReorderTasks.mockResolvedValue([
      {id: 'task-2', title: '后处理的任务', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z'},
      {id: 'task-1', title: '先处理的任务', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z'},
    ])
    render(<App/>)

    const source = (await screen.findByText('先处理的任务')).closest('[data-task-id]')
    const target = screen.getByText('后处理的任务').closest('[data-task-id]')
    if (!source || !target) {
      throw new Error('未找到可拖动的任务条目')
    }
    Object.defineProperty(target, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({top: 100, height: 48}),
    })
    const descriptor = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
    Object.defineProperty(document, 'elementFromPoint', {configurable: true, value: () => target})
    try {
      dispatchPointerEvent(source, 'pointerdown', 1, 20, 0)
      dispatchPointerEvent(source, 'pointermove', 1, 20, 140)
      dispatchPointerEvent(source, 'pointerup', 1, 20, 140)

      await waitFor(() => expect(bindings.ReorderTasks).toHaveBeenCalledWith('running', ['task-2', 'task-1']))
    } finally {
      if (descriptor) {
        Object.defineProperty(document, 'elementFromPoint', descriptor)
      } else {
        Reflect.deleteProperty(document, 'elementFromPoint')
      }
    }
  })

  it('初始数据加载完成前仅显示稳定的加载页面', async () => {
    let resolveTasks: (tasks: Array<Record<string, unknown>>) => void
    bindings.ListTasks.mockImplementation(() => new Promise((resolve) => {
      resolveTasks = resolve
    }))

    render(<App/>)

    expect(screen.getByRole('status', {name: '正在加载任务工作台'})).toBeInTheDocument()
    expect(screen.queryByRole('navigation', {name: '任务和终端'})).not.toBeInTheDocument()

    resolveTasks!([{
      id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
    }])

    await screen.findByRole('navigation', {name: '任务和终端'})
    expect(screen.queryByRole('status', {name: '正在加载任务工作台'})).not.toBeInTheDocument()
  })

  it('为任务树保留可收缩的面板剩余高度', async () => {
    render(<App/>)

    const taskTree = await screen.findByRole('navigation', {name: '任务和终端'})
    const taskTreeRegion = taskTree.parentElement
    const taskPanel = taskTreeRegion?.parentElement
    if (!taskTreeRegion || !taskPanel) {
      throw new Error('未找到任务树的面板容器')
    }

    expect(taskPanel).toHaveStyle({display: 'grid', gridTemplateRows: '40px minmax(0, 1fr)', minHeight: '0'})
    expect(taskTreeRegion).toHaveStyle({minHeight: '0'})
  })

  it('额外信息模板接口返回空值时仍可渲染工作台并响应原生关闭请求', async () => {
    let closeRequested: (() => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'application:close-requested') {
        closeRequested = listener
      }
    })
    bindings.ListExtraInfoTemplates.mockResolvedValue(null)

    render(<App/>)

    await screen.findByRole('navigation', {name: '任务和终端'})
    expect(screen.getByRole('button', {name: '信息管理'})).toBeInTheDocument()
    if (!closeRequested) {
      throw new Error('未注册原生关闭请求监听器')
    }
    act(() => closeRequested!())
    expect(screen.getByRole('dialog', {name: '仍有执行中的任务'})).toBeInTheDocument()
  })

  it('保存颜色模式并在当前会话中保留选择', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByLabelText('颜色模式'))
    await user.click(screen.getByRole('option', {name: '暗色'}))
    await user.click(screen.getByRole('tab', {name: '终端 Shell'}))
    await user.click(screen.getByRole('tab', {name: '工作区与外观'}))
    expect(screen.getByLabelText('颜色模式')).toHaveTextContent('暗色')
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(bindings.SaveSettings).toHaveBeenCalledWith({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces',
		gitScanDepth: 3,
      taskTreeWidth: 360,
		colorScheme: 'dark',
		terminalFontFamily: '',
		terminalFontSize: 13,
		terminalTheme: expect.objectContaining({background: '#070A16', foreground: '#E8ECFF'}),
		terminalShortcuts: [],
		terminalNoteTemplate: {originalPrefix: '原文：', notePrefix: '备注：', listSuffix: ''},
		windowMaximized: undefined,
		shellPath: '/bin/sh',
      taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'pending',
		statusManagementMode: 'title-change',
		statusManagementHTTPPort: 0,
		httpServiceEnabled: false,
		remoteAccessEnabled: false,
		remoteAccessPort: 18766,
		remoteAccessPublicOrigin: '',
    })

    await waitFor(() => expect(screen.queryByRole('dialog', {name: '设置'})).not.toBeInTheDocument())
    await user.click(await screen.findByRole('button', {name: '设置'}))
    expect(screen.getByLabelText('颜色模式')).toHaveTextContent('暗色')
  })

  it('远程访问开关在编辑对外访问地址时保持勾选', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      remoteAccessEnabled: false, remoteAccessPort: 18766, remoteAccessPublicOrigin: '',
    })
    bindings.GetRemoteAccessState.mockResolvedValue({
      enabled: false, port: 18766, publicOrigin: '', passwordConfigured: false, totpBound: false, devices: [], audit: [],
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '远程访问'}))
    const toggle = await screen.findByLabelText('启用远程访问')
    await user.click(toggle)
    expect(toggle).toBeChecked()
    const origin = screen.getByLabelText('对外访问地址')
    await user.type(origin, 'https://*.cpolar.*')
    expect(toggle).toBeChecked()
    expect(origin).toHaveValue('https://*.cpolar.*')
    await user.click(screen.getByRole('button', {name: '保存'}))
    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      remoteAccessEnabled: true,
      remoteAccessPublicOrigin: 'https://*.cpolar.*',
    })))
  })

  it('设置中默认并保存 Git 最大扫描深度', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    const depth = screen.getByRole('spinbutton', {name: 'Git 最大扫描深度'})
    expect(depth).toHaveValue(3)
    expect(screen.getByText(/默认扫描到第 3 层/)).toBeInTheDocument()
    await user.clear(depth)
    await user.type(depth, '2')
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({gitScanDepth: 2})))
  })

  it('打开设置时仅显示当前终端字体摘要', async () => {
    const user = userEvent.setup()
    bindings.ListTerminalFonts.mockResolvedValue([
      {family: '', spacing: 'mono'},
      {family: 'Fira Code', spacing: 'mono'},
      {family: 'Noto Sans Mono CJK SC', spacing: 'dual'},
    ])
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    const summary = await screen.findByRole('button', {name: '终端字体选择，当前为 默认终端字体'})
    expect(summary).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('radiogroup', {name: '终端字体'})).not.toBeInTheDocument()
		expect(screen.getAllByText('中文：终端字体预览')).toHaveLength(1)
		expect(screen.getAllByText('English: TaskAI $ git status')).toHaveLength(1)
  })

  it('选择终端字体后收起候选列表，取消不保存，确认后才持久化选择', async () => {
    const user = userEvent.setup()
    bindings.ListTerminalFonts.mockResolvedValue([
      {family: '', spacing: 'mono'},
      {family: 'Fira Code', spacing: 'mono'},
      {family: 'Noto Sans Mono CJK SC', spacing: 'dual'},
    ])
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(await screen.findByRole('button', {name: '终端字体选择，当前为 默认终端字体'}))
    expect(await screen.findByRole('radiogroup', {name: '终端字体'})).toBeInTheDocument()
    await user.click(screen.getByRole('radio', {name: '选择终端字体 Fira Code'}))
    expect(screen.queryByRole('radiogroup', {name: '终端字体'})).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name: '终端字体选择，当前为 Fira Code'})).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', {name: '取消'}))
    expect(bindings.SaveSettings).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', {name: '设置'}))
    await user.click(await screen.findByRole('button', {name: '终端字体选择，当前为 默认终端字体'}))
    await user.click(screen.getByRole('radio', {name: '选择终端字体 Fira Code'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({terminalFontFamily: 'Fira Code'})))
  })

  it('选择聊天背景后保存并应用到右侧内容区', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-bg', title: '背景测试'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-bg'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '背景测试历史'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'bg-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-bg',
    })
    const name = 'agent-chat-background-0123456789abcdef.png'
    bindings.SelectAgentChatBackground.mockResolvedValue(name)

    render(<App/>)

    expect(await screen.findByText('背景测试历史')).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '设置'}))
    await user.click(await screen.findByRole('button', {name: '选择背景'}))
    expect(await screen.findByAltText('背景预览')).toHaveAttribute('src', `/agent-chat-background/${name}`)
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({agentChatBackground: name})))
    const layer = screen.getByTestId('content-pane-background')
    expect(layer).toHaveClass('taskai-content-background--image')
    expect(layer.style.getPropertyValue('--agent-chat-background-image')).toBe(`url("/agent-chat-background/${name}")`)
  })

  it('取消设置不保存背景，背景文件缺失时显示提示', async () => {
    const user = userEvent.setup()
    const name = 'agent-chat-background-0123456789abcdef.png'
    bindings.SelectAgentChatBackground.mockResolvedValue(name)

    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(await screen.findByRole('button', {name: '选择背景'}))
    fireEvent.error(await screen.findByAltText('背景预览'))
    expect(await screen.findByText('背景文件缺失或无法读取，请重新选择。')).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '取消'}))
    expect(bindings.SaveSettings).not.toHaveBeenCalled()
  })

  it('选择视频背景后预览并应用到右侧内容区', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-video', title: '视频背景测试'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-video'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '视频背景历史'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'video-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-video',
    })
    const name = 'agent-chat-background-0123456789abcdef.mp4'
    bindings.SelectAgentChatBackground.mockResolvedValue(name)

    render(<App/>)

    expect(await screen.findByText('视频背景历史')).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '设置'}))
    await user.click(await screen.findByRole('button', {name: '选择背景'}))
    const preview = await screen.findByTestId('agent-chat-background-preview')
    expect(preview.tagName).toBe('VIDEO')
    expect(preview).toHaveAttribute('src', `http://127.0.0.1:39000/agent-chat-background/${name}`)
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({agentChatBackground: name})))
    const layer = screen.getByTestId('content-pane-background')
    const chatVideo = layer.querySelector('video')
    expect(chatVideo).not.toBeNull()
    expect(chatVideo).toHaveAttribute('src', `http://127.0.0.1:39000/agent-chat-background/${name}`)
    expect(layer).not.toHaveClass('taskai-content-background--image')
  })

  it('切换代理会话和任务详情时不重建右侧公共背景', async () => {
    const user = userEvent.setup()
    const name = 'agent-chat-background-0123456789abcdef.mp4'
    mockBackgroundAgentSessions(name)
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    try {
      render(<App/>)

      expect(await screen.findByText('会话一历史')).toBeInTheDocument()
      const layer = screen.getByTestId('content-pane-background')
      const video = layer.querySelector('video') as HTMLVideoElement
      expect(video).not.toBeNull()
      expect(video).toHaveAttribute('src', `http://127.0.0.1:39000/agent-chat-background/${name}`)
      play.mockClear()
      pause.mockClear()

      await user.click(await screen.findByRole('tab', {name: /执行中/}))
      const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
      await user.click(within(taskTree).getByRole('button', {name: /会话二/}))
      await waitFor(() => expect(within(visibleChatTimeline()).getByText('会话二历史')).toBeInTheDocument())
      expect(screen.getByTestId('content-pane-background')).toBe(layer)
      expect(layer.querySelector('video')).toBe(video)
      expect(play).not.toHaveBeenCalled()
      expect(pause).not.toHaveBeenCalled()

      await user.click(within(taskTree).getByText('清理临时文件'))
      await waitFor(() => expect(visibleChatTimelines()).toHaveLength(0))
      expect(screen.getAllByTestId('agent-chat-view').length).toBeGreaterThan(0)
      expect(screen.getByTestId('content-pane-background')).toBe(layer)
      expect(layer.querySelector('video')).toBe(video)
    } finally {
      play.mockRestore()
      pause.mockRestore()
    }
  })

  it('切到终端时暂停公共背景视频并在返回代理会话后恢复', async () => {
    const user = userEvent.setup()
    const name = 'agent-chat-background-0123456789abcdef.mp4'
    mockBackgroundAgentSessions(name)
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active', title: 'zsh', command: 'zsh'})
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    try {
      render(<App/>)

      expect(await screen.findByText('会话一历史')).toBeInTheDocument()
      const layer = screen.getByTestId('content-pane-background')
      const video = layer.querySelector('video') as HTMLVideoElement
      await user.click(await screen.findByRole('tab', {name: /执行中/}))
      const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
      play.mockClear()
      pause.mockClear()

      await user.click(screen.getByRole('button', {name: '任务操作'}))
      await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
      expect(await screen.findByText('终端视图')).toBeInTheDocument()
      expect(pause).toHaveBeenCalled()
      expect(screen.getByTestId('content-pane-background')).toBe(layer)
      expect(layer.querySelector('video')).toBe(video)

      play.mockClear()
      await user.click(within(taskTree).getByRole('button', {name: /会话一/}))
      await waitFor(() => expect(screen.getByTestId('agent-chat-timeline')).toBeInTheDocument())
      expect(play).toHaveBeenCalled()
      expect(screen.getByTestId('content-pane-background')).toBe(layer)
      expect(layer.querySelector('video')).toBe(video)
    } finally {
      play.mockRestore()
      pause.mockRestore()
    }
  })

  it('减少动态效果时视频背景预览不自动播放', async () => {
    const user = userEvent.setup()
    const original = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia
    try {
      bindings.SelectAgentChatBackground.mockResolvedValue('agent-chat-background-0123456789abcdef.webm')
      render(<App/>)
      await user.click(await screen.findByRole('button', {name: '设置'}))
      await user.click(await screen.findByRole('button', {name: '选择背景'}))
      const preview = await screen.findByTestId('agent-chat-background-preview')
      expect(preview.tagName).toBe('VIDEO')
      expect((preview as HTMLVideoElement).autoplay).toBe(false)
    } finally {
      window.matchMedia = original
    }
  })

  it('在设置中显示终端字号，恢复默认并在保存后应用到会话', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    const fontSize = await screen.findByRole('slider', {name: '终端字号'})
    fireEvent.change(fontSize, {target: {value: '16'}})
    expect(screen.getByText('16 px（123%）')).toBeInTheDocument()
    expect(screen.getByText('中文：终端字体预览').parentElement).toHaveStyle({fontSize: '16px'})

    await user.click(screen.getByRole('button', {name: '恢复默认字号（13 px）'}))
    expect(screen.getByText('13 px（100%）')).toBeInTheDocument()

    fireEvent.change(fontSize, {target: {value: '16'}})
    await user.click(screen.getByRole('button', {name: '取消'}))
    expect(bindings.SaveSettings).not.toHaveBeenCalled()
    expect(terminalSessionRegistry.setAppearance).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', {name: '设置'}))
    fireEvent.change(await screen.findByRole('slider', {name: '终端字号'}), {target: {value: '16'}})
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({terminalFontSize: 16})))
    expect(terminalSessionRegistry.setAppearance).toHaveBeenCalledWith('', 16, expect.any(Object))
  })

  it('仅在保存后向已有会话一次性应用终端外观', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    fireEvent.change(await screen.findByRole('slider', {name: '终端字号'}), {target: {value: '16'}})
    expect(terminalSessionRegistry.setAppearance).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(terminalSessionRegistry.setAppearance).toHaveBeenCalledWith(
      '',
      16,
      expect.objectContaining({background: '#070A16', foreground: '#E8ECFF'}),
    ))
  })

  it('终端配色仅通过颜色选择器编辑草稿，取消不影响会话', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('button', {name: '终端配色设置'}))
    const background = await screen.findByLabelText('终端背景色')
    expect(background).toHaveAttribute('type', 'color')
    fireEvent.change(background, {target: {value: '#102030'}})
    expect(screen.getByTestId('terminal-theme-preview')).toHaveStyle({backgroundColor: '#102030'})
    expect(terminalSessionRegistry.setAppearance).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', {name: '取消'}))
    expect(bindings.SaveSettings).not.toHaveBeenCalled()
    expect(terminalSessionRegistry.setAppearance).not.toHaveBeenCalled()
  })

  it('终端配色可调整选区透明度并恢复整套暗色默认值', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('button', {name: '终端配色设置'}))
    fireEvent.change(screen.getByLabelText('终端背景色'), {target: {value: '#102030'}})
    fireEvent.change(screen.getByRole('slider', {name: '终端选区透明度'}), {target: {value: '60'}})
    expect(screen.getByText('60%')).toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '恢复默认终端配色'}))
    expect(screen.getByLabelText('终端背景色')).toHaveValue('#070a16')
    expect(screen.getByRole('slider', {name: '终端选区透明度'})).toHaveValue('25')

    await user.click(screen.getByRole('button', {name: '保存'}))
    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      terminalTheme: expect.objectContaining({background: '#070A16', selectionBackground: '#2DE2E640', brightWhite: '#E8ECFF'}),
    })))
  })

  it('保存自定义终端背景后立即应用到已有会话', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('button', {name: '终端配色设置'}))
    fireEvent.change(screen.getByLabelText('终端背景色'), {target: {value: '#102030'}})
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      terminalTheme: expect.objectContaining({background: '#102030'}),
    })))
    expect(terminalSessionRegistry.setAppearance).toHaveBeenCalledWith('', 13, expect.objectContaining({background: '#102030'}))
  })

	it('字体发现失败时仍显示可展开的默认终端字体摘要', async () => {
		const user = userEvent.setup()
		bindings.ListTerminalFonts.mockRejectedValue(new Error('font discovery unavailable'))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		expect(await screen.findByText('系统字体不可用，已保留默认终端字体。')).toBeInTheDocument()
		const summary = screen.getByRole('button', {name: '终端字体选择，当前为 默认终端字体'})
		expect(summary).toHaveAttribute('aria-expanded', 'false')
		expect(screen.queryByRole('radiogroup', {name: '终端字体'})).not.toBeInTheDocument()
		await user.click(summary)
		expect(await screen.findByRole('radio', {name: '选择终端字体 默认终端字体'})).toBeChecked()
	})

	it('保存的不可用字体仍显示在可展开的当前字体摘要中', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
		  agentChatDisplayStyle: 'detailed',
		  workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', terminalFontFamily: 'Removed Mono', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    bindings.ListTerminalFonts.mockResolvedValue([{family: '', spacing: 'mono'}])
    render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		expect(await screen.findByText('当前字体不可用')).toBeInTheDocument()
		const summary = screen.getByRole('button', {name: '终端字体选择，当前为 Removed Mono'})
		expect(summary).toHaveAttribute('aria-expanded', 'false')
		expect(screen.queryByRole('radiogroup', {name: '终端字体'})).not.toBeInTheDocument()
		await user.click(summary)
		expect(await screen.findByRole('radio', {name: '选择终端字体 Removed Mono'})).toBeChecked()
	})

  it('选择探测到的 Shell 并保存', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await waitFor(() => expect(bindings.DetectShells).toHaveBeenCalledOnce())
    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端 Shell'}))
    await user.click(screen.getByLabelText('探测到的 Shell'))
    await user.click(screen.getByRole('option', {name: '/bin/zsh'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(bindings.SaveSettings).toHaveBeenCalledWith({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces',
		gitScanDepth: 3,
      taskTreeWidth: 360,
		colorScheme: 'light',
		terminalFontFamily: '',
		terminalFontSize: 13,
		terminalTheme: expect.objectContaining({background: '#070A16', foreground: '#E8ECFF'}),
		terminalShortcuts: [],
		terminalNoteTemplate: {originalPrefix: '原文：', notePrefix: '备注：', listSuffix: ''},
		windowMaximized: undefined,
		shellPath: '/bin/zsh',
      taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'pending',
		statusManagementMode: 'title-change',
		statusManagementHTTPPort: 0,
		httpServiceEnabled: false,
		remoteAccessEnabled: false,
		remoteAccessPort: 18766,
		remoteAccessPublicOrigin: '',
    })
  })

  it('允许手动设置 Shell 路径', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await waitFor(() => expect(bindings.DetectShells).toHaveBeenCalledOnce())
    await user.click(screen.getByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端 Shell'}))
    const shellPath = await screen.findByRole('textbox', {name: 'Shell 路径'})
    await user.clear(shellPath)
    await user.type(shellPath, '/custom/shell')
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(bindings.SaveSettings).toHaveBeenCalledWith({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces',
		gitScanDepth: 3,
      taskTreeWidth: 360,
		colorScheme: 'light',
		terminalFontFamily: '',
		terminalFontSize: 13,
		terminalTheme: expect.objectContaining({background: '#070A16', foreground: '#E8ECFF'}),
		terminalShortcuts: [],
		terminalNoteTemplate: {originalPrefix: '原文：', notePrefix: '备注：', listSuffix: ''},
		windowMaximized: undefined,
		shellPath: '/custom/shell',
      taskMenuItems: fixedTaskMenuItems,
      activeTaskStatus: 'pending',
		statusManagementMode: 'title-change',
		statusManagementHTTPPort: 0,
		httpServiceEnabled: false,
		remoteAccessEnabled: false,
		remoteAccessPort: 18766,
		remoteAccessPublicOrigin: '',
    })
  })

  it('在设置中捕获终端快捷键并保存有序输入动作', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端快捷键'}))
    await user.click(screen.getByRole('button', {name: '新增快捷键'}))
    const capture = screen.getByRole('textbox', {name: '按键组合'})
    fireEvent.keyDown(capture, {key: 'Enter', shiftKey: true})

    expect(capture).toHaveValue('Shift+Enter')
    const keyAction = screen.getByRole('textbox', {name: '按键动作录入'})
    fireEvent.keyDown(keyAction, {key: 'Tab', shiftKey: true})
    expect(keyAction).toHaveValue('Shift+Tab')
    await user.click(screen.getByRole('button', {name: '添加按键动作'}))
    const addedKeyAction = screen.getAllByRole('textbox', {name: '按键动作录入'})[1]
    fireEvent.keyDown(addedKeyAction, {key: 'C', ctrlKey: true})
    expect(addedKeyAction).toHaveValue('Ctrl+C')

    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      terminalShortcuts: [{
        id: expect.any(String),
        shortcut: 'Shift+Enter',
        steps: [
          {kind: 'text', text: '\\'},
          {kind: 'key', key: 'Tab', modifiers: ['Shift']},
          {kind: 'key', key: 'C', modifiers: ['Ctrl']},
        ],
      }],
    }))
  })

  it('在设置中编辑生效程序范围并随快捷键保存', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: [
        ...fixedTaskMenuItems,
        {id: 'menu.codex', kind: 'command', name: 'Codex', command: 'codex', showTerminal: true},
        {id: 'menu.powershell', kind: 'command', name: 'PowerShell', command: 'powershell', showTerminal: true},
      ],
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端快捷键'}))
    await user.click(screen.getByRole('button', {name: '新增快捷键'}))
    const capture = screen.getByRole('textbox', {name: '按键组合'})
    fireEvent.keyDown(capture, {key: 'Enter', shiftKey: true})

    await user.click(screen.getByRole('button', {name: '添加生效程序'}))
    fireEvent.change(screen.getByRole('combobox', {name: '快捷键 1 生效程序 1'}), {target: {value: 'codex'}})
    await user.click(screen.getByRole('button', {name: '添加生效程序'}))
    fireEvent.change(screen.getByRole('combobox', {name: '快捷键 1 生效程序 2'}), {target: {value: 'powershell'}})

    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      terminalShortcuts: [{
        id: expect.any(String),
        shortcut: 'Shift+Enter',
        steps: [
          {kind: 'text', text: '\\'},
          {kind: 'key', key: 'Enter', modifiers: []},
        ],
        includePrograms: ['codex', 'powershell'],
      }],
    }))
  })

  it('移除已配置的生效程序并保存', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: [
        ...fixedTaskMenuItems,
        {id: 'menu.codex', kind: 'command', name: 'Codex', command: 'codex', showTerminal: true},
        {id: 'menu.powershell', kind: 'command', name: 'PowerShell', command: 'powershell', showTerminal: true},
      ],
      terminalShortcuts: [{
        id: 'shortcut-1', shortcut: 'Shift+Enter',
        steps: [{kind: 'text', text: '\\'}, {kind: 'key', key: 'Enter'}],
        includePrograms: ['codex', 'powershell'],
      }],
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端快捷键'}))

    await user.click(screen.getByRole('button', {name: '删除快捷键 1 生效程序 1'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      terminalShortcuts: [{
        id: 'shortcut-1',
        shortcut: 'Shift+Enter',
        steps: [{kind: 'text', text: '\\'}, {kind: 'key', key: 'Enter'}],
        includePrograms: ['powershell'],
      }],
    }))
  })

  it('生效程序下拉仅列出可显示终端的程序', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: [
        ...fixedTaskMenuItems,
        {id: 'menu.codex', kind: 'command', name: 'Codex', command: 'codex', showTerminal: true},
        {id: 'menu.background', kind: 'command', name: '后台任务', command: 'background-task', showTerminal: false},
      ],
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端快捷键'}))
    await user.click(screen.getByRole('button', {name: '新增快捷键'}))
    await user.click(screen.getByRole('button', {name: '添加生效程序'}))

    const select = screen.getByRole('combobox', {name: '快捷键 1 生效程序 1'})
    const optionValues = Array.from(select.querySelectorAll('option')).map((option) => (option as HTMLOptionElement).value)
    expect(optionValues).toEqual(['', 'sh', 'codex'])
  })

  it('读取未保存修饰键的按键动作时仍可打开快捷键设置', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      terminalShortcuts: [{
        id: 'shortcut-1', shortcut: 'Shift+Enter',
        steps: [{kind: 'text', text: '\\'}, {kind: 'key', key: 'Enter'}],
      }],
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端快捷键'}))

    expect(screen.getByRole('textbox', {name: '按键动作录入'})).toHaveValue('Enter')
  })

  it('取消快捷键草稿不会持久化，重复组合键保存失败时保留设置对话框', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockRejectedValue(new Error('快捷键 "Shift+Enter" 重复'))
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端快捷键'}))
    await user.click(screen.getByRole('button', {name: '新增快捷键'}))
    await user.click(screen.getByRole('button', {name: '取消'}))
    await user.click(screen.getByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '终端快捷键'}))
    expect(screen.getByText('尚未配置快捷键')).toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '新增快捷键'}))
    const capture = screen.getByRole('textbox', {name: '按键组合'})
    fireEvent.keyDown(capture, {key: 'Enter', shiftKey: true})
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(await screen.findByText('快捷键 "Shift+Enter" 重复')).toBeInTheDocument()
    expect(screen.getByRole('dialog', {name: '设置'})).toBeInTheDocument()
  })

  it('设置中切换会话界面样式并保存后生效，取消不改变选择', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: fixedTaskMenuItems,
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    expect(screen.getByRole('radio', {name: /详细/})).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('radio', {name: /精简/}))
    await user.click(screen.getByRole('button', {name: '取消'}))
    expect(bindings.SaveSettings).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', {name: '设置'}))
    expect(screen.getByRole('radio', {name: /详细/})).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('radio', {name: /精简/}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({agentChatDisplayStyle: 'compact'})))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '设置'})).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', {name: '设置'}))
    expect(screen.getByRole('radio', {name: /精简/})).toHaveAttribute('aria-checked', 'true')
  })

  it('保存会话界面样式失败时保留设置弹窗并提示错误', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: fixedTaskMenuItems,
    })
    bindings.SaveSettings.mockRejectedValue(new Error('会话样式保存失败'))
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('radio', {name: /精简/}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(await screen.findByText('会话样式保存失败')).toBeInTheDocument()
    expect(screen.getByRole('dialog', {name: '设置'})).toBeInTheDocument()
  })

  it('未选择会话界面样式时启动弹出不可跳过的选择框', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    render(<App/>)

    const dialog = await screen.findByRole('dialog', {name: '选择会话界面样式'})
    expect(within(dialog).getByRole('radio', {name: /详细/})).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', {name: /精简/})).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', {name: '关闭'})).not.toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', {name: '选择会话界面样式'})).toBeInTheDocument()

    const overlay = document.querySelector('.bg-snap-ink\\/40')
    expect(overlay).not.toBeNull()
    fireEvent.pointerDown(overlay as Element)
    fireEvent.click(overlay as Element)
    expect(screen.getByRole('dialog', {name: '选择会话界面样式'})).toBeInTheDocument()
  })

  it('选择会话界面样式后立即保存，重启不再弹出', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    render(<App/>)

    const dialog = await screen.findByRole('dialog', {name: '选择会话界面样式'})
    await user.click(within(dialog).getByRole('radio', {name: /精简/}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({agentChatDisplayStyle: 'compact'})))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '选择会话界面样式'})).not.toBeInTheDocument())

    cleanup()
    bindings.GetSettings.mockResolvedValue({
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
      agentChatDisplayStyle: 'compact',
    })
    render(<App/>)
    await screen.findByRole('button', {name: '设置'})
    expect(screen.queryByRole('dialog', {name: '选择会话界面样式'})).not.toBeInTheDocument()
  })

  it('首次选择样式保存失败时保持弹窗并可重试', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    bindings.SaveSettings
      .mockRejectedValueOnce(new Error('样式保存失败'))
      .mockImplementationOnce(async (next) => next)
    render(<App/>)

    const dialog = await screen.findByRole('dialog', {name: '选择会话界面样式'})
    const compact = within(dialog).getByRole('radio', {name: /精简/})
    await user.click(compact)

    expect(await screen.findByText('样式保存失败')).toBeInTheDocument()
    expect(screen.getByRole('dialog', {name: '选择会话界面样式'})).toBeInTheDocument()
    expect(compact).toBeEnabled()

    await user.click(compact)
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '选择会话界面样式'})).not.toBeInTheDocument())
    expect(bindings.SaveSettings).toHaveBeenCalledTimes(2)
  })

  it('加载设置失败时不弹出样式选择框', async () => {
    bindings.GetSettings.mockRejectedValue(new Error('设置读取失败'))
    render(<App/>)

    expect(await screen.findByText('设置读取失败')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', {name: '选择会话界面样式'})).not.toBeInTheDocument()
  })

  it('设置弹窗扩展内容宽度并允许分类标签横向滚动', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))

    const dialog = screen.getByRole('dialog', {name: '设置'})
    const tabList = within(dialog).getByRole('tablist', {name: '设置分类'})
    expect(dialog).toHaveClass('max-w-6xl')
    expect(within(dialog).getByTestId('settings-scroll')).toHaveClass('overflow-auto')
    expect(tabList).toHaveClass('w-full', 'overflow-x-auto')
    expect(within(tabList).getByRole('tab', {name: '任务模板'})).toHaveClass('flex-none')
  })

	it('在设置中编辑任务模板字段并选择当前模板', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '任务模板'}))
		await user.click(screen.getByRole('button', {name: '新增模板'}))
		const editor = screen.getByRole('dialog', {name: '新增任务模板'})
		await user.type(within(editor).getByRole('textbox', {name: /模板名称/}), '发布任务')
		await user.type(within(editor).getByRole('textbox', {name: /字段 1 键/}), 'environment')
		await user.type(within(editor).getByRole('textbox', {name: /字段 1 显示名称/}), '环境')
		await user.type(within(editor).getByRole('textbox', {name: '字段 1 默认值'}), 'production')
		await user.click(within(editor).getByLabelText('必填'))
		await user.click(within(editor).getByLabelText('注入生命周期环境变量'))
		await user.click(within(editor).getByRole('button', {name: '新增字段'}))
		await user.type(within(editor).getByRole('textbox', {name: /字段 2 键/}), 'deploy')
		await user.type(within(editor).getByRole('textbox', {name: /字段 2 显示名称/}), '立即部署')
		await user.selectOptions(within(editor).getByRole('combobox', {name: '字段 2 类型'}), '布尔值')
		// 字段 2 类型已通过 selectOptions 选择
		await user.click(within(editor).getByLabelText('默认选中'))
		await user.click(within(editor).getByLabelText('必填（必须勾选）'))
		await user.click(within(editor).getAllByLabelText('注入生命周期环境变量')[1])
		await user.click(within(editor).getByRole('button', {name: '保存模板'}))

		await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增任务模板'})).not.toBeInTheDocument())
		await user.selectOptions(screen.getByRole('combobox', {name: '当前任务模板'}), '发布任务')
		// 当前任务模板已通过 selectOptions 选择
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledOnce())
		const saved = bindings.SaveSettings.mock.calls[0][0]
		expect(saved.taskTemplates).toEqual([expect.objectContaining({
			name: '发布任务',
			fields: [
				{key: 'environment', displayName: '环境', inputType: 'string', required: true, defaultValue: 'production', injectEnvironment: true, multiple: false, updatable: true},
				{key: 'deploy', displayName: '立即部署', inputType: 'bool', required: true, defaultValue: true, injectEnvironment: true, multiple: false, updatable: true},
			],
		})])
		expect(saved.activeTaskTemplateId).toBe(saved.taskTemplates[0].id)
	})

	it('模板目录字段支持多目录并可在创建后锁定', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '任务模板'}))
		await user.click(screen.getByRole('button', {name: '新增模板'}))
		const editor = screen.getByRole('dialog', {name: '新增任务模板'})
		await user.type(within(editor).getByRole('textbox', {name: /模板名称/}), '项目目录')
		await user.type(within(editor).getByRole('textbox', {name: /字段 1 键/}), 'sources')
		await user.type(within(editor).getByRole('textbox', {name: /字段 1 显示名称/}), '源码目录')
		await user.selectOptions(within(editor).getByRole('combobox', {name: '字段 1 类型'}), '目录')

		expect(within(editor).queryByRole('textbox', {name: '字段 1 默认值'})).not.toBeInTheDocument()
		expect(within(editor).queryByLabelText('注入生命周期环境变量')).not.toBeInTheDocument()
		await user.click(within(editor).getByLabelText('支持多个目录'))
		await user.click(within(editor).getByLabelText('创建后允许更新'))
		await user.click(within(editor).getByLabelText('必填'))
		await user.click(within(editor).getByRole('button', {name: '保存模板'}))
		await user.selectOptions(screen.getByRole('combobox', {name: '当前任务模板'}), '项目目录')
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledOnce())
		const saved = bindings.SaveSettings.mock.calls[0][0]
		expect(saved.taskTemplates[0].fields[0]).toEqual({
			key: 'sources', displayName: '源码目录', inputType: 'directories', required: true,
			defaultValue: null, injectEnvironment: false, multiple: true, updatable: false,
		})
	})

	it('保存非模板设置后重新打开设置仍显示已保存模板', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{
				id: 'release', name: '发布模板', fields: [{key: 'environment', displayName: '环境', inputType: 'string', required: false, defaultValue: '', injectEnvironment: false}],
			}],
			activeTaskTemplateId: 'release',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '终端 Shell'}))
		const shellPath = screen.getByRole('textbox', {name: 'Shell 路径'})
		await user.clear(shellPath)
		await user.type(shellPath, '/bin/zsh')
		await user.click(screen.getByRole('button', {name: '保存'}))
		await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
			taskTemplates: [expect.objectContaining({id: 'release'})],
			activeTaskTemplateId: 'release',
		})))

		await waitFor(() => expect(screen.queryByRole('dialog', {name: '设置'})).not.toBeInTheDocument())
		await user.click(screen.getByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '任务模板'}))
		expect(within(screen.getByRole('dialog', {name: '设置'})).getByText('1 个字段 · 当前使用')).toBeInTheDocument()
	})

	it('活动任务引用模板时禁用对应删除按钮，已完成任务不会阻止删除', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([
			{id: 'running-release', title: '正在发布', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z', taskTemplateId: 'release', templateFields: {environment: 'production'}},
			{id: 'completed-archive', title: '已归档', description: '', status: 'completed', createdAt: '2026-07-22T00:00:00Z', taskTemplateId: 'archive', templateFields: {retention: '30d'}},
		])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [
				{id: 'release', name: '发布模板', fields: [{key: 'environment', displayName: '环境', inputType: 'string', required: false, defaultValue: '', injectEnvironment: false}]},
				{id: 'archive', name: '归档模板', fields: [{key: 'retention', displayName: '保留期', inputType: 'string', required: false, defaultValue: '', injectEnvironment: false}]},
			],
			activeTaskTemplateId: 'release',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '任务模板'}))
		const protectedDelete = screen.getByRole('button', {name: '删除任务模板 发布模板'})
		const completedDelete = screen.getByRole('button', {name: '删除任务模板 归档模板'})
		expect(protectedDelete).toBeDisabled()
		expect(completedDelete).toBeEnabled()
		await user.hover(protectedDelete.parentElement!)
		expect(protectedDelete).toHaveAttribute('title', '未执行或执行中的任务正在使用此模板，暂不能删除')

		await user.click(completedDelete)
		await user.click(screen.getByRole('button', {name: '保存'}))
		await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
			taskTemplates: [expect.objectContaining({id: 'release'})],
		})))
	})

	it('历史活动任务缺少模板 ID 时禁用所有模板删除按钮', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([{
			id: 'legacy-pending', title: '旧任务', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z', templateFields: {environment: 'production'},
		}])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [
				{id: 'release', name: '发布模板', fields: [{key: 'environment', displayName: '环境', inputType: 'string', required: false, defaultValue: '', injectEnvironment: false}]},
				{id: 'archive', name: '归档模板', fields: [{key: 'retention', displayName: '保留期', inputType: 'string', required: false, defaultValue: '', injectEnvironment: false}]},
			],
			activeTaskTemplateId: 'release',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '任务模板'}))
		const protectedDelete = screen.getByRole('button', {name: '删除任务模板 发布模板'})
		expect(protectedDelete).toBeDisabled()
		expect(screen.getByRole('button', {name: '删除任务模板 归档模板'})).toBeDisabled()
		await user.hover(protectedDelete.parentElement!)
		expect(protectedDelete).toHaveAttribute('title', '未执行或执行中的旧任务包含无法归属的模板字段，完成这些任务后才能删除模板')
	})

  it('通过颜色选择器创建未执行任务', async () => {
    const user = userEvent.setup()
    bindings.CreateTask.mockResolvedValue({
      id: 'task-2', title: '彩色任务', description: '', status: 'pending', color: '#22c55e', createdAt: '2026-07-22T00:00:00Z',
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '新建任务'}))
    await user.type(await screen.findByRole('textbox', {name: '标题'}), '彩色任务')
    fireEvent.change(screen.getByLabelText('任务颜色'), {target: {value: '#22c55e'}})
    await user.click(screen.getByRole('button', {name: '创建'}))

    expect(bindings.CreateTask).toHaveBeenCalledWith('彩色任务', '', '#22c55e')
  })

  it('长任务表单在弹窗内滚动并保持创建操作可达', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '新建任务'}))

    const dialog = screen.getByRole('dialog', {name: '新建任务'})
    const form = dialog.querySelector('form')
    expect(form).not.toBeNull()
    expect(dialog).toHaveClass('flex', 'flex-col', 'overflow-hidden')
    expect(dialog).not.toHaveClass('overflow-y-auto')
    expect(form).toHaveStyle({display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: '0'})
    const content = within(dialog).getByTestId('task-dialog-content')
    expect(content).toHaveStyle({overflowY: 'auto', flex: '1 1 auto', minHeight: '0'})
    expect(content.style.overscrollBehavior).toBe('contain')
    const title = within(dialog).getByText('新建任务')
    const create = within(dialog).getByRole('button', {name: '创建'})
    expect(content.contains(title)).toBe(false)
    expect(content.contains(create)).toBe(false)
    expect(title.parentElement).toHaveClass('flex-none')
    expect(create.parentElement).toHaveClass('flex-none')
    expect(create).toBeVisible()
  })

  it('短任务表单不创建额外滚动容器', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '新建任务'}))

    const dialog = screen.getByRole('dialog', {name: '新建任务'})
    const content = within(dialog).getByTestId('task-dialog-content')
    expect(dialog).toHaveClass('overflow-hidden')
    expect(dialog).not.toHaveClass('overflow-y-auto')
    expect(content).toHaveStyle({overflowY: 'auto'})
    expect(content.style.overscrollBehavior).toBe('contain')
    // jsdom 不计算布局；结构上只有内容区是滚动容器，短内容在浏览器中不会出现滚动条。
    expect(content.scrollHeight).toBe(content.clientHeight)
  })

  it('新建任务随机预选颜色并将其用于创建请求', async () => {
    const user = userEvent.setup()
    const random = vi.spyOn(Math, 'random').mockReturnValue(0)
    bindings.CreateTask.mockResolvedValue({
      id: 'task-2', title: '随机颜色任务', description: '', status: 'pending', color: '#ef4444', createdAt: '2026-07-22T00:00:00Z',
    })

    try {
      render(<App/>)

      await user.click(await screen.findByRole('button', {name: '新建任务'}))
      expect(screen.getByLabelText('任务颜色')).toHaveValue('#ef4444')
      await user.type(screen.getByRole('textbox', {name: '标题'}), '随机颜色任务')
      await user.click(screen.getByRole('button', {name: '创建'}))

      expect(bindings.CreateTask).toHaveBeenCalledWith('随机颜色任务', '', '#ef4444')
    } finally {
      random.mockRestore()
    }
  })

	it('当前模板字段在新建任务中显示默认值并随表单保存', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{
				id: 'release', name: '发布任务', fields: [
					{key: 'environment', displayName: '环境', inputType: 'string', required: true, defaultValue: 'development', injectEnvironment: true},
					{key: 'deploy', displayName: '立即部署', inputType: 'bool', required: false, defaultValue: false, injectEnvironment: true},
				],
			}],
			activeTaskTemplateId: 'release',
		})
		bindings.CreateTaskWithExtraInfoAndTemplateFields.mockResolvedValue({
			id: 'task-template', title: '发布 API', description: '', color: '#4f46e5', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
			templateFields: {environment: 'production', deploy: false},
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		expect(screen.getByRole('textbox', {name: /环境/})).toHaveValue('development')
		expect(screen.getByLabelText('立即部署')).not.toBeChecked()
		const description = screen.getByRole('textbox', {name: '任务描述'})
		const templateFields = screen.getByTestId('task-template-fields')
		expect(description.compareDocumentPosition(templateFields) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
		expect(templateFields.compareDocumentPosition(screen.getByLabelText('任务颜色')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
		await user.clear(screen.getByRole('textbox', {name: /环境/}))
		await user.type(screen.getByRole('textbox', {name: /环境/}), 'production')
		await user.type(screen.getByRole('textbox', {name: '标题'}), '发布 API')
		await user.click(screen.getByRole('button', {name: '创建'}))

		await waitFor(() => expect(bindings.CreateTaskWithExtraInfoAndTemplateFields).toHaveBeenCalledWith(
			'发布 API', '', expect.any(String), [], {environment: 'production', deploy: false},
		))
	})

	it('多目录字段通过选择器逐项添加，取消不改变值且拒绝重复目录', async () => {
		const user = userEvent.setup()
		const directoryPicker = vi.fn()
			.mockResolvedValueOnce('/tmp/project-a/src')
			.mockResolvedValueOnce('')
			.mockResolvedValueOnce('/tmp/project-b/src')
			.mockResolvedValueOnce('/tmp/project-b/src')
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{id: 'directories', name: '项目目录', fields: [
				{key: 'sources', displayName: '源码目录', inputType: 'directories', required: true, defaultValue: [], injectEnvironment: false, multiple: true, updatable: true},
			]}], activeTaskTemplateId: 'directories',
		})
		bindings.CreateTaskWithExtraInfoAndTemplateFields.mockResolvedValue({
			id: 'directory-task', title: '目录任务', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			templateFields: {sources: ['/tmp/project-b/src']},
		})
		render(<App directoryPicker={directoryPicker}/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		expect(screen.queryByRole('textbox', {name: /源码目录/})).not.toBeInTheDocument()
		await user.type(screen.getByRole('textbox', {name: '标题'}), '目录任务')
		await user.click(screen.getByRole('button', {name: '创建'}))
		await screen.findByText('字段“源码目录”不能为空')
		expect(bindings.CreateTaskWithExtraInfoAndTemplateFields).not.toHaveBeenCalled()
		await user.click(screen.getByRole('button', {name: '添加目录到源码目录'}))
		expect(screen.getByText('/tmp/project-a/src')).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '重新选择源码目录 1'}))
		expect(screen.getByText('/tmp/project-a/src')).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '添加目录到源码目录'}))
		expect(screen.getByText('/tmp/project-b/src')).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '添加目录到源码目录'}))
		await screen.findByText('目录“/tmp/project-b/src”已选择')
		await user.click(screen.getByRole('button', {name: '移除源码目录 1'}))
		expect(screen.queryByText('/tmp/project-a/src')).not.toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '创建'}))

		await waitFor(() => expect(bindings.CreateTaskWithExtraInfoAndTemplateFields).toHaveBeenCalledWith(
			'目录任务', '', expect.any(String), [], {sources: ['/tmp/project-b/src']},
		))
	})

	it('单目录字段只能选择且已有任务按模板创建后锁定', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([{
			id: 'locked-directory', title: '锁定目录', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			taskTemplateId: 'directories', templateFields: {source: ['/tmp/project-a/src']},
		}])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{id: 'directories', name: '项目目录', fields: [
				{key: 'source', displayName: '源码目录', inputType: 'directories', required: true, defaultValue: [], injectEnvironment: false, multiple: false, updatable: false},
			]}], activeTaskTemplateId: 'directories',
		})
		render(<App directoryPicker={vi.fn()}/>)

		await screen.findByText('锁定目录')
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		expect(screen.getByText('/tmp/project-a/src')).toBeInTheDocument()
		expect(screen.getByText('创建后不可更新')).toBeInTheDocument()
		expect(screen.queryByRole('textbox', {name: /源码目录/})).not.toBeInTheDocument()
		expect(screen.queryByRole('button', {name: /重新选择源码目录/})).not.toBeInTheDocument()
		expect(screen.queryByRole('button', {name: /移除源码目录/})).not.toBeInTheDocument()

		await user.click(screen.getByRole('button', {name: '取消'}))
		await user.click(screen.getByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '任务模板'}))
		await user.click(screen.getByRole('button', {name: '编辑'}))
		const templateEditor = screen.getByRole('dialog', {name: '编辑任务模板'})
		await user.click(within(templateEditor).getByLabelText('创建后允许更新'))
		await user.click(within(templateEditor).getByRole('button', {name: '保存模板'}))
		await user.click(screen.getByRole('button', {name: '保存'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '设置'})).not.toBeInTheDocument())
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		expect(screen.getByRole('button', {name: '重新选择源码目录 1'})).toBeInTheDocument()
	})

	it('切换当前模板后仍按任务原模板展示并锁定目录字段', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([{
			id: 'locked-directory', title: '锁定目录', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			taskTemplateId: 'directories', templateFields: {source: ['/tmp/project-a/src']},
		}])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [
				{id: 'directories', name: '项目目录', fields: [
					{key: 'source', displayName: '源码目录', inputType: 'directories', required: true, defaultValue: [], injectEnvironment: false, multiple: false, updatable: false},
				]},
				{id: 'release', name: '发布任务', fields: [
					{key: 'environment', displayName: '环境', inputType: 'string', required: false, defaultValue: 'production', injectEnvironment: false, updatable: true},
				]},
			], activeTaskTemplateId: 'release',
		})
		render(<App directoryPicker={vi.fn()}/>)

		await screen.findByText('锁定目录')
		await user.click(screen.getByText('锁定目录'))
		expect(screen.getByText('项目目录')).toBeInTheDocument()
		expect(screen.getByText('/tmp/project-a/src')).toBeInTheDocument()
		expect(screen.queryByText('发布任务')).not.toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		const taskDialog = screen.getByRole('dialog', {name: '编辑任务'})
		expect(within(taskDialog).getByText('创建后不可更新')).toBeInTheDocument()
		expect(within(taskDialog).getByText('/tmp/project-a/src')).toBeInTheDocument()
		expect(within(taskDialog).queryByRole('textbox', {name: /环境/})).not.toBeInTheDocument()
	})

	it('单目录选择后透传后端拒绝信息并保留任务表单', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{id: 'directories', name: '项目目录', fields: [
				{key: 'source', displayName: '源码目录', inputType: 'directories', required: true, defaultValue: [], injectEnvironment: false, multiple: false, updatable: true},
			]}], activeTaskTemplateId: 'directories',
		})
		bindings.CreateTaskWithExtraInfoAndTemplateFields.mockRejectedValue(new Error('任务模板字段“源码目录”的目录不存在: /tmp/missing'))
		render(<App directoryPicker={async () => '/tmp/missing'}/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		await user.type(screen.getByRole('textbox', {name: '标题'}), '无效目录')
		await user.click(screen.getByRole('button', {name: '选择目录 源码目录'}))
		expect(screen.getByText('/tmp/missing')).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '创建'}))

		await screen.findByText('任务模板字段“源码目录”的目录不存在: /tmp/missing')
		expect(screen.getByRole('dialog', {name: '新建任务'})).toBeInTheDocument()
	})

	it('默认分支模板要求输入分支', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{id: 'preset.task-template.default-branch', name: '默认分支', fields: [
				{key: 'branch', displayName: '默认分支', inputType: 'string', required: true, defaultValue: '', injectEnvironment: false},
			]}], activeTaskTemplateId: 'preset.task-template.default-branch',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		expect(screen.getByRole('textbox', {name: /默认分支/})).toHaveValue('')
		const title = screen.getByRole('textbox', {name: '标题'})
		await user.type(title, '迭代任务')
		const form = title.closest('form')
		if (!form) {
			throw new Error('未找到任务表单')
		}
		fireEvent.submit(form)

		await screen.findByText('字段“默认分支”不能为空')
		expect(bindings.CreateTaskWithExtraInfoAndTemplateFields).not.toHaveBeenCalled()
	})

	it('编辑旧任务时恢复当前字段值并隐藏历史字段', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([{
			id: 'task-template-old', title: '旧发布任务', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			templateFields: {environment: 'production', legacy: 'preserved'},
		}])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{id: 'release', name: '发布任务', fields: [
				{key: 'environment', displayName: '环境', inputType: 'string', required: true, defaultValue: 'staging', injectEnvironment: false},
			]}], activeTaskTemplateId: 'release',
		})
		bindings.UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains.mockResolvedValue({
			id: 'task-template-old', title: '旧发布任务', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			templateFields: {environment: 'production', legacy: 'preserved'},
		})
		render(<App/>)

		await screen.findByText('旧发布任务')
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		expect(screen.getByRole('textbox', {name: /环境/})).toHaveValue('production')
		expect(screen.queryByText('legacy')).not.toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains).toHaveBeenCalledWith(
			'task-template-old', '旧发布任务', '', '#4f46e5', [], {environment: 'production'}, {},
		))
	})

	it('模板必填字符串和布尔字段阻止提交，满足后才创建任务', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			taskTemplates: [{id: 'release', name: '发布任务', fields: [
				{key: 'environment', displayName: '环境', inputType: 'string', required: true, defaultValue: '', injectEnvironment: false},
				{key: 'deploy', displayName: '立即部署', inputType: 'bool', required: true, defaultValue: false, injectEnvironment: false},
			]}], activeTaskTemplateId: 'release',
		})
		bindings.CreateTaskWithExtraInfoAndTemplateFields.mockResolvedValue({
			id: 'task-required-template', title: '必填模板任务', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		const title = screen.getByRole('textbox', {name: '标题'})
		await user.type(title, '必填模板任务')
		const form = title.closest('form')
		if (!form) {
			throw new Error('未找到任务表单')
		}
		fireEvent.submit(form)
		await screen.findByText('字段“环境”不能为空')
		expect(bindings.CreateTaskWithExtraInfoAndTemplateFields).not.toHaveBeenCalled()
		await user.type(screen.getByRole('textbox', {name: /环境/}), 'production')
		fireEvent.submit(form)
		await screen.findByText('字段“立即部署”必须勾选')
		expect(bindings.CreateTaskWithExtraInfoAndTemplateFields).not.toHaveBeenCalled()
		await user.click(screen.getByLabelText('立即部署'))
		fireEvent.submit(form)
		await waitFor(() => expect(bindings.CreateTaskWithExtraInfoAndTemplateFields).toHaveBeenCalledWith(
			'必填模板任务', '', expect.any(String), [], {environment: 'production', deploy: true},
		))
	})

	it('新建任务套用默认命令链预设，并通过链选择绑定保存', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleChains: [
				{id: 'start-chain', name: '启动准备', commands: [{commandId: 'system.lifecycle.create-workspace', arguments: []}], applicableHooks: ['postStart']},
				{id: 'end-chain', name: '结束清理', commands: [{commandId: 'system.lifecycle.delete-workspace', arguments: []}], applicableHooks: ['beforeEnd']},
			],
			lifecyclePresets: [{id: 'default', name: '默认流程', chains: {postStart: 'start-chain', beforeEnd: 'end-chain'}}],
			defaultLifecyclePresetId: 'default',
		})
		bindings.CreateTaskWithExtraInfoAndLifecycleChains.mockResolvedValue({
			id: 'task-new', title: '带链任务', description: '', color: '#4f46e5', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		expect(screen.getByLabelText('命令链预设')).toHaveTextContent('默认流程')
		expect(screen.getByLabelText('开始后')).toHaveTextContent('启动准备')
		const titleInput = document.querySelector<HTMLInputElement>('input[required]')
		const taskForm = titleInput?.closest('form')
		if (!titleInput || !taskForm) {
			throw new Error('未找到新建任务表单')
		}
		fireEvent.change(titleInput, {target: {value: '带链任务'}})
		fireEvent.submit(taskForm)

		await waitFor(() => expect(bindings.CreateTaskWithExtraInfoAndLifecycleChains).toHaveBeenCalledWith(
			'带链任务', '', expect.any(String), [], {postStart: 'start-chain', beforeEnd: 'end-chain'},
		))
	})

	it('新安装展示普通 git 仓默认预设并保存展开后的链映射', async () => {
		const user = userEvent.setup()
		const createWorkspace = {id: 'system.lifecycle-chain.create-workspace', name: '创建任务工作目录', commands: [{commandId: 'system.lifecycle.create-workspace', arguments: []}], applicableHooks: ['beforeStart']}
		const deleteWorkspace = {id: 'system.lifecycle-chain.delete-workspace', name: '删除任务工作目录', commands: [{commandId: 'system.lifecycle.delete-workspace', arguments: []}], applicableHooks: ['postEnd']}
		const iterationsAI = {id: 'preset.lifecycle-chain.iterations-ai', name: 'iterations-ai', commands: [{commandId: 'system.lifecycle.create-workspace', arguments: []}], applicableHooks: ['beforeStart']}
		const updateRepositories = {id: 'preset.lifecycle-chain.update-repositories', name: '更新框架仓库', commands: [{commandId: 'system.lifecycle.git-clone', arguments: ['dir=workspaces']}], applicableHooks: ['updateTask']}
		const gitClone = {id: 'preset.lifecycle-chain.git-clone', name: 'git克隆', commands: [{commandId: 'system.lifecycle.update-default-branch', arguments: []}, {commandId: 'system.lifecycle.create-workspace', arguments: []}, {commandId: 'system.lifecycle.git-clone', arguments: []}], applicableHooks: ['beforeStart']}
		const gitUpdate = {id: 'preset.lifecycle-chain.git-update', name: '普通git更新', commands: [{commandId: 'system.lifecycle.update-default-branch', arguments: []}, {commandId: 'system.lifecycle.git-clone', arguments: []}], applicableHooks: ['updateTask']}
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleChains: [createWorkspace, deleteWorkspace, iterationsAI, updateRepositories, gitClone, gitUpdate],
			lifecyclePresets: [
				{id: 'preset.lifecycle-preset.default', name: '默认预设', chains: {beforeStart: createWorkspace.id, postEnd: deleteWorkspace.id}},
				{id: 'preset.lifecycle-preset.company-framework', name: '公司框架', chains: {beforeStart: iterationsAI.id, postEnd: deleteWorkspace.id, updateTask: updateRepositories.id}},
				{id: 'preset.lifecycle-preset.git-repository', name: '普通git仓', chains: {beforeStart: gitClone.id, postEnd: deleteWorkspace.id, updateTask: gitUpdate.id}},
			],
			defaultLifecyclePresetId: 'preset.lifecycle-preset.git-repository',
		})
		bindings.CreateTaskWithExtraInfoAndLifecycleChains.mockResolvedValue({
			id: 'task-git-repository', title: '普通 git 仓任务', description: '', color: '#4f46e5', status: 'pending', createdAt: '2026-08-12T00:00:00Z',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		expect(screen.getByLabelText('默认预设')).toHaveTextContent('普通git仓')
		const gitPresetRow = screen.getByLabelText('删除预设 普通git仓').parentElement?.parentElement as HTMLElement
		expect(gitPresetRow).toHaveTextContent('普通git仓')
		expect(gitPresetRow).toHaveTextContent('默认')
		expect(screen.getAllByText('git克隆').length).toBeGreaterThan(0)
		expect(screen.getAllByText('公司框架').length).toBeGreaterThan(0)
		await user.click(screen.getByRole('button', {name: '取消'}))

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		expect(screen.getByLabelText('命令链预设')).toHaveTextContent('普通git仓')
		expect(screen.getByLabelText('开始前')).toHaveTextContent('git克隆')
		expect(screen.getByLabelText('开始后')).toHaveTextContent('不执行命令链')
		expect(screen.getByLabelText('结束前')).toHaveTextContent('不执行命令链')
		expect(screen.getByLabelText('结束后')).toHaveTextContent('删除任务工作目录')
		expect(screen.getByLabelText('更新任务后')).toHaveTextContent('普通git更新')
		await user.type(screen.getByRole('textbox', {name: '标题'}), '普通 git 仓任务')
		await user.click(screen.getByRole('button', {name: '创建'}))

		await waitFor(() => expect(bindings.CreateTaskWithExtraInfoAndLifecycleChains).toHaveBeenCalledWith(
			'普通 git 仓任务', '', expect.any(String), [], {
				beforeStart: 'preset.lifecycle-chain.git-clone',
				postEnd: 'system.lifecycle-chain.delete-workspace',
				updateTask: 'preset.lifecycle-chain.git-update',
			},
		))
	})

	it('新建任务选择不使用预设时显式保存空命令链映射', async () => {
		const user = userEvent.setup()
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleChains: [{id: 'prepare', name: '开始前准备', commands: [], applicableHooks: ['beforeStart']}],
			lifecyclePresets: [{id: 'default', name: '默认流程', chains: {beforeStart: 'prepare'}}], defaultLifecyclePresetId: 'default',
		})
		bindings.CreateTaskWithExtraInfoAndLifecycleChains.mockResolvedValue({
			id: 'task-empty-preset', title: '空预设任务', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		await user.click(screen.getByLabelText('命令链预设'))
		await user.click(await screen.findByRole('option', {name: '不使用预设'}))
		await user.type(screen.getByRole('textbox', {name: '标题'}), '空预设任务')
		await user.click(screen.getByRole('button', {name: '创建'}))

		await waitFor(() => expect(bindings.CreateTaskWithExtraInfoAndLifecycleChains).toHaveBeenCalledWith(
			'空预设任务', '', expect.any(String), [], {},
		))
	})

	it('按钩子范围筛选新建任务链，并在编辑任务时锁定链选择', async () => {
		const user = userEvent.setup()
		const beforeStartChain = {id: 'before-start-chain', name: '开始前准备', commands: [{commandId: 'prepare', arguments: []}], applicableHooks: ['beforeStart']}
		const postStartChain = {id: 'post-start-chain', name: '开始后通知', commands: [{commandId: 'notify', arguments: []}], applicableHooks: ['postStart']}
		bindings.ListTasks.mockResolvedValue([{
			id: 'task-scoped', title: '有范围的任务', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
			lifecycleChains: {beforeStart: beforeStartChain.id, postStart: postStartChain.id},
		}])
		const scopedSettings = {
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
		lifecycleChains: [beforeStartChain, postStartChain], lifecyclePresets: [{id: 'scoped-default', name: '范围默认预设', chains: {beforeStart: beforeStartChain.id, postStart: postStartChain.id}}], defaultLifecyclePresetId: 'scoped-default',
		}
		bindings.GetSettings.mockResolvedValue(scopedSettings)
		bindings.SaveSettings.mockImplementation(async (next) => ({...scopedSettings, ...next}))
		bindings.UpdateTask.mockResolvedValue({
			id: 'task-scoped', title: '更新后的范围任务', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
			lifecycleChains: {beforeStart: beforeStartChain.id, postStart: postStartChain.id},
		})
		bindings.UpdateTaskWithExtraInfoAndLifecycleChains.mockResolvedValue({
			id: 'task-scoped', title: '更新后的范围任务', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
			lifecycleChains: {beforeStart: beforeStartChain.id, postStart: postStartChain.id},
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		const beforeStartSelect = screen.getByLabelText('开始前')
		expect(within(beforeStartSelect).getByRole('option', {name: '开始前准备'})).toBeInTheDocument()
		expect(within(beforeStartSelect).queryByRole('option', {name: '开始后通知'})).not.toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '取消'}))

		await user.click(await screen.findByRole('tab', {name: /执行中/}))
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		expect(screen.getByLabelText('开始前')).toHaveAttribute('aria-disabled', 'true')
		expect(screen.getByLabelText('开始后')).toHaveAttribute('aria-disabled', 'true')
		await user.clear(screen.getByRole('textbox', {name: '标题'}))
		await user.type(screen.getByRole('textbox', {name: '标题'}), '更新后的范围任务')
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.UpdateTask).toHaveBeenCalledWith('task-scoped', '更新后的范围任务', '', '#4f46e5'))
		expect(bindings.UpdateTaskWithExtraInfoAndLifecycleChains).not.toHaveBeenCalled()
	})

	it('编辑未执行任务时可修改命令链', async () => {
		const user = userEvent.setup()
		const beforeStartChain = {id: 'before-start-chain', name: '开始前准备', commands: [{commandId: 'prepare', arguments: []}], applicableHooks: ['beforeStart']}
		const postStartChain = {id: 'post-start-chain', name: '开始后通知', commands: [{commandId: 'notify', arguments: []}], applicableHooks: ['postStart']}
		bindings.ListTasks.mockResolvedValue([{
			id: 'task-pending-chain', title: '待调整链任务', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			lifecycleChains: {beforeStart: beforeStartChain.id},
		}])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleChains: [beforeStartChain, postStartChain], lifecyclePresets: [{id: 'prepare', name: '准备预设', chains: {beforeStart: beforeStartChain.id}}],
		})
		bindings.UpdateTaskWithExtraInfoAndLifecycleChains.mockResolvedValue({
			id: 'task-pending-chain', title: '待调整链任务', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			lifecycleChains: {beforeStart: beforeStartChain.id, postStart: postStartChain.id},
		})
		render(<App/>)

		await screen.findByText('待调整链任务')
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		expect(screen.getByLabelText('命令链预设')).toHaveTextContent('准备预设')
		expect(screen.getByLabelText('开始后')).not.toHaveAttribute('aria-disabled', 'true')
		await user.click(screen.getByLabelText('开始后'))
		await user.click(await screen.findByRole('option', {name: '开始后通知'}))
		expect(screen.getByLabelText('命令链预设')).toHaveTextContent('自定义')
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.UpdateTaskWithExtraInfoAndLifecycleChains).toHaveBeenCalledWith(
			'task-pending-chain', '待调整链任务', '', '#4f46e5', [], {beforeStart: beforeStartChain.id, postStart: postStartChain.id},
		))
	})

	it('生命周期设置管理预设并可切换默认预设', async () => {
		const user = userEvent.setup()
		const beforeStartChain = {id: 'prepare-chain', name: '开始前准备', commands: [{commandId: 'prepare', arguments: []}], applicableHooks: ['beforeStart']}
		const lifecycleSettings = {
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleChains: [beforeStartChain], lifecyclePresets: [{id: 'default', name: '默认预设', chains: {beforeStart: beforeStartChain.id}}], defaultLifecyclePresetId: 'default',
		}
		bindings.GetSettings.mockResolvedValue(lifecycleSettings)
		bindings.SaveDefaultLifecyclePreset.mockResolvedValue({...lifecycleSettings, defaultLifecyclePresetId: ''})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		expect(screen.getByLabelText('默认预设')).toHaveTextContent('默认预设')
		await user.click(screen.getByRole('button', {name: '新增预设'}))
		const presetDialog = screen.getByRole('dialog', {name: '新增命令链预设'})
		await user.type(within(presetDialog).getByRole('textbox', {name: '预设名称'}), '发布预设')
		await user.click(within(presetDialog).getByLabelText('开始前'))
		await user.click(await screen.findByRole('option', {name: '开始前准备'}))
		await user.click(within(presetDialog).getByRole('button', {name: '保存预设'}))
		await waitFor(() => expect(bindings.SaveLifecyclePreset).toHaveBeenCalledWith(expect.objectContaining({name: '发布预设', chains: {beforeStart: 'prepare-chain'}})))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增命令链预设'})).not.toBeInTheDocument())

		await user.click(screen.getByLabelText('默认预设'))
		await user.click(await screen.findByRole('option', {name: '不设置默认预设'}))
		expect(bindings.SaveDefaultLifecyclePreset).toHaveBeenCalledWith('')
		const defaultPresetRow = screen.getByLabelText('删除预设 默认预设').parentElement?.parentElement as HTMLElement
		await user.click(within(defaultPresetRow).getByRole('button', {name: '复制'}))
		expect(bindings.CopyLifecyclePreset).toHaveBeenCalledWith('default')
		await user.click(screen.getByLabelText('删除预设 默认预设'))
		expect(bindings.DeleteLifecyclePreset).toHaveBeenCalledWith('default')
	})

	it('编辑已完成任务时锁定命令链', async () => {
		const user = userEvent.setup()
		const postEndChain = {id: 'post-end-chain', name: '结束后清理', commands: [{commandId: 'cleanup', arguments: []}], applicableHooks: ['postEnd']}
		bindings.ListTasks.mockResolvedValue([{
			id: 'task-completed-chain', title: '已完成链任务', description: '', status: 'completed', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			lifecycleChains: {postEnd: postEndChain.id},
		}])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleChains: [postEndChain], lifecyclePresets: [], activeTaskStatus: 'completed',
		})
		bindings.UpdateTask.mockResolvedValue({
			id: 'task-completed-chain', title: '已完成链任务', description: '', status: 'completed', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z',
			lifecycleChains: {postEnd: postEndChain.id},
		})
		render(<App/>)

		await screen.findByText('已完成链任务')
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		expect(screen.getByLabelText('结束后')).toHaveAttribute('aria-disabled', 'true')
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.UpdateTask).toHaveBeenCalledWith('task-completed-chain', '已完成链任务', '', '#4f46e5'))
		expect(bindings.UpdateTaskWithExtraInfoAndLifecycleChains).not.toHaveBeenCalled()
	})

	it('命令和链管理按适用范围保存并筛选命令', async () => {
		const user = userEvent.setup()
		const beforeStartCommand = {id: 'prepare', kind: 'custom', name: '开始前命令', command: 'prepare', arguments: [], applicableHooks: ['beforeStart']}
		const postStartCommand = {id: 'notify', kind: 'custom', name: '开始后命令', command: 'notify', arguments: [], applicableHooks: ['postStart']}
		bindings.ListLifecycleCommands.mockResolvedValue([beforeStartCommand, postStartCommand])
		bindings.ListLifecycleCommandChains.mockResolvedValue([])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleCommands: [beforeStartCommand, postStartCommand], lifecycleChains: [], lifecyclePresets: [],
		})
		bindings.SaveLifecycleCommand.mockResolvedValue({...beforeStartCommand, id: 'new-command', name: '新命令'})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		await screen.findByText('开始前命令')
		await user.click(screen.getByRole('button', {name: '新增链'}))
		const chainDialog = screen.getByRole('dialog', {name: '新增命令链'})
		expect(within(chainDialog).getByText('请先选择命令链适用范围。')).toBeInTheDocument()
		await user.click(within(chainDialog).getByLabelText('开始前'))
		expect(await within(chainDialog).findByLabelText('开始前命令')).toBeInTheDocument()
		expect(within(chainDialog).queryByLabelText('开始后命令')).not.toBeInTheDocument()
    await user.click(within(chainDialog).getByRole('button', {name: '取消'}))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', {name: '新增命令链'})).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', {name: '新增命令'}))
		const commandDialog = screen.getByRole('dialog', {name: '新增命令'})
		expect(within(commandDialog).getByRole('button', {name: '保存命令'})).toBeDisabled()
		expect(within(commandDialog).getByRole('textbox', {name: '固定参数（每行一个）'})).toBeInTheDocument()
		expect(within(commandDialog).getByLabelText('允许在命令链中追加参数')).not.toBeChecked()
		await user.type(within(commandDialog).getByRole('textbox', {name: '命令名称'}), '新命令')
		await user.type(within(commandDialog).getByRole('textbox', {name: '可执行命令'}), 'new-command')
		await user.click(within(commandDialog).getByLabelText('开始前'))
		await user.click(within(commandDialog).getByRole('button', {name: '保存命令'}))
		await waitFor(() => expect(bindings.SaveLifecycleCommand).toHaveBeenCalledWith(expect.objectContaining({name: '新命令', command: 'new-command', chainArgumentMode: 'disabled', applicableHooks: ['beforeStart']})))
	})

	it('命令链管理提供扩展规则帮助', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		await user.click(screen.getByRole('button', {name: '查看命令链扩展规则'}))

		const helpDialog = screen.getByRole('dialog', {name: '命令链扩展规则'})
		expect(within(helpDialog).getByText(/固定参数会先于命令链追加参数传入/)).toBeInTheDocument()
		expect(within(helpDialog).getByText(/前一条自定义命令的原始标准输出/)).toBeInTheDocument()
		expect(within(helpDialog).getByText('baseURL')).toBeInTheDocument()
		expect(within(helpDialog).getByText(/只通过标准输入提供，不是终端环境变量/)).toBeInTheDocument()
		expect(within(helpDialog).getByText(/dir=<相对目录>/)).toBeInTheDocument()
		expect(within(helpDialog).getByText(/从链首重新执行/)).toBeInTheDocument()

		await user.click(within(helpDialog).getByRole('button', {name: '关闭'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '命令链扩展规则'})).not.toBeInTheDocument())
	})

	it('在命令链中配置 Git 参数并显示系统使用文档', async () => {
		const user = userEvent.setup()
		const gitCommand = {
			id: 'system.lifecycle.git-clone', kind: 'git-clone', name: 'Git 仓库克隆', arguments: [],
			chainArgumentMode: 'enabled',
			documentation: '参数可留空；留空时每个内置 Git 项目将克隆到任务工作目录下的 <项目名称>。填写时使用 dir=<相对目录>，将克隆到任务工作目录下的 <dir>/<项目名称>。',
			applicableHooks: ['beforeStart', 'beforeEnd', 'updateTask'],
		}
		bindings.ListLifecycleCommands.mockResolvedValue([gitCommand])
		bindings.ListLifecycleCommandChains.mockResolvedValue([])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleCommands: [gitCommand], lifecycleChains: [], lifecyclePresets: [],
		})
		bindings.SaveLifecycleCommandChain.mockImplementation(async (chain) => ({...chain, id: 'git-chain'}))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		expect(await screen.findByText(/参数可留空/)).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '新增链'}))
		const chainDialog = screen.getByRole('dialog', {name: '新增命令链'})
		await user.type(within(chainDialog).getByRole('textbox', {name: '命令链名称'}), '克隆仓库')
		await user.click(within(chainDialog).getByLabelText('开始前'))
		await user.click(within(chainDialog).getByLabelText('Git 仓库克隆'))
		const argumentsInput = within(chainDialog).getByRole('textbox', {name: 'Git 仓库克隆 追加参数（每行一个）'})
		await user.type(argumentsInput, 'dir=repositories')
		await user.click(within(chainDialog).getByRole('button', {name: '保存命令链'}))

		await waitFor(() => expect(bindings.SaveLifecycleCommandChain).toHaveBeenCalledWith({
			id: '', name: '克隆仓库', commands: [{commandId: 'system.lifecycle.git-clone', arguments: ['dir=repositories']}], applicableHooks: ['beforeStart'],
		}))
	})

	it('允许命令链将 Git 克隆目录参数留空', async () => {
		const user = userEvent.setup()
		const gitCommand = {
			id: 'system.lifecycle.git-clone', kind: 'git-clone', name: 'Git 仓库克隆', arguments: [],
			chainArgumentMode: 'enabled', documentation: '参数可留空；留空时克隆到任务工作目录。',
			applicableHooks: ['beforeStart', 'beforeEnd', 'updateTask'],
		}
		bindings.ListLifecycleCommands.mockResolvedValue([gitCommand])
		bindings.ListLifecycleCommandChains.mockResolvedValue([])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleCommands: [gitCommand], lifecycleChains: [], lifecyclePresets: [],
		})
		bindings.SaveLifecycleCommandChain.mockImplementation(async (chain) => ({...chain, id: 'git-chain'}))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		await user.click(screen.getByRole('button', {name: '新增链'}))
		const chainDialog = screen.getByRole('dialog', {name: '新增命令链'})
		await user.type(within(chainDialog).getByRole('textbox', {name: '命令链名称'}), '默认目录克隆')
		await user.click(within(chainDialog).getByLabelText('开始前'))
		await user.click(within(chainDialog).getByLabelText('Git 仓库克隆'))
		await user.click(within(chainDialog).getByRole('button', {name: '保存命令链'}))

		await waitFor(() => expect(bindings.SaveLifecycleCommandChain).toHaveBeenCalledWith({
			id: '', name: '默认目录克隆', commands: [{commandId: 'system.lifecycle.git-clone', arguments: []}], applicableHooks: ['beforeStart'],
		}))
	})

	it('在命令链中配置指定 Git 仓库初始化参数并显示约束', async () => {
		const user = userEvent.setup()
		const cloneRepositoryCommand = {
			id: 'system.lifecycle.git-clone-repository', kind: 'git-clone-repository', name: '克隆指定 Git 仓库', arguments: [],
			chainArgumentMode: 'enabled',
			documentation: '参数：repository=<仓库地址>（必填）；dir=<相对目录>（可选）。仓库直接克隆到任务工作目录或指定子目录本身，不读取 Git 附加信息。目标必须为空目录，非空目录会失败。分支使用任务模板的 branch 字段；为空时由远程默认分支决定。',
			applicableHooks: ['beforeStart', 'postStart'],
		}
		bindings.ListLifecycleCommands.mockResolvedValue([cloneRepositoryCommand])
		bindings.ListLifecycleCommandChains.mockResolvedValue([])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleCommands: [cloneRepositoryCommand], lifecycleChains: [], lifecyclePresets: [],
		})
		bindings.SaveLifecycleCommandChain.mockImplementation(async (chain) => ({...chain, id: 'clone-template'}))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		expect(await screen.findByText(/repository=<仓库地址>（必填）/)).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '新增链'}))
		const chainDialog = screen.getByRole('dialog', {name: '新增命令链'})
		await user.type(within(chainDialog).getByRole('textbox', {name: '命令链名称'}), '初始化任务目录')
		await user.click(within(chainDialog).getByLabelText('开始前'))
		expect(within(chainDialog).getByLabelText('克隆指定 Git 仓库')).toBeInTheDocument()
		await user.click(within(chainDialog).getByLabelText('克隆指定 Git 仓库'))
		const argumentsInput = within(chainDialog).getByRole('textbox', {name: '克隆指定 Git 仓库 追加参数（每行一个）'})
		await user.type(argumentsInput, 'repository=https://example.com/template.git\ndir=template')
		expect(within(chainDialog).getByText(/目标必须为空目录，非空目录会失败/)).toBeInTheDocument()
		await user.click(within(chainDialog).getByRole('button', {name: '保存命令链'}))

		await waitFor(() => expect(bindings.SaveLifecycleCommandChain).toHaveBeenCalledWith({
			id: '', name: '初始化任务目录', commands: [{commandId: 'system.lifecycle.git-clone-repository', arguments: ['repository=https://example.com/template.git', 'dir=template']}], applicableHooks: ['beforeStart'],
		}))
	})

	it('在命令链中配置更新默认分支参数', async () => {
		const user = userEvent.setup()
		const updateDefaultBranchCommand = {
			id: 'system.lifecycle.update-default-branch', kind: 'update-default-branch', name: '更新默认分支', arguments: [],
			chainArgumentMode: 'enabled', documentation: '参数可留空；templateField=<字段键>（可选），省略时使用 branch。',
			applicableHooks: ['beforeStart', 'postStart', 'updateTask'],
		}
		bindings.ListLifecycleCommands.mockResolvedValue([updateDefaultBranchCommand])
		bindings.ListLifecycleCommandChains.mockResolvedValue([])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleCommands: [updateDefaultBranchCommand], lifecycleChains: [], lifecyclePresets: [],
		})
		bindings.SaveLifecycleCommandChain.mockImplementation(async (chain) => ({...chain, id: 'default-branch-chain'}))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		expect(await screen.findByText(/templateField=<字段键>/)).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '新增链'}))
		const chainDialog = screen.getByRole('dialog', {name: '新增命令链'})
		await user.type(within(chainDialog).getByRole('textbox', {name: '命令链名称'}), '设置发布分支')
		await user.click(within(chainDialog).getByLabelText('开始前'))
		await user.click(within(chainDialog).getByLabelText('更新默认分支'))
		await user.type(within(chainDialog).getByRole('textbox', {name: '更新默认分支 追加参数（每行一个）'}), 'templateField=release_branch')
		await user.click(within(chainDialog).getByRole('button', {name: '保存命令链'}))

		await waitFor(() => expect(bindings.SaveLifecycleCommandChain).toHaveBeenCalledWith({
			id: '', name: '设置发布分支', commands: [{commandId: 'system.lifecycle.update-default-branch', arguments: ['templateField=release_branch']}], applicableHooks: ['beforeStart'],
		}))
	})

	it('禁止链级追加参数时隐藏输入框但保留历史值', async () => {
		const user = userEvent.setup()
		const command = {
			id: 'deploy', kind: 'custom', name: '部署', command: 'deploy', arguments: ['--fixed'], chainArgumentMode: 'disabled', applicableHooks: ['beforeStart'],
		}
		const chain = {
			id: 'deploy-chain', name: '部署链', commands: [{commandId: 'deploy', arguments: ['--saved-extra']}], applicableHooks: ['beforeStart'],
		}
		bindings.ListLifecycleCommands.mockImplementation(async () => [command])
		bindings.ListLifecycleCommandChains.mockResolvedValue([chain])
		bindings.GetSettings.mockImplementation(async () => ({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleCommands: [command], lifecycleChains: [chain], lifecyclePresets: [],
		}))
		bindings.SaveLifecycleCommandChain.mockResolvedValue(chain)
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		await screen.findByText('部署链')
		await user.click(screen.getByRole('button', {name: '编辑命令链 部署链'}))
		const chainDialog = screen.getByRole('dialog', {name: '编辑命令链'})
		expect(within(chainDialog).queryByRole('textbox', {name: '部署 追加参数（每行一个）'})).not.toBeInTheDocument()
		await user.click(within(chainDialog).getByRole('button', {name: '保存命令链'}))
		await waitFor(() => expect(bindings.SaveLifecycleCommandChain).toHaveBeenCalledWith({
			id: 'deploy-chain', name: '部署链', commands: [{commandId: 'deploy', arguments: ['--saved-extra']}], applicableHooks: ['beforeStart'],
		}))
	})

	it('重新允许链级追加参数后显示既有参数', async () => {
		const user = userEvent.setup()
		const command = {
			id: 'deploy', kind: 'custom', name: '部署', command: 'deploy', arguments: ['--fixed'], chainArgumentMode: 'enabled', applicableHooks: ['beforeStart'],
		}
		const chain = {
			id: 'deploy-chain', name: '部署链', commands: [{commandId: 'deploy', arguments: ['--saved-extra']}], applicableHooks: ['beforeStart'],
		}
		bindings.ListLifecycleCommands.mockResolvedValue([command])
		bindings.ListLifecycleCommandChains.mockResolvedValue([chain])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			lifecycleCommands: [command], lifecycleChains: [chain], lifecyclePresets: [],
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '生命周期编排'}))
		await screen.findByText('部署链')
		await user.click(screen.getByRole('button', {name: '编辑命令链 部署链'}))
		const chainDialog = screen.getByRole('dialog', {name: '编辑命令链'})
		expect(within(chainDialog).getByRole('textbox', {name: '部署 追加参数（每行一个）'})).toHaveValue('--saved-extra')
	})

	it('管理内置 Git 模板，并以默认值创建可复用信息', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [
				{key: 'name', displayName: '项目名称', defaultValue: ''},
				{key: 'repository', displayName: '仓库地址', defaultValue: 'git@example.com:team/api.git'},
			],
			parameters: [{key: 'branch', displayName: '仓库分支', required: true}],
		}])
		bindings.SaveExtraInfo.mockResolvedValue({
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [
				{key: 'name', displayName: '项目名称', value: 'API 服务'},
				{key: 'repository', displayName: '仓库地址', value: 'git@example.com:team/api.git'},
			],
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '分类模板'}))
		expect(screen.getByText('内置 Git')).toBeInTheDocument()
		expect(screen.getByRole('button', {name: '删除模板 git'})).toBeDisabled()
		expect(screen.getAllByRole('button', {name: '新增信息'})).toHaveLength(1)
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		expect(screen.getByRole('combobox', {name: '选择模板'})).toHaveTextContent('Git')
		await user.type(screen.getByRole('textbox', {name: '项目名称'}), 'API 服务')
		expect(screen.getByRole('textbox', {name: '仓库地址'})).toHaveValue('git@example.com:team/api.git')
		await user.click(screen.getByRole('button', {name: '保存信息'}))

		await waitFor(() => expect(bindings.SaveExtraInfo).toHaveBeenCalledWith(expect.objectContaining({
			id: '', templateId: 'git-template', catalogue: 'git', fields: expect.arrayContaining([
				expect.objectContaining({key: 'name', value: 'API 服务'}),
				expect.objectContaining({key: 'repository', value: 'git@example.com:team/api.git'}),
			]),
		})))
	})

	it('打开 GitLab 导入时回填明文默认连接，失败输入关闭后恢复已保存值', async () => {
		const user = userEvent.setup()
		const saved = {address: 'https://gitlab.example.com/private/gitlab', username: 'saved-user', token: 'saved-token'}
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.GetGitLabImportDefaults.mockResolvedValue(saved)
		bindings.ListGitLabProjects.mockRejectedValue(new Error('GitLab 认证失败，请检查个人访问令牌'))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		let dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await waitFor(() => expect(within(dialog).getByLabelText('GitLab 地址')).toHaveValue(saved.address))
		expect(within(dialog).getByLabelText('GitLab 用户名')).toHaveValue(saved.username)
		expect(within(dialog).getByLabelText('个人访问令牌')).toHaveValue(saved.token)
		expect(within(dialog).getByText('GitLab 地址、用户名和访问令牌将以未加密形式保存在本机。')).toBeInTheDocument()

		await user.clear(within(dialog).getByLabelText('GitLab 用户名'))
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'failed-user')
		await user.clear(within(dialog).getByLabelText('个人访问令牌'))
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'failed-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))
		await waitFor(() => expect(within(dialog).getByText('GitLab 认证失败，请检查个人访问令牌')).toBeInTheDocument())
		await user.click(within(dialog).getByRole('button', {name: '取消'}))

		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await waitFor(() => expect(bindings.GetGitLabImportDefaults).toHaveBeenCalledTimes(2))
		expect(within(dialog).getByLabelText('GitLab 地址')).toHaveValue(saved.address)
		expect(within(dialog).getByLabelText('GitLab 用户名')).toHaveValue(saved.username)
		expect(within(dialog).getByLabelText('个人访问令牌')).toHaveValue(saved.token)
	})

	it('从 GitLab 获取项目后按当前筛选结果选择并统一切换仓库地址', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.ListGitLabProjects.mockResolvedValue({
			usesPlainHttp: true,
			projects: [
				{id: 1, name: 'api', pathWithNamespace: 'team-a/api', sshUrl: 'git@gitlab.example.com:team-a/api.git', httpUrl: 'http://gitlab.example.com/team-a/api.git', archived: false, visibility: 'private', imported: false},
				{id: 2, name: 'api', pathWithNamespace: 'team-b/api', sshUrl: 'git@gitlab.example.com:team-b/api.git', httpUrl: 'http://gitlab.example.com/team-b/api.git', archived: false, visibility: 'internal', imported: false},
				{id: 3, name: 'legacy', pathWithNamespace: 'archive/legacy', sshUrl: 'git@gitlab.example.com:archive/legacy.git', httpUrl: 'http://gitlab.example.com/archive/legacy.git', archived: true, visibility: 'private', imported: false},
				{id: 4, name: 'docs', pathWithNamespace: 'public/docs', sshUrl: 'git@gitlab.example.com:public/docs.git', httpUrl: 'http://gitlab.example.com/public/docs.git', archived: false, visibility: 'public', imported: false},
				{id: 5, name: 'existing', pathWithNamespace: 'team/existing', sshUrl: 'git@gitlab.example.com:team/existing.git', httpUrl: 'http://gitlab.example.com/team/existing.git', archived: false, visibility: 'private', imported: true},
			],
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		const dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		const address = within(dialog).getByLabelText('GitLab 地址')
		await user.type(address, 'http://gitlab.example.com')
		expect(within(dialog).getByText('访问令牌将通过未加密的 HTTP 连接发送。')).toBeInTheDocument()
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'temporary-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))

		await waitFor(() => expect(bindings.ListGitLabProjects).toHaveBeenCalledWith('http://gitlab.example.com', 'integration-user', 'temporary-token'))
		expect(within(dialog).getByText('已选择 0 项')).toBeInTheDocument()
		expect(within(dialog).getByRole('button', {name: '导入 0 个项目'})).toBeDisabled()
		expect(within(dialog).getByRole('checkbox', {name: 'existing team/existing'})).toBeDisabled()
		expect(within(dialog).getByText('已归档')).toBeInTheDocument()
		expect(within(dialog).getByLabelText('仓库地址格式')).toHaveValue('ssh')

		const filter = within(dialog).getByLabelText('筛选 GitLab 项目')
		await user.type(filter, 'TEAM-A')
		expect(within(dialog).getByText('team-a/api')).toBeInTheDocument()
		expect(within(dialog).queryByText('team-b/api')).not.toBeInTheDocument()
		await user.click(within(dialog).getByRole('button', {name: '全选当前结果'}))
		expect(within(dialog).getByText('已选择 1 项')).toBeInTheDocument()

		await user.clear(filter)
		await user.type(filter, 'team-b')
		expect(within(dialog).getByText('已选择 1 项')).toBeInTheDocument()
		await user.click(within(dialog).getByRole('button', {name: '全选当前结果'}))
		expect(within(dialog).getByText('已选择 2 项')).toBeInTheDocument()
		await user.click(within(dialog).getByRole('button', {name: '取消选择当前结果'}))
		expect(within(dialog).getByText('已选择 1 项')).toBeInTheDocument()

		await user.clear(filter)
		await user.click(within(dialog).getByRole('button', {name: '全选当前结果'}))
		expect(within(dialog).getByText('已选择 4 项')).toBeInTheDocument()
		expect(within(dialog).getByRole('checkbox', {name: 'legacy archive/legacy'})).toBeChecked()
		await user.selectOptions(within(dialog).getByLabelText('仓库地址格式'), 'https')
		expect(within(dialog).getByText('http://gitlab.example.com/team-a/api.git')).toBeInTheDocument()
		expect(within(dialog).getByText('已选择 4 项')).toBeInTheDocument()
		expect(within(dialog).getByRole('button', {name: '导入 4 个项目'})).toBeEnabled()
	})

	it('GitLab 连接失败保留输入和重试能力，关闭后清空全部凭据', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.ListGitLabProjects.mockRejectedValue(new Error('GitLab 认证失败，请检查个人访问令牌'))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		let dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://gitlab.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'wrong-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))

		await waitFor(() => expect(within(dialog).getByText('GitLab 认证失败，请检查个人访问令牌')).toBeInTheDocument())
		expect(within(dialog).getByLabelText('GitLab 地址')).toHaveValue('https://gitlab.example.com')
		expect(within(dialog).getByLabelText('GitLab 用户名')).toHaveValue('integration-user')
		expect(within(dialog).getByLabelText('个人访问令牌')).toHaveValue('wrong-token')
		expect(within(dialog).getByRole('button', {name: '获取项目'})).toBeEnabled()

		await user.click(within(dialog).getByRole('button', {name: '取消'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		expect(within(dialog).getByLabelText('GitLab 地址')).toHaveValue('')
		expect(within(dialog).getByLabelText('GitLab 用户名')).toHaveValue('')
		expect(within(dialog).getByLabelText('个人访问令牌')).toHaveValue('')
	})

	it('关闭加载中的 GitLab 弹窗后忽略晚到结果，只有当前连接会保存', async () => {
		const user = userEvent.setup()
		let resolveProjects!: (value: {projects: Array<Record<string, unknown>>, usesPlainHttp: boolean}) => void
		const currentProject = {id: 2, name: 'web', pathWithNamespace: 'current/web', sshUrl: 'git@gitlab.example.com:current/web.git', httpUrl: 'https://gitlab.example.com/current/web.git', archived: false, visibility: 'private', imported: false}
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.ListGitLabProjects
			.mockImplementationOnce(() => new Promise((resolve) => { resolveProjects = resolve }))
			.mockResolvedValueOnce({projects: [currentProject], usesPlainHttp: false})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		let dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://gitlab.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'temporary-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))
		await waitFor(() => expect(bindings.ListGitLabProjects).toHaveBeenCalledTimes(1))
		expect(within(dialog).getByLabelText('GitLab 地址')).toBeDisabled()
		expect(within(dialog).getByLabelText('GitLab 用户名')).toBeDisabled()
		expect(within(dialog).getByLabelText('个人访问令牌')).toBeDisabled()
		fireEvent.change(within(dialog).getByLabelText('GitLab 用户名'), {target: {value: 'stale-user'}})
		expect(within(dialog).getByLabelText('GitLab 用户名')).toHaveValue('integration-user')
		await user.click(within(dialog).getByRole('button', {name: '取消'}))

		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await act(async () => resolveProjects({
			usesPlainHttp: false,
			projects: [{id: 1, name: 'api', pathWithNamespace: 'team/api', sshUrl: 'git@gitlab.example.com:team/api.git', httpUrl: 'https://gitlab.example.com/team/api.git', archived: false, visibility: 'private', imported: false}],
		}))

		expect(within(dialog).getByLabelText('GitLab 地址')).toHaveValue('')
		expect(within(dialog).queryByLabelText('筛选 GitLab 项目')).not.toBeInTheDocument()
		expect(within(dialog).queryByText('team/api')).not.toBeInTheDocument()
		expect(bindings.SaveGitLabImportDefaults).not.toHaveBeenCalled()

		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://current.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'current-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'current-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))
		await waitFor(() => expect(bindings.SaveGitLabImportDefaults).toHaveBeenCalledWith('https://current.example.com', 'current-user', 'current-token'))
		expect(await within(dialog).findByText('current/web')).toBeInTheDocument()
	})

	it('保存当前 GitLab 默认连接期间禁止关闭弹窗', async () => {
		const user = userEvent.setup()
		const project = {id: 1, name: 'api', pathWithNamespace: 'team/api', sshUrl: 'git@gitlab.example.com:team/api.git', httpUrl: 'https://gitlab.example.com/team/api.git', archived: false, visibility: 'private', imported: false}
		let resolveSave!: () => void
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.ListGitLabProjects.mockResolvedValue({projects: [project], usesPlainHttp: false})
		bindings.SaveGitLabImportDefaults.mockImplementation(() => new Promise<void>((resolve) => { resolveSave = resolve }))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		const dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://gitlab.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'temporary-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))

		await waitFor(() => expect(bindings.SaveGitLabImportDefaults).toHaveBeenCalledOnce())
		expect(within(dialog).getByRole('button', {name: '取消'})).toBeDisabled()
		fireEvent.keyDown(document, {key: 'Escape'})
		expect(screen.getByRole('dialog', {name: '从 GitLab 导入'})).toBeInTheDocument()
		await act(async () => resolveSave())
		expect(await within(dialog).findByText('team/api')).toBeInTheDocument()
	})

	it('GitLab 导入进行中禁止关闭，完成后再清空并关闭', async () => {
		const user = userEvent.setup()
		const project = {id: 1, name: 'api', pathWithNamespace: 'team/api', sshUrl: 'git@gitlab.example.com:team/api.git', httpUrl: 'https://gitlab.example.com/team/api.git', archived: false, visibility: 'private', imported: false}
		let resolveImport!: (value: {imported: number, skipped: number, infos: never[]}) => void
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.ListGitLabProjects.mockResolvedValue({projects: [project], usesPlainHttp: false})
		bindings.ImportGitLabProjects.mockImplementation(() => new Promise((resolve) => { resolveImport = resolve }))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		const dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://gitlab.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'temporary-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))
		await user.click(await within(dialog).findByRole('button', {name: '全选当前结果'}))
		await user.click(within(dialog).getByRole('button', {name: '导入 1 个项目'}))

		expect(within(dialog).getByRole('button', {name: '取消'})).toBeDisabled()
		fireEvent.keyDown(document, {key: 'Escape'})
		expect(screen.getByRole('dialog', {name: '从 GitLab 导入'})).toBeInTheDocument()
		await act(async () => resolveImport({imported: 1, skipped: 0, infos: []}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '从 GitLab 导入'})).not.toBeInTheDocument())
	})

	it('GitLab 导入成功后刷新并展开 Git 信息，提示结果且重新打开时恢复凭据', async () => {
		const user = userEvent.setup()
		const template = {
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}
		const projects = [
			{id: 1, name: 'api', pathWithNamespace: 'team-a/api', sshUrl: 'git@gitlab.example.com:team-a/api.git', httpUrl: 'https://gitlab.example.com/team-a/api.git', archived: false, visibility: 'private', imported: false},
			{id: 2, name: 'api', pathWithNamespace: 'team-b/api', sshUrl: 'git@gitlab.example.com:team-b/api.git', httpUrl: 'https://gitlab.example.com/team-b/api.git', archived: false, visibility: 'private', imported: false},
		]
		const importedInfos = projects.map((project) => ({
			id: `info-${project.id}`, templateId: template.id, catalogue: 'git', parameters: [],
			fields: [{key: 'name', displayName: '项目名称', value: project.name}, {key: 'repository', displayName: '仓库地址', value: project.sshUrl}],
		}))
		bindings.ListExtraInfoTemplates.mockResolvedValue([template])
		bindings.ListExtraInfos.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue(importedInfos)
		bindings.GetGitLabImportDefaults
			.mockResolvedValueOnce({address: '', username: '', token: ''})
			.mockResolvedValue({address: 'https://gitlab.example.com', username: 'integration-user', token: 'temporary-token'})
		bindings.ListGitLabProjects.mockResolvedValue({projects, usesPlainHttp: false})
		bindings.ImportGitLabProjects.mockResolvedValue({imported: 2, skipped: 1, infos: importedInfos})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		const dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://gitlab.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'temporary-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))
		await user.click(await within(dialog).findByRole('button', {name: '全选当前结果'}))
		await user.click(within(dialog).getByRole('button', {name: '导入 2 个项目'}))

		await waitFor(() => expect(bindings.ImportGitLabProjects).toHaveBeenCalledWith(projects, 'ssh'))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '从 GitLab 导入'})).not.toBeInTheDocument())
		expect(screen.getByText('已导入 2 个项目，跳过 1 个重复项目')).toBeInTheDocument()
		const gitGroup = screen.getByRole('button', {name: /Git.*git/})
		expect(gitGroup).toHaveAttribute('aria-expanded', 'true')
		expect(screen.getByText('team-a/api')).toBeInTheDocument()
		expect(screen.getByText('team-b/api')).toBeInTheDocument()

		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		const reopened = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await waitFor(() => expect(within(reopened).getByLabelText('GitLab 地址')).toHaveValue('https://gitlab.example.com'))
		expect(within(reopened).getByLabelText('GitLab 用户名')).toHaveValue('integration-user')
		expect(within(reopened).getByLabelText('个人访问令牌')).toHaveValue('temporary-token')
	})

	it('GitLab 导入成功但列表刷新失败时保留结果并提示刷新问题', async () => {
		const user = userEvent.setup()
		const template = {
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}
		const project = {id: 1, name: 'api', pathWithNamespace: 'team/api', sshUrl: 'git@gitlab.example.com:team/api.git', httpUrl: 'https://gitlab.example.com/team/api.git', archived: false, visibility: 'private', imported: false}
		const importedInfo = {id: 'info-1', templateId: template.id, catalogue: 'git', parameters: [], fields: [{key: 'name', value: 'api'}, {key: 'repository', value: project.sshUrl}]}
		bindings.ListExtraInfoTemplates.mockResolvedValue([template])
		bindings.ListExtraInfos.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('读取 Git 信息失败'))
		bindings.ListGitLabProjects.mockResolvedValue({projects: [project], usesPlainHttp: false})
		bindings.ImportGitLabProjects.mockResolvedValue({imported: 1, skipped: 0, infos: [importedInfo]})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		const dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://gitlab.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'temporary-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))
		await user.click(await within(dialog).findByRole('button', {name: '全选当前结果'}))
		await user.click(within(dialog).getByRole('button', {name: '导入 1 个项目'}))

		await waitFor(() => expect(screen.getByText('已导入 1 个项目，跳过 0 个重复项目，但刷新列表失败：读取 Git 信息失败')).toBeInTheDocument())
		expect(screen.getByText('team/api')).toBeInTheDocument()
	})

	it('GitLab 批量保存期间锁定交互，失败后保留完整状态供重试', async () => {
		const user = userEvent.setup()
		const project = {id: 1, name: 'api', pathWithNamespace: 'team/api', sshUrl: 'git@gitlab.example.com:team/api.git', httpUrl: 'https://gitlab.example.com/team/api.git', archived: false, visibility: 'private', imported: false}
		let rejectImport!: (error: Error) => void
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.ListGitLabProjects.mockResolvedValue({projects: [project], usesPlainHttp: false})
		bindings.ImportGitLabProjects
			.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectImport = reject }))
			.mockRejectedValueOnce(new Error('批量保存 GitLab 项目失败'))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '从 GitLab 导入'}))
		const dialog = screen.getByRole('dialog', {name: '从 GitLab 导入'})
		await user.type(within(dialog).getByLabelText('GitLab 地址'), 'https://gitlab.example.com')
		await user.type(within(dialog).getByLabelText('GitLab 用户名'), 'integration-user')
		await user.type(within(dialog).getByLabelText('个人访问令牌'), 'temporary-token')
		await user.click(within(dialog).getByRole('button', {name: '获取项目'}))
		await user.type(await within(dialog).findByLabelText('筛选 GitLab 项目'), 'team')
		await user.selectOptions(within(dialog).getByLabelText('仓库地址格式'), 'https')
		await user.click(within(dialog).getByRole('button', {name: '全选当前结果'}))
		await user.click(within(dialog).getByRole('button', {name: '导入 1 个项目'}))

		expect(within(dialog).getByLabelText('GitLab 地址')).toBeDisabled()
		expect(within(dialog).getByLabelText('GitLab 用户名')).toBeDisabled()
		expect(within(dialog).getByLabelText('个人访问令牌')).toBeDisabled()
		expect(within(dialog).getByRole('button', {name: '获取项目'})).toBeDisabled()
		expect(within(dialog).getByLabelText('筛选 GitLab 项目')).toBeDisabled()
		expect(within(dialog).getByLabelText('仓库地址格式')).toBeDisabled()
		expect(within(dialog).getByRole('checkbox', {name: 'api team/api'})).toBeDisabled()
		expect(within(dialog).getByRole('button', {name: '全选当前结果'})).toBeDisabled()
		expect(within(dialog).getByRole('button', {name: '取消选择当前结果'})).toBeDisabled()
		fireEvent.change(within(dialog).getByLabelText('筛选 GitLab 项目'), {target: {value: 'changed'}})
		fireEvent.change(within(dialog).getByLabelText('仓库地址格式'), {target: {value: 'ssh'}})
		fireEvent.click(within(dialog).getByRole('checkbox', {name: 'api team/api'}))
		expect(within(dialog).getByLabelText('筛选 GitLab 项目')).toHaveValue('team')
		expect(within(dialog).getByLabelText('仓库地址格式')).toHaveValue('https')
		expect(within(dialog).getByRole('checkbox', {name: 'api team/api'})).toBeChecked()
		await act(async () => rejectImport(new Error('批量保存 GitLab 项目失败')))
		await waitFor(() => expect(within(dialog).getByText('批量保存 GitLab 项目失败')).toBeInTheDocument())
		expect(within(dialog).getByLabelText('筛选 GitLab 项目')).toHaveValue('team')
		expect(within(dialog).getByLabelText('仓库地址格式')).toHaveValue('https')
		expect(within(dialog).getByRole('checkbox', {name: 'api team/api'})).toBeChecked()
		await user.click(within(dialog).getByRole('button', {name: '导入 1 个项目'}))
		expect(bindings.ImportGitLabProjects).toHaveBeenCalledTimes(2)
	})

	it('在信息管理和任务选择器中用完整仓库路径区分同名 Git 项目', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}], parameters: [],
		}])
		bindings.ListExtraInfos.mockResolvedValue([
			{id: 'info-a', templateId: 'git-template', catalogue: 'git', parameters: [], fields: [{key: 'name', value: 'api'}, {key: 'repository', value: 'git@gitlab.example.com:team-a/api.git'}]},
			{id: 'info-b', templateId: 'git-template', catalogue: 'git', parameters: [], fields: [{key: 'name', value: 'api'}, {key: 'repository', value: 'https://gitlab.example.com/team-b/api.git'}]},
		])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		expect(screen.getByText('team-a/api')).toBeInTheDocument()
		expect(screen.getByText('team-b/api')).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '关闭'}))
		await user.click(screen.getByRole('button', {name: '新建任务'}))
		expect(screen.getByRole('checkbox', {name: 'api team-a/api'})).toBeInTheDocument()
		expect(screen.getByRole('checkbox', {name: 'api team-b/api'})).toBeInTheDocument()
	})

	it('填写 Git 仓库地址时为未填写的项目名称自动提取仓库名', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [
				{key: 'name', displayName: '项目名称', defaultValue: '   '},
				{key: 'repository', displayName: '仓库地址', defaultValue: ''},
			],
			parameters: [],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		const repository = screen.getByRole('textbox', {name: '仓库地址'})
		await user.type(repository, '  git@gitlab.jiandan100.cn:webdev/interact-study.git  ')

		expect(screen.getByRole('textbox', {name: '项目名称'})).toHaveValue('interact-study')
		expect(repository).toHaveValue('  git@gitlab.jiandan100.cn:webdev/interact-study.git  ')
		await user.clear(repository)
		await user.type(repository, 'git@gitlab.jiandan100.cn:webdev/next-project.git')
		expect(screen.getByRole('textbox', {name: '项目名称'})).toHaveValue('interact-study')
	})

	it('填写 Git 仓库地址不会覆盖已有项目名称，且无效地址不回填', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [
				{key: 'name', displayName: '项目名称', defaultValue: ''},
				{key: 'repository', displayName: '仓库地址', defaultValue: ''},
			],
			parameters: [],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		const projectName = screen.getByRole('textbox', {name: '项目名称'})
		const repository = screen.getByRole('textbox', {name: '仓库地址'})
		await user.type(projectName, '互动学习')
		await user.type(repository, 'git@gitlab.jiandan100.cn:webdev/interact-study.git')
		expect(projectName).toHaveValue('互动学习')

		await user.clear(projectName)
		await user.clear(repository)
		await user.type(repository, 'git@gitlab.jiandan100.cn:webdev/interact-study')
		expect(projectName).toHaveValue('')

		await user.clear(repository)
		await user.type(repository, 'git@gitlab.jiandan100.cn:interact-study.git')
		expect(projectName).toHaveValue('')
	})

	it('非 Git 分类的仓库地址不自动修改名称', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'source-template', catalogue: 'source', displayName: '源代码', builtIn: false,
			fields: [
				{key: 'name', displayName: '名称', defaultValue: ''},
				{key: 'repository', displayName: '仓库地址', defaultValue: ''},
			],
			parameters: [],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		await user.type(screen.getByRole('textbox', {name: '仓库地址'}), 'git@gitlab.jiandan100.cn:webdev/interact-study.git')

		expect(screen.getByRole('textbox', {name: '名称'})).toHaveValue('')
	})

	it('收起分类模板时仍可新建模板，并按当前会话预选且切换新增信息模板', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([
			{id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: false, fields: [{key: 'name', displayName: '项目名称'}], parameters: []},
			{id: 'issue-template', catalogue: 'issue', displayName: '缺陷', builtIn: false, fields: [{key: 'name', displayName: '名称'}], parameters: []},
			{id: 'incident-template', catalogue: 'incident', displayName: '事件', builtIn: false, fields: [{key: 'name', displayName: '名称'}], parameters: []},
		])
		bindings.SaveExtraInfo.mockImplementation(async (draft) => ({...draft, id: 'git-info'}))
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		const templateSection = screen.getByRole('button', {name: '分类模板'})
		expect(templateSection).toHaveAttribute('aria-expanded', 'false')
		await user.click(screen.getByRole('button', {name: '新增模板'}))
		expect(screen.getByRole('dialog', {name: '新增模板'})).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '取消'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增模板'})).not.toBeInTheDocument())

		await user.click(screen.getByRole('button', {name: '新增信息'}))
		const templateSelect = screen.getByRole('combobox', {name: '选择模板'})
		await user.click(templateSelect)
		await user.click(screen.getByRole('option', {name: 'Git（git）'}))
		await user.type(screen.getByRole('textbox', {name: '项目名称'}), 'API 服务')
		await user.click(screen.getByRole('button', {name: '保存信息'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增信息'})).not.toBeInTheDocument())

		await user.click(screen.getByRole('button', {name: '新增信息'}))
		const defaultTemplateSelect = screen.getByRole('combobox', {name: '选择模板'})
		expect(defaultTemplateSelect).toHaveTextContent('Git')
		await user.click(defaultTemplateSelect)
		await user.click(screen.getByRole('option', {name: '缺陷（issue）'}))
		expect(screen.getByRole('textbox', {name: '名称'})).toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '取消'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增信息'})).not.toBeInTheDocument())

		await user.click(templateSection)
		await user.click(screen.getByRole('button', {name: '删除模板 git'}))
		await waitFor(() => expect(screen.queryByRole('button', {name: '删除模板 git'})).not.toBeInTheDocument())
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		expect(screen.getByRole('combobox', {name: '选择模板'})).toBeInTheDocument()
	})

	it('仅有一个分类时新增信息预选该模板且仍显示选择控件', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		expect(screen.getByRole('combobox', {name: '选择模板'})).toHaveTextContent('Git')
		expect(screen.getByRole('textbox', {name: '项目名称'})).toBeInTheDocument()
	})

	it('将新增模板和新增信息放在同一管理操作栏', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		const actions = screen.getByTestId('extra-info-manager-actions')
		expect(within(actions).getByRole('button', {name: '新增模板'})).toBeInTheDocument()
		expect(within(actions).getByRole('button', {name: '新增信息'})).toBeEnabled()
	})

	it('模板和信息编辑弹窗使用中等宽度', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增模板'}))
		expect(screen.getByRole('dialog', {name: '新增模板'})).toHaveClass('max-w-2xl')
		await user.click(screen.getByRole('button', {name: '取消'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增模板'})).not.toBeInTheDocument())

		await user.click(screen.getByRole('button', {name: '新增信息'}))
		expect(screen.getByRole('dialog', {name: '新增信息'})).toHaveClass('max-w-2xl')
	})

	it('模板动态参数可切换为复选框，且不再设置必填状态', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增模板'}))
		await user.click(screen.getByRole('button', {name: '新增参数'}))
		await user.click(screen.getByLabelText('参数 1 必填'))
		await user.click(screen.getByRole('combobox', {name: '参数类型 1'}))
		await user.click(screen.getByRole('option', {name: '复选框'}))

		expect(screen.queryByLabelText('参数 1 必填')).not.toBeInTheDocument()
	})

	it('模板和信息编辑器使用清晰字段布局与平面参数分隔行', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [
				{key: 'name', displayName: '项目名称', defaultValue: ''},
				{key: 'repository', displayName: '仓库地址', defaultValue: 'git@example.com:team/api.git'},
			],
			parameters: [{key: 'branch', displayName: '仓库分支', required: true}],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增模板'}))
		const templateBasicFields = screen.getByTestId('extra-info-template-basic-fields')
		expect(getComputedStyle(templateBasicFields).display).toBe('grid')
		expect(getComputedStyle(templateBasicFields).gridTemplateColumns).toBe('repeat(auto-fit, minmax(220px, 1fr))')
		expect(screen.getByRole('textbox', {name: '分类'})).toHaveClass('text-sm')
		expect(screen.getByRole('textbox', {name: '模板备注'})).toHaveClass('text-sm')
		const templateFixedField = screen.getByTestId('extra-info-template-fixed-field-0')
		expect(getComputedStyle(templateFixedField).borderTopStyle).toBe('solid')
		expect(getComputedStyle(templateFixedField).gridTemplateColumns).toBe('minmax(0, 1fr) auto')
		await user.click(screen.getByRole('button', {name: '新增参数'}))
		const templateParameter = screen.getByTestId('extra-info-template-parameter-0')
		expect(getComputedStyle(templateParameter).borderTopStyle).toBe('solid')
		expect(getComputedStyle(templateParameter).gridTemplateColumns).toBe('minmax(0, 1fr) auto')
		await user.click(screen.getByRole('button', {name: '取消'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增模板'})).not.toBeInTheDocument())

		await user.click(screen.getByRole('button', {name: '新增信息'}))
		expect(screen.getByRole('combobox', {name: '选择模板'})).toHaveTextContent('Git')
		const draftFields = screen.getByTestId('extra-info-draft-fields')
		expect(getComputedStyle(draftFields).display).toBe('grid')
		expect(getComputedStyle(draftFields).gridTemplateColumns).toBe('1fr')
		expect(screen.getByRole('textbox', {name: '项目名称'})).toHaveClass('text-sm')
		await user.click(screen.getByRole('button', {name: '新增动态参数'}))
		const draftParameter = screen.getByTestId('extra-info-draft-parameter-0')
		expect(getComputedStyle(draftParameter).borderTopStyle).toBe('solid')
	})

	it('信息级动态参数保存默认值并在任务中作为只读定义带入', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [
				{key: 'name', displayName: '项目名称', defaultValue: ''},
				{key: 'repository', displayName: '仓库地址', defaultValue: 'git@example.com:team/api.git'},
			],
			parameters: [{key: 'branch', displayName: '仓库分支', required: false}],
		}])
		bindings.SaveExtraInfo.mockResolvedValue({
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [
				{key: 'name', displayName: '项目名称', value: 'API 服务'},
				{key: 'repository', displayName: '仓库地址', value: 'git@example.com:team/api.git'},
			],
			parameters: [{key: 'environment', displayName: '环境', required: true, value: 'production'}],
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		await user.type(screen.getByRole('textbox', {name: '项目名称'}), 'API 服务')
		await user.click(screen.getByRole('button', {name: '新增动态参数'}))
		await user.type(screen.getByRole('textbox', {name: '参数键 1'}), 'environment')
		await user.type(screen.getByRole('textbox', {name: '参数显示名称 1'}), '环境')
		await user.type(screen.getByRole('textbox', {name: '默认值 1'}), 'production')
		await user.click(screen.getByLabelText('参数 1 必填'))
		await user.click(screen.getByRole('button', {name: '保存信息'}))

		await waitFor(() => expect(bindings.SaveExtraInfo).toHaveBeenCalledWith(expect.objectContaining({
			parameters: [expect.objectContaining({key: 'environment', displayName: '环境', required: true, value: 'production'})],
		})))
		await user.click(await screen.findByRole('button', {name: '关闭'}))
		await waitFor(() => expect(screen.queryByRole('dialog', {name: '信息管理'})).not.toBeInTheDocument())
		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		await user.click(screen.getByRole('checkbox', {name: 'API 服务'}))
		expect(screen.getByRole('textbox', {name: '环境'})).toHaveValue('production')
		expect(screen.queryByRole('textbox', {name: '参数键'})).not.toBeInTheDocument()
		expect(screen.queryByRole('textbox', {name: '显示名称'})).not.toBeInTheDocument()
	})

	it('新建信息只读预览模板动态参数', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([
			{
				id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
				fields: [{key: 'name', displayName: '项目名称'}],
				parameters: [
					{key: 'branch', displayName: '仓库分支', required: true, inputType: 'text'},
					{key: 'deploy', displayName: '自动部署', required: false, inputType: 'checkbox'},
				],
			},
			{id: 'issue-template', catalogue: 'issue', displayName: '缺陷', builtIn: false, fields: [{key: 'name', displayName: '名称'}], parameters: []},
		])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		await user.click(screen.getByRole('button', {name: '新增信息'}))
		await user.click(screen.getByRole('combobox', {name: '选择模板'}))
		await user.click(screen.getByRole('option', {name: 'Git（git）'}))

		const templateParameters = screen.getByTestId('extra-info-template-parameters')
		const branch = within(templateParameters).getByTestId('extra-info-template-parameter-preview-0')
		expect(branch).toHaveTextContent('参数键：branch')
		expect(branch).toHaveTextContent('显示名称：仓库分支')
		expect(branch).toHaveTextContent('默认值：空')
		expect(branch).toHaveTextContent('必填')
		expect(within(branch).queryByRole('textbox')).not.toBeInTheDocument()
		expect(within(branch).queryByRole('checkbox')).not.toBeInTheDocument()
		expect(within(branch).queryByRole('button')).not.toBeInTheDocument()

		const deploy = within(templateParameters).getByTestId('extra-info-template-parameter-preview-1')
		expect(deploy).toHaveTextContent('参数键：deploy')
		expect(deploy).toHaveTextContent('显示名称：自动部署')
		expect(deploy).toHaveTextContent('默认值：false')
		expect(deploy).not.toHaveTextContent('必填')
		expect(screen.getByRole('button', {name: '新增动态参数'})).toBeInTheDocument()
	})

	it('按模板折叠信息并按名称搜索', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}, {
			id: 'issue-template', catalogue: 'issue', displayName: '缺陷', builtIn: false,
			fields: [{key: 'name', displayName: '名称'}], parameters: [],
		}])
		bindings.ListExtraInfos.mockResolvedValue([{
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [{key: 'name', displayName: '项目名称', value: 'API 服务'}],
		}, {
			id: 'issue-info', templateId: 'issue-template', catalogue: 'issue', fields: [{key: 'name', displayName: '名称', value: '缺陷单'}],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		const gitGroup = screen.getByRole('button', {name: /Git.*git/})
		const issueGroup = screen.getByRole('button', {name: /缺陷.*issue/})
		expect(gitGroup).toHaveAttribute('aria-expanded', 'true')
		expect(issueGroup).toHaveAttribute('aria-expanded', 'false')
		await user.type(screen.getByRole('textbox', {name: '搜索信息'}), '缺陷')
		await waitFor(() => expect(issueGroup).toHaveAttribute('aria-expanded', 'true'))
		expect(gitGroup).toBeInTheDocument()
		expect(screen.getByText('缺陷单')).toBeInTheDocument()
		expect(screen.queryByText('API 服务')).not.toBeInTheDocument()
	})

	it('隐藏没有信息的分类，但保留搜索无匹配的分类', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}, {
			id: 'issue-template', catalogue: 'issue', displayName: '缺陷', builtIn: false,
			fields: [{key: 'name', displayName: '名称'}], parameters: [],
		}])
		bindings.ListExtraInfos.mockResolvedValue([{
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [{key: 'name', displayName: '项目名称', value: 'API 服务'}],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		expect(screen.getByRole('button', {name: /Git.*git/})).toBeInTheDocument()
		expect(screen.queryByRole('button', {name: /缺陷.*issue/})).not.toBeInTheDocument()
		await user.type(screen.getByRole('textbox', {name: '搜索信息'}), '不存在')
		expect(screen.getByRole('button', {name: /Git.*git/})).toBeInTheDocument()
		expect(screen.getByText('未找到匹配的信息。')).toBeInTheDocument()
	})

	it('分类模板可以整体折叠而不影响信息分组', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}])
		bindings.ListExtraInfos.mockResolvedValue([{
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [{key: 'name', displayName: '项目名称', value: 'API 服务'}],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		const templateSection = screen.getByRole('button', {name: /分类模板/})
		expect(templateSection).toHaveAttribute('aria-expanded', 'false')
		await user.click(templateSection)
		expect(templateSection).toHaveAttribute('aria-expanded', 'true')
		await user.click(templateSection)
		expect(templateSection).toHaveAttribute('aria-expanded', 'false')
		expect(screen.queryByText('git', {selector: 'p'})).not.toBeInTheDocument()
		expect(screen.getByRole('button', {name: /Git.*git/})).toBeInTheDocument()
	})

	it('分类模板列表使用可滚动的纵向布局，避免覆盖后续模板', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}, {
			id: 'legacy-template', catalogue: 'git-legacy', displayName: '旧仓库', builtIn: false,
			fields: [{key: 'name', displayName: '项目名称'}], parameters: [],
		}, {
			id: 'other-template', catalogue: 'other', displayName: '其他', builtIn: false,
			fields: [{key: 'name', displayName: '名称'}], parameters: [],
		}])
		bindings.ListExtraInfos.mockResolvedValue([{
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [{key: 'name', displayName: '项目名称', value: 'API 服务'}],
		}, {
			id: 'legacy-info', templateId: 'legacy-template', catalogue: 'git-legacy', fields: [{key: 'name', displayName: '项目名称', value: '遗留服务'}],
		}, {
			id: 'other-info', templateId: 'other-template', catalogue: 'other', fields: [{key: 'name', displayName: '名称', value: '归档条目'}],
		}])
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '信息管理'}))
		const content = screen.getByTestId('extra-info-manager-content')
		const scrollRegion = within(content).getByTestId('extra-info-manager-scroll')
		await user.click(within(content).getByRole('button', {name: '分类模板'}))
		expect(getComputedStyle(content).display).toBe('flex')
		expect(getComputedStyle(content).flexDirection).toBe('column')
		expect(scrollRegion).toHaveClass('max-h-[55vh]', 'overflow-y-auto')
		expect(within(content).getByRole('button', {name: '关闭'})).toBeInTheDocument()
		expect([...content.querySelectorAll('p')].map((item) => item.textContent)).toEqual(['git', 'git-legacy', 'other'])
		await user.click(within(content).getByRole('button', {name: '分类模板'}))
		expect(within(content).queryByText('git', {selector: 'p'})).not.toBeInTheDocument()
		await user.type(within(content).getByRole('textbox', {name: '搜索信息'}), '归档')
		await waitFor(() => expect(within(content).getByText('归档条目')).toBeInTheDocument())
		expect(within(content).queryByText('API 服务')).not.toBeInTheDocument()
	})

	it('创建任务时按名称搜索信息，且只填写动态参数', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}],
			parameters: [{key: 'branch', displayName: '仓库分支', required: true}],
		}, {
			id: 'issue-template', catalogue: 'issue', builtIn: false,
			fields: [{key: 'name', displayName: '名称'}, {key: 'project', displayName: '项目'}], parameters: [],
		}])
		bindings.ListExtraInfos.mockResolvedValue([{
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [
				{key: 'name', displayName: '项目名称', value: 'API 服务'},
				{key: 'repository', displayName: '仓库地址', value: 'git@example.com:team/api.git'},
			],
		}, {
			id: 'issue-info', templateId: 'issue-template', catalogue: 'issue', fields: [
				{key: 'name', displayName: '名称', value: '缺陷单'}, {key: 'project', displayName: '项目', value: 'TASK-123'},
			],
		}])
		bindings.CreateTaskWithExtraInfo.mockResolvedValue({
			id: 'task-2', title: '关联 API', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z', extraInfo: [],
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		await user.type(screen.getByRole('textbox', {name: '标题'}), '关联 API')
		const search = screen.getByRole('textbox', {name: '搜索信息'})
		await user.type(search, 'API')
		await user.click(screen.getByRole('checkbox', {name: 'API 服务'}))
		expect(screen.queryByRole('textbox', {name: '项目名称'})).not.toBeInTheDocument()
		expect(screen.queryByRole('textbox', {name: '仓库地址'})).not.toBeInTheDocument()
		const taskParameter = screen.getByTestId('task-extra-info-parameter-api-info-0')
		expect(getComputedStyle(taskParameter).borderTopStyle).toBe('solid')
		await user.type(screen.getByRole('textbox', {name: '仓库分支'}), 'main')
		expect(screen.queryByRole('button', {name: '新增动态参数'})).not.toBeInTheDocument()
		expect(screen.queryByRole('textbox', {name: '参数键'})).not.toBeInTheDocument()
		expect(screen.queryByRole('textbox', {name: '显示名称'})).not.toBeInTheDocument()
		expect(screen.queryByRole('combobox', {name: '参数类型'})).not.toBeInTheDocument()
		expect(screen.queryByRole('button', {name: /删除动态参数/})).not.toBeInTheDocument()
		await user.selectOptions(screen.getByLabelText('选择分类'), 'issue')
		expect(search).toHaveValue('API')
		expect(screen.queryByRole('checkbox', {name: '缺陷单'})).not.toBeInTheDocument()
		await user.clear(search)
		await user.click(screen.getByRole('checkbox', {name: '缺陷单'}))
		expect(screen.queryByText('git · API 服务')).not.toBeInTheDocument()
		expect(screen.queryByText('issue · 缺陷单')).not.toBeInTheDocument()
		expect(screen.getByText('API 服务')).toBeInTheDocument()
		expect(screen.getAllByText('缺陷单')).not.toHaveLength(0)
		await user.click(screen.getByRole('button', {name: '创建'}))

		await waitFor(() => expect(bindings.CreateTaskWithExtraInfo).toHaveBeenCalledWith('关联 API', '', expect.any(String), expect.arrayContaining([
			expect.objectContaining({
				informationId: 'api-info', templateId: 'git-template', catalogue: 'git',
				parameters: [expect.objectContaining({key: 'branch', value: 'main'})],
			}),
			expect.objectContaining({informationId: 'issue-info', templateId: 'issue-template', catalogue: 'issue'}),
		])))
	})

	it('任务中的复选框动态参数以 true 或 false 保存', async () => {
		const user = userEvent.setup()
		bindings.ListExtraInfoTemplates.mockResolvedValue([{
			id: 'git-template', catalogue: 'git', displayName: 'Git', builtIn: true,
			fields: [{key: 'name', displayName: '项目名称'}, {key: 'repository', displayName: '仓库地址'}],
			parameters: [{key: 'branch', displayName: '仓库分支', required: false, inputType: 'checkbox'}],
		}])
		bindings.ListExtraInfos.mockResolvedValue([{
			id: 'api-info', templateId: 'git-template', catalogue: 'git', fields: [
				{key: 'name', displayName: '项目名称', value: 'API 服务'},
				{key: 'repository', displayName: '仓库地址', value: 'git@example.com:team/api.git'},
			], parameters: [],
		}])
		bindings.CreateTaskWithExtraInfo.mockResolvedValue({
			id: 'task-2', title: '发布 API', description: '', status: 'pending', color: '#4f46e5', createdAt: '2026-07-22T00:00:00Z', extraInfo: [],
		})
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '新建任务'}))
		await user.type(screen.getByRole('textbox', {name: '标题'}), '发布 API')
		await user.click(screen.getByRole('checkbox', {name: 'API 服务'}))
		const branch = screen.getByRole('checkbox', {name: '仓库分支'})
		expect(branch).not.toBeChecked()
		await user.click(branch)
		expect(screen.queryByRole('button', {name: '新增动态参数'})).not.toBeInTheDocument()
		await user.click(screen.getByRole('button', {name: '创建'}))

		await waitFor(() => expect(bindings.CreateTaskWithExtraInfo).toHaveBeenCalledWith('发布 API', '', expect.any(String), expect.arrayContaining([
			expect.objectContaining({
				parameters: expect.arrayContaining([
					expect.objectContaining({key: 'branch', inputType: 'checkbox', required: false, value: 'true'}),
				]),
			}),
		])))
	})

	it('编辑任务时保留已删除信息快照并允许修改动态参数', async () => {
		const user = userEvent.setup()
		bindings.ListTasks.mockResolvedValue([{
			id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
			extraInfo: [{
				id: 'snapshot-old', informationId: 'removed-info', templateId: 'git-template', catalogue: 'git', displayName: '旧 API 仓库',
				fields: [
					{key: 'name', displayName: '项目名称', value: '旧 API 仓库'},
					{key: 'repository', displayName: '仓库地址', value: 'git@example.com:team/old-api.git'},
				],
				parameters: [{key: 'branch', displayName: '仓库分支', required: true, value: 'main'}],
			}],
		}])
		bindings.UpdateTaskWithExtraInfo.mockResolvedValue({
			id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z', extraInfo: [],
		})
		render(<App/>)

		await user.click(await screen.findByRole('tab', {name: /执行中/}))
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
		expect(screen.getByText('旧 API 仓库（已删除）')).toBeInTheDocument()
		expect(screen.queryByRole('textbox', {name: '项目名称'})).not.toBeInTheDocument()
		const branch = screen.getByRole('textbox', {name: '仓库分支'})
		await user.clear(branch)
		await user.type(branch, 'release/1.0')
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.UpdateTaskWithExtraInfo).toHaveBeenCalledWith('task-1', '清理临时文件', '', '#4f46e5', expect.arrayContaining([
			expect.objectContaining({id: 'snapshot-old', parameters: [expect.objectContaining({key: 'branch', value: 'release/1.0'})]}),
		])))
	})

  it('将新建任务按钮放在任务与终端标题栏中', async () => {
    render(<App/>)

    const taskTreeHeader = (await screen.findByText('任务与终端')).parentElement
    if (!taskTreeHeader) {
      throw new Error('未找到任务树标题栏')
    }

    expect(within(taskTreeHeader).getByRole('button', {name: '新建任务'})).toBeInTheDocument()
  })

  it('将一键展开和收起按钮放在新建任务按钮旁边', async () => {
    const user = userEvent.setup()
    render(<App/>)

    const taskTreeHeader = (await screen.findByText('任务与终端')).parentElement
    if (!taskTreeHeader) {
      throw new Error('未找到任务树标题栏')
    }

    expect(within(taskTreeHeader).getByRole('button', {name: '收起全部任务'})).toBeInTheDocument()
    expect(within(screen.getByRole('tablist', {name: '任务状态筛选'})).queryByRole('button', {name: /全部任务/})).not.toBeInTheDocument()

    await user.click(within(taskTreeHeader).getByRole('button', {name: '收起全部任务'}))
    expect(within(taskTreeHeader).getByRole('button', {name: '展开全部任务'})).toBeInTheDocument()
  })

  it('暗色模式分隔条使用快门波普描边色', async () => {
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'dark', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    render(<App/>)

    const divider = await screen.findByRole('separator', {name: '调整任务树宽度'})
    // jsdom 无法计算 Tailwind 的 color-mix 透明度，故不断言计算色，改断言快门波普描边工具类已应用
    expect(divider).toHaveClass('bg-snap-outline/25')
  })

  it('亮色模式根容器标注 data-color-scheme=light 且文档根不附 dark 类', async () => {
    render(<App/>)
    await screen.findByRole('img', {name: '任务 AI 图标'})
    const root = document.querySelector('.taskai-app') as HTMLElement
    expect(root).toHaveAttribute('data-color-scheme', 'light')
    expect(document.documentElement).not.toHaveClass('dark')
  })

  it('暗色模式根容器标注 data-color-scheme=dark 并在文档根附 dark 类以激活暗色令牌', async () => {
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'dark', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
    })
    render(<App/>)
    await screen.findByRole('img', {name: '任务 AI 图标'})
    const root = document.querySelector('.taskai-app') as HTMLElement
    expect(root).toHaveAttribute('data-color-scheme', 'dark')
    expect(document.documentElement).toHaveClass('dark')
  })

  it('在工作台标题中展示任务 AI 图标', async () => {
    render(<App/>)

    const icon = await screen.findByRole('img', {name: '任务 AI 图标'})
    expect(icon).toHaveClass('taskai-brand-mark')
    expect(icon).toHaveAttribute('src', expect.stringContaining('task-ai-mark.svg'))
  })

  it('工作台样式不包含松林夜跑的斜纹装饰', () => {
    expect(appStyles).not.toContain('repeating-linear-gradient')
    expect(appStyles).not.toContain('#b6e338')
  })

  it('选中任务不显示容易误解为状态的斜纹尾标', () => {
    expect(appStyles).not.toContain('.taskai-task-row[data-task-selected="true"]::after')
  })

  it('通过任务操作编辑标题、描述和颜色', async () => {
    const user = userEvent.setup()
    bindings.UpdateTask.mockResolvedValue({
      id: 'task-1', title: '更新后的临时文件', description: '已补充说明', status: 'running', color: '#22c55e', createdAt: '2026-07-22T00:00:00Z',
    })
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
    expect(screen.getByText('编辑任务')).toBeInTheDocument()
    await user.clear(screen.getByRole('textbox', {name: '标题'}))
    await user.type(screen.getByRole('textbox', {name: '标题'}), '更新后的临时文件')
    await user.type(screen.getByRole('textbox', {name: '任务描述'}), '已补充说明')
    fireEvent.change(screen.getByLabelText('任务颜色'), {target: {value: '#22c55e'}})
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(bindings.UpdateTask).toHaveBeenCalledWith('task-1', '更新后的临时文件', '已补充说明', '#22c55e')
    await screen.findByText('更新后的临时文件')
  })

  it('更新任务启动命令链后立即关闭编辑窗，并按事件展示后续步骤', async () => {
    const user = userEvent.setup()
    let lifecycleEventListener: ((task: TaskRecord) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-lifecycle:event') {
        lifecycleEventListener = listener
      }
    })
    bindings.UpdateTask.mockResolvedValue({
      id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
      lifecycleExecution: {
        runId: 'update-run-1', revision: 1, hook: 'updateTask', chainId: 'update-chain',
        currentCommandId: 'prepare', currentCommandName: '准备环境', currentIndex: 1, commandCount: 2, state: 'running',
      },
    })
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '编辑任务'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText('更新后 · 准备环境 1/2')).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '任务操作'})).toBeDisabled()
    expect(screen.queryByRole('button', {name: '重试命令链'})).not.toBeInTheDocument()

    if (!lifecycleEventListener) {
      throw new Error('未注册生命周期事件监听器')
    }
    act(() => lifecycleEventListener?.({
      id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
      lifecycleExecution: {
        runId: 'update-run-1', revision: 2, hook: 'updateTask', chainId: 'update-chain',
        currentCommandId: 'deploy', currentCommandName: '部署服务', currentIndex: 2, commandCount: 2, state: 'running',
      },
    }))

    expect(await screen.findByText('更新后 · 部署服务 2/2')).toBeInTheDocument()
  })

  it('开始前命令链完成后自动切换到执行中任务标签', async () => {
    const user = userEvent.setup()
    let lifecycleEventListener: ((task: TaskRecord) => void) | undefined
		let resolveStartTask: ((task: TaskRecord) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-lifecycle:event') {
        lifecycleEventListener = listener
      }
    })
    bindings.ListTasks.mockResolvedValue([{
      id: 'task-1', title: '清理临时文件', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
    }])
    bindings.StartTask.mockImplementation(() => new Promise<TaskRecord>((resolve) => { resolveStartTask = resolve }))
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '执行'}))
		await waitFor(() => expect(bindings.StartTask).toHaveBeenCalledWith('task-1'))

    if (!lifecycleEventListener) {
      throw new Error('未注册生命周期事件监听器')
    }
    act(() => lifecycleEventListener?.({
      id: 'task-1', title: '清理临时文件', description: '', status: 'running', createdAt: '2026-07-22T00:00:00Z',
    }))
		if (!resolveStartTask) {
			throw new Error('开始任务绑定未等待返回')
		}
		const startTaskResolver = resolveStartTask
		startTaskResolver({
			id: 'task-1', title: '清理临时文件', description: '', status: 'pending', createdAt: '2026-07-22T00:00:00Z',
			lifecycleExecution: {
				runId: 'before-start-run', revision: 1, hook: 'beforeStart', chainId: 'start-chain',
				currentCommandId: 'prepare', currentCommandName: '准备环境', currentIndex: 1, commandCount: 1, state: 'running',
			},
		})

    await waitFor(() => expect(screen.getByRole('tab', {name: /执行中/})).toHaveAttribute('aria-selected', 'true'))
    const startedTask = within(screen.getByRole('navigation', {name: '任务和终端'})).getByText('清理临时文件').closest('[data-task-id]')
    expect(startedTask).toHaveAttribute('data-task-start-feedback', 'flash')
    expect(startedTask).not.toHaveTextContent('开始前')
  })

  it('右侧终端设置别名后同步更新任务树和标题栏', async () => {
    const user = userEvent.setup()
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active', title: 'zsh', command: 'zsh'})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await screen.findByText('终端视图')
    await user.click(screen.getByRole('button', {name: '设置右侧终端别名'}))

    await waitFor(() => expect(screen.getAllByText('前端调试')).toHaveLength(2))
  })

  it('正常退出后不再显示右侧终端视图', async () => {
    const user = userEvent.setup()
    let terminalEventListener: ((event: {taskId: string; terminalId: string; type: 'exited'; exitReason: 'normal'}) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-terminal:event') {
        terminalEventListener = listener
      }
    })
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active'})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await screen.findByText('终端视图')

    if (!terminalEventListener) {
      throw new Error('未注册终端事件监听器')
    }
    terminalEventListener({taskId: 'task-1', terminalId: 'terminal-1', type: 'exited', exitReason: 'normal'})

    await waitFor(() => expect(screen.queryByText('终端视图')).not.toBeInTheDocument())
  })

  it('异常退出后仍显示右侧终端快照', async () => {
    const user = userEvent.setup()
    let terminalEventListener: ((event: {taskId: string; terminalId: string; type: 'exited'; exitReason: 'unexpected'; exitCode: number}) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-terminal:event') {
        terminalEventListener = listener
      }
    })
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active'})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await screen.findByText('终端视图')

    if (!terminalEventListener) {
      throw new Error('未注册终端事件监听器')
    }
    await act(async () => {
      terminalEventListener!({taskId: 'task-1', terminalId: 'terminal-1', type: 'exited', exitReason: 'unexpected', exitCode: 1})
      await Promise.resolve()
    })

    expect(screen.getByText('终端视图')).toBeInTheDocument()
  })

	it('终端退出时清空仅属于该终端的运行期备注', async () => {
		const user = userEvent.setup()
		let terminalEventListener: ((event: {taskId: string; terminalId: string; type: 'exited'; exitReason: 'unexpected'; exitCode: number}) => void) | undefined
		runtime.EventsOn.mockImplementation((eventName, listener) => {
			if (eventName === 'task-terminal:event') {
				terminalEventListener = listener
			}
		})
		bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active'})
		render(<App/>)

		await user.click(await screen.findByRole('tab', {name: /执行中/}))
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
		await user.click(await screen.findByRole('button', {name: '添加右侧终端备注'}))
		await waitFor(() => expect(screen.getByTestId('right-terminal-note-count')).toHaveTextContent('1'))

		if (!terminalEventListener) {
			throw new Error('未注册终端事件监听器')
		}
		act(() => terminalEventListener?.({taskId: 'task-1', terminalId: 'terminal-1', type: 'exited', exitReason: 'unexpected', exitCode: 1}))

		await waitFor(() => expect(screen.getByTestId('right-terminal-note-count')).toHaveTextContent('0'))
	})

	it('在设置中编辑并保存终端备注模板', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '终端备注'}))
		fireEvent.change(screen.getByRole('textbox', {name: '原文前缀'}), {target: {value: '[原文] '}})
		fireEvent.change(screen.getByRole('textbox', {name: '备注前缀'}), {target: {value: '[备注] '}})
		fireEvent.change(screen.getByRole('textbox', {name: '列表统一后缀'}), {target: {value: '请汇总处理'}})
		await user.click(screen.getByRole('button', {name: '保存'}))

		await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
			terminalNoteTemplate: {originalPrefix: '[原文] ', notePrefix: '[备注] ', listSuffix: '请汇总处理'},
		})))
		bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active'})
		await user.click(screen.getByRole('tab', {name: /执行中/}))
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
		await waitFor(() => expect(screen.getByTestId('right-terminal-note-template')).toHaveTextContent('[原文]'))
	})

	it('取消终端备注模板草稿时保留上次保存的内容', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '终端备注'}))
		fireEvent.change(screen.getByRole('textbox', {name: '原文前缀'}), {target: {value: '临时前缀'}})
		await user.click(screen.getByRole('button', {name: '取消'}))

		await user.click(await screen.findByRole('button', {name: '设置'}))
		await user.click(screen.getByRole('tab', {name: '终端备注'}))
		expect(screen.getByRole('textbox', {name: '原文前缀'})).toHaveValue('原文：')
		expect(bindings.SaveSettings).not.toHaveBeenCalled()
	})

	it('备注操作后的清空偏好按终端保存，并在主动关闭后释放', async () => {
		const user = userEvent.setup()
		bindings.CreateTerminal
			.mockResolvedValueOnce({id: 'terminal-1', taskId: 'task-1', state: 'active', title: '终端一'})
			.mockResolvedValueOnce({id: 'terminal-2', taskId: 'task-1', state: 'active', title: '终端二'})
			.mockResolvedValueOnce({id: 'terminal-1', taskId: 'task-1', state: 'active', title: '新终端一'})
		bindings.CloseTerminal.mockResolvedValue(undefined)
		render(<App/>)

		await user.click(await screen.findByRole('tab', {name: /执行中/}))
		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
		await user.click(await screen.findByRole('button', {name: '添加右侧终端备注'}))
		await waitFor(() => expect(screen.getByTestId('right-terminal-note-count')).toHaveTextContent('1'))
		expect(screen.getByTestId('right-terminal-note-clear-after-action')).toHaveTextContent('清空')
		await user.click(screen.getByRole('button', {name: '切换右侧终端备注操作后清空'}))
		expect(screen.getByTestId('right-terminal-note-clear-after-action')).toHaveTextContent('保留')

		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
		await waitFor(() => expect(screen.getByTestId('right-terminal-note-count')).toHaveTextContent('0'))
		expect(screen.getByTestId('right-terminal-note-clear-after-action')).toHaveTextContent('清空')

		await user.click(screen.getByTestId('task-tree-terminal-title-terminal-1').closest('[role="button"]')!)
		await waitFor(() => expect(screen.getByTestId('right-terminal-note-count')).toHaveTextContent('1'))
		expect(screen.getByTestId('right-terminal-note-clear-after-action')).toHaveTextContent('保留')
		await user.click(screen.getByRole('button', {name: '关闭右侧终端'}))
		await waitFor(() => expect(bindings.CloseTerminal).toHaveBeenCalledWith('task-1', 'terminal-1'))

		await user.click(screen.getByRole('button', {name: '任务操作'}))
		await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
		await waitFor(() => expect(screen.getByTestId('right-terminal-note-count')).toHaveTextContent('0'))
		expect(screen.getByTestId('right-terminal-note-clear-after-action')).toHaveTextContent('清空')
	})

  it('主动关闭终端成功后从树和右侧终端视图移除', async () => {
    const user = userEvent.setup()
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active', title: '关闭目标'})
    bindings.CloseTerminal.mockResolvedValue(undefined)
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await screen.findByText('终端视图')

    await user.click(screen.getByRole('button', {name: '关闭终端'}))

    await waitFor(() => expect(bindings.CloseTerminal).toHaveBeenCalledWith('task-1', 'terminal-1'))
    await waitFor(() => expect(screen.queryAllByText('关闭目标')).toHaveLength(0))
    expect(screen.queryByText('终端视图')).not.toBeInTheDocument()
  })

  it('终端输出 OSC 标题后实时更新树节点和右侧终端栏', async () => {
    const user = userEvent.setup()
    let terminalEventListener: ((event: {taskId: string; terminalId: string; type: 'output'; data: string}) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-terminal:event') {
        terminalEventListener = listener
      }
    })
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active'})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await screen.findByText('终端视图')
    expect(screen.getAllByText('终端')).toHaveLength(2)

    if (!terminalEventListener) {
      throw new Error('未注册终端事件监听器')
    }
    terminalEventListener({taskId: 'task-1', terminalId: 'terminal-1', type: 'output', data: '\x1b]2;正在构建\x07'})

    await waitFor(() => expect(screen.getAllByText('正在构建')).toHaveLength(2))
    expect(bindings.ReportTerminalTitleActivity).toHaveBeenCalledWith('task-1', 'terminal-1')
    terminalEventListener({taskId: 'task-1', terminalId: 'terminal-1', type: 'output', data: '\x1b]2;正在构建\x07'})
    await waitFor(() => expect(bindings.ReportTerminalTitleActivity).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('终端 1')).not.toBeInTheDocument()
  })

	it.each([
		['title-change', false],
		['output-change', true],
		['http', false],
	] as const)('终端画面变化仅在 %s 模式下上报', async (statusManagementMode, shouldReport) => {
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
			statusManagementMode,
		})
		render(<App/>)

		await screen.findByRole('tab', {name: /执行中/})
		await act(async () => terminalVisualActivity('task-1', 'terminal-1'))

		if (shouldReport) {
			await waitFor(() => expect(bindings.ReportTerminalVisualActivity).toHaveBeenCalledWith('task-1', 'terminal-1'))
		} else {
			expect(bindings.ReportTerminalVisualActivity).not.toHaveBeenCalled()
		}
	})

  it('接收实时状态事件并在选择终端时通知后端清除未读状态', async () => {
    const user = userEvent.setup()
    let realtimeStatusListener: ((event: {version: number, taskId: string, taskStatus: 'unread' | 'working', terminalId: string, terminalStatus: 'unread' | 'working'}) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-realtime-status:event') {
        realtimeStatusListener = listener
      }
    })
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active'})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await screen.findByText('终端视图')
    if (!realtimeStatusListener) {
      throw new Error('未注册实时状态监听器')
    }

    realtimeStatusListener({version: 2, taskId: 'task-1', taskStatus: 'unread', terminalId: 'terminal-1', terminalStatus: 'unread'})

    await screen.findByRole('status', {name: '终端状态：未读'})
    realtimeStatusListener({version: 1, taskId: 'task-1', taskStatus: 'working', terminalId: 'terminal-1', terminalStatus: 'working'})
    expect(screen.getByRole('status', {name: '终端状态：未读'})).toBeInTheDocument()
    await user.click(screen.getByText('清理临时文件'))
    await waitFor(() => expect(bindings.ClearSelectedTerminal).toHaveBeenCalled())
    const terminalItem = screen.getByText('终端').closest('[role="button"]')
    if (!terminalItem) {
      throw new Error('未找到终端条目')
    }
    await user.click(terminalItem)
    await waitFor(() => expect(bindings.SelectTerminal).toHaveBeenLastCalledWith('task-1', 'terminal-1'))
  })

  it('在设置中配置 HTTP 状态管理并查看接口说明', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '实时状态'}))
    await user.click(screen.getByLabelText('状态管理方式'))
    await user.click(screen.getByRole('option', {name: '通过 HTTP 接口'}))
    expect(screen.getByRole('switch', {name: '通过 HTTP 状态管理自动启用本机 HTTP 服务'})).toBeChecked()
    expect(screen.getByRole('switch', {name: '通过 HTTP 状态管理自动启用本机 HTTP 服务'})).toBeDisabled()
    const port = screen.getByRole('spinbutton', {name: 'HTTP 端口'})
    await user.clear(port)
    await user.type(port, '38561')
    await user.click(screen.getByRole('button', {name: '查看 HTTP 接口使用说明'}))

		const help = await screen.findByRole('dialog', {name: 'HTTP 状态接口使用说明'})
		expect(help).toHaveTextContent('TASKAI_STATUS_API')
		expect(help).toHaveTextContent('本机 HTTP 服务正在监听时额外获得 API 地址')
		expect(help).toHaveTextContent('无终端后台命令以及前置、后置脚本仅注入 TASKAI_TASK_ID')
    expect(screen.getByText('服务与设置')).toBeInTheDocument()
    expect(screen.getByText('查询接口')).toBeInTheDocument()
    expect(screen.getByText('状态更新')).toBeInTheDocument()
    expect(screen.getByText('GET /api/v1/tasks?status=pending|running|completed')).toBeInTheDocument()
    expect(screen.getByText('GET /api/v1/tasks/:taskId')).toBeInTheDocument()
    expect(screen.getByText('PUT /api/v1/tasks/:taskId/status')).toBeInTheDocument()
    expect(screen.getByText('PUT /api/v1/tasks/:taskId/terminals/:terminalId/status')).toBeInTheDocument()
    expect(screen.getByText(/任务列表查询参数：可省略.*pending.*running.*completed/)).toBeInTheDocument()
    expect(screen.getByText(/状态更新请求体的 status：必填.*idle.*working.*unread.*error/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '关闭'}))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: 'HTTP 状态接口使用说明'})).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      statusManagementMode: 'http', statusManagementHTTPPort: 38561,
    })))
  })

  it('在标题变化模式可独立启用本机 HTTP 服务', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '实时状态'}))
    const httpService = screen.getByRole('switch', {name: '启用本机 HTTP 服务'})
    expect(httpService).not.toBeChecked()
    await user.click(httpService)
    const port = screen.getByRole('spinbutton', {name: 'HTTP 端口'})
    await user.clear(port)
    await user.type(port, '38562')
    await user.click(screen.getByRole('button', {name: '查看 HTTP 接口使用说明'}))
    const help = await screen.findByRole('dialog', {name: 'HTTP 状态接口使用说明'})
    expect(help).toHaveTextContent('本机 HTTP 服务正在监听时，之后新建的终端会获得 API 地址')
    expect(help).toHaveTextContent('仅本机 HTTP 服务正在监听时注入')
    await user.click(screen.getByRole('button', {name: '关闭'}))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: 'HTTP 状态接口使用说明'})).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      statusManagementMode: 'title-change', statusManagementHTTPPort: 38562, httpServiceEnabled: true,
    })))
  })

  it('在设置中配置终端输出状态管理并说明静默规则', async () => {
    const user = userEvent.setup()
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '实时状态'}))
    await user.click(screen.getByLabelText('状态管理方式'))
    await user.click(screen.getByRole('option', {name: '根据终端输出变化'}))

    expect(screen.getByText('终端画面实际变化会在 1.5 秒内显示为工作中，未选中的终端静默后显示为未读。')).toBeInTheDocument()
    expect(screen.getByRole('switch', {name: '启用本机 HTTP 服务'})).not.toBeDisabled()
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      statusManagementMode: 'output-change', httpServiceEnabled: false,
    })))
  })

  it('保存无效 HTTP 状态配置时显示后端错误', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockRejectedValue(new Error('HTTP 状态管理需要配置端口'))
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '实时状态'}))
    await user.click(screen.getByLabelText('状态管理方式'))
    await user.click(screen.getByRole('option', {name: '通过 HTTP 接口'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    expect(await screen.findByText('HTTP 状态管理需要配置端口')).toBeInTheDocument()
  })

  it('终端输出空白 OSC 标题后在树节点和右侧终端栏回退为终端', async () => {
    const user = userEvent.setup()
    let terminalEventListener: ((event: {taskId: string; terminalId: string; type: 'output'; data: string}) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-terminal:event') {
        terminalEventListener = listener
      }
    })
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active'})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await screen.findByText('终端视图')
    if (!terminalEventListener) {
      throw new Error('未注册终端事件监听器')
    }
    terminalEventListener({taskId: 'task-1', terminalId: 'terminal-1', type: 'output', data: '\x1b]2;正在构建\x07'})
    await waitFor(() => expect(screen.getByLabelText('右侧终端标题').textContent).toBe('正在构建'))
    terminalEventListener({taskId: 'task-1', terminalId: 'terminal-1', type: 'output', data: '\x1b]2;   \x07'})

    await waitFor(() => expect(screen.getByLabelText('右侧终端标题').textContent).toBe('终端'))
  })

  it('右键新增终端时保留创建返回前到达的标题并直接路由输出', async () => {
    const user = userEvent.setup()
    const output = '\x1b]2;启动标题\x07'
    let resolveTerminal: (terminal: {id: string, taskId: string, state: 'active'}) => void
    let terminalEventListener: ((event: {taskId: string, terminalId: string, type: 'output', data: string}) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-terminal:event') {
        terminalEventListener = listener
      }
    })
    bindings.CreateTerminal.mockImplementation(() => new Promise((resolve) => {
      resolveTerminal = resolve
    }))
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await waitFor(() => expect(bindings.CreateTerminal).toHaveBeenCalledOnce())
    if (!terminalEventListener) {
      throw new Error('未注册终端事件监听器')
    }
    terminalEventListener({taskId: 'task-1', terminalId: 'terminal-1', type: 'output', data: output})

    expect(terminalSessionRegistry.handleTerminalEvent).toHaveBeenCalledWith({taskId: 'task-1', terminalId: 'terminal-1', type: 'output', data: output})

    resolveTerminal!({id: 'terminal-1', taskId: 'task-1', state: 'active'})

    await waitFor(() => expect(screen.getAllByText('启动标题')).toHaveLength(2))
  })

  it('任务结束后忽略右键新增终端的晚到创建结果', async () => {
    const user = userEvent.setup()
    let resolveTerminal: (terminal: {id: string, taskId: string, state: 'active'}) => void
    bindings.CreateTerminal.mockImplementation(() => new Promise((resolve) => {
      resolveTerminal = resolve
    }))
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    await waitFor(() => expect(bindings.CreateTerminal).toHaveBeenCalledOnce())
    await user.click(screen.getByRole('button', {name: '结束'}))
    await user.click(screen.getByRole('button', {name: '结束任务'}))
    await waitFor(() => expect(bindings.FinishTask).toHaveBeenCalledWith('task-1'))

    await act(async () => {
      resolveTerminal!({id: 'terminal-1', taskId: 'task-1', state: 'active'})
      await Promise.resolve()
    })

    expect(screen.queryByText('终端视图')).not.toBeInTheDocument()
  })

  it('任务结束后忽略显示终端命令的晚到创建结果', async () => {
    const user = userEvent.setup()
    let resolveCommand: (result: {terminal: {id: string, taskId: string, state: 'active'}}) => void
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: [{id: 'custom-codex', kind: 'command', name: 'Codex', command: 'codex', showTerminal: true}],
    })
    bindings.ExecuteTaskMenuCommand.mockImplementation(() => new Promise((resolve) => {
      resolveCommand = resolve
    }))
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: 'Codex'}))
    await waitFor(() => expect(bindings.ExecuteTaskMenuCommand).toHaveBeenCalledOnce())
    await user.click(screen.getByRole('button', {name: '结束'}))
    await user.click(screen.getByRole('button', {name: '结束任务'}))
    await waitFor(() => expect(bindings.FinishTask).toHaveBeenCalledWith('task-1'))

    await act(async () => {
      resolveCommand!({terminal: {id: 'terminal-codex', taskId: 'task-1', state: 'active'}})
      await Promise.resolve()
    })

    expect(screen.queryByText('终端视图')).not.toBeInTheDocument()
  })

  it('显示终端的自定义命令时保留创建返回前到达的标题并直接路由输出', async () => {
    const user = userEvent.setup()
    const output = '\x1b]2;命令标题\x07'
    let resolveCommand: (result: {terminal: {id: string, taskId: string, state: 'active'}}) => void
    let terminalEventListener: ((event: {taskId: string, terminalId: string, type: 'output', data: string}) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-terminal:event') {
        terminalEventListener = listener
      }
    })
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: [{id: 'custom-codex', kind: 'command', name: 'Codex', command: 'codex', showTerminal: true}],
    })
    bindings.ExecuteTaskMenuCommand.mockImplementation(() => new Promise((resolve) => {
      resolveCommand = resolve
    }))
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: 'Codex'}))
    await waitFor(() => expect(bindings.ExecuteTaskMenuCommand).toHaveBeenCalledOnce())
    if (!terminalEventListener) {
      throw new Error('未注册终端事件监听器')
    }
    terminalEventListener({taskId: 'task-1', terminalId: 'terminal-codex', type: 'output', data: output})

    expect(terminalSessionRegistry.handleTerminalEvent).toHaveBeenCalledWith({taskId: 'task-1', terminalId: 'terminal-codex', type: 'output', data: output})

    resolveCommand!({terminal: {id: 'terminal-codex', taskId: 'task-1', state: 'active'}})

    await waitFor(() => expect(screen.getAllByText('命令标题')).toHaveLength(2))
  })

  it('自定义菜单通过保存的菜单项 ID 统一执行命令', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: [
        {id: 'custom-codex', kind: 'command', name: 'Codex', command: 'codex', arguments: ['--full-auto'], showTerminal: true},
        {id: 'custom-vscode', kind: 'command', name: '打开 VS Code', command: 'code', arguments: ['.'], showTerminal: false},
      ],
    })
    bindings.ExecuteTaskMenuCommand
      .mockResolvedValueOnce({terminal: {id: 'terminal-codex', taskId: 'task-1', state: 'active'}})
      .mockResolvedValueOnce({})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: 'Codex'}))
    expect(bindings.ExecuteTaskMenuCommand).toHaveBeenCalledWith('task-1', 'custom-codex', 100, 32)
    await screen.findByText('终端视图')

    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '打开 VS Code'}))
    expect(bindings.ExecuteTaskMenuCommand).toHaveBeenCalledWith('task-1', 'custom-vscode', 100, 32)
  })

  it('检测到的代理菜单按保存顺序显示在设置、任务操作和右键菜单', async () => {
    const user = userEvent.setup()
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: [
        ...fixedTaskMenuItems,
        {id: 'auto.agent.codex', kind: 'command', name: 'codex', command: 'codex', arguments: ['--yolo'], showTerminal: true},
        {id: 'auto.agent.claude', kind: 'command', name: 'claude', command: 'claude', arguments: ['--dangerously-skip-permissions'], showTerminal: true},
      ],
    })
    bindings.ExecuteTaskMenuCommand.mockResolvedValue({})
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '菜单管理'}))
    const settingsDialog = screen.getByRole('dialog', {name: '设置'})
    const editButtons = within(settingsDialog).getAllByRole('button', {name: /编辑菜单项/})
    expect(editButtons.slice(-2).map((button) => button.getAttribute('aria-label'))).toEqual([
      '编辑菜单项 codex',
      '编辑菜单项 claude',
    ])
    expect(within(settingsDialog).getAllByText('显示终端')).toHaveLength(2)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '设置'})).not.toBeInTheDocument())

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    await user.click(screen.getByRole('button', {name: '任务操作'}))
    const operationItems = screen.getAllByRole('menuitem').map((item) => item.textContent)
    expect(operationItems.slice(-2)).toEqual(['codex', 'claude'])
    await user.click(screen.getByRole('menuitem', {name: 'codex'}))
    expect(bindings.ExecuteTaskMenuCommand).toHaveBeenCalledWith('task-1', 'auto.agent.codex', 100, 32)

    fireEvent.contextMenu(screen.getByText('清理临时文件'))
    const contextItems = screen.getAllByRole('menuitem').map((item) => item.textContent)
    expect(contextItems.slice(-2)).toEqual(['codex', 'claude'])
    await user.click(screen.getByRole('menuitem', {name: 'claude'}))
    expect(bindings.ExecuteTaskMenuCommand).toHaveBeenCalledWith('task-1', 'auto.agent.claude', 100, 32)
  })

  it('删除自动 Codex 菜单后保存时保留 Claude 和用户菜单', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: [
        ...fixedTaskMenuItems,
        {id: 'auto.agent.codex', kind: 'command', name: 'codex', command: 'codex', arguments: ['--yolo'], showTerminal: true},
        {id: 'auto.agent.claude', kind: 'command', name: 'claude', command: 'claude', arguments: ['--dangerously-skip-permissions'], showTerminal: true},
        {id: 'custom.keep', kind: 'command', name: '保留用户菜单', command: 'printf', showTerminal: true},
      ],
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '菜单管理'}))
    await user.click(screen.getByRole('button', {name: '编辑菜单项 codex'}))
    await user.click(within(screen.getByRole('dialog', {name: '编辑菜单项'})).getByRole('button', {name: '删除菜单项'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalled())
    const saved = bindings.SaveSettings.mock.calls.at(-1)?.[0]
    expect(saved.taskMenuItems.map((item: {id: string}) => item.id)).not.toContain('auto.agent.codex')
    expect(saved.taskMenuItems).toEqual(expect.arrayContaining([
      expect.objectContaining({id: 'auto.agent.claude', command: 'claude'}),
      expect.objectContaining({id: 'custom.keep', command: 'printf'}),
    ]))
  })

  it('收到后置脚本错误事件时显示错误提示', async () => {
	const user = userEvent.setup()
	let scriptErrorListener: ((message: string) => void) | undefined
	runtime.EventsOn.mockImplementation((eventName, listener) => {
	  if (eventName === 'task-script:error') {
		scriptErrorListener = listener
	  }
	})
    render(<App/>)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
	if (!scriptErrorListener) {
	  throw new Error('未注册后置脚本错误监听器')
	}
	scriptErrorListener('执行后置脚本: 清理失败')

	expect(await screen.findByText('执行后置脚本: 清理失败')).toBeInTheDocument()
  })

  it('菜单终端命令不再显示或保存 TaskAI 鼠标剪贴板开关', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '菜单管理'}))
    await user.click(screen.getByRole('button', {name: '新增菜单项'}))

    const dialog = screen.getByRole('dialog', {name: '新增菜单项'})
    expect(within(dialog).queryByRole('switch', {name: '禁用 TaskAI 鼠标复制与右键粘贴'})).not.toBeInTheDocument()

    await user.type(within(dialog).getByRole('textbox', {name: '启动命令'}), 'claude')
    await user.click(within(dialog).getByRole('button', {name: '添加菜单项'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalled())
    const saved = bindings.SaveSettings.mock.calls.at(-1)?.[0]
    const savedItem = saved?.taskMenuItems.find((item: {command?: string}) => item.command === 'claude')
    expect(savedItem).toEqual(expect.objectContaining({command: 'claude', showTerminal: true}))
    expect(savedItem).not.toHaveProperty('disableTaskAIMouseClipboard')
  })

  it('启动命令为 claude 或路径时可将菜单项设为代理聊天并保留命令', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '菜单管理'}))
    await user.click(screen.getByRole('button', {name: '新增菜单项'}))

    const dialog = screen.getByRole('dialog', {name: '新增菜单项'})
    await user.type(within(dialog).getByRole('textbox', {name: '启动命令'}), '/opt/claude/bin/claude')
    await user.click(within(dialog).getByRole('button', {name: '设为代理聊天（claude）'}))

    expect(within(dialog).getByRole('textbox', {name: '代理类型'})).toHaveValue('claude')
    expect(within(dialog).getByRole('textbox', {name: '启动命令'})).toHaveValue('/opt/claude/bin/claude')
    await user.click(within(dialog).getByRole('button', {name: '添加菜单项'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalled())
    const saved = bindings.SaveSettings.mock.calls.at(-1)?.[0]
    expect(saved?.taskMenuItems).toContainEqual(expect.objectContaining({
      kind: 'agent-chat', agent: 'claude', command: '/opt/claude/bin/claude',
    }))
  })

  it('自建代理聊天项可以改回普通命令', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '菜单管理'}))
    await user.click(screen.getByRole('button', {name: '新增菜单项'}))

    const dialog = screen.getByRole('dialog', {name: '新增菜单项'})
    await user.type(within(dialog).getByRole('textbox', {name: '启动命令'}), 'codex')
    await user.click(within(dialog).getByRole('button', {name: '设为代理聊天（codex）'}))
    await user.click(within(dialog).getByRole('button', {name: '改回普通命令'}))

    expect(within(dialog).getByRole('textbox', {name: '启动命令'})).toHaveValue('codex')
    await user.click(within(dialog).getByRole('button', {name: '添加菜单项'}))
    await user.click(screen.getByRole('button', {name: '保存'}))

    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalled())
    const saved = bindings.SaveSettings.mock.calls.at(-1)?.[0]
    expect(saved?.taskMenuItems).toContainEqual(expect.objectContaining({kind: 'command', command: 'codex'}))
  })

  it('菜单管理允许编辑系统项名称并为搁置项提供两种名称', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: [
        {id: 'system.edit-task', kind: 'edit-task', name: '编辑任务', showTerminal: false},
        {id: 'system.create-terminal', kind: 'create-terminal', name: '新增终端', showTerminal: false},
        {id: 'system.open-folder', kind: 'open-folder', name: '打开任务文件夹', showTerminal: false},
        {id: 'system.toggle-shelved', kind: 'toggle-shelved', name: '搁置任务', unshelveName: '取消搁置', showTerminal: false},
      ],
    })
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    await user.click(screen.getByRole('tab', {name: '菜单管理'}))
    await user.click(screen.getByRole('button', {name: '编辑菜单项 编辑任务'}))

    const editDialog = screen.getByRole('dialog', {name: '编辑菜单项'})
    expect(within(editDialog).getByRole('textbox', {name: '菜单名称'})).toHaveValue('编辑任务')
    expect(within(editDialog).queryByRole('textbox', {name: '启动命令'})).not.toBeInTheDocument()
    expect(within(editDialog).queryByRole('button', {name: '删除菜单项'})).not.toBeInTheDocument()
    await user.clear(within(editDialog).getByRole('textbox', {name: '菜单名称'}))
    await user.type(within(editDialog).getByRole('textbox', {name: '菜单名称'}), '修改任务')
    await user.click(within(editDialog).getByRole('button', {name: '保存菜单项'}))

    await user.click(screen.getByRole('button', {name: '编辑菜单项 搁置任务'}))
    const toggleDialog = screen.getByRole('dialog', {name: '编辑菜单项'})
    expect(within(toggleDialog).getByRole('textbox', {name: '搁置任务名称'})).toHaveValue('搁置任务')
    expect(within(toggleDialog).getByRole('textbox', {name: '取消搁置名称'})).toHaveValue('取消搁置')
    expect(within(toggleDialog).queryByRole('textbox', {name: '启动命令'})).not.toBeInTheDocument()
    await user.clear(within(toggleDialog).getByRole('textbox', {name: '搁置任务名称'}))
    await user.type(within(toggleDialog).getByRole('textbox', {name: '搁置任务名称'}), '收纳任务')
    await user.clear(within(toggleDialog).getByRole('textbox', {name: '取消搁置名称'}))
    await user.type(within(toggleDialog).getByRole('textbox', {name: '取消搁置名称'}), '恢复任务')
    await user.click(within(toggleDialog).getByRole('button', {name: '保存菜单项'}))

    await user.click(screen.getByRole('button', {name: '保存'}))
    await waitFor(() => expect(bindings.SaveSettings).toHaveBeenCalledWith(expect.objectContaining({
      taskMenuItems: expect.arrayContaining([
        expect.objectContaining({id: 'system.edit-task', name: '修改任务'}),
        expect.objectContaining({id: 'system.toggle-shelved', name: '收纳任务', unshelveName: '恢复任务'}),
      ]),
    })))
  })

	it('设置中通过独立弹窗配置菜单项并调整系统项顺序', async () => {
    const user = userEvent.setup()
    bindings.SaveSettings.mockImplementation(async (next) => next)
    bindings.GetSettings.mockResolvedValue({
      agentChatDisplayStyle: 'detailed',
      workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh',
      taskMenuItems: [
        {id: 'system.edit-task', kind: 'edit-task', name: '编辑任务', showTerminal: false},
        {id: 'system.create-terminal', kind: 'create-terminal', name: '新增终端', showTerminal: false},
        {id: 'system.open-folder', kind: 'open-folder', name: '打开任务文件夹', showTerminal: false},
      ],
	})
    render(<App/>)

    await user.click(await screen.findByRole('button', {name: '设置'}))
    expect(screen.getByText('工作区与外观')).toBeInTheDocument()
    expect(screen.getByText('终端 Shell')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', {name: '菜单管理'}))
    await user.click(screen.getByRole('button', {name: '新增菜单项'}))

    const createDialog = screen.getByRole('dialog', {name: '新增菜单项'})
    await user.clear(within(createDialog).getByRole('textbox', {name: '菜单名称'}))
    await user.type(within(createDialog).getByRole('textbox', {name: '菜单名称'}), 'Codex')
    await user.type(within(createDialog).getByRole('textbox', {name: '启动命令'}), 'codex')
    await user.type(within(createDialog).getByRole('textbox', {name: '启动参数（每行一个）'}), '--full-auto\n--dangerously-bypass-approvals-and-sandbox')
	await user.click(within(createDialog).getByRole('tab', {name: '前后置脚本'}))
	expect(within(createDialog).getByRole('textbox', {name: '前置脚本（命令或路径）'})).toBeInTheDocument()
	await user.type(within(createDialog).getByRole('textbox', {name: '前置脚本（命令或路径）'}), 'before-script')
	await user.type(within(createDialog).getByRole('textbox', {name: '前置脚本参数（每行一个）'}), '--before\n\n--with-space')
	await user.type(within(createDialog).getByRole('textbox', {name: '后置脚本（命令或路径）'}), 'after-script')
	await user.type(within(createDialog).getByRole('textbox', {name: '后置脚本参数（每行一个）'}), '--after')
	await user.click(within(createDialog).getByRole('button', {name: '前后置脚本使用说明'}))
    expect(await screen.findByText('taskId')).toBeInTheDocument()
    expect(screen.getByText('directory')).toBeInTheDocument()
    expect(screen.getByText('command')).toBeInTheDocument()
    expect(screen.getByText('arguments')).toBeInTheDocument()
    expect(screen.getByText(/标准输入/)).toBeInTheDocument()
	expect(screen.getByText('脚本填写路径或 Shell PATH 中的可执行脚本；参数每行传递为一个独立参数，空白行会忽略。')).toBeInTheDocument()
    expect(screen.getByText(/占位符/)).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(within(createDialog).getByRole('tab', {name: '基本配置'}))
    expect(within(createDialog).getByRole('textbox', {name: '菜单名称'})).toHaveValue('Codex')
	await user.click(within(createDialog).getByRole('tab', {name: '前后置脚本'}))
	expect(within(createDialog).getByRole('textbox', {name: '前置脚本（命令或路径）'})).toHaveValue('before-script')
    await user.click(within(createDialog).getByRole('button', {name: '添加菜单项'}))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '新增菜单项'})).not.toBeInTheDocument())
    expect(bindings.SaveSettings).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', {name: '编辑菜单项 Codex'}))
    const editDialog = screen.getByRole('dialog', {name: '编辑菜单项'})
    await user.clear(within(editDialog).getByRole('textbox', {name: '菜单名称'}))
    await user.type(within(editDialog).getByRole('textbox', {name: '菜单名称'}), 'Codex CLI')
    expect(within(editDialog).getByRole('switch', {name: '显示终端'})).toBeChecked()
    await user.click(within(editDialog).getByRole('button', {name: '保存菜单项'}))

    await user.click(screen.getByRole('button', {name: '上移 打开任务文件夹'}))
    expect(screen.getByRole('button', {name: '编辑菜单项 编辑任务'})).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '保存'}))

    const saved = bindings.SaveSettings.mock.calls[0][0]
    expect(saved.taskMenuItems.map((item: {id: string}) => item.id)).toEqual([
      'system.edit-task', 'system.open-folder', 'system.create-terminal', saved.taskMenuItems[3].id,
    ])
    expect(saved.taskMenuItems[3]).toMatchObject({
      kind: 'command', name: 'Codex CLI', command: 'codex', arguments: ['--full-auto', '--dangerously-bypass-approvals-and-sandbox'], showTerminal: true,
	  beforeScript: {script: 'before-script', arguments: ['--before', '--with-space']},
	  afterScript: {script: 'after-script', arguments: ['--after']},
    })
  }, 10_000)

	it('将任务菜单配置显示为菜单管理', async () => {
		const user = userEvent.setup()
		render(<App/>)

		await user.click(await screen.findByRole('button', {name: '设置'}))
		expect(screen.queryByRole('tab', {name: '任务操作'})).not.toBeInTheDocument()
		await user.click(screen.getByRole('tab', {name: '菜单管理'}))
		expect(screen.getByText('右键菜单与“任务操作”下拉菜单共用此顺序。系统项可改名与调序，固定操作不可修改。')).toBeInTheDocument()
	})

  it('切换聊天会话、终端和任务详情时保留已访问的聊天窗口与输入草稿', async () => {
    const user = userEvent.setup()
    mockBackgroundAgentSessions('')
    bindings.CreateTerminal.mockResolvedValue({id: 'terminal-1', taskId: 'task-1', state: 'active', title: 'zsh', command: 'zsh'})
    render(<App/>)

    expect(await screen.findByText('会话一历史')).toBeInTheDocument()
    const timelineOne = visibleChatTimeline()
    const inputOne = screen.getByLabelText('代理聊天输入框')
    await user.type(inputOne, '草稿一')
    expect(screen.getAllByTestId('agent-chat-timeline')).toHaveLength(1)

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    await user.click(within(taskTree).getByRole('button', {name: /会话二/}))
    await waitFor(() => expect(within(visibleChatTimeline()).getByText('会话二历史')).toBeInTheDocument())
    const timelineTwo = visibleChatTimeline()
    expect(timelineTwo).not.toBe(timelineOne)
    expect(screen.getAllByTestId('agent-chat-timeline')).toHaveLength(2)
    expect(hiddenByDisplay(timelineOne)).toBe(true)
    const domOrder = timelineOne.compareDocumentPosition(timelineTwo)

    await user.click(within(taskTree).getByRole('button', {name: /会话一/}))
    await waitFor(() => expect(visibleChatTimeline()).toBe(timelineOne))
    expect(hiddenByDisplay(timelineTwo)).toBe(true)
    // 切换不能重排已有聊天窗口的 DOM 节点，否则浏览器会重置滚动位置。
    expect(timelineOne.compareDocumentPosition(timelineTwo)).toBe(domOrder)
    expect(visibleChatInput()).toBe(inputOne)
    expect(inputOne).toHaveValue('草稿一')

    await user.click(screen.getByRole('button', {name: '任务操作'}))
    await user.click(screen.getByRole('menuitem', {name: '新增终端'}))
    expect(await screen.findByText('终端视图')).toBeInTheDocument()
    expect(visibleChatTimelines()).toHaveLength(0)
    expect(screen.getAllByTestId('agent-chat-timeline')).toHaveLength(2)

    await user.click(within(taskTree).getByRole('button', {name: /会话一/}))
    await waitFor(() => expect(visibleChatTimeline()).toBe(timelineOne))
    expect(visibleChatInput()).toBe(inputOne)
    expect(inputOne).toHaveValue('草稿一')

    await user.click(within(taskTree).getByText('清理临时文件'))
    await waitFor(() => expect(visibleChatTimelines()).toHaveLength(0))
    expect(screen.getAllByTestId('agent-chat-timeline')).toHaveLength(2)
  })

  it('最多保活最近访问的 5 个聊天会话并淘汰最久未访问的窗口', async () => {
    const user = userEvent.setup()
    const sessions = Array.from({length: 6}, (_, index) => ({
      taskId: 'task-1', agent: 'claude' as const, sessionRef: `ref-${index}`, title: `会话-${index}`,
    }))
    saveAgentOpenState({sessions, selected: sessions[5]})
    bindings.ReadAgentSessionHistory.mockImplementation(async (_taskID: string, _agent: string, sessionRef: string) => ({
      items: [{id: `u-${sessionRef}`, kind: 'user', text: `历史-${sessionRef}`}], nextCursor: '', hasMore: false,
    }))
    bindings.ResumeAgentChat.mockImplementation(async (_taskID: string, _agent: string, sessionRef: string) => ({
      id: `session-${sessionRef}`, taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef, title: `会话-${sessionRef.replace('ref-', '')}`,
    }))
    bindings.CloseAgentChat.mockResolvedValue(undefined)
    render(<App/>)

    expect(await screen.findByText('历史-ref-5')).toBeInTheDocument()
    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    for (const index of [0, 1, 2, 3, 4]) {
      await user.click(within(taskTree).getByRole('button', {name: new RegExp(`会话-${index}`)}))
      await waitFor(() => expect(within(visibleChatTimeline()).getByText(`历史-ref-${index}`)).toBeInTheDocument())
    }
    await waitFor(() => expect(screen.getAllByTestId('agent-chat-timeline')).toHaveLength(5))
    const mountedTexts = screen.getAllByTestId('agent-chat-timeline').map((timeline) => timeline.textContent ?? '')
    expect(mountedTexts.some((text) => text.includes('历史-ref-5'))).toBe(false)
    expect(mountedTexts.some((text) => text.includes('历史-ref-4'))).toBe(true)

    const row = within(taskTree).getByText('会话-4').closest('li')!
    await user.click(within(row).getByLabelText('关闭代理会话'))
    await waitFor(() => expect(screen.getAllByTestId('agent-chat-timeline')).toHaveLength(4))
    expect(screen.getAllByTestId('agent-chat-timeline').some((timeline) => timeline.textContent?.includes('历史-ref-4'))).toBe(false)
  })

  it('后台会话事件到来时当前聊天窗口保持稳定的默认数据引用', async () => {
    let agentEventListener: ((event: Record<string, unknown>) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-agent:event') {
        agentEventListener = listener as (event: Record<string, unknown>) => void
      }
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-stable'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-stable'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '稳定会话消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'stable-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-stable',
    })

    render(<App/>)
    expect(await screen.findByText('稳定会话消息')).toBeInTheDocument()
    const stableEntries = () => keepAlivePropsLog.entries.filter((props) => (props.session as {id?: string} | undefined)?.id === 'stable-session')
    const before = stableEntries().at(-1)
    if (!before) {
      throw new Error('未记录保活窗口 props')
    }
    const beforeCount = keepAlivePropsLog.entries.length
    if (!agentEventListener) {
      throw new Error('未注册代理事件监听器')
    }
    act(() => agentEventListener?.({
      taskId: 'task-1', sessionId: 'other-session', agent: 'claude', type: 'timeline.message.delta', seq: 1,
      data: {turnId: 'turn-other', messageId: 'item-1', text: '后台内容'},
    }))
    await waitFor(() => expect(keepAlivePropsLog.entries.length).toBeGreaterThan(beforeCount))
    const after = stableEntries().at(-1)
    if (!after) {
      throw new Error('未记录后台事件后的保活窗口 props')
    }
    expect(after.queuedMessages).toBe(before.queuedMessages)
    expect(after.sideQuestions).toBe(before.sideQuestions)
    expect(after.notes).toBe(before.notes)
    expect(after.externalSessions).toBe(before.externalSessions)
    expect(after.chat).toBe(before.chat)
  })

  it('旁问删除和清空只影响当前会话并更新后续旁问历史', async () => {
    const user = userEvent.setup()
    mockBackgroundAgentSessions('')
    bindings.AskAgentSideQuestion.mockImplementation(async (_taskID: string, _sessionID: string, question: string) => `答案-${question}`)
    render(<App/>)

    expect(await screen.findByText('会话一历史')).toBeInTheDocument()
    await user.type(visibleChatInput(), '/btw 会话一问题')
    await user.keyboard('{Enter}')
    let panel = await findVisibleSideQuestionPanel()
    expect(await within(panel).findByText('答案-会话一问题')).toBeInTheDocument()

    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    await user.click(within(taskTree).getByRole('button', {name: /会话二/}))
    await waitFor(() => expect(within(visibleChatTimeline()).getByText('会话二历史')).toBeInTheDocument())
    await user.type(visibleChatInput(), '/btw 会话二问题')
    await user.keyboard('{Enter}')
    panel = await findVisibleSideQuestionPanel()
    expect(await within(panel).findByText('答案-会话二问题')).toBeInTheDocument()

    await user.click(within(taskTree).getByRole('button', {name: /会话一/}))
    await waitFor(() => expect(within(visibleChatTimeline()).getByText('会话一历史')).toBeInTheDocument())
    panel = await findVisibleSideQuestionPanel()
    expect(within(panel).queryByText('问：会话二问题')).not.toBeInTheDocument()
    const firstEntry = within(panel).getByText('问：会话一问题').closest('[data-testid^="agent-side-question-"]')!
    await user.click(within(firstEntry as HTMLElement).getByLabelText('删除旁问'))
    expect(within(panel).queryByText('问：会话一问题')).not.toBeInTheDocument()

    await user.type(visibleChatInput(), '/btw 会话一第二问')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(bindings.AskAgentSideQuestion).toHaveBeenCalledWith(
      'task-1', 'session-one', '会话一第二问', [],
    ))
    expect(await within(panel).findByText('答案-会话一第二问')).toBeInTheDocument()

    const clearButton = within(panel).getByLabelText('清空旁问列表')
    await user.click(clearButton)
    let confirmDialog = screen.getByRole('dialog', {name: '清空旁问记录？'})
    await user.click(within(confirmDialog).getByRole('button', {name: '取消'}))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '清空旁问记录？'})).not.toBeInTheDocument())
    expect(within(panel).getByText('问：会话一第二问')).toBeInTheDocument()
    await user.click(clearButton)
    confirmDialog = screen.getByRole('dialog', {name: '清空旁问记录？'})
    await user.click(within(confirmDialog).getByRole('button', {name: '清空旁问记录'}))
    await waitFor(() => expect(within(panel).queryByText('问：会话一第二问')).not.toBeInTheDocument())
    expect(panel).toHaveTextContent('使用 /btw 问题 向当前会话旁问')

    await user.type(visibleChatInput(), '/btw 会话一第三问')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(bindings.AskAgentSideQuestion).toHaveBeenCalledWith(
      'task-1', 'session-one', '会话一第三问', [],
    ))
    expect(await within(panel).findByText('答案-会话一第三问')).toBeInTheDocument()

    await user.click(within(taskTree).getByRole('button', {name: /会话二/}))
    await waitFor(() => expect(within(visibleChatTimeline()).getByText('会话二历史')).toBeInTheDocument())
    panel = await findVisibleSideQuestionPanel()
    expect(within(panel).getByText('问：会话二问题')).toBeInTheDocument()
  })

  it('删除等待中的旁问后迟到答案被丢弃且可以立即再次提问', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-pending'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-pending'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '待删除旁问消息'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'pending-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-pending',
    })
    let resolvePending: ((value: string) => void) | undefined
    bindings.AskAgentSideQuestion
      .mockImplementationOnce(() => new Promise<string>((resolve) => { resolvePending = resolve }))
      .mockResolvedValueOnce('新答案')
    render(<App/>)

    expect(await screen.findByText('待删除旁问消息')).toBeInTheDocument()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/btw 等待问题')
    await user.keyboard('{Enter}')
    const panel = await screen.findByTestId('agent-side-question-panel')
    expect(within(panel).getByText('正在等待答案…')).toBeInTheDocument()
    const entry = within(panel).getByText('问：等待问题').closest('[data-testid^="agent-side-question-"]')!
    await user.click(within(entry as HTMLElement).getByLabelText('删除旁问'))
    expect(within(panel).queryByText('问：等待问题')).not.toBeInTheDocument()

    await user.type(input, '/btw 新问题')
    await user.keyboard('{Enter}')
    expect(await within(panel).findByText('新答案')).toBeInTheDocument()
    expect(bindings.AskAgentSideQuestion).toHaveBeenCalledTimes(2)

    await act(async () => {
      resolvePending?.('迟到答案')
    })
    expect(within(panel).queryByText('迟到答案')).not.toBeInTheDocument()
  })

  it('关闭执行中的代理会话使用主题确认对话框', async () => {
    const user = userEvent.setup()
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-working'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-working'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '执行中会话'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'working-session', taskId: 'task-1', agent: 'claude', state: 'working', mode: 'bypass', sessionRef: 'ref-working',
    })
    bindings.CloseAgentChat.mockResolvedValue(undefined)
    render(<App/>)

    expect(await screen.findByText('执行中会话')).toBeInTheDocument()
    await user.click(await screen.findByRole('tab', {name: /执行中/}))
    const taskTree = screen.getByRole('navigation', {name: '任务和终端'})
    await user.click(within(taskTree).getByLabelText('关闭代理会话'))
    let dialog = screen.getByRole('dialog', {name: '关闭代理会话？'})
    await user.click(within(dialog).getByRole('button', {name: '取消'}))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '关闭代理会话？'})).not.toBeInTheDocument())
    expect(bindings.CloseAgentChat).not.toHaveBeenCalled()

    await user.click(within(taskTree).getByLabelText('关闭代理会话'))
    dialog = screen.getByRole('dialog', {name: '关闭代理会话？'})
    await user.click(within(dialog).getByRole('button', {name: '关闭会话'}))
    await waitFor(() => expect(bindings.CloseAgentChat).toHaveBeenCalledWith('task-1', 'working-session'))
  })
  it('切换模型时回退不支持的思考等级并在失败时联合回滚', async () => {
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-effort'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-effort'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '等级会话历史'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'effort-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-effort',
      model: 'model-a', effort: 'high',
      models: [
        {value: 'model-a', displayName: 'Model A', supportsEffort: true, effortLevels: [{value: 'low'}, {value: 'high'}]},
        {value: 'model-b', displayName: 'Model B', supportsEffort: true, effortLevels: [{value: 'low'}]},
      ],
    })
    render(<App/>)
    expect(await screen.findByText('等级会话历史')).toBeInTheDocument()
    const sessionProps = () => keepAlivePropsLog.entries.filter((props) => (props.session as {id?: string} | undefined)?.id === 'effort-session').at(-1)
    const firstProps = sessionProps()
    if (!firstProps) {
      throw new Error('未记录会话 props')
    }

    bindings.SetAgentModel.mockRejectedValueOnce(new Error('切换模型失败'))
    await act(async () => {
      ;(firstProps.onSetModel as (model: string) => void)('model-b')
    })
    await waitFor(() => expect(bindings.SetAgentModel).toHaveBeenCalledWith('task-1', 'effort-session', 'model-b'))
    await waitFor(() => {
      const current = sessionProps()?.session as {model?: string; effort?: string} | undefined
      expect(current?.model).toBe('model-a')
      expect(current?.effort).toBe('high')
    })

    bindings.SetAgentModel.mockResolvedValue(undefined)
    const retryProps = sessionProps()
    if (!retryProps) {
      throw new Error('未记录重试 props')
    }
    await act(async () => {
      ;(retryProps.onSetModel as (model: string) => void)('model-b')
    })
    await waitFor(() => {
      const current = sessionProps()?.session as {model?: string; effort?: string} | undefined
      expect(current?.model).toBe('model-b')
      expect(current?.effort).toBe('')
    })
  })

  it('调整思考等级时乐观更新并在接口失败后回滚', async () => {
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-effort-update'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-effort-update'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '等级调整历史'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'effort-update-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-effort-update',
      model: 'model-a', effort: '',
      models: [{value: 'model-a', displayName: 'Model A', supportsEffort: true, effortLevels: [{value: 'low'}, {value: 'high'}]}],
    })
    let resolveSetEffort: (() => void) | undefined
    bindings.SetAgentEffort.mockImplementation(() => new Promise<void>((resolve) => { resolveSetEffort = resolve }))
    render(<App/>)
    expect(await screen.findByText('等级调整历史')).toBeInTheDocument()
    const sessionProps = () => keepAlivePropsLog.entries.filter((props) => (props.session as {id?: string} | undefined)?.id === 'effort-update-session').at(-1)
    const props = sessionProps()
    if (!props) {
      throw new Error('未记录会话 props')
    }
    act(() => {
      ;(props.onSetEffort as (effort: string) => void)('high')
    })
    await waitFor(() => expect(bindings.SetAgentEffort).toHaveBeenCalledWith('task-1', 'effort-update-session', 'high'))
    expect((sessionProps()?.session as {effort?: string} | undefined)?.effort).toBe('high')
    await act(async () => {
      resolveSetEffort?.()
      await Promise.resolve()
    })

    bindings.SetAgentEffort.mockRejectedValueOnce(new Error('切换等级失败'))
    const beforeRollback = sessionProps()
    if (!beforeRollback) {
      throw new Error('未记录回滚前 props')
    }
    await act(async () => {
      ;(beforeRollback.onSetEffort as (effort: string) => void)('low')
      await Promise.resolve()
    })
    await waitFor(() => {
      const current = sessionProps()?.session as {effort?: string} | undefined
      expect(current?.effort).toBe('high')
    })
  })


	it('点击他端会话需确认后转移所有权并接回终端快照，收到转移事件关闭本端视图', async () => {
		const user = userEvent.setup()
		let transferredListener: ((event: Record<string, unknown>) => void) | undefined
		runtime.EventsOn.mockImplementation((eventName, listener) => {
			if (eventName === 'session-transferred:event') {
				transferredListener = listener as (event: Record<string, unknown>) => void
			}
		})
		const foreignEntry = {
			kind: 'terminal', taskId: 'task-1', sessionId: 'remote-terminal', name: 'zsh',
			ownerId: 'device-1', ownerLabel: 'Android 手机', owned: false, state: 'active',
		}
		bindings.ListSessionCatalog.mockResolvedValue([foreignEntry])
		bindings.GetSettings.mockResolvedValue({
			agentChatDisplayStyle: 'detailed', activeTaskStatus: 'running',
			workspaceRoot: '/tmp/workspaces', taskTreeWidth: 360, colorScheme: 'light', shellPath: '/bin/sh', taskMenuItems: fixedTaskMenuItems,
		})
		bindings.TransferSessionOwnership.mockRejectedValueOnce(new Error('会话所有权已变更，请刷新列表')).mockResolvedValue(undefined)
		bindings.GetTerminalSnapshot.mockResolvedValue({
			info: {id: 'remote-terminal', taskId: 'task-1', state: 'active', command: 'zsh', columns: 100, rows: 30},
			output: 'hello', seq: 3,
		})
		render(<App/>)
		const foreignRow = await screen.findByTestId('task-foreign-session-remote-terminal')

		await user.click(foreignRow)
		let dialog = await screen.findByRole('dialog')
		expect(within(dialog).getByText(/当前归属于 Android 手机/)).toBeInTheDocument()
		await user.click(within(dialog).getByRole('button', {name: '取消'}))
		expect(bindings.TransferSessionOwnership).not.toHaveBeenCalled()

		await user.click(foreignRow)
		dialog = await screen.findByRole('dialog')
		await user.click(within(dialog).getByRole('button', {name: '确认转移'}))
		expect(await within(dialog).findByText('会话所有权已变更，请刷新列表')).toBeInTheDocument()
		await user.click(within(dialog).getByRole('button', {name: '取消'}))

		await user.click(foreignRow)
		dialog = await screen.findByRole('dialog')
		await user.click(within(dialog).getByRole('button', {name: '确认转移'}))
		await waitFor(() => expect(bindings.TransferSessionOwnership).toHaveBeenLastCalledWith('terminal', 'task-1', 'remote-terminal', 'device-1'))
		await waitFor(() => expect(terminalSessionRegistry.replayTransferredSnapshot).toHaveBeenCalledWith('task-1', 'remote-terminal', 'hello'))

		act(() => {
			transferredListener?.({kind: 'terminal', taskId: 'task-1', sessionId: 'remote-terminal', previousOwner: 'local', ownerId: 'device-1', ownerLabel: 'Android 手机'})
		})
		expect(await screen.findByText('终端已转移到Android 手机')).toBeInTheDocument()
	})

	it('截断消息后替换时间线、重置历史分页并清空排队消息', async () => {
		const user = userEvent.setup()
		keepAlivePropsLog.entries.length = 0
		saveAgentOpenState({
			sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-truncate', title: '待编辑会话'}],
			selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-truncate'},
		})
		bindings.ReadAgentSessionHistory.mockResolvedValue({
			items: [
				{id: 'u1', kind: 'user', text: '保留的第一句'},
				{id: 'a1', kind: 'assistant', text: '回复一'},
				{id: 'u2', kind: 'user', text: '等待截断的第二句'},
				{id: 'a2', kind: 'assistant', text: '回复二'},
			],
			nextCursor: '50',
			hasMore: true,
		})
		bindings.ResumeAgentChat.mockResolvedValue({
			id: 'truncate-session', taskId: 'task-1', agent: 'claude', state: 'working', mode: 'bypass', sessionRef: 'ref-truncate',
		})
		bindings.TruncateAgentChat.mockResolvedValue({
			view: 'detailed',
			seq: 1,
			turns: [{
				id: 'u1',
				status: 'completed',
				entries: [
					{id: 'u1', kind: 'user', text: '保留的第一句'},
					{id: 'a1', kind: 'assistant', text: '回复一'},
				],
			}],
			nextCursor: '',
			hasMore: false,
		})

		render(<App/>)
		expect(await screen.findByText('等待截断的第二句')).toBeInTheDocument()
		const input = visibleChatInput()
		await user.type(input, '排队消息内容')
		await user.keyboard('{Enter}')
		expect(await screen.findByTestId('agent-message-queue')).toBeInTheDocument()
		const latestProps = () => {
			for (let index = keepAlivePropsLog.entries.length - 1; index >= 0; index -= 1) {
				const props = keepAlivePropsLog.entries[index] as Record<string, any>
				if (props.session?.id === 'truncate-session') {
					return props
				}
			}
			throw new Error('未找到截断会话的聊天视图 props')
		}
		expect(latestProps().historyHasMore).toBe(true)
		await act(async () => {
			await latestProps().onTruncateMessage('u2')
		})
		expect(bindings.TruncateAgentChat).toHaveBeenCalledWith('task-1', 'truncate-session', 'u2')
		await waitFor(() => expect(screen.queryByText('等待截断的第二句')).not.toBeInTheDocument())
		expect(screen.getByText('保留的第一句')).toBeInTheDocument()
		await waitFor(() => expect(screen.queryByTestId('agent-message-queue')).not.toBeInTheDocument())
		expect(await screen.findByText('已清空 1 条排队消息')).toBeInTheDocument()
		await waitFor(() => expect(latestProps().historyHasMore).toBe(false))
	})

	it('截断后发送修改消息失败时移除乐观消息并支持重试', async () => {
		keepAlivePropsLog.entries.length = 0
		saveAgentOpenState({
			sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-resend', title: '发送重试会话'}],
			selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-resend'},
		})
		bindings.ReadAgentSessionHistory.mockResolvedValue({
			items: [{id: 'u1', kind: 'user', text: '原始第二句'}],
			nextCursor: '',
			hasMore: false,
		})
		bindings.ResumeAgentChat.mockResolvedValue({
			id: 'resend-session', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-resend',
		})
		bindings.SendAgentMessage.mockRejectedValueOnce(new Error('发送失败')).mockResolvedValueOnce(undefined)

		render(<App/>)
		expect(await screen.findByText('原始第二句')).toBeInTheDocument()
		const props = () => {
			for (let index = keepAlivePropsLog.entries.length - 1; index >= 0; index -= 1) {
				const current = keepAlivePropsLog.entries[index] as Record<string, any>
				if (current.session?.id === 'resend-session') {
					return current
				}
			}
			throw new Error('未找到发送会话的聊天视图 props')
		}
		let sent = true
		await act(async () => {
			sent = await props().onResendEditedMessage({id: 'u1', kind: 'user', text: '原始第二句'}, '修改后的第二句')
		})
		expect(sent).toBe(false)
		expect(bindings.SendAgentMessage).toHaveBeenCalledTimes(1)
		expect(screen.queryByText('修改后的第二句')).not.toBeInTheDocument()

		await act(async () => {
			sent = await props().onResendEditedMessage({id: 'u1', kind: 'user', text: '原始第二句'}, '修改后的第二句')
		})
		expect(sent).toBe(true)
		expect(bindings.SendAgentMessage).toHaveBeenCalledTimes(2)
		expect(await screen.findByText('修改后的第二句')).toBeInTheDocument()
	})

  it('收到授权请求时在对应 Agent 聊天框弹出密码弹窗并只提交密码', async () => {
    let requestListener: ((event: Record<string, unknown>) => void) | undefined
    let resolvedListener: ((event: Record<string, unknown>) => void) | undefined
    runtime.EventsOn.mockImplementation((eventName, listener) => {
      if (eventName === 'task-privilege:requested') {
        requestListener = listener as (event: Record<string, unknown>) => void
      }
      if (eventName === 'task-privilege:resolved') {
        resolvedListener = listener as (event: Record<string, unknown>) => void
      }
    })
    saveAgentHistory({
      taskId: 'task-1', agent: 'claude', sessionRef: 'ref-priv', title: '授权会话', mode: 'bypass', updatedAt: 1,
    })
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-priv', title: '授权会话'}],
      selected: {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-priv'},
    })
    bindings.ReadAgentSessionHistory.mockResolvedValue({
      items: [{id: 'u1', kind: 'user', text: '授权测试会话'}], nextCursor: '', hasMore: false,
    })
    bindings.ResumeAgentChat.mockResolvedValue({
      id: 'session-1', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass', sessionRef: 'ref-priv', title: '授权会话',
    })
    bindings.RespondPrivilegeRequest.mockResolvedValue(undefined)
    render(<App/>)
    expect(await screen.findByText('授权测试会话')).toBeInTheDocument()
    await waitFor(() => expect(requestListener).toBeTypeOf('function'))
    await waitFor(() => expect(resolvedListener).toBeTypeOf('function'))
    act(() => requestListener?.({
      requestId: 'priv-1', command: 'whoami', message: '请输入系统登录密码', taskId: 'task-1', sessionId: 'session-1', agent: 'claude',
    }))
    expect(await screen.findByText('需要管理员授权')).toBeInTheDocument()
    expect(screen.getByTestId('privilege-context')).toHaveTextContent('Agent：Claude')
    expect(screen.getByTestId('privilege-command')).toHaveTextContent('whoami')
    fireEvent.change(screen.getByLabelText('系统登录密码'), {target: {value: 'secret-app-password'}})
    fireEvent.click(screen.getByRole('button', {name: '授权'}))
    await waitFor(() => expect(bindings.RespondPrivilegeRequest).toHaveBeenCalledWith('priv-1', 'secret-app-password', false))
    expect((screen.getByLabelText('系统登录密码') as HTMLInputElement).value).toBe('')
    act(() => resolvedListener?.({requestId: 'priv-1', cancelled: false}))
    await waitFor(() => expect(screen.queryByText('需要管理员授权')).not.toBeInTheDocument())
    expect(document.body.textContent ?? '').not.toContain('secret-app-password')
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index) ?? ''
      expect(window.localStorage.getItem(key) ?? '').not.toContain('secret-app-password')
    }
  })
})
