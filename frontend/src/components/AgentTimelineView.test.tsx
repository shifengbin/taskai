import {useState} from 'react'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {AgentChatView, type AgentChatViewProps} from './AgentChatView'
import {createAgentSessionRecord, type AgentChatState} from '../agent-chat'
import {
  createAgentChatStateFromTimeline,
  createEmptyTimelineChatState,
  type AgentTimelinePage,
  type AgentTimelineStepDetail,
  type AgentTimelineStep,
  type AgentTimelineFileChange,
} from '../agent-timeline'

const runtime = vi.hoisted(() => ({
  ClipboardGetText: vi.fn().mockResolvedValue(''),
  ClipboardSetText: vi.fn().mockResolvedValue(true),
  BrowserOpenURL: vi.fn(),
  OnFileDrop: vi.fn(),
  OnFileDropOff: vi.fn(),
}))
vi.mock('../../wailsjs/runtime/runtime', () => runtime)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function session(overrides: Partial<ReturnType<typeof createAgentSessionRecord>> = {}) {
  return {
    ...createAgentSessionRecord({
      id: 'session-1', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass',
    }),
    ...overrides,
  }
}

const baseProps = {
  queuedMessages: [],
  onSend: vi.fn(),
  onQueue: vi.fn(),
  onEditQueued: vi.fn(),
  onRemoveQueued: vi.fn(),
  onSteerQueued: vi.fn(),
  onStop: vi.fn(),
  onNewSession: vi.fn(),
  onClose: vi.fn(),
  onSetMode: vi.fn(),
  onRespondApproval: vi.fn(),
  onAnswerQuestion: vi.fn(),
  onSelectAttachments: vi.fn().mockResolvedValue([]),
  onAddAttachmentPaths: vi.fn().mockResolvedValue([]),
  onAddAttachmentData: vi.fn().mockResolvedValue([]),
  onRemoveAttachment: vi.fn(),
  onCompact: vi.fn(),
  onSetModel: vi.fn(),
  externalSessions: [],
  externalSessionsLoading: false,
  onLoadExternalSessions: vi.fn(),
  onRestoreExternalSession: vi.fn(),
  onCheckAttachmentPaths: vi.fn().mockResolvedValue([]),
  onClearChat: vi.fn(),
  onRetryLastMessage: vi.fn(),
} satisfies Partial<AgentChatViewProps>

function compactPage(): AgentTimelinePage {
  return {
    view: 'compact',
    seq: 5,
    turns: [
      {
        id: 'turn-1',
        status: 'completed',
        startedAt: 1000,
        durationMs: 12000,
        entries: [
          {id: 'user-1', kind: 'user', text: '修复登录问题'},
          {id: 'a1', kind: 'assistant', text: '中间回复'},
          {id: 'a2', kind: 'assistant', text: '问题已修复', final: true},
        ],
        stepsSummary: {
          stepCount: 3, durationMs: 12000, status: 'completed', failedCount: 0,
          latestStep: {stepId: 't3', kind: 'tool', title: 'go test', status: 'success'},
        },
        fileChanges: {fileCount: 1, additions: 12, deletions: 3},
      },
    ],
  }
}

function TimelineHarness({initial, displayStyle, onWatch, onLoadSteps, onLoadDetail, onLoadFiles}: {
  initial: AgentChatState
  displayStyle: 'compact' | 'detailed'
  onWatch: (watch: any) => void
  onLoadSteps: (turnId: string, cursor?: string) => void
  onLoadDetail: (stepId: string, turnId: string) => void
  onLoadFiles: (turnId: string) => void
}) {
  const [chat, setChat] = useState(initial)
  return (
    <AgentChatView
      {...baseProps}
      session={session()}
      chat={chat}
      displayStyle={displayStyle}
      onSetDetailWatch={onWatch}
      onLoadTurnSteps={(turnId, cursor) => {
        onLoadSteps(turnId, cursor)
        const steps: AgentTimelineStep[] = [
          {id: 'r1', turnId, kind: 'reasoning', summary: '先检查代码', status: 'success', preview: '思考预览'},
          {id: 't1', turnId, kind: 'tool', name: 'Bash', summary: 'go test ./...', status: 'success'},
        ]
        setChat((current) => ({...current, stepLists: {...(current.stepLists ?? {}), [turnId]: steps}, stepListMore: {...(current.stepListMore ?? {}), [turnId]: {cursor: '', hasMore: false}}}))
      }}
      onLoadStepDetail={(stepId, turnId) => {
        onLoadDetail(stepId, turnId)
        const detail: AgentTimelineStepDetail = stepId === 'r1'
          ? {stepId, turnId, kind: 'reasoning', text: '完整思考正文', status: 'success'}
          : stepId === 't2'
            ? {stepId, turnId, kind: 'tool', diff: '--- a/a.ts\n+++ b/a.ts\n@@\n-old\n+new', status: 'success', filePath: '/repo/a.ts', additions: 1, deletions: 1}
            : {stepId, turnId, kind: 'tool', output: `输出内容 ${stepId}`, status: 'success'}
        setChat((current) => ({...current, stepDetails: {...(current.stepDetails ?? {}), [stepId]: detail}, detailLoading: {...(current.detailLoading ?? {}), [stepId]: false}}))
      }}
      onLoadTurnFileChanges={(turnId) => {
        onLoadFiles(turnId)
        const files: AgentTimelineFileChange[] = [{path: '/repo/auth.ts', additions: 12, deletions: 3}]
        setChat((current) => ({...current, fileChangeLists: {...(current.fileChangeLists ?? {}), [turnId]: files}}))
      }}
    />
  )
}

describe('AgentChatView unified timeline rendering', () => {
  it('renders completed turn summaries in one row, toggles reactively and loads details on expand', async () => {
    const onWatch = vi.fn()
    const onLoadSteps = vi.fn()
    const onLoadDetail = vi.fn()
    const onLoadFiles = vi.fn()
    render(<TimelineHarness
      initial={createAgentChatStateFromTimeline(compactPage(), 'compact')}
      displayStyle="compact"
      onWatch={onWatch}
      onLoadSteps={onLoadSteps}
      onLoadDetail={onLoadDetail}
      onLoadFiles={onLoadFiles}
    />)

    expect(screen.getByText('修复登录问题')).toBeInTheDocument()
    expect(screen.getByText('中间回复')).toBeInTheDocument()
    expect(screen.getByText('问题已修复')).toBeInTheDocument()
    const stepsButton = screen.getByTestId('agent-timeline-steps-turn-1')
    const filesButton = screen.getByTestId('agent-timeline-files-turn-1')
    expect(stepsButton).toHaveTextContent('共 3 步 · 12 秒')
    expect(filesButton).toHaveTextContent('文件更改：1 个文件 · +12 -3')
    expect(stepsButton.parentElement).toBe(filesButton.parentElement)
    expect(screen.getByTestId('agent-compact-activity-turn-1').querySelector('.agent-compact-activity-avatar')).toBeNull()
    expect(screen.getByTestId('agent-compact-step-changes').querySelector('.agent-compact-steps-add')).toHaveTextContent('+12')
    expect(screen.getByTestId('agent-compact-step-changes').querySelector('.agent-compact-steps-del')).toHaveTextContent('-3')

    fireEvent.click(stepsButton)
    await waitFor(() => expect(onLoadSteps).toHaveBeenCalledWith('turn-1', undefined))
    expect(onWatch).toHaveBeenLastCalledWith({turnIds: ['turn-1'], stepIds: [], fileChangeTurnIds: []})
    expect(stepsButton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('agent-timeline-steps-panel-turn-1')).toHaveTextContent('先检查代码')

    fireEvent.click(screen.getByRole('button', {name: /思考/}))
    await waitFor(() => expect(onLoadDetail).toHaveBeenCalledWith('r1', 'turn-1'))
    expect(onWatch).toHaveBeenLastCalledWith({turnIds: ['turn-1'], stepIds: ['r1'], fileChangeTurnIds: []})
    await waitFor(() => expect(screen.getByText('完整思考正文')).toBeInTheDocument())

    fireEvent.click(filesButton)
    await waitFor(() => expect(onLoadFiles).toHaveBeenCalledWith('turn-1'))
    expect(onWatch).toHaveBeenLastCalledWith({turnIds: [], stepIds: ['r1'], fileChangeTurnIds: ['turn-1']})
    expect(stepsButton).toHaveAttribute('aria-expanded', 'false')
    expect(filesButton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByTestId('agent-timeline-steps-panel-turn-1')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('agent-timeline-file-/repo/auth.ts')).toHaveTextContent('/repo/auth.ts'))
    expect(screen.getByTestId('agent-timeline-file-/repo/auth.ts')).toHaveTextContent('+12')
    expect(screen.getByTestId('agent-timeline-file-/repo/auth.ts').className).not.toContain('justify-between')
    expect(screen.getByTestId('agent-timeline-file-/repo/auth.ts').querySelector('.agent-compact-steps-add')).toHaveTextContent('+12')
  })

  it('does not render detailed grouped entries as empty error cards in compact style', () => {
    const detailed = createAgentChatStateFromTimeline({
      view: 'detailed', seq: 1,
      turns: [{
        id: 'turn-1', status: 'completed',
        entries: [
          {id: 'u1', kind: 'user', text: '问题'},
          {id: 'g1', kind: 'thinking-tools', preview: '思考', stepIds: ['r1'], children: []},
          {id: 'g2', kind: 'tool-group', children: []},
          {id: 'x1', kind: 'mystery-kind', text: '未知条目'},
        ],
      }],
    }, 'compact')
    render(<AgentChatView {...baseProps} session={session()} chat={detailed} displayStyle="compact"/>)
    expect(screen.getByText('问题')).toBeInTheDocument()
    expect(screen.queryByText('重试上一条消息')).not.toBeInTheDocument()
  })

  it('renders backend grouped detailed entries and fetches step details on expand', async () => {
    const onWatch = vi.fn()
    const onLoadDetail = vi.fn()
    const detailed: AgentTimelinePage = {
      view: 'detailed',
      seq: 6,
      turns: [{
        id: 'turn-1',
        status: 'completed',
        entries: [
          {id: 'user-1', kind: 'user', text: '改代码'},
          {id: 'g1', kind: 'thinking-tools', preview: '思考预览', stepIds: ['r1'], children: [
            {id: 't1', kind: 'tool', name: 'Bash', summary: 'ls', title: 'ls', status: 'success'},
          ]},
          {id: 't2', kind: 'tool', title: '/repo/a.ts', filePath: '/repo/a.ts', fileChange: true, additions: 1, deletions: 1, status: 'success'},
          {id: 'a1', kind: 'assistant', text: '完成', final: true},
        ],
        stepsSummary: {stepCount: 3, durationMs: 5000, status: 'completed'},
        fileChanges: {fileCount: 1, additions: 1, deletions: 1},
      }],
    }
    render(<TimelineHarness
      initial={createAgentChatStateFromTimeline(detailed, 'detailed')}
      displayStyle="detailed"
      onWatch={onWatch}
      onLoadSteps={vi.fn()}
      onLoadDetail={onLoadDetail}
      onLoadFiles={vi.fn()}
    />)

    expect(screen.getByTestId('agent-thinking-tools-g1')).toBeInTheDocument()
    expect(screen.getByTestId('agent-diff-t2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: /思考预览/}))
    await waitFor(() => expect(onLoadDetail).toHaveBeenCalledWith('r1', 'turn-1'))
    expect(onLoadDetail).toHaveBeenCalledWith('t1', 'turn-1')
    expect(onWatch).toHaveBeenLastCalledWith({turnIds: [], stepIds: ['r1', 't1'], fileChangeTurnIds: []})
    await waitFor(() => expect(screen.getByText('完整思考正文')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', {name: /\[文件变更\]/}))
    await waitFor(() => expect(onLoadDetail).toHaveBeenCalledWith('t2', 'turn-1'))
    await waitFor(() => expect(screen.getByTestId('agent-diff-t2')).toHaveTextContent('+new'))
  })

  it('shows loading error and retry for step details', async () => {
    const onLoadDetail = vi.fn()
    const initial = createAgentChatStateFromTimeline({
      view: 'compact', seq: 2,
      turns: [{
        id: 'turn-1', status: 'running', startedAt: Date.now(),
        entries: [{id: 'user-1', kind: 'user', text: '执行'}],
        stepsSummary: {stepCount: 1, status: 'running', latestStep: {stepId: 'r1', kind: 'reasoning', title: '思考', status: 'running'}},
      }],
    }, 'compact')
    initial.stepLists = {'turn-1': [{id: 'r1', kind: 'reasoning', summary: '思考中', status: 'running'}]}
    initial.detailErrors = {r1: '详情加载失败'}
    render(<TimelineHarness
      initial={initial}
      displayStyle="compact"
      onWatch={vi.fn()}
      onLoadSteps={vi.fn()}
      onLoadDetail={onLoadDetail}
      onLoadFiles={vi.fn()}
    />)
    expect(screen.queryByText(/共 1 步/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: '展开步骤：思考'}))
    fireEvent.click(within(screen.getByTestId('agent-timeline-step-r1')).getByRole('button'))
    await waitFor(() => expect(screen.getByText('详情加载失败')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', {name: '重试'}))
    expect(onLoadDetail).toHaveBeenCalledWith('r1', 'turn-1')
  })

  it('reloads cached steps on expand and refreshes when step count changes while expanded', async () => {
    const onLoadSteps = vi.fn()
    const runningPage = (stepCount: number, latestStepId: string, status: string): AgentTimelinePage => ({
      view: 'compact', seq: 1,
      turns: [{
        id: 'turn-1', status, startedAt: 1000, durationMs: 12000,
        entries: [{id: 'user-1', kind: 'user', text: '修复登录问题'}],
        stepsSummary: {
          stepCount, durationMs: 12000, status,
          latestStep: {stepId: latestStepId, kind: 'reasoning', title: '思考', status: 'success'},
        },
      }],
    })
    const initial = createAgentChatStateFromTimeline(runningPage(1, 'r1', 'running'), 'compact')
    initial.stepLists = {'turn-1': [{id: 'r1', kind: 'reasoning', summary: '思考中', status: 'running'}]}
    initial.stepListMore = {'turn-1': {cursor: '', hasMore: false}}
    const view = render(<AgentChatView
      {...baseProps}
      session={session()}
      chat={initial}
      displayStyle="compact"
      onLoadTurnSteps={onLoadSteps}
    />)

    fireEvent.click(screen.getByRole('button', {name: /展开步骤/}))
    await waitFor(() => expect(onLoadSteps).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', {name: /收起步骤/}))
    fireEvent.click(screen.getByRole('button', {name: /展开步骤/}))
    await waitFor(() => expect(onLoadSteps).toHaveBeenCalledTimes(2))

    const updated = createAgentChatStateFromTimeline(runningPage(3, 't3', 'completed'), 'compact')
    updated.stepLists = {'turn-1': [{id: 'r1', kind: 'reasoning', summary: '思考中', status: 'success'}]}
    updated.stepListMore = {'turn-1': {cursor: '', hasMore: false}}
    view.rerender(<AgentChatView
      {...baseProps}
      session={session()}
      chat={updated}
      displayStyle="compact"
      onLoadTurnSteps={onLoadSteps}
    />)
    await waitFor(() => expect(onLoadSteps).toHaveBeenCalledTimes(3))
    expect(onLoadSteps).toHaveBeenLastCalledWith('turn-1')
  })
})
