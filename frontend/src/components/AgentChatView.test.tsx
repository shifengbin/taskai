import {cloneElement, useState, type ComponentType} from 'react'
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {readFileSync} from 'node:fs'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {AgentChatView, KeepAliveAgentChatView, SelectedAgentChatView, toolExecutionCardPropsEqual, type AgentChatViewProps} from './AgentChatView'
import {createAgentChatState, createAgentSessionRecord, type AgentAttachmentPathCheck, type AgentChatItem, type AgentChatState, type AgentHistorySummary, type AgentSessionRecord, type AgentSideQuestionEntry, type QueuedAgentMessage} from '../agent-chat'
import type {AgentChatDisplayStyle} from '../types'
import type {AgentFileLink} from '../agent-chat'
import {chatStateFromItems, resolveTimelineTestChat} from '../test/timelineTestState'

const compactStyles = readFileSync('src/compact-chat.css', 'utf8')

const runtime = vi.hoisted(() => ({
  ClipboardGetText: vi.fn().mockResolvedValue(''),
  ClipboardSetText: vi.fn().mockResolvedValue(true),
  BrowserOpenURL: vi.fn(),
  OnFileDrop: vi.fn(),
  OnFileDropOff: vi.fn(),
}))

vi.mock('../../wailsjs/runtime/runtime', () => runtime)

const markdownRenderCounter = vi.hoisted(() => ({count: 0}))

// 统计 Markdown 解析次数：memo 生效时，未变化的文本不应触发该组件渲染。
vi.mock('react-markdown', async (importOriginal) => {
  const actual = (await importOriginal()) as typeof import('react-markdown')
  const ActualMarkdown = actual.default
  return {
    ...actual,
    default: (props: Parameters<typeof ActualMarkdown>[0]) => {
      markdownRenderCounter.count += 1
      return ActualMarkdown(props)
    },
  }
})

let originalRangeGetClientRects: (() => DOMRectList) | undefined
let rangeGetClientRectsPatched = false

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (rangeGetClientRectsPatched) {
    Object.defineProperty(Range.prototype, 'getClientRects', {configurable: true, writable: true, value: originalRangeGetClientRects})
    rangeGetClientRectsPatched = false
  }
  runtime.ClipboardGetText.mockReset()
  runtime.ClipboardGetText.mockResolvedValue('')
})

function session(overrides: Partial<AgentSessionRecord> = {}): AgentSessionRecord {
  return {
    ...createAgentSessionRecord({
      id: 'session-1', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass',
      commands: [{name: 'compact', kind: 'command', description: '压缩上下文'}],
      skills: [{name: 'my-skill', description: '测试技能', path: '/tmp/skill'}],
    }),
    ...overrides,
  }
}

function chatState(items: AgentChatItem[] = [], durationMs?: number): AgentChatState {
  return chatStateFromItems(items, {durationMs})
}

function renderView(overrides: {
  session?: AgentSessionRecord
  chat?: AgentChatState
  displayStyle?: AgentChatDisplayStyle
  queuedMessages?: QueuedAgentMessage[]
  onSend?: ReturnType<typeof vi.fn>
  onQueue?: ReturnType<typeof vi.fn>
  onEditQueued?: ReturnType<typeof vi.fn>
  onRemoveQueued?: ReturnType<typeof vi.fn>
  onSteerQueued?: ReturnType<typeof vi.fn>
  onRespondApproval?: ReturnType<typeof vi.fn>
  onAnswerQuestion?: ReturnType<typeof vi.fn>
  onSelectAttachments?: ReturnType<typeof vi.fn>
  onAddAttachmentPaths?: ReturnType<typeof vi.fn>
  onAddAttachmentData?: ReturnType<typeof vi.fn>
  onRemoveAttachment?: ReturnType<typeof vi.fn>
  notes?: Array<{original: string; note: string}>
  onSetModel?: ReturnType<typeof vi.fn>
  onSetEffort?: ReturnType<typeof vi.fn>
  onSetMode?: ReturnType<typeof vi.fn>
  externalSessions?: AgentHistorySummary[]
  externalSessionsLoading?: boolean
  externalSessionsError?: string
  onLoadExternalSessions?: ReturnType<typeof vi.fn>
  onRestoreExternalSession?: ReturnType<typeof vi.fn>
  historyHasMore?: boolean
  historyLoading?: boolean
  onLoadOlderHistory?: ReturnType<typeof vi.fn>
  onRetryRestore?: ReturnType<typeof vi.fn>
  focusRequest?: number
  onCheckAttachmentPaths?: ReturnType<typeof vi.fn>
  onClearChat?: ReturnType<typeof vi.fn>
  onRetryLastMessage?: ReturnType<typeof vi.fn>
  onPlanTruncate?: ReturnType<typeof vi.fn>
  onTruncateMessage?: ReturnType<typeof vi.fn>
  onValidateMessageAttachments?: ReturnType<typeof vi.fn>
  onResendEditedMessage?: ReturnType<typeof vi.fn>
  sideQuestions?: AgentSideQuestionEntry[]
  sideQuestionOpen?: boolean
  onOpenSideQuestion?: ReturnType<typeof vi.fn>
  onCloseSideQuestion?: ReturnType<typeof vi.fn>
  onAskSideQuestion?: ReturnType<typeof vi.fn>
  onConfirmSideQuestion?: ReturnType<typeof vi.fn>
  onDeleteSideQuestion?: ReturnType<typeof vi.fn>
  onClearSideQuestions?: ReturnType<typeof vi.fn>
  onFork?: ReturnType<typeof vi.fn>
  onStopTask?: ReturnType<typeof vi.fn>
  onCompact?: ReturnType<typeof vi.fn>
  onRewindFiles?: ReturnType<typeof vi.fn>
  resolveAgentFileLink?: ReturnType<typeof vi.fn>
  saveAgentFile?: ReturnType<typeof vi.fn>
  onRefreshMCP?: ReturnType<typeof vi.fn>
  onRespondElicitation?: ReturnType<typeof vi.fn>
  onStartReview?: ReturnType<typeof vi.fn>
  onRenameChat?: ReturnType<typeof vi.fn>
  onArchiveChat?: ReturnType<typeof vi.fn>
  onDeleteChat?: ReturnType<typeof vi.fn>
  onSetGoal?: ReturnType<typeof vi.fn>
  onClearGoal?: ReturnType<typeof vi.fn>
  visible?: boolean
  view?: ComponentType<AgentChatViewProps>
} = {}) {
  const onSend = overrides.onSend ?? vi.fn()
  const onQueue = overrides.onQueue ?? vi.fn()
  const onEditQueued = overrides.onEditQueued ?? vi.fn()
  const onRemoveQueued = overrides.onRemoveQueued ?? vi.fn()
  const onSteerQueued = overrides.onSteerQueued ?? vi.fn()
  const onRespondApproval = overrides.onRespondApproval ?? vi.fn()
  const onAnswerQuestion = overrides.onAnswerQuestion ?? vi.fn()
  const onSelectAttachments = overrides.onSelectAttachments ?? vi.fn().mockResolvedValue([])
  const onAddAttachmentPaths = overrides.onAddAttachmentPaths ?? vi.fn().mockResolvedValue([])
  const onAddAttachmentData = overrides.onAddAttachmentData ?? vi.fn().mockResolvedValue([])
  const onRemoveAttachment = overrides.onRemoveAttachment ?? vi.fn()
  const onSetModel = overrides.onSetModel ?? vi.fn()
  const onSetEffort = overrides.onSetEffort ?? vi.fn()
  const onSetMode = overrides.onSetMode ?? vi.fn()
  const onLoadExternalSessions = overrides.onLoadExternalSessions ?? vi.fn()
  const onRestoreExternalSession = overrides.onRestoreExternalSession ?? vi.fn()
  const onLoadOlderHistory = overrides.onLoadOlderHistory ?? vi.fn()
  const onCheckAttachmentPaths = overrides.onCheckAttachmentPaths ?? vi.fn().mockImplementation(async (paths: string[]) => paths.map((path) => ({path, kind: 'file', size: 1})) as AgentAttachmentPathCheck[])
  const onClearChat = overrides.onClearChat ?? vi.fn()
  const onRetryLastMessage = overrides.onRetryLastMessage ?? vi.fn()
  const onPlanTruncate = overrides.onPlanTruncate ?? vi.fn().mockResolvedValue({deleteCount: 1, adjustedForTurnBoundary: false})
  const onTruncateMessage = overrides.onTruncateMessage ?? vi.fn().mockResolvedValue(true)
  const onValidateMessageAttachments = overrides.onValidateMessageAttachments ?? vi.fn().mockResolvedValue(true)
  const onResendEditedMessage = overrides.onResendEditedMessage ?? vi.fn().mockResolvedValue(true)
  const onOpenSideQuestion = overrides.onOpenSideQuestion ?? vi.fn()
  const onCloseSideQuestion = overrides.onCloseSideQuestion ?? vi.fn()
  const onAskSideQuestion = overrides.onAskSideQuestion ?? vi.fn()
  const onConfirmSideQuestion = overrides.onConfirmSideQuestion ?? vi.fn()
  const onDeleteSideQuestion = overrides.onDeleteSideQuestion ?? vi.fn()
  const onClearSideQuestions = overrides.onClearSideQuestions ?? vi.fn()
  const onFork = overrides.onFork ?? vi.fn()
  const onStopTask = overrides.onStopTask ?? vi.fn()
  const onCompact = overrides.onCompact ?? vi.fn()
  const onRewindFiles = overrides.onRewindFiles
  const resolveAgentFileLink = overrides.resolveAgentFileLink
  const saveAgentFile = overrides.saveAgentFile
  const onRefreshMCP = overrides.onRefreshMCP ?? vi.fn().mockResolvedValue([])
  const onRespondElicitation = overrides.onRespondElicitation ?? vi.fn().mockResolvedValue(true)
  const onStartReview = overrides.onStartReview ?? vi.fn().mockResolvedValue(true)
  const onRenameChat = overrides.onRenameChat ?? vi.fn().mockResolvedValue(true)
  const onArchiveChat = overrides.onArchiveChat ?? vi.fn().mockResolvedValue(true)
  const onDeleteChat = overrides.onDeleteChat ?? vi.fn().mockResolvedValue(true)
  const onSetGoal = overrides.onSetGoal ?? vi.fn().mockResolvedValue(true)
  const onClearGoal = overrides.onClearGoal ?? vi.fn().mockResolvedValue(true)
  const View = overrides.view ?? AgentChatView
  const effectiveSession = overrides.session ?? session()
  const effectiveChat = resolveTimelineTestChat(
    overrides.chat ?? chatState(),
    overrides.displayStyle ?? 'detailed',
    effectiveSession.state === 'working' || effectiveSession.state === 'starting',
  )
  const element = (
    <View
      session={effectiveSession}
      chat={effectiveChat}
      displayStyle={overrides.displayStyle}
      queuedMessages={overrides.queuedMessages ?? []}
      onSend={onSend}
      onQueue={onQueue}
      onEditQueued={onEditQueued}
      onRemoveQueued={onRemoveQueued}
      onSteerQueued={onSteerQueued}
      onStop={vi.fn()}
      onNewSession={vi.fn()}
      onClose={vi.fn()}
      onSetMode={onSetMode}
      onRespondApproval={onRespondApproval}
      onAnswerQuestion={onAnswerQuestion}
      onSelectAttachments={onSelectAttachments}
      onAddAttachmentPaths={onAddAttachmentPaths}
      onAddAttachmentData={onAddAttachmentData}
      onRemoveAttachment={onRemoveAttachment}
      onCompact={onCompact}
      onRewindFiles={onRewindFiles as unknown as ((messageID: string) => Promise<{canRewind: boolean; filesChanged?: string[]; insertions: number; deletions: number; skippedLinks: number}>) | undefined}
      resolveAgentFileLink={resolveAgentFileLink as unknown as ((taskId: string, target: string) => Promise<AgentFileLink>) | undefined}
      saveAgentFile={saveAgentFile as unknown as ((taskId: string, target: string) => Promise<string>) | undefined}
      onRefreshMCP={onRefreshMCP}
      onRespondElicitation={onRespondElicitation}
      onStartReview={onStartReview}
      onRenameChat={onRenameChat}
      onArchiveChat={onArchiveChat}
      onDeleteChat={onDeleteChat}
      onSetGoal={onSetGoal}
      onClearGoal={onClearGoal}
      onSetModel={onSetModel}
      onSetEffort={onSetEffort}
      externalSessions={overrides.externalSessions ?? []}
      externalSessionsLoading={overrides.externalSessionsLoading ?? false}
      externalSessionsError={overrides.externalSessionsError}
      onLoadExternalSessions={onLoadExternalSessions}
      onRestoreExternalSession={onRestoreExternalSession}
      historyHasMore={overrides.historyHasMore ?? false}
      historyLoading={overrides.historyLoading ?? false}
      onLoadOlderHistory={onLoadOlderHistory}
      onRetryRestore={overrides.onRetryRestore}
      focusRequest={overrides.focusRequest ?? 0}
      onCheckAttachmentPaths={onCheckAttachmentPaths}
      onClearChat={onClearChat}
      onRetryLastMessage={onRetryLastMessage}
      onPlanTruncate={onPlanTruncate}
      onTruncateMessage={onTruncateMessage}
      onValidateMessageAttachments={onValidateMessageAttachments}
      onResendEditedMessage={onResendEditedMessage}
      notes={overrides.notes ?? []}
      sideQuestions={overrides.sideQuestions ?? []}
      sideQuestionOpen={overrides.sideQuestionOpen ?? false}
      onOpenSideQuestion={onOpenSideQuestion}
      onCloseSideQuestion={onCloseSideQuestion}
      onAskSideQuestion={onAskSideQuestion}
      onConfirmSideQuestion={onConfirmSideQuestion}
      onDeleteSideQuestion={onDeleteSideQuestion}
      onClearSideQuestions={onClearSideQuestions}
      onFork={onFork}
      onStopTask={onStopTask as unknown as (backgroundTaskID: string) => void}
      visible={overrides.visible ?? true}
    />
  )
  const result = render(element)
  return {...result, element, onSend, onQueue, onEditQueued, onRemoveQueued, onSteerQueued, onRespondApproval, onAnswerQuestion, onSelectAttachments, onAddAttachmentPaths, onAddAttachmentData, onRemoveAttachment, onSetModel, onSetEffort, onSetMode, onLoadExternalSessions, onRestoreExternalSession, onLoadOlderHistory, onCheckAttachmentPaths, onClearChat, onRetryLastMessage, onPlanTruncate, onTruncateMessage, onValidateMessageAttachments, onResendEditedMessage, onOpenSideQuestion, onCloseSideQuestion, onAskSideQuestion, onConfirmSideQuestion, onDeleteSideQuestion, onClearSideQuestions, onFork, onStopTask}
}

/** 无思考工具组切换测试用的可控聊天视图。 */
function ToolGroupSwitchHarness() {
  const [items, setItems] = useState<AgentChatItem[]>([
    {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
    {id: 't2', kind: 'tool', name: 'Bash', title: 'cat README.md', status: 'running'},
  ])
  return (
    <>
      <button type="button" onClick={() => setItems((current) => [
        ...current.map((item) => item.id === 't2' ? {...item, status: 'success' as const} : item),
        {id: 't3', kind: 'tool', name: 'Bash', title: 'npm test', status: 'running'},
      ])}>下一个工具</button>
      <AgentChatView
        session={session()}
        chat={chatState(items)}
        queuedMessages={[]}
        onSend={vi.fn()}
        onQueue={vi.fn()}
        onEditQueued={vi.fn()}
        onRemoveQueued={vi.fn()}
        onSteerQueued={vi.fn()}
        onStop={vi.fn()}
        onNewSession={vi.fn()}
        onClose={vi.fn()}
        onSetMode={vi.fn()}
        onRespondApproval={vi.fn()}
        onAnswerQuestion={vi.fn()}
        onSelectAttachments={vi.fn().mockResolvedValue([])}
        onAddAttachmentPaths={vi.fn().mockResolvedValue([])}
        onAddAttachmentData={vi.fn().mockResolvedValue([])}
        onRemoveAttachment={vi.fn()}
        onCompact={vi.fn()}
        onSetModel={vi.fn()}
        externalSessions={[]}
        externalSessionsLoading={false}
        onLoadExternalSessions={vi.fn()}
        onRestoreExternalSession={vi.fn()}
        historyHasMore={false}
        historyLoading={false}
        onLoadOlderHistory={vi.fn()}
        onCheckAttachmentPaths={vi.fn().mockResolvedValue([])}
        onClearChat={vi.fn()}
        onRetryLastMessage={vi.fn()}
      />
    </>
  )
}

/** 验证思考+工具的当前工具切换动画。 */
function ThinkingSwitchHarness() {
  const [items, setItems] = useState<AgentChatItem[]>([
    {id: 'r1', kind: 'reasoning', text: '准备执行'},
    {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'running'},
  ])
  return (
    <>
      <button type="button" onClick={() => setItems((current) => [
        ...current.map((item) => item.id === 't1' ? {...item, status: 'success' as const} : item),
        {id: 't2', kind: 'tool', name: 'Bash', title: 'npm test', status: 'running'},
      ])}>下一个工具</button>
      <AgentChatView
        session={session()}
        chat={chatState(items)}
        queuedMessages={[]}
        onSend={vi.fn()}
        onQueue={vi.fn()}
        onEditQueued={vi.fn()}
        onRemoveQueued={vi.fn()}
        onSteerQueued={vi.fn()}
        onStop={vi.fn()}
        onNewSession={vi.fn()}
        onClose={vi.fn()}
        onSetMode={vi.fn()}
        onRespondApproval={vi.fn()}
        onAnswerQuestion={vi.fn()}
        onSelectAttachments={vi.fn().mockResolvedValue([])}
        onAddAttachmentPaths={vi.fn().mockResolvedValue([])}
        onAddAttachmentData={vi.fn().mockResolvedValue([])}
        onRemoveAttachment={vi.fn()}
        onCompact={vi.fn()}
        onSetModel={vi.fn()}
        externalSessions={[]}
        externalSessionsLoading={false}
        onLoadExternalSessions={vi.fn()}
        onRestoreExternalSession={vi.fn()}
        historyHasMore={false}
        historyLoading={false}
        onLoadOlderHistory={vi.fn()}
        onCheckAttachmentPaths={vi.fn().mockResolvedValue([])}
        onClearChat={vi.fn()}
        onRetryLastMessage={vi.fn()}
      />
    </>
  )
}

/** 在元素内建立真实 Range 选区并返回选区 mock，供精简模式悬浮操作条测试使用。 */
function selectElementText(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let textNode: Text | undefined
  while (walker.nextNode()) {
    const current = walker.currentNode as Text
    if (current.textContent?.trim()) {
      textNode = current
      break
    }
  }
  if (!textNode) {
    throw new Error('expected selectable text node')
  }
  const range = document.createRange()
  range.setStart(textNode, 0)
  range.setEnd(textNode, textNode.textContent?.length ?? 0)
  const removeAllRanges = vi.fn()
  vi.spyOn(window, 'getSelection').mockReturnValue({
    rangeCount: 1,
    isCollapsed: false,
    getRangeAt: () => range,
    toString: () => textNode?.textContent ?? '',
    removeAllRanges,
  } as unknown as Selection)
  if (!rangeGetClientRectsPatched) {
    originalRangeGetClientRects = Range.prototype.getClientRects
    rangeGetClientRectsPatched = true
  }
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: () => [{top: 100, right: 300, bottom: 120, left: 100, width: 200, height: 20}] as unknown as DOMRectList,
  })
  return {range, removeAllRanges}
}

/** 模拟一段选中的文字，返回可用于断言或清理的选区对象。 */
function mockTextSelection(rect: {left: number; top: number; right: number; bottom: number; width: number; height: number}) {
  const removeAllRanges = vi.fn()
  vi.spyOn(window, 'getSelection').mockReturnValue({
    toString: () => '选中的答案',
    rangeCount: 1,
    getRangeAt: () => ({getBoundingClientRect: () => rect}),
    removeAllRanges,
  } as unknown as Selection)
  return removeAllRanges
}

describe('AgentChatView', () => {
  it('marks the root with the selected display style and defaults to detailed', () => {
    renderView({displayStyle: 'compact'})
    expect(screen.getByTestId('agent-chat-view')).toHaveAttribute('data-display-style', 'compact')

    cleanup()
    renderView({})
    expect(screen.getByTestId('agent-chat-view')).toHaveAttribute('data-display-style', 'detailed')
  })

  it('renders compact user messages as Markdown including quoted blocks', () => {
    renderView({
      displayStyle: 'compact',
      chat: chatState([{
        id: 'u1', kind: 'user',
        text: '> 引用的第一行\n> 引用的第二行\n\n我的回复\n\n- 列表项',
      }]),
    })
    const bubble = document.querySelector('[data-selection-message-id="u1"]')!
    expect(bubble.querySelector('blockquote')).toHaveTextContent('引用的第一行 引用的第二行')
    expect(bubble.querySelector('blockquote')?.textContent).toContain('引用的第一行')
    expect(bubble.querySelector('blockquote')?.textContent).toContain('引用的第二行')
    expect(bubble.querySelector('ul li')).toHaveTextContent('列表项')
    expect(bubble.textContent).not.toContain('> 引用的第一行')
  })

  it('uses compact header and message bubbles without notes, copy session ID, or more menu', () => {
    renderView({
      displayStyle: 'compact',
      session: session({sessionRef: 'session-ref-compact'}),
      notes: [{original: '原句', note: '备注内容'}],
      chat: chatState([
        {id: 'u1', kind: 'user', text: '你好'},
        {id: 'a1', kind: 'assistant', text: '回复'},
      ]),
    })

    expect(screen.getByRole('button', {name: '切换模型'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '代理权限模式'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '关闭会话'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: /对话备注/})).not.toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '复制会话 ID'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '更多'})).not.toBeInTheDocument()
    const headerAvatar = document.querySelector('.agent-compact-header .agent-compact-header-avatar')
    expect(headerAvatar).toBeInTheDocument()
    expect(headerAvatar).toHaveStyle({width: '28px', height: '28px'})
    expect(compactStyles).toContain('.taskai-agent-chat[data-display-style="compact"] .agent-compact-header .agent-compact-header-avatar {')
    expect(compactStyles).toContain('width: 28px;')
    expect(compactStyles).toContain('height: 28px;')

    const bubble = screen.getByText('你好').closest('[data-selection-message-id]')!
    expect(bubble.className).toContain('agent-compact-bubble--user')
    expect(bubble.className).not.toContain('border-2')
    expect(bubble).toHaveAttribute('data-selection-message-id', 'u1')
    const agentMessage = screen.getByTestId('agent-message-a1')
    expect(agentMessage.className).toContain('agent-compact-message-row--agent')
    const agentBubble = within(agentMessage).getByText('回复').closest('.agent-compact-bubble--agent')
    expect(agentBubble).not.toBeNull()
    expect(agentBubble).toHaveAttribute('data-selection-message-id', 'a1')
  })

  it('uses translucent glass surfaces for chat bubbles, cards and popovers', () => {
    expect(compactStyles).toContain('--compact-composer-bg: rgba(255, 255, 255, 0.62);')
    expect(compactStyles).toContain('--compact-agent-bubble-bg: rgba(255, 255, 255, 0.62);')
    expect(compactStyles).toContain('--compact-bg-surface: rgba(255, 255, 255, 0.72);')
    expect(compactStyles).toContain('--compact-bg-surface-raised: rgba(252, 252, 252, 0.66);')
    expect(compactStyles).toContain('--selection-bg-surface: rgba(252, 252, 252, 0.7);')
    expect(compactStyles).toContain('--compact-bg-surface: rgba(33, 33, 33, 0.68);')
    expect(compactStyles).toContain('backdrop-filter: blur(14px);')
    expect(compactStyles).toContain('.taskai-agent-chat [data-testid^="agent-approval-"]')
  })

  it('gives compact user bubbles a stronger tinted translucent background and border', () => {
    expect(compactStyles).toContain('--compact-user-bubble-bg: color-mix(in srgb, var(--compact-accent) 20%, rgba(255, 255, 255, 0.55));')
    expect(compactStyles).toContain('--compact-user-bubble-bg: color-mix(in srgb, var(--compact-accent) 26%, rgba(33, 33, 33, 0.55));')
    expect(compactStyles).toContain('--compact-user-bubble-border: color-mix(in srgb, var(--compact-accent) 32%, transparent);')
    expect(compactStyles).toContain('--compact-user-bubble-border: color-mix(in srgb, var(--compact-accent) 45%, transparent);')
    const userBubbleRule = compactStyles.match(/\.agent-compact-bubble--user \{([^}]*)\}/)?.[1] ?? ''
    expect(userBubbleRule).toContain('background: var(--compact-user-bubble-bg);')
    expect(userBubbleRule).toContain('border-color: var(--compact-user-bubble-border);')
    expect(userBubbleRule).not.toContain('--compact-accent-soft')
    expect(userBubbleRule).toContain('max-width: 80%;')
    const bubbleRule = compactStyles.match(/\.taskai-agent-chat\[data-display-style="compact"\] \.agent-compact-bubble \{([^}]*)\}/)?.[1] ?? ''
    expect(bubbleRule).toContain('width: fit-content;')
    expect(bubbleRule).toContain('max-width: 80%;')
  })

  it('does not show the note button when selecting text in compact style', async () => {
    mockTextSelection({left: 10, top: 10, right: 50, bottom: 20, width: 40, height: 10})
    renderView({
      displayStyle: 'compact',
      chat: chatState([{id: 'u1', kind: 'user', text: '选中文字'}]),
    })
    fireEvent.mouseUp(screen.getByTestId('agent-chat-timeline'), {clientX: 300, clientY: 200})
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
    expect(screen.queryByRole('button', {name: '添加备注'})).not.toBeInTheDocument()
  })

  it('shows a quote card when clicking quote, replaces it, closes it, and clears it on session change', async () => {
    const user = userEvent.setup()
    const view = renderView({
      displayStyle: 'compact',
      session: session({id: 'session-1'}),
      chat: chatState([
        {id: 'u1', kind: 'user', text: '第一段引用'},
        {id: 'u2', kind: 'user', text: '第二段引用'},
      ]),
    })
    const firstBubble = screen.getByText('第一段引用').closest('[data-selection-message-id]')!
    selectElementText(firstBubble)
    fireEvent.pointerUp(firstBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '引用'}))
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
    const quoteCard = screen.getByTestId('agent-composer-quote')
    expect(quoteCard).toHaveTextContent('第一段引用')
    expect(screen.getByLabelText('代理聊天输入框')).toHaveFocus()

    const secondBubble = screen.getByText('第二段引用').closest('[data-selection-message-id]')!
    selectElementText(secondBubble)
    fireEvent.pointerUp(secondBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '引用'}))
    expect(screen.getByTestId('agent-composer-quote')).toHaveTextContent('第二段引用')
    expect(screen.queryByText('第一段引用', {selector: '.agent-compact-quote-text'})).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '取消引用'}))
    expect(screen.queryByTestId('agent-composer-quote')).not.toBeInTheDocument()

    selectElementText(secondBubble)
    fireEvent.pointerUp(secondBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '引用'}))
    expect(screen.getByTestId('agent-composer-quote')).toHaveTextContent('第二段引用')
    view.rerender(cloneElement(view.element, {session: session({id: 'session-2'})}))
    await waitFor(() => expect(screen.queryByTestId('agent-composer-quote')).not.toBeInTheDocument())
  })

  it('sends quoted messages with the quote block, including quote-only sends and queued sends', async () => {
    const user = userEvent.setup()
    const idle = renderView({
      displayStyle: 'compact',
      session: session({state: 'idle'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '被引用的内容'}]),
    })
    const bubble = screen.getByText('被引用的内容').closest('[data-selection-message-id]')!
    selectElementText(bubble)
    fireEvent.pointerUp(bubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '引用'}))
    await user.type(screen.getByLabelText('代理聊天输入框'), '我的回复')
    await user.click(screen.getByRole('button', {name: '发送代理消息'}))
    expect(idle.onSend).toHaveBeenCalledWith(
      [{type: 'text', text: '> 被引用的内容\n\n我的回复'}],
      '> 被引用的内容\n\n我的回复',
      [],
    )
    expect(screen.queryByTestId('agent-composer-quote')).not.toBeInTheDocument()
    cleanup()

    const quoteOnly = renderView({
      displayStyle: 'compact',
      session: session({state: 'idle'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '只引用'}]),
    })
    const quoteOnlyBubble = screen.getByText('只引用').closest('[data-selection-message-id]')!
    selectElementText(quoteOnlyBubble)
    fireEvent.pointerUp(quoteOnlyBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '引用'}))
    const sendButton = screen.getByRole('button', {name: '发送代理消息'})
    expect(sendButton).toBeEnabled()
    await user.click(sendButton)
    expect(quoteOnly.onSend).toHaveBeenCalledWith([{type: 'text', text: '> 只引用'}], '> 只引用', [])
    cleanup()

    const queue = renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '排队引用'}]),
    })
    const queueBubble = screen.getByText('排队引用').closest('[data-selection-message-id]')!
    selectElementText(queueBubble)
    fireEvent.pointerUp(queueBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '引用'}))
    await user.type(screen.getByLabelText('代理聊天输入框'), '排队文字')
    await user.click(screen.getByRole('button', {name: '加入队列'}))
    expect(queue.onQueue).toHaveBeenCalledWith(
      [{type: 'text', text: '> 排队引用\n\n排队文字'}],
      '> 排队引用\n\n排队文字',
      [],
    )
    expect(queue.onSend).not.toHaveBeenCalled()
    expect(screen.queryByTestId('agent-composer-quote')).not.toBeInTheDocument()
  })

  it('sends preset and custom selection instructions directly or queues them while working', async () => {
    const user = userEvent.setup()
    const idle = renderView({
      displayStyle: 'compact',
      session: session({state: 'idle'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '选中的内容'}]),
    })
    const idleBubble = screen.getByText('选中的内容').closest('[data-selection-message-id]')!
    selectElementText(idleBubble)
    fireEvent.pointerUp(idleBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '讲解'}))
    expect(idle.onSend).toHaveBeenCalledWith(
      [{type: 'text', text: 'Explain this selected text.\n\n> 选中的内容'}],
      'Explain this selected text.\n\n> 选中的内容',
      [],
    )
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
    cleanup()

    const working = renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '选中改进'}]),
    })
    const workingBubble = screen.getByText('选中改进').closest('[data-selection-message-id]')!
    selectElementText(workingBubble)
    fireEvent.pointerUp(workingBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.click(screen.getByRole('button', {name: '改进'}))
    expect(working.onQueue).toHaveBeenCalledWith(
      [{type: 'text', text: 'Improve this selected text.\n\n> 选中改进'}],
      'Improve this selected text.\n\n> 选中改进',
      [],
    )
    expect(working.onSend).not.toHaveBeenCalled()
    cleanup()

    const custom = renderView({
      displayStyle: 'compact',
      session: session({state: 'idle'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '自定义内容'}]),
    })
    const customBubble = screen.getByText('自定义内容').closest('[data-selection-message-id]')!
    selectElementText(customBubble)
    fireEvent.pointerUp(customBubble, {button: 0})
    await screen.findByRole('toolbar', {name: '所选文本的操作'})
    await user.type(screen.getByRole('textbox', {name: '描述修改'}), '改成更简短')
    await user.click(screen.getByRole('button', {name: '发送修改指令'}))
    expect(custom.onSend).toHaveBeenCalledWith(
      [{type: 'text', text: '改成更简短\n\n> 自定义内容'}],
      '改成更简短\n\n> 自定义内容',
      [],
    )
  })

  it('does not show the selection toolbar for read-only compact sessions', async () => {
    renderView({
      displayStyle: 'compact',
      session: session({readOnly: true}),
      chat: chatState([{id: 'u1', kind: 'user', text: '只读内容'}]),
    })
    const bubble = screen.getByText('只读内容').closest('[data-selection-message-id]')!
    selectElementText(bubble)
    fireEvent.pointerUp(bubble, {button: 0})
    expect(screen.queryByRole('toolbar', {name: '所选文本的操作'})).not.toBeInTheDocument()
  })

  it('keeps detailed header actions direct and shows bordered user bubbles', () => {
    renderView({
      displayStyle: 'detailed',
      session: session({sessionRef: 'session-ref-detailed'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '详细你好'}]),
    })

    expect(screen.getByRole('button', {name: '对话备注（0 条）'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '复制会话 ID'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '更多'})).not.toBeInTheDocument()
    const bubble = screen.getByText('详细你好').parentElement!
    expect(bubble.className).toContain('border-2')
    expect(bubble.className).toContain('rounded-snap')
  })

  it('aggregates compact reasoning, tools and file changes into one expandable agent indicator', async () => {
    const user = userEvent.setup()
    renderView({
      displayStyle: 'compact',
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '先检查目录结构'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'success', input: {description: '查看目录'}, output: 'file-a'},
        {id: 'f1', kind: 'tool', name: 'file-change', title: '/tmp/project/a.txt', filePath: '/tmp/project/a.txt', status: 'error', additions: 2, deletions: 1, diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n+extra'},
        {id: 'a1', kind: 'assistant', text: '完成'},
      ]),
    })

    const indicator = screen.getByTestId('agent-compact-activity-r1')
    const toggle = screen.getByRole('button', {name: '展开步骤：共 3 步'})
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(indicator).toHaveTextContent('共 3 步')
    expect(indicator).toHaveTextContent('失败 1 个')
    expect(indicator.querySelector('.agent-compact-activity-avatar')).toBeNull()
    expect(toggle.parentElement).toBe(screen.getByTestId('agent-timeline-files-r1').parentElement)
    expect(within(indicator).getByTestId('agent-compact-step-changes')).toHaveTextContent('+2 -1')
    expect(screen.getByTestId('agent-timeline-files-r1')).toHaveTextContent('文件更改：1 个文件 · +2 -1')
    expect(screen.getByTestId('agent-compact-step-changes').querySelector('.agent-compact-steps-add')).toHaveTextContent('+2')
    expect(screen.getByTestId('agent-compact-step-changes').querySelector('.agent-compact-steps-del')).toHaveTextContent('-1')
    expect(compactStyles).toContain('-webkit-text-fill-color: var(--compact-success-text);')
    expect(compactStyles).toContain('-webkit-text-fill-color: var(--compact-danger-text);')
    expect(screen.queryByText('先检查目录结构')).not.toBeInTheDocument()
    expect(screen.queryByTestId('agent-timeline-steps-panel-r1')).not.toBeInTheDocument()

    await user.click(toggle)
    expect(screen.getByRole('button', {name: '收起步骤：共 3 步'})).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('list', {name: '助手的步骤'})).toBeInTheDocument()
    await user.click(within(screen.getByTestId('agent-timeline-step-r1')).getByRole('button'))
    expect(await screen.findByText('先检查目录结构')).toBeInTheDocument()
    await user.click(within(screen.getByTestId('agent-timeline-step-t1')).getByRole('button'))
    expect(await screen.findByText('file-a')).toBeInTheDocument()
    await user.click(within(screen.getByTestId('agent-timeline-step-f1')).getByRole('button'))
    expect(screen.getByTestId('agent-timeline-step-f1')).toHaveTextContent('/tmp/project/a.txt')
    expect(screen.getByTestId('agent-timeline-step-f1')).toHaveTextContent('+new')

    await user.click(screen.getByRole('button', {name: '收起步骤：共 3 步'}))
    expect(screen.queryByRole('list', {name: '助手的步骤'})).not.toBeInTheDocument()
    expect(screen.queryByText('先检查目录结构')).not.toBeInTheDocument()
  })

  it('accumulates file change line counts after the compact step count', () => {
    renderView({
      displayStyle: 'compact',
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '检查文件'},
        {id: 'f1', kind: 'tool', name: 'file-change', title: 'a.ts', filePath: 'a.ts', status: 'success', additions: 2, deletions: 1, diff: '--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
        {id: 'f2', kind: 'tool', name: 'file-change', title: 'b.ts', filePath: 'b.ts', status: 'success', diff: '--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-old\n+new\n+extra'},
      ]),
    })

    const changes = screen.getByTestId('agent-compact-step-changes')
    expect(changes).toHaveTextContent('+4 -2')
    expect(screen.getByTestId('agent-timeline-files-r1')).toHaveTextContent('文件更改：2 个文件 · +4 -2')
    expect(screen.getByRole('button', {name: '展开步骤：共 4 步'})).toBeInTheDocument()

    cleanup()
    renderView({
      displayStyle: 'compact',
      chat: chatState([
        {id: 'r2', kind: 'reasoning', text: '只思考'},
        {id: 't2', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
      ]),
    })
    expect(screen.queryByTestId('agent-compact-step-changes')).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name: '展开步骤：共 2 步'})).toBeInTheDocument()
    expect(screen.queryByTestId('agent-timeline-files-r2')).not.toBeInTheDocument()
  })

  it('scrolls to the bottom when the user sends a message even if scrolled up and content grows', async () => {
    const user = userEvent.setup()
    let height = 1000
    const view = renderView({
      displayStyle: 'compact',
      session: session({state: 'idle'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '旧消息'}]),
    })
    const timeline = screen.getByTestId('agent-chat-timeline')
    Object.defineProperty(timeline, 'scrollHeight', {configurable: true, get: () => height})
    Object.defineProperty(timeline, 'clientHeight', {configurable: true, get: () => 500})
    timeline.scrollTop = 500
    fireEvent.scroll(timeline)
    timeline.scrollTop = 300
    fireEvent.scroll(timeline)
    expect(screen.getByRole('button', {name: '回到底部'})).toBeInTheDocument()

    await user.type(screen.getByLabelText('代理聊天输入框'), '新消息')
    await user.keyboard('{Enter}')
    height = 1060
    view.rerender(cloneElement(view.element, {
      chat: resolveTimelineTestChat(chatState([
        {id: 'u1', kind: 'user', text: '旧消息'},
        {id: 'u2', kind: 'user', text: '新消息'},
      ]), 'compact', true),
      session: session({state: 'working'}),
    }))
    // 模拟新内容撑高后浏览器触发 scroll 事件，不应被误判为用户向上滚动。
    fireEvent.scroll(timeline)

    expect(timeline.scrollTop).toBe(1060)
    expect(screen.queryByRole('button', {name: '回到底部'})).not.toBeInTheDocument()
    expect(screen.getByTestId('agent-compact-activity-thinking')).toBeInTheDocument()
  })

  it('shows a thinking indicator immediately after a message until activity arrives', () => {
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '刚发送的消息'}]),
    })
    const pending = screen.getByTestId('agent-compact-activity-thinking')
    expect(pending).toBeInTheDocument()
    expect(screen.getByRole('status', {name: '思考中…'})).toBeInTheDocument()
    expect(pending.querySelector('.agent-activity-shine')).toBeInTheDocument()
    expect(pending.querySelector('.agent-compact-activity-avatar')).toHaveStyle({width: '36px', height: '36px'})
    expect(compactStyles).toContain('.taskai-agent-chat[data-display-style="compact"] .agent-compact-activity-avatar {')
    expect(compactStyles).toContain('width: 36px;')
    expect(compactStyles).toContain('height: 36px;')
    expect(screen.queryByTestId('agent-working-status')).not.toBeInTheDocument()

    cleanup()
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([{id: 'a1', kind: 'assistant', text: '流式回复', streaming: true}]),
    })
    expect(screen.queryByTestId('agent-compact-activity-thinking')).not.toBeInTheDocument()

    cleanup()
    renderView({
      displayStyle: 'compact',
      session: session({state: 'idle'}),
      chat: chatState([{id: 'u2', kind: 'user', text: '已结束'}]),
    })
    expect(screen.queryByTestId('agent-compact-activity-thinking')).not.toBeInTheDocument()

    cleanup()
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working', status: 'question'}),
      chat: chatState([{id: 'u3', kind: 'user', text: '等待确认'}]),
    })
    expect(screen.getByTestId('agent-working-status')).toHaveTextContent('等待你的确认')
    expect(screen.queryByTestId('agent-compact-activity-thinking')).not.toBeInTheDocument()
  })

  it('shows live compact activity status for running tools and thinking', () => {
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '先检查目录'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'running', input: {description: '查看目录'}},
      ]),
    })
    const toggle = screen.getByRole('button', {name: '展开步骤：正在执行：查看目录'})
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle.querySelector('.agent-activity-shine')).toBeInTheDocument()
    const activity = screen.getByTestId('agent-compact-activity-r1')
    expect(activity).toHaveAttribute('data-live', '')
    const activityAvatar = activity.querySelector('.agent-compact-activity-avatar.agent-svg-avatar--working')
    expect(activityAvatar).toBeInTheDocument()
    expect(activityAvatar).toHaveStyle({width: '36px', height: '36px'})

    cleanup()
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([{id: 'r2', kind: 'reasoning', text: '继续思考'}]),
    })
    expect(screen.getByRole('button', {name: '展开步骤：继续思考'})).toBeInTheDocument()
  })

  it('shows total duration after the compact step summary once the activity block completes', () => {
    const view = renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '开始'}]),
    })
    expect(screen.getByTestId('agent-compact-activity-thinking')).toBeInTheDocument()
    view.rerender(cloneElement(view.element, {
      session: session({state: 'idle'}),
      chat: resolveTimelineTestChat(chatState([
        {id: 'u1', kind: 'user', text: '开始'},
        {id: 'r1', kind: 'reasoning', text: '思考'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success', input: {description: '查看目录'}},
      ], 12_000), 'compact', false),
    }))
    expect(screen.getByTestId('agent-compact-step-duration')).toHaveTextContent('12 秒')
    expect(screen.getByRole('button', {name: '展开步骤：共 2 步 · 12 秒'})).toBeInTheDocument()

    cleanup()
    const minutesView = renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '开始'}]),
    })
    minutesView.rerender(cloneElement(minutesView.element, {
      session: session({state: 'idle'}),
      chat: resolveTimelineTestChat(chatState([
        {id: 'u1', kind: 'user', text: '开始'},
        {id: 'r1', kind: 'reasoning', text: '思考'},
      ], 65_000), 'compact', false),
    }))
    expect(screen.getByTestId('agent-compact-step-duration')).toHaveTextContent('1 分 05 秒')
    expect(screen.getByRole('button', {name: '展开步骤：共 1 步 · 1 分 05 秒'})).toBeInTheDocument()
  })

  it('keeps the live compact activity status stable between tools like openbot', () => {
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '先检查目录'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'success', input: {description: '查看目录'}},
      ]),
    })
    expect(screen.getByRole('button', {name: '展开步骤：正在分析刚才的工具结果…'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: /思考中/})).not.toBeInTheDocument()

    cleanup()
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '先检查目录'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'success', input: {description: '查看目录'}},
        {id: 'r2', kind: 'reasoning', text: '再确认一下'},
        {id: 't2', kind: 'tool', name: 'Bash', title: 'cat file', status: 'running', input: {description: '读取文件'}},
      ]),
    })
    expect(screen.getByRole('button', {name: '展开步骤：正在执行：读取文件'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: /思考中/})).not.toBeInTheDocument()

    cleanup()
    renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '先检查目录'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'error', input: {description: '查看目录'}},
      ]),
    })
    expect(screen.getByRole('button', {name: '展开步骤：一个工具步骤失败；正在查看结果并决定下一步尝试什么…'})).toBeInTheDocument()
    expect(screen.getByText('失败 1 个')).toBeInTheDocument()
  })

  it('keeps thick-bordered tool cards in detailed style', () => {
    renderView({
      displayStyle: 'detailed',
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '先检查目录结构'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'success'},
        {id: 'f1', kind: 'tool', name: 'file-change', title: '/tmp/project/a.txt', filePath: '/tmp/project/a.txt', status: 'success', additions: 1, deletions: 0, diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n+new'},
      ]),
    })

    expect(screen.getByTestId('agent-thinking-tools-r1').className).toContain('border-2')
    expect(screen.getByTestId('agent-diff-f1').className).toContain('border-2')
  })

  it('keeps interactive cards, working status and composer actions usable in compact style', async () => {
    const {onRespondApproval, onAnswerQuestion} = renderView({
      displayStyle: 'compact',
      session: session({state: 'working'}),
      sideQuestions: [{id: 's1', question: '旁问问题', answer: '旁问答案'}],
      sideQuestionOpen: true,
      chat: chatState([
        {id: 'a1', kind: 'approval', request: {requestId: 'a1', kind: 'tool', title: 'Bash', description: 'ls', options: []}},
        {id: 'q1', kind: 'question', questions: [{id: '天气', question: '今天天气如何？', options: ['晴天']}]},
        {id: 'e1', kind: 'error', text: '出错了'},
      ]),
    })

    expect(screen.getByText('允许一次')).toBeVisible()
    fireEvent.click(screen.getByText('允许一次'))
    expect(onRespondApproval).toHaveBeenCalledWith('a1', 'allow-once')
    expect(screen.getByText('需要你的回答')).toBeVisible()
    fireEvent.click(screen.getByText('晴天'))
    fireEvent.click(screen.getByText('提交回答'))
    expect(onAnswerQuestion).toHaveBeenCalledWith('q1', [{questionId: '天气', answers: ['晴天']}])
    expect(screen.getByText('出错了')).toBeVisible()
    expect(screen.queryByTestId('agent-working-status')).not.toBeInTheDocument()
    expect(screen.getByTestId('agent-compact-activity-thinking')).toBeInTheDocument()

    const composer = screen.getByTestId('agent-chat-composer')
    expect(composer.className).not.toContain('border-t-2')
    const input = screen.getByRole('textbox', {name: '代理聊天输入框'})
    expect(input.className).not.toContain('border-2')
    expect(screen.getByRole('button', {name: '添加附件'})).toBeVisible()
    expect(screen.getByRole('button', {name: '加入队列'})).toBeVisible()
    expect(screen.getByRole('button', {name: '停止代理回合'})).toBeVisible()
    expect(screen.getByTestId('agent-side-question-panel')).toBeInTheDocument()
    expect(screen.getByText(/旁问问题/)).toBeInTheDocument()
  })

  it('keeps detailed composer thick borders', () => {
    renderView({displayStyle: 'detailed'})
    expect(screen.getByTestId('agent-chat-composer').className).toContain('border-t-2')
    expect(screen.getByRole('textbox', {name: '代理聊天输入框'}).className).toContain('border-2')
  })

  it('renders user messages and assistant Markdown', () => {
    renderView({
      chat: chatState([
        {id: 'u1', kind: 'user', text: '你好'},
        {id: 'a1', kind: 'assistant', text: '# 标题\n\n- 项目一'},
      ]),
    })
    expect(screen.getByText('你好')).toBeInTheDocument()
    expect(screen.getByRole('heading', {name: '标题'})).toBeInTheDocument()
    expect(screen.getByText('项目一')).toBeInTheDocument()
  })

  it('does not render background task notifications in the chat timeline', () => {
    const notification = '<task-notification>\n<task-id>task-9</task-id>\n<status>completed</status>\n<summary>后台构建完成</summary>\n</task-notification>'
    renderView({chat: chatState([{id: 'n1', kind: 'user', text: notification}])})
    expect(screen.queryByTestId('agent-system-notification')).not.toBeInTheDocument()
    expect(screen.queryByTestId('agent-message-n1')).not.toBeInTheDocument()
  })

  it('keeps a user message that quotes a notification as a user message', () => {
    const notification = '<task-notification>\n<task-id>task-9</task-id>\n</task-notification>'
    renderView({chat: chatState([{id: 'u2', kind: 'user', text: `原文：${notification}`}])})
    expect(screen.getByTestId('agent-message-u2')).toBeInTheDocument()
    expect(screen.queryByTestId('agent-system-notification')).not.toBeInTheDocument()
  })

  it('merges thinking and following tools into one expandable item', () => {
    renderView({chat: chatState([
      {id: 'r1', kind: 'reasoning', text: '先检查目录结构'},
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'success', input: {description: '查看目录'}},
      {id: 't2', kind: 'tool', name: 'Bash', title: 'cat src/app.ts', status: 'success'},
    ])})
    const card = screen.getByTestId('agent-thinking-tools-r1')
    expect(card).toHaveTextContent('[思考]')
    expect(card).toHaveTextContent('先检查目录结构')
    expect(card).toHaveTextContent('执行:')
    expect(card).toHaveTextContent('cat src/app.ts')
    expect(screen.getByRole('button', {name: /\[思考\]/})).not.toHaveClass('pb-2')
    expect(screen.queryByTestId('agent-tool-t1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: /\[思考\]/}))
    expect(screen.getByTestId('agent-tool-t1')).toBeInTheDocument()
    expect(screen.getByTestId('agent-tool-t2')).toBeInTheDocument()
    expect(card).toHaveTextContent('先检查目录结构')
    expect(card).toHaveTextContent('[思考]')
    expect(card).toHaveTextContent('执行:')
    fireEvent.click(screen.getByRole('button', {name: /\[思考\]/}))
    expect(screen.queryByTestId('agent-tool-t1')).not.toBeInTheDocument()
  })

  it('shows the truncated thinking content when expanded', () => {
    const tail = '这是被截断的后半段内容'
    const thinking = `${'前置内容'.repeat(40)}${tail}`
    renderView({chat: chatState([
      {id: 'r1', kind: 'reasoning', text: thinking},
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
    ])})
    const card = screen.getByTestId('agent-thinking-tools-r1')
    expect(card).not.toHaveTextContent(tail)
    fireEvent.click(screen.getByRole('button', {name: /\[思考\]/}))
    expect(card).toHaveTextContent(tail)
  })

  it('centers the chevron with the execution text in a tool group', () => {
    renderView({chat: chatState([
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
      {id: 't2', kind: 'tool', name: 'Bash', title: 'pwd', status: 'success'},
    ])})
    const header = screen.getByRole('button', {name: /执行:/})
    expect(header).toHaveClass('items-center')
    expect(header).not.toHaveClass('items-end')
  })

  it('keeps the execution row bottom-aligned inside a thinking card', () => {
    renderView({chat: chatState([
      {id: 'r1', kind: 'reasoning', text: '准备执行'},
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
    ])})
    expect(screen.getByText('执行:').parentElement).toHaveClass('items-end')
  })

  it('renders standalone thinking with the same card style and no execution line', () => {
    renderView({chat: chatState([{id: 'r1', kind: 'reasoning', text: '简单思考'}])})
    const card = screen.getByTestId('agent-thinking-tools-r1')
    expect(card).toHaveTextContent('[思考]')
    expect(card).toHaveTextContent('简单思考')
    expect(card).not.toHaveTextContent('执行:')
    expect(screen.queryByRole('button', {name: /\[思考\]/})).not.toBeInTheDocument()
  })

  it('does not render empty thinking and keeps its tools as normal cards', () => {
    renderView({chat: chatState([
      {id: 'r1', kind: 'reasoning', text: '   '},
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
    ])})
    expect(screen.queryByTestId('agent-thinking-tools-r1')).not.toBeInTheDocument()
    expect(screen.getByTestId('agent-tool-t1')).toBeInTheDocument()
  })

  it('expands truncated standalone thinking', () => {
    const tail = '这是独立思考的后半段内容'
    const thinking = `${'长思考内容'.repeat(30)}${tail}`
    renderView({chat: chatState([{id: 'r1', kind: 'reasoning', text: thinking}])})
    const card = screen.getByTestId('agent-thinking-tools-r1')
    expect(card).not.toHaveTextContent(tail)
    expect(screen.getByRole('button', {name: /\[思考\]/})).toHaveClass('pb-2')
    fireEvent.click(screen.getByRole('button', {name: /\[思考\]/}))
    expect(card).toHaveTextContent(tail)
    expect(card).not.toHaveTextContent('执行:')
  })

  it('shows the running tool description in the execution line', () => {
    renderView({chat: chatState([
      {id: 'r1', kind: 'reasoning', text: '准备执行'},
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la /very/long/path', status: 'running', input: {description: '查看目录'}},
    ])})
    expect(screen.getByText('查看目录')).toBeInTheDocument()
    expect(screen.getByText('执行中')).toBeInTheDocument()
  })

  it('rolls the execution line upward when the active tool changes', () => {
    render(<ThinkingSwitchHarness/>)
    fireEvent.click(screen.getByRole('button', {name: '下一个工具'}))
    expect(screen.getByText('ls')).toHaveClass('thinking-tool-line-out')
    expect(screen.getByText('npm test')).toHaveClass('thinking-tool-line-in')
  })

  it('does not animate the execution line when reduced motion is requested', () => {
    const original = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia
    try {
      render(<ThinkingSwitchHarness/>)
      fireEvent.click(screen.getByRole('button', {name: '下一个工具'}))
      expect(screen.queryByText('ls')).not.toBeInTheDocument()
      expect(screen.getByText('npm test')).not.toHaveClass('thinking-tool-line-in')
    } finally {
      window.matchMedia = original
    }
  })

  it('switches permission mode from the app dropdown', async () => {
    const user = userEvent.setup()
    const onSetMode = vi.fn()
    renderView({onSetMode})
    await user.click(screen.getByRole('button', {name: '代理权限模式'}))
    await user.click(await screen.findByRole('menuitemradio', {name: '需要审批'}))
    expect(onSetMode).toHaveBeenCalledWith('approval')
  })

  it('disables the permission dropdown for read-only sessions', () => {
    renderView({session: session({readOnly: true})})
    expect(screen.getByRole('button', {name: '代理权限模式'})).toBeDisabled()
  })

  it('sends on Enter and does not send on Shift+Enter', async () => {
    const user = userEvent.setup()
    const {onSend} = renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '第一行')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(onSend).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledWith([{type: 'text', text: '第一行'}], '第一行', [])
  })

  it('does not send while the input method is composing', async () => {
    const user = userEvent.setup()
    const {onSend} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '你好')
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input)
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    expect(onSend).toHaveBeenCalled()
  })

  it('queues the message instead of sending while the agent is working', async () => {
    const user = userEvent.setup()
    const {onSend, onQueue} = renderView({session: session({state: 'working'})})
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '补充一条要求')
    await user.keyboard('{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).toHaveBeenCalledWith([{type: 'text', text: '补充一条要求'}], '补充一条要求', [])
    expect(input.value).toBe('')
  })

  it('queues a structured Codex skill while the agent is working', async () => {
    const user = userEvent.setup()
    const {onQueue} = renderView({session: session({agent: 'codex', state: 'working'})})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/my-skill 参数')
    await user.keyboard('{Enter}')
    expect(onQueue).toHaveBeenCalledWith(
      [{type: 'skill', name: 'my-skill', path: '/tmp/skill'}, {type: 'text', text: '参数'}],
      '/my-skill 参数',
      [],
    )
  })

  it('does not queue application commands while the agent is working', async () => {
    const user = userEvent.setup()
    const {onSend, onQueue} = renderView({session: session({state: 'working'})})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/clear ')
    await user.keyboard('{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).not.toHaveBeenCalled()
  })

  it('shows queued messages with edit, delete and immediate send actions', async () => {
    const user = userEvent.setup()
    const {onEditQueued, onRemoveQueued, onSteerQueued} = renderView({
      session: session({state: 'working'}),
      queuedMessages: [{id: 'q1', text: '排队一', parts: [{type: 'text', text: '排队一'}], attachments: []}],
    })
    expect(screen.getByTestId('agent-message-queue')).toHaveTextContent('待发送队列（1）')
    expect(screen.getByLabelText('加入队列')).toBeInTheDocument()
    expect(screen.getByLabelText('停止代理回合')).toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '立即发送排队消息 排队一'}))
    expect(onSteerQueued).toHaveBeenCalledWith('q1')

    await user.click(screen.getByRole('button', {name: '删除排队消息 排队一'}))
    expect(onRemoveQueued).toHaveBeenCalledWith('q1')

    await user.click(screen.getByRole('button', {name: '编辑排队消息 排队一'}))
    const editor = screen.getByLabelText('编辑排队消息')
    await user.clear(editor)
    await user.type(editor, '排队一改')
    await user.click(screen.getByRole('button', {name: '保存'}))
    expect(onEditQueued).toHaveBeenCalledWith('q1', '排队一改')
  })

  it('opens the command palette only for a slash command', async () => {
    const user = userEvent.setup()
    renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/')
    expect(screen.getByTestId('agent-command-palette')).toBeInTheDocument()
    await user.clear(input)
    await user.type(input, '/usr/bin')
    expect(screen.queryByTestId('agent-command-palette')).not.toBeInTheDocument()
  })

  it('selects a command from the palette', async () => {
    const user = userEvent.setup()
    renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '/')
    await user.click(screen.getByText('/compact'))
    expect(input.value).toBe('/compact ')
  })

  it('sends a structured skill input for Codex', async () => {
    const user = userEvent.setup()
    const {onSend} = renderView({session: session({agent: 'codex'})})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/my-skill 参数')
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledWith(
      [{type: 'skill', name: 'my-skill', path: '/tmp/skill'}, {type: 'text', text: '参数'}],
      '/my-skill 参数',
      [],
    )
  })

  it('shows approval actions and reports the decision', () => {
    const {onRespondApproval} = renderView({
      chat: chatState([{
        id: 'a1', kind: 'approval',
        request: {requestId: 'a1', kind: 'tool', title: 'Bash', description: 'ls', options: []},
      }]),
    })
    fireEvent.click(screen.getByText('允许一次'))
    expect(onRespondApproval).toHaveBeenCalledWith('a1', 'allow-once')
  })

  it('renders a question card and submits the selected answer', () => {
    const {onAnswerQuestion} = renderView({
      chat: chatState([{
        id: 'q1', kind: 'question',
        questions: [{
          id: '今天天气如何？', header: '天气', question: '今天天气如何？',
          options: ['晴天', '雨天'], optionDescriptions: ['现在是晴天', '现在是雨天'],
        }],
      }]),
    })
    expect(screen.getByText('需要你的回答')).toBeInTheDocument()
    fireEvent.click(screen.getByText('晴天'))
    fireEvent.click(screen.getByText('提交回答'))
    expect(onAnswerQuestion).toHaveBeenCalledWith('q1', [{questionId: '今天天气如何？', answers: ['晴天']}])
  })

  it('shows option descriptions inline without hovering', () => {
    renderView({
      chat: chatState([{
        id: 'q1', kind: 'question',
        questions: [{
          id: '天气', question: '今天天气如何？',
          options: ['晴天', '雨天'], optionDescriptions: ['现在是晴天', ''],
        }],
      }]),
    })

    expect(screen.getByText('现在是晴天')).toBeVisible()
    expect(screen.getByText('晴天').closest('button')).not.toHaveAttribute('title')
    expect(screen.getByText('雨天').closest('button')).toBeInTheDocument()
  })

  it('shows the Codex permission hint only after an actual mode switch', async () => {
    const user = userEvent.setup()
    const onSetMode = vi.fn()
    renderView({session: session({agent: 'codex', mode: 'approval'}), onSetMode})
    expect(screen.queryByText('Codex 权限模式切换从下一个回合开始生效。')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '代理权限模式'}))
    await user.click(await screen.findByRole('menuitemradio', {name: '跳过权限'}))
    expect(onSetMode).toHaveBeenCalledWith('bypass')
    expect(screen.getAllByText('Codex 权限模式切换从下一个回合开始生效。')).toHaveLength(1)
  })

  it('places the note button near the mouse release position', async () => {
    mockTextSelection({left: 10, top: 10, right: 50, bottom: 20, width: 40, height: 10})
    renderView({chat: chatState([{id: 'u1', kind: 'user', text: '这是选中的答案'}])})

    fireEvent.mouseUp(screen.getByTestId('agent-chat-timeline'), {clientX: 300, clientY: 200})

    const button = await screen.findByRole('button', {name: '添加备注'})
    expect(button).toHaveStyle({left: '308px', top: '208px'})
  })

  it('keeps the note button inside the window near the edge', async () => {
    mockTextSelection({left: 10, top: 10, right: 50, bottom: 20, width: 40, height: 10})
    renderView({chat: chatState([{id: 'u1', kind: 'user', text: '这是选中的答案'}])})

    fireEvent.mouseUp(screen.getByTestId('agent-chat-timeline'), {clientX: 1020, clientY: 780})

    const button = await screen.findByRole('button', {name: '添加备注'})
    expect(button).toHaveStyle({left: '976px', top: '720px'})
  })

  it('uses the selection position when selected with the keyboard', async () => {
    mockTextSelection({left: 10, top: 10, right: 50, bottom: 20, width: 40, height: 10})
    renderView({chat: chatState([{id: 'u1', kind: 'user', text: '这是选中的答案'}])})

    fireEvent.keyUp(screen.getByTestId('agent-chat-timeline'), {key: 'ArrowLeft'})

    const button = await screen.findByRole('button', {name: '添加备注'})
    expect(button).toHaveStyle({left: '18px', top: '28px'})
  })

  it('shows failed tool output by default and hides successful output until expanded', () => {
    renderView({
      chat: chatState([
        {id: 't1', kind: 'tool', name: 'command', title: 'false', status: 'error', output: '失败输出'},
      ]),
    })
    expect(screen.getByText('失败输出')).toBeInTheDocument()

    renderView({
      chat: chatState([
        {id: 't2', kind: 'tool', name: 'command', title: 'true', status: 'success', output: '成功输出'},
      ]),
    })
    expect(screen.queryByText('成功输出')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('true'))
    expect(screen.getByText('成功输出')).toBeInTheDocument()
  })

  it('merges consecutive tools without thinking into a tool group', () => {
    renderView({chat: chatState([
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls -la', status: 'success', input: {description: '查看目录'}},
      {id: 't2', kind: 'tool', name: 'Bash', title: 'cat README.md', status: 'success'},
    ])})
    const group = screen.getByTestId('agent-tool-group-t1')
    expect(group).toHaveTextContent('执行:')
    expect(group).toHaveTextContent('cat README.md')
    expect(group).toHaveTextContent('2/2')
    expect(group).not.toHaveTextContent('[思考]')
    expect(screen.queryByTestId('agent-tool-t1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: /执行:/}))
    expect(screen.getByTestId('agent-tool-t1')).toBeInTheDocument()
    expect(screen.getByTestId('agent-tool-t2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: /执行:/}))
    expect(screen.queryByTestId('agent-tool-t1')).not.toBeInTheDocument()
  })

  it('does not replay the tool animation on initial render', () => {
    renderView({chat: chatState([
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
      {id: 't2', kind: 'tool', name: 'Bash', title: 'cat README.md', status: 'success'},
    ])})
    expect(screen.getByText('cat README.md')).not.toHaveClass('thinking-tool-line-in')
  })

  it('rolls the execution line upward when a tool-only group switches', () => {
    render(<ToolGroupSwitchHarness/>)
    fireEvent.click(screen.getByRole('button', {name: '下一个工具'}))
    expect(screen.getByText('cat README.md')).toHaveClass('thinking-tool-line-out')
    expect(screen.getByText('npm test')).toHaveClass('thinking-tool-line-in')
  })

  it('shows failure status for a failed tool-only group', () => {
    renderView({chat: chatState([
      {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'},
      {id: 't2', kind: 'tool', name: 'Bash', title: 'npm test', status: 'error'},
    ])})
    expect(screen.getByTestId('agent-tool-group-t1')).toHaveTextContent('失败')
  })

  it('shows the command inline in the tool header and the skill name for skill calls', () => {
    renderView({
      chat: chatState([
        {id: 't1', kind: 'tool', name: 'Bash', title: 'npm install', status: 'success'},
        {id: 'a1', kind: 'assistant', text: '继续执行技能'},
        {id: 't2', kind: 'tool', name: 'skill', title: 'draw-diagram', status: 'running'},
      ]),
    })
    expect(screen.getByText('工具：')).toBeInTheDocument()
    expect(screen.getByText('npm install')).toBeInTheDocument()
    expect(screen.getByText('技能：')).toBeInTheDocument()
    expect(screen.getByText('draw-diagram')).toBeInTheDocument()
  })

  it('adds pasted image files as attachment data', async () => {
    const {onAddAttachmentData} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'pixel.png', {type: 'image/png'})
    fireEvent.paste(input, {clipboardData: {files: [file], items: []}})
    await waitFor(() => expect(onAddAttachmentData).toHaveBeenCalledWith('pixel.png', 'image/png', expect.any(String)))
  })

  it('marks the chat view as a Wails drop target', () => {
    renderView()
    const view = screen.getByTestId('agent-chat-view')
    expect(view.style.getPropertyValue('--wails-drop-target')).toBe('drop')
  })

  it('pastes a copied file URI as an attachment instead of text', async () => {
    const {onAddAttachmentPaths} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/uri-list' ? 'file:///tmp/pasted.png' : '',
    }})
    await waitFor(() => expect(onAddAttachmentPaths).toHaveBeenCalledWith(['/tmp/pasted.png']))
  })

  it('pastes a copied absolute path as an attachment', async () => {
    const {onAddAttachmentPaths} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/plain' ? '/home/user/pictures/photo.png' : '',
    }})
    await waitFor(() => expect(onAddAttachmentPaths).toHaveBeenCalledWith(['/home/user/pictures/photo.png']))
  })

  it('truncates a long tool title to one line', () => {
    const longTitle = `npm ${'x'.repeat(300)}`
    renderView({
      chat: chatState([{id: 't-long', kind: 'tool', name: 'Bash', title: longTitle, status: 'success'}]),
    })
    const title = screen.getByText(`${longTitle.slice(0, 120)}…`)
    expect(title).toBeInTheDocument()
  })

  it('uses native clipboard text when the paste payload has no text', async () => {
    runtime.ClipboardGetText.mockResolvedValue('file:///tmp/native.png')
    const {onAddAttachmentPaths} = renderView()
    fireEvent.paste(screen.getByLabelText('代理聊天输入框'), {clipboardData: {files: [], items: [], getData: () => ''}})
    await waitFor(() => expect(onAddAttachmentPaths).toHaveBeenCalledWith(['/tmp/native.png']))
  })

  it('inserts normal clipboard text into the input', async () => {
    runtime.ClipboardGetText.mockResolvedValue('粘贴的文字')
    renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    fireEvent.paste(input, {clipboardData: {files: [], items: [], getData: () => ''}})
    await waitFor(() => expect(input.value).toBe('粘贴的文字'))
  })

  it('pastes a folder path as text without adding an attachment', async () => {
    const onCheckAttachmentPaths = vi.fn().mockResolvedValue([{path: '/tmp/folder', kind: 'dir', size: 0}])
    const {onAddAttachmentPaths} = renderView({onCheckAttachmentPaths})
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/plain' ? '/tmp/folder' : '',
    }})
    await waitFor(() => expect(input.value).toBe('/tmp/folder'))
    expect(onAddAttachmentPaths).not.toHaveBeenCalled()
  })

  it('pastes a missing path as text', async () => {
    const onCheckAttachmentPaths = vi.fn().mockResolvedValue([{path: '/tmp/missing', kind: 'missing', size: 0}])
    renderView({onCheckAttachmentPaths})
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/plain' ? '/tmp/missing' : '',
    }})
    await waitFor(() => expect(input.value).toBe('/tmp/missing'))
  })

  it('attaches files and keeps folder paths as text in a mixed paste', async () => {
    const onCheckAttachmentPaths = vi.fn().mockResolvedValue([
      {path: '/tmp/a.txt', kind: 'file', size: 1},
      {path: '/tmp/folder', kind: 'dir', size: 0},
    ])
    const onAddAttachmentPaths = vi.fn().mockResolvedValue([
      {id: 'a1', name: 'a.txt', path: '/tmp/a.txt', kind: 'file', size: 1, copied: false},
    ])
    renderView({onCheckAttachmentPaths, onAddAttachmentPaths})
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/uri-list' ? 'file:///tmp/a.txt\nfile:///tmp/folder' : '',
    }})
    await waitFor(() => expect(onAddAttachmentPaths).toHaveBeenCalledWith(['/tmp/a.txt']))
    await waitFor(() => expect(input.value).toBe('file:///tmp/folder'))
  })

  it('falls back to text when a pasted file cannot be attached', async () => {
    const onCheckAttachmentPaths = vi.fn().mockResolvedValue([{path: '/tmp/too-big.bin', kind: 'file', size: 999999999}])
    const onAddAttachmentPaths = vi.fn().mockResolvedValue([])
    renderView({onCheckAttachmentPaths, onAddAttachmentPaths})
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/plain' ? '/tmp/too-big.bin' : '',
    }})
    await waitFor(() => expect(input.value).toBe('/tmp/too-big.bin'))
  })

  it('keeps the scroll position when older history is prepended', async () => {
    let height = 1000
    function HistoryPager() {
      const [items, setItems] = useState<AgentChatItem[]>([{id: 'n', kind: 'user', text: '新消息'}])
      return (
        <AgentChatView
          session={session()}
          chat={chatState(items)}
          queuedMessages={[]}
          onSend={vi.fn()}
          onQueue={vi.fn()}
          onEditQueued={vi.fn()}
          onRemoveQueued={vi.fn()}
          onSteerQueued={vi.fn()}
          onStop={vi.fn()}
          onNewSession={vi.fn()}
          onClose={vi.fn()}
          onSetMode={vi.fn()}
          onRespondApproval={vi.fn()}
          onAnswerQuestion={vi.fn()}
          onSelectAttachments={vi.fn().mockResolvedValue([])}
          onAddAttachmentPaths={vi.fn().mockResolvedValue([])}
          onAddAttachmentData={vi.fn().mockResolvedValue([])}
          onRemoveAttachment={vi.fn()}
          onCompact={vi.fn()}
          onSetModel={vi.fn()}
          externalSessions={[]}
          externalSessionsLoading={false}
          onLoadExternalSessions={vi.fn()}
          onRestoreExternalSession={vi.fn()}
          historyHasMore={true}
          historyLoading={false}
          onLoadOlderHistory={() => {
            height = 1500
            setItems((current) => [{id: 'o', kind: 'user', text: '旧消息'}, ...current])
          }}
          onCheckAttachmentPaths={vi.fn().mockResolvedValue([])}
          onClearChat={vi.fn()}
          onRetryLastMessage={vi.fn()}
        />
      )
    }
    render(<HistoryPager/>)
    const timeline = screen.getByTestId('agent-chat-timeline')
    Object.defineProperty(timeline, 'scrollHeight', {configurable: true, get: () => height})
    Object.defineProperty(timeline, 'clientHeight', {configurable: true, get: () => 0})
    timeline.scrollTop = 100
    fireEvent.scroll(timeline)
    timeline.scrollTop = 40
    fireEvent.scroll(timeline)
    await waitFor(() => expect(timeline.scrollTop).toBe(540))
  })

  it('loads older history when scrolling up near the top', () => {
    const onLoadOlderHistory = vi.fn()
    renderView({historyHasMore: true, onLoadOlderHistory})
    const timeline = screen.getByTestId('agent-chat-timeline')
    timeline.scrollTop = 100
    fireEvent.scroll(timeline)
    timeline.scrollTop = 40
    fireEvent.scroll(timeline)
    expect(onLoadOlderHistory).toHaveBeenCalledTimes(1)
  })

  it('loads older history when wheeling up at the top', () => {
    const onLoadOlderHistory = vi.fn()
    renderView({historyHasMore: true, onLoadOlderHistory})
    fireEvent.wheel(screen.getByTestId('agent-chat-timeline'), {deltaY: -120})
    expect(onLoadOlderHistory).toHaveBeenCalledTimes(1)
  })

  it('does not request older history twice while the first request is pending', () => {
    const onLoadOlderHistory = vi.fn()
    renderView({historyHasMore: true, onLoadOlderHistory})
    const timeline = screen.getByTestId('agent-chat-timeline')
    fireEvent.wheel(timeline, {deltaY: -120})
    fireEvent.wheel(timeline, {deltaY: -120})
    expect(onLoadOlderHistory).toHaveBeenCalledTimes(1)
  })

  it('does not request older history while loading', () => {
    const onLoadOlderHistory = vi.fn()
    renderView({historyHasMore: true, historyLoading: true, onLoadOlderHistory})
    fireEvent.wheel(screen.getByTestId('agent-chat-timeline'), {deltaY: -120})
    expect(onLoadOlderHistory).not.toHaveBeenCalled()
  })

  it('shows a non-clickable loading hint and no load button', () => {
    renderView({historyHasMore: true, historyLoading: true})
    expect(screen.queryByRole('button', {name: '加载更早消息'})).not.toBeInTheDocument()
    expect(screen.getByText('正在加载更早消息…')).toBeInTheDocument()
  })

  it('resets the automatic history request state when switching sessions', () => {
    const onLoadOlderHistory = vi.fn()
    function SessionSwitcher(props: AgentChatViewProps) {
      const [sessionID, setSessionID] = useState(props.session.id)
      return (
        <>
          <button type="button" onClick={() => setSessionID('session-2')}>切换会话</button>
          <AgentChatView {...props} session={{...props.session, id: sessionID}}/>
        </>
      )
    }
    renderView({view: SessionSwitcher, historyHasMore: true, onLoadOlderHistory})
    fireEvent.wheel(screen.getByTestId('agent-chat-timeline'), {deltaY: -120})
    expect(onLoadOlderHistory).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', {name: '切换会话'}))
    fireEvent.wheel(screen.getByTestId('agent-chat-timeline'), {deltaY: -120})
    expect(onLoadOlderHistory).toHaveBeenCalledTimes(2)
  })

  it('focuses the chat input when a focus request arrives', () => {
    renderView({focusRequest: 1})
    expect(screen.getByLabelText('代理聊天输入框')).toHaveFocus()
  })

  it('shows a read-only history banner and retries restore', async () => {
    const user = userEvent.setup()
    const onRetryRestore = vi.fn()
    renderView({
      session: session({state: 'exited', status: 'error', readOnly: true, error: '恢复失败'}),
      onRetryRestore,
    })
    expect(screen.getByTestId('agent-read-only-banner')).toHaveTextContent('恢复失败')
    await user.click(screen.getByRole('button', {name: '重试恢复'}))
    expect(onRetryRestore).toHaveBeenCalled()
  })

  it('places the working status between the chat timeline and the composer', () => {
    renderView({
      session: session({state: 'working'}),
      chat: chatState([{id: 't-working', kind: 'tool', name: 'Bash', title: 'npm install', status: 'running'}]),
    })
    const timeline = screen.getByTestId('agent-chat-timeline')
    const composer = screen.getByTestId('agent-chat-composer')
    const status = screen.getByTestId('agent-working-status')

    const timelineRegion = timeline.parentElement
    expect(timelineRegion).not.toBeNull()
    expect(timeline.contains(status)).toBe(false)
    expect(timelineRegion?.contains(status)).toBe(false)
    expect(composer.contains(status)).toBe(false)
    expect(status.previousElementSibling).toBe(timelineRegion)
    expect(status.nextElementSibling).toBe(composer)
  })

  it('shows a live working status with the running command', () => {
    renderView({
      session: session({state: 'working'}),
      chat: chatState([{id: 't-working', kind: 'tool', name: 'Bash', title: 'npm install', status: 'running'}]),
    })
    const status = screen.getByTestId('agent-working-status')
    expect(status).toHaveTextContent('正在执行：npm install')
    expect(status).toHaveClass('text-sm')
    expect(status).not.toHaveClass('absolute', 'border-y', 'bg-snap-surface')
  })

  it('shows the fixed status while waiting for an answer', () => {
    renderView({
      session: session({state: 'idle', status: 'question'}),
      chat: chatState([{id: 'q1', kind: 'question', questions: [{id: '天气', question: '今天天气如何？', options: ['晴天', '雨天']}]}]),
    })
    const status = screen.getByTestId('agent-working-status')
    expect(status).toHaveTextContent('等待你的回答')
    expect(status).toHaveClass('text-snap-violet')
    expect(screen.getByTestId('agent-chat-timeline').contains(status)).toBe(false)
    expect(screen.getByTestId('agent-chat-composer').contains(status)).toBe(false)
  })

  it('shows the fixed starting status', () => {
    renderView({session: session({state: 'starting'})})
    expect(screen.getByTestId('agent-working-status')).toHaveTextContent('正在启动代理…')
  })

  it('does not show the working status when idle', () => {
    renderView()
    expect(screen.queryByTestId('agent-working-status')).not.toBeInTheDocument()
  })

  it('shows the session title in the header', () => {
    renderView({session: session({title: '帮我画一张图'})})
    expect(screen.getByText('帮我画一张图')).toBeInTheDocument()
  })

  it('fills the input with notes instead of sending them', async () => {
    const user = userEvent.setup()
    renderView({notes: [{original: '原文', note: '备注'}]})
    await user.click(screen.getByRole('button', {name: '对话备注（1 条）'}))
    expect(screen.getByText('原文：原文')).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '填入输入框'}))
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    expect(input.value).toBe('原文：原文\n备注：备注')
  })

  it('marks the first command as selected and selects it with Tab', async () => {
    const user = userEvent.setup()
    renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '/')
    const first = screen.getAllByRole('button').find((button) => button.getAttribute('aria-selected') === 'true')
    expect(first).toBeTruthy()
    expect(first).toHaveClass('bg-snap-cobalt/15')
    await user.keyboard('{Tab}')
    expect(input.value).toBe('/resume ')
  })

  it('moves the palette selection with arrow keys and scrolls it into view', async () => {
    const user = userEvent.setup()
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {configurable: true, value: scrollIntoView})
    renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '/')
    const selected = () => screen.getAllByRole('button').find((button) => button.getAttribute('aria-selected') === 'true')

    expect(selected()).toHaveTextContent('/resume')
    await user.keyboard('{ArrowDown}')
    expect(selected()).toHaveTextContent('/clear')
    expect(scrollIntoView).toHaveBeenCalled()
    await user.keyboard('{Tab}')
    expect(input.value).toBe('/clear ')
  })

  it('shows the current model in the header and switches from the dropdown', async () => {
    const user = userEvent.setup()
    const onSetModel = vi.fn()
    renderView({
      session: session({model: 'model-a', models: [{value: 'model-a', displayName: 'Model A'}, {value: 'model-b', displayName: 'Model B'}]}),
      onSetModel,
    })
    const trigger = screen.getByRole('button', {name: '切换模型'})
    expect(trigger).toHaveTextContent('Model A')
    await user.click(trigger)
    expect(screen.getByRole('menuitemradio', {name: 'Model A'})).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('menuitemradio', {name: 'Model B'}))
    expect(onSetModel).toHaveBeenCalledWith('model-b')
  })

  it('keeps a long model list scrollable and selects models near the bottom', async () => {
    const user = userEvent.setup()
    const onSetModel = vi.fn()
    const models = Array.from({length: 30}, (_, index) => ({
      value: `model-${index}`,
      displayName: `Model ${index}`,
    }))
    renderView({session: session({model: 'model-0', models}), onSetModel})
    await user.click(screen.getByRole('button', {name: '切换模型'}))
    const menu = screen.getByRole('menu')
    expect(menu.className).toContain('overflow-y-auto')
    expect(menu.className).toContain('max-h-72')
    await user.click(screen.getByRole('menuitemradio', {name: 'Model 29'}))
    expect(onSetModel).toHaveBeenCalledWith('model-29')
  })

  it('matches the resolved model name in the header', () => {
    renderView({session: session({model: 'resolved-a', models: [{value: 'model-a', displayName: 'Model A', resolvedModel: 'resolved-a'}]})})
    expect(screen.getByRole('button', {name: '切换模型'})).toHaveTextContent('Model A')
  })

  it('shows the raw model name when no list item matches', async () => {
    const user = userEvent.setup()
    renderView({session: session({model: 'unknown-model', models: [{value: 'model-a', displayName: 'Model A'}]})})
    const trigger = screen.getByRole('button', {name: '切换模型'})
    expect(trigger).toHaveTextContent('unknown-model')
    await user.click(trigger)
    expect(screen.getByRole('menuitemradio', {name: 'Model A'})).not.toHaveAttribute('aria-checked', 'true')
  })

  it.each([
    ['没有模型列表', session({model: 'model-a', models: []})],
    ['只读会话', session({readOnly: true, models: [{value: 'model-a', displayName: 'Model A'}]})],
    ['已退出会话', session({state: 'exited', models: [{value: 'model-a', displayName: 'Model A'}]})],
    ['执行中会话', session({state: 'working', models: [{value: 'model-a', displayName: 'Model A'}]})],
  ])('模型下拉在%s时不可用', (_name, currentSession) => {
    renderView({session: currentSession})
    expect(screen.getByRole('button', {name: '切换模型'})).toBeDisabled()
  })

  it('shows the full selected model name and effort level on the collapsed trigger', async () => {
    const longModelName = 'Very Long Model Display Name With Full Text'
    renderView({
      session: session({
        model: 'model-a', effort: 'high',
        models: [{
          value: 'model-a', displayName: longModelName, supportsEffort: true,
          effortLevels: [{value: 'low'}, {value: 'high'}],
        }],
      }),
    })
    const trigger = screen.getByRole('button', {name: '切换模型'})
    expect(trigger).toHaveTextContent(`${longModelName} · high`)
    expect(trigger.className).not.toContain('max-w-[10rem]')
    expect(trigger.querySelector('.truncate')).toBeNull()
  })

  it('shows the default effort label on the collapsed trigger when effort is unset', () => {
    renderView({
      session: session({
        model: 'model-a', effort: '',
        models: [{
          value: 'model-a', displayName: 'Model A', supportsEffort: true,
          effortLevels: [{value: 'low'}, {value: 'high'}],
        }],
      }),
    })
    expect(screen.getByRole('button', {name: '切换模型'})).toHaveTextContent('Model A · 默认')
  })

  it('omits the effort label on the collapsed trigger when the model does not support effort', () => {
    renderView({
      session: session({
        model: 'model-c',
        models: [{value: 'model-c', displayName: 'Model C', supportsEffort: false}],
      }),
    })
    expect(screen.getByRole('button', {name: '切换模型'})).toHaveTextContent(/^Model C$/i)
  })

  it('shows supported English effort levels with default first and displays the selected description', async () => {
    const user = userEvent.setup()
    const onSetEffort = vi.fn()
    renderView({
      session: session({
        model: 'model-a', effort: '',
        models: [{
          value: 'model-a', displayName: 'Model A', supportsEffort: true,
          effortLevels: [{value: 'low'}, {value: 'high', description: '深入思考'}, {value: 'ultra'}],
        }],
      }),
      onSetEffort,
    })
    await user.click(screen.getByRole('button', {name: '切换模型'}))
    const slider = screen.getByRole('slider', {name: '思考等级'})
    expect(slider).toHaveAttribute('min', '0')
    expect(slider).toHaveAttribute('max', '3')
    expect(slider).toHaveValue('0')
    expect(slider).toHaveAttribute('aria-valuetext', '默认')
    expect(within(screen.getByRole('dialog')).getByText('low')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByText('high')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByText('ultra')).toBeInTheDocument()

    fireEvent.change(slider, {target: {value: '2'}})
    expect(slider).toHaveAttribute('aria-valuetext', 'high')
    expect(screen.getByText('深入思考')).toBeInTheDocument()
    fireEvent.pointerUp(slider)
    expect(onSetEffort).toHaveBeenCalledTimes(1)
    expect(onSetEffort).toHaveBeenCalledWith('high')
  })

  it('commits slider effort once on release and restores the old value when the parent does not update', async () => {
    const user = userEvent.setup()
    const onSetEffort = vi.fn()
    renderView({
      session: session({
        model: 'model-a', effort: 'low',
        models: [{
          value: 'model-a', displayName: 'Model A', supportsEffort: true,
          effortLevels: [{value: 'low'}, {value: 'high'}, {value: 'ultra'}],
        }],
      }),
      onSetEffort,
    })
    await user.click(screen.getByRole('button', {name: '切换模型'}))
    const slider = screen.getByRole('slider', {name: '思考等级'})
    expect(slider).toHaveValue('1')
    fireEvent.change(slider, {target: {value: '3'}})
    expect(slider).toHaveAttribute('aria-valuetext', 'ultra')
    expect(onSetEffort).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider)
    expect(onSetEffort).toHaveBeenCalledTimes(1)
    expect(onSetEffort).toHaveBeenCalledWith('ultra')
    // 父组件回调未更新会话时恢复原等级，模拟接口失败后的回滚显示。
    await waitFor(() => expect(screen.getByRole('slider', {name: '思考等级'})).toHaveAttribute('aria-valuetext', 'low'))
    fireEvent.blur(slider)
    expect(onSetEffort).toHaveBeenCalledTimes(1)
  })

  it('commits the default effort when dragging back to the default stop', async () => {
    const user = userEvent.setup()
    const onSetEffort = vi.fn()
    renderView({
      session: session({
        model: 'model-a', effort: 'high',
        models: [{
          value: 'model-a', displayName: 'Model A', supportsEffort: true,
          effortLevels: [{value: 'low'}, {value: 'high'}],
        }],
      }),
      onSetEffort,
    })
    await user.click(screen.getByRole('button', {name: '切换模型'}))
    const slider = screen.getByRole('slider', {name: '思考等级'})
    expect(slider).toHaveValue('2')
    fireEvent.change(slider, {target: {value: '0'}})
    fireEvent.keyUp(slider)
    expect(onSetEffort).toHaveBeenCalledTimes(1)
    expect(onSetEffort).toHaveBeenCalledWith('')
  })

  it('hides the effort slider when the current model does not support effort levels', async () => {
    const user = userEvent.setup()
    renderView({
      session: session({
        model: 'model-c',
        models: [{value: 'model-c', displayName: 'Model C', supportsEffort: false}],
      }),
    })
    await user.click(screen.getByRole('button', {name: '切换模型'}))
    expect(screen.getByRole('menuitemradio', {name: 'Model C'})).toBeInTheDocument()
    expect(screen.queryByRole('slider', {name: '思考等级'})).not.toBeInTheDocument()
  })

  it('treats an unknown effort value as default on the slider', async () => {
    const user = userEvent.setup()
    renderView({
      session: session({
        model: 'model-a', effort: 'removed-level',
        models: [{
          value: 'model-a', displayName: 'Model A', supportsEffort: true,
          effortLevels: [{value: 'low'}, {value: 'high'}],
        }],
      }),
    })
    await user.click(screen.getByRole('button', {name: '切换模型'}))
    const slider = screen.getByRole('slider', {name: '思考等级'})
    expect(slider).toHaveValue('0')
    expect(slider).toHaveAttribute('aria-valuetext', '默认')
  })

  it('does not offer the model command in the slash palette', async () => {
    const user = userEvent.setup()
    renderView({session: session({models: [{value: 'model-a', displayName: 'Model A'}]})})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/')
    expect(screen.queryByText('切换模型')).not.toBeInTheDocument()
  })

  it('sends /model as a normal message instead of opening a picker', async () => {
    const user = userEvent.setup()
    const result = renderView({session: session({models: [{value: 'model-a', displayName: 'Model A'}]})})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/model ')
    await user.keyboard('{Enter}')
    expect(result.onSend).toHaveBeenCalledWith([{type: 'text', text: '/model'}], '/model', [])
  })

  it('does not repeat the model name below the session title', () => {
    renderView({session: session({model: 'model-a', models: [{value: 'model-a', displayName: 'Model A'}]})})
    expect(screen.getByText('空闲')).not.toHaveTextContent('Model A')
  })

  it('opens the resume picker and restores a native history session', async () => {
    const user = userEvent.setup()
    const onRestoreExternalSession = vi.fn()
    const onLoadExternalSessions = vi.fn()
    const history: AgentHistorySummary = {agent: 'claude', sessionRef: 'ref-2', cwd: '/tmp', title: '旧会话', updatedAt: '2026-12-07T00:00:00Z'}
    renderView({externalSessions: [history], onRestoreExternalSession, onLoadExternalSessions})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/resume ')
    await user.keyboard('{Enter}')
    expect(onLoadExternalSessions).toHaveBeenCalled()
    expect(screen.getByText('恢复历史会话')).toBeInTheDocument()
    await user.click(screen.getByText('旧会话'))
    expect(onRestoreExternalSession).toHaveBeenCalledWith(history)
  })

  it('shows the native history loading and empty states', async () => {
    const user = userEvent.setup()
    renderView({externalSessionsLoading: true})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/resume ')
    await user.keyboard('{Enter}')
    expect(screen.getByText('正在读取当前目录的本机会话…')).toBeInTheDocument()
    cleanup()
    renderView({externalSessions: []})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/resume ')
    await user.keyboard('{Enter}')
    expect(screen.getByText('当前任务目录下暂无本机会话记录。')).toBeInTheDocument()
  })

  it('clears the chat when Claude receives /clear', async () => {
    const user = userEvent.setup()
    const {onSend, onClearChat} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/clear ')
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledWith([{type: 'text', text: '/clear'}], '/clear', [])
    expect(onClearChat).toHaveBeenCalled()
  })

  it('offers retrying the last message from an error card', () => {
    const {onRetryLastMessage} = renderView({chat: chatState([{id: 'e1', kind: 'error', text: 'Upstream gateway error'}])})
    fireEvent.click(screen.getByText('重试上一条消息'))
    expect(onRetryLastMessage).toHaveBeenCalled()
  })

  it('renders a file-change tool without diff as a normal tool card', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: 'a.txt', filePath: 'a.txt', status: 'success',
      }]),
    })
    expect(screen.getByTestId('agent-tool-f1')).toBeInTheDocument()
    expect(screen.queryByTestId('agent-diff-f1')).not.toBeInTheDocument()
  })

  it('collapses file changes by default and shows the title summary', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: '/tmp/project/a.txt', filePath: '/tmp/project/a.txt', status: 'success',
        additions: 2, deletions: 1,
        diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n+extra',
      }]),
    })
    const card = screen.getByTestId('agent-diff-f1')
    expect(card).toHaveTextContent('[文件变更]')
    expect(card).toHaveTextContent('a.txt')
    expect(screen.queryByText('+new')).not.toBeInTheDocument()
    expect(screen.queryByText('/tmp/project/a.txt')).not.toBeInTheDocument()
    expect(screen.getByText('+2')).toHaveClass('agent-diff-count-add')
    expect(screen.getByText('-1')).toHaveClass('agent-diff-count-del')
  })

  it('places the file diff counts immediately after the file name', () => {
    const longName = `${'a'.repeat(80)}.ts`
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: `/tmp/${longName}`, filePath: `/tmp/${longName}`, status: 'success',
        additions: 2, deletions: 1,
        diff: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n+extra',
      }]),
    })
    const header = screen.getByRole('button', {name: /\[文件变更\]/})
    const filename = screen.getByText(longName)
    const add = screen.getByText('+2')
    const del = screen.getByText('-1')

    expect(filename.parentElement).toBe(add.parentElement)
    expect(add.parentElement).toBe(del.parentElement)
    expect(filename.parentElement).not.toBe(header)
  })

  it('expands file changes to show the full path and diff', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: '/tmp/project/a.txt', filePath: '/tmp/project/a.txt', status: 'success',
        additions: 1, deletions: 1,
        diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new',
      }]),
    })
    const header = screen.getByRole('button', {name: /\[文件变更\]/})

    fireEvent.click(header)
    expect(screen.getByText('/tmp/project/a.txt')).toBeInTheDocument()
    expect(screen.getByText('+new')).toHaveClass('agent-diff-line--add')
    expect(screen.getByText('-old')).toHaveClass('agent-diff-line--del')
    expect(screen.getByText('@@ -1 +1 @@')).toHaveClass('agent-diff-line--hunk')

    fireEvent.click(header)
    expect(screen.queryByText('+new')).not.toBeInTheDocument()
    expect(screen.queryByText('/tmp/project/a.txt')).not.toBeInTheDocument()
  })

  it('derives additions and deletions from the diff when missing', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: 'a.txt', filePath: 'a.txt', status: 'success',
        diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n+extra',
      }]),
    })
    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.getByText('-1')).toBeInTheDocument()
  })

  it('prefers provided additions and deletions over the diff', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: 'a.txt', filePath: 'a.txt', status: 'success',
        additions: 5, deletions: 0,
        diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n+extra',
      }]),
    })
    expect(screen.getByText('+5')).toBeInTheDocument()
    expect(screen.getByText('-0')).toBeInTheDocument()
  })

  it('shows zero counts when the diff has no changed lines', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: 'a.txt', filePath: 'a.txt', status: 'success',
        diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n unchanged',
      }]),
    })
    expect(screen.getByText('+0')).toBeInTheDocument()
    expect(screen.getByText('-0')).toBeInTheDocument()
  })

  it('shows the file count when a diff touches multiple files', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: 'a.txt', filePath: 'a.txt', status: 'success',
        diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n--- a/b.txt\n+++ b/b.txt\n@@ -1 +1 @@\n-old\n+new',
      }]),
    })
    expect(screen.getByRole('button', {name: /\[文件变更\]/})).toHaveTextContent('2 个文件')
    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.getByText('-2')).toBeInTheDocument()
  })

  it('falls back to the file name when the diff has no file headers', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: '/tmp/project/only.ts', filePath: '/tmp/project/only.ts', status: 'success',
        diff: '+\n-',
      }]),
    })
    expect(screen.getByRole('button', {name: /\[文件变更\]/})).toHaveTextContent('only.ts')
  })

  it('does not re-parse unchanged Markdown when the parent re-renders', () => {
    markdownRenderCounter.count = 0
    const items: AgentChatItem[] = [
      {id: 'm1', kind: 'assistant', text: '普通文本 **加粗**'},
      {id: 'm2', kind: 'assistant', text: '```js\nconst value = 1\n```'},
    ]
    const chat = chatState(items)
    const view = renderView({chat})
    expect(markdownRenderCounter.count).toBe(2)

    // 相同 chat 引用的父组件重渲染：两条 Markdown 都应跳过解析。
    view.rerender(cloneElement(view.element))
    expect(markdownRenderCounter.count).toBe(2)

    // 只有第二条文本变化：只应重新解析这一条。
    const changed = chatState([items[0], {...items[1], text: '```js\nconst value = 2\n```'}])
    view.rerender(cloneElement(view.element, {chat: changed}))
    expect(markdownRenderCounter.count).toBe(3)
  })

  it('only re-parses the message whose text changed', () => {
    markdownRenderCounter.count = 0
    const items: AgentChatItem[] = [
      {id: 'm1', kind: 'assistant', text: '第一条'},
      {id: 'm2', kind: 'assistant', text: '第二条'},
      {id: 'm3', kind: 'assistant', text: '第三条'},
    ]
    const chat = chatState(items)
    const view = renderView({chat})
    expect(markdownRenderCounter.count).toBe(3)

    const changed = chatState(items.map((item) => item.id === 'm2' ? {...item, text: `${item.text}，继续输出`} : item))
    view.rerender(cloneElement(view.element, {chat: changed}))
    expect(markdownRenderCounter.count).toBe(4)
  })

  it('skips tool groups when item references are unchanged', () => {
    const toolA: AgentChatItem = {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success'}
    const toolB: AgentChatItem = {id: 't2', kind: 'tool', name: 'Bash', title: 'cat README.md', status: 'success'}
    const thinking: AgentChatItem = {id: 'r1', kind: 'reasoning', text: '检查目录'}
    const props = {thinking, tools: [toolB, toolA], reducedMotion: false, displayStyle: 'detailed' as const}
    expect(toolExecutionCardPropsEqual(props, {...props, tools: [toolB, toolA]})).toBe(true)
    expect(toolExecutionCardPropsEqual(props, {...props, tools: [toolB, {...toolA}]})).toBe(false)
    expect(toolExecutionCardPropsEqual(props, {...props, thinking: {...thinking}})).toBe(false)
    expect(toolExecutionCardPropsEqual(props, {...props, reducedMotion: true})).toBe(false)
    expect(toolExecutionCardPropsEqual(props, {...props, displayStyle: 'compact'})).toBe(false)
  })

  it('skips item renders when only parent callbacks change', () => {
    let textReads = 0
    const item = {
      id: 'm1', kind: 'assistant',
      get text() { textReads += 1; return '稳定消息' },
    } as AgentChatItem
    const chat = chatState([item])
    const view = renderView({chat})
    const initialReads = textReads
    expect(initialReads).toBeGreaterThan(0)

    view.rerender(cloneElement(view.element, {
      onRespondApproval: vi.fn(),
      onAnswerQuestion: vi.fn(),
      onRetryLastMessage: vi.fn(),
    }))
    expect(textReads).toBe(initialReads)
  })

  it('delegates approval actions to the latest parent handler', () => {
    const chat = chatState([{
      id: 'a1', kind: 'approval',
      request: {requestId: 'a1', kind: 'tool', title: 'Bash', options: ['allow-once']},
    }])
    const view = renderView({chat})
    const onRespondApproval = vi.fn()
    view.rerender(cloneElement(view.element, {onRespondApproval}))
    fireEvent.click(screen.getByRole('button', {name: '允许一次'}))
    expect(onRespondApproval).toHaveBeenCalledWith('a1', 'allow-once')
  })

  it('does not re-render the timeline while typing in the composer', () => {
    let textReads = 0
    const item = {
      id: 'm1', kind: 'assistant',
      get text() { textReads += 1; return '稳定消息' },
    } as AgentChatItem
    renderView({chat: chatState([item])})
    const initialReads = textReads

    const textarea = screen.getByRole('textbox', {name: '代理聊天输入框'})
    fireEvent.change(textarea, {target: {value: '正在输入'}})
    expect(textReads).toBe(initialReads)
    expect(textarea).toHaveValue('正在输入')
  })

  it('skips the chat view when only parent callbacks change', () => {
    let textReads = 0
    const item = {
      id: 'm1', kind: 'assistant',
      get text() { textReads += 1; return '稳定消息' },
    } as AgentChatItem
    const view = renderView({chat: chatState([item]), view: SelectedAgentChatView})
    const initialReads = textReads
    expect(initialReads).toBeGreaterThan(0)

    // 新的内联回调身份；外层应保持传给聊天窗口的引用稳定，数据未变则不重渲染。
    view.rerender(cloneElement(view.element, {
      onRespondApproval: vi.fn(),
      onAnswerQuestion: vi.fn(),
      onRetryLastMessage: vi.fn(),
      onClose: vi.fn(),
    }))
    expect(textReads).toBe(initialReads)
  })

  it('throttles streaming Markdown and renders the completed message immediately', () => {
    vi.useFakeTimers()
    markdownRenderCounter.count = 0
    const first = '流式内容'
    const chat = chatState([{id: 'm1', kind: 'assistant', text: first, streaming: true}])
    const view = renderView({chat})
    expect(markdownRenderCounter.count).toBe(1)

    for (let index = 0; index < 5; index += 1) {
      view.rerender(cloneElement(view.element, {
        chat: chatState([{id: 'm1', kind: 'assistant', text: `${first}${'b'.repeat(index + 1)}`, streaming: true}]),
      }))
    }
    expect(markdownRenderCounter.count).toBe(1)

    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(markdownRenderCounter.count).toBe(2)

    const completed = `${first}完成`
    view.rerender(cloneElement(view.element, {
      chat: chatState([{id: 'm1', kind: 'assistant', text: completed, streaming: false}]),
    }))
    expect(markdownRenderCounter.count).toBe(3)
    expect(screen.getByText(completed)).toBeInTheDocument()
  })

  it('uses a longer interval for long streaming messages', () => {
    vi.useFakeTimers()
    markdownRenderCounter.count = 0
    const chat = chatState([{id: 'm1', kind: 'assistant', text: 'x'.repeat(9000), streaming: true}])
    const view = renderView({chat})
    expect(markdownRenderCounter.count).toBe(1)

    view.rerender(cloneElement(view.element, {
      chat: chatState([{id: 'm1', kind: 'assistant', text: `${'x'.repeat(9000)}更新`, streaming: true}]),
    }))
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(markdownRenderCounter.count).toBe(1)

    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(markdownRenderCounter.count).toBe(2)
  })

  it('uses the longest interval for very long streaming messages', () => {
    vi.useFakeTimers()
    markdownRenderCounter.count = 0
    const chat = chatState([{id: 'm1', kind: 'assistant', text: 'x'.repeat(21000), streaming: true}])
    const view = renderView({chat})
    expect(markdownRenderCounter.count).toBe(1)

    view.rerender(cloneElement(view.element, {
      chat: chatState([{id: 'm1', kind: 'assistant', text: `${'x'.repeat(21000)}更新`, streaming: true}]),
    }))
    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(markdownRenderCounter.count).toBe(1)

    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(markdownRenderCounter.count).toBe(2)
  })
})

describe('会话标题展示', () => {
  it('优先显示手动标题，其次显示自动标题', () => {
    const automatic = renderView({session: session({title: '自动标题'})})
    expect(screen.getByText('自动标题')).toBeInTheDocument()
    automatic.unmount()

    renderView({session: session({title: '自动标题', alias: '手动标题'})})
    expect(screen.getByText('手动标题')).toBeInTheDocument()
    expect(screen.queryByText('自动标题')).not.toBeInTheDocument()
  })
})

describe('代理会话命令和旁问面板', () => {
  it('Claude 和 Codex 命令面板都包含 /btw 和 /fork', async () => {
    const user = userEvent.setup()
    const claude = renderView()
    await user.type(screen.getByLabelText('代理聊天输入框'), '/')
    const claudePalette = await screen.findByTestId('agent-command-palette')
    expect(within(claudePalette).getByText('/btw')).toBeInTheDocument()
    expect(within(claudePalette).getByText('/fork')).toBeInTheDocument()
    claude.unmount()

    renderView({session: session({agent: 'codex'})})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/')
    const codexPalette = await screen.findByTestId('agent-command-palette')
    expect(within(codexPalette).getByText('/btw')).toBeInTheDocument()
    expect(within(codexPalette).getByText('/fork')).toBeInTheDocument()
  })

  it('执行中可以调用 /btw 和 /fork 且不进入消息队列', async () => {
    const user = userEvent.setup()
    const view = renderView({session: session({state: 'working'})})
    const input = screen.getByLabelText('代理聊天输入框')

    await user.type(input, '/btw 当前进度？')
    await user.keyboard('{Enter}')
    expect(view.onAskSideQuestion).toHaveBeenCalledWith('当前进度？')
    expect(view.onSend).not.toHaveBeenCalled()
    expect(view.onQueue).not.toHaveBeenCalled()

    await user.type(input, '/fork 检查登录测试')
    await user.keyboard('{Enter}')
    expect(view.onFork).toHaveBeenCalledWith('检查登录测试')
    expect(view.onSend).not.toHaveBeenCalled()
    expect(view.onQueue).not.toHaveBeenCalled()
  })

  it('Codex 会话执行 /btw 时调用旁问且不发送普通消息', async () => {
    const user = userEvent.setup()
    const view = renderView({session: session({agent: 'codex'})})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/btw 问题')
    await user.keyboard('{Enter}')
    expect(view.onAskSideQuestion).toHaveBeenCalledWith('问题')
    expect(view.onSend).not.toHaveBeenCalled()
    expect(view.onQueue).not.toHaveBeenCalled()
  })

  it('/btw 无问题时按历史决定打开面板或提示用法', async () => {
    const user = userEvent.setup()
    const withHistory = renderView({sideQuestions: [{id: 's1', question: '之前的问题', answer: '答案'}]})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/btw')
    await user.keyboard('{Enter}{Enter}')
    expect(withHistory.onOpenSideQuestion).toHaveBeenCalled()
    withHistory.unmount()

    renderView()
    await user.type(screen.getByLabelText('代理聊天输入框'), '/btw')
    await user.keyboard('{Enter}{Enter}')
    expect(screen.getByTestId('agent-composer-notice')).toHaveTextContent('用法：/btw 问题')
  })

  it('已有旁问等待答案时再次 /btw 提示等待', async () => {
    const user = userEvent.setup()
    const view = renderView({sideQuestions: [{id: 'pending', question: '等待中', pending: true}]})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/btw 新问题')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('agent-composer-notice')).toHaveTextContent('当前会话已有旁问正在等待答案')
    expect(view.onAskSideQuestion).not.toHaveBeenCalled()
  })

  it('旁问面板只覆盖消息区，不遮挡输入框和发送按钮', () => {
    renderView({sideQuestionOpen: true})
    const panel = screen.getByTestId('agent-side-question-panel')
    const timeline = screen.getByTestId('agent-chat-timeline')
    const composer = screen.getByTestId('agent-chat-composer')
    expect(panel).toHaveClass('inset-y-0')
    expect(panel.parentElement).toBe(timeline.parentElement)
    expect(panel.parentElement?.contains(composer)).toBe(false)
    expect(screen.getByLabelText('代理聊天输入框')).toBeVisible()
  })

  it('旁问面板和标题栏使用更不透明的抽屉表面', () => {
    renderView({sideQuestionOpen: true})
    const panel = screen.getByTestId('agent-side-question-panel')
    expect(panel).toHaveClass('bg-snap-drawer')
    const header = panel.firstElementChild
    expect(header).toHaveClass('bg-snap-drawer-header')
  })

  it('旁问面板显示问答历史、错误和复制操作', async () => {
    const user = userEvent.setup()
    runtime.ClipboardSetText.mockClear()
    const view = renderView({
      sideQuestionOpen: true,
      sideQuestions: [
        {id: 's1', question: '之前问了什么？', answer: 'TCP 三次握手'},
        {id: 's2', question: '会失败的问题', error: '旁问超时'},
        {id: 's3', question: '等待中的问题', pending: true},
      ],
    })
    const panel = screen.getByTestId('agent-side-question-panel')
    expect(within(panel).getByText('问：之前问了什么？')).toBeInTheDocument()
    expect(within(panel).getByText('问：会失败的问题')).toBeInTheDocument()
    // 默认只展开正在等待答案的旁问，其余收起。
    expect(within(panel).getByText('正在等待答案…')).toBeInTheDocument()
    expect(within(panel).queryByText('TCP 三次握手')).not.toBeInTheDocument()
    expect(within(panel).queryByText('旁问超时')).not.toBeInTheDocument()

    await user.click(within(panel).getByRole('button', {name: '展开旁问 之前问了什么？'}))
    expect(within(panel).getByText('TCP 三次握手')).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', {name: '展开旁问 会失败的问题'}))
    expect(within(panel).getByText('旁问超时')).toBeInTheDocument()
    expect(within(panel).getAllByLabelText('在后台确认')).toHaveLength(2)
    await user.click(within(panel).getByLabelText('复制旁问答案'))
    expect(runtime.ClipboardSetText).toHaveBeenCalledWith('TCP 三次握手')
    await user.click(within(panel).getAllByLabelText('在后台确认')[0])
    expect(view.onConfirmSideQuestion).toHaveBeenCalledWith(expect.objectContaining({id: 's1', question: '之前问了什么？', answer: 'TCP 三次握手'}))
    await user.click(within(panel).getByRole('button', {name: '收起旁问 之前问了什么？'}))
    expect(within(panel).queryByText('TCP 三次握手')).not.toBeInTheDocument()
    await user.click(within(panel).getByLabelText('关闭旁问面板'))
    expect(view.onCloseSideQuestion).toHaveBeenCalled()
  })

  it('旁问答案按 Markdown 渲染', async () => {
    const user = userEvent.setup()
    renderView({
      sideQuestionOpen: true,
      sideQuestions: [{
        id: 'md', question: '渲染测试',
        answer: '**加粗内容**\n\n- 列表项\n\n```ts\nconst answer = 1\n```\n\n<b>原始HTML</b>',
      }],
    })
    const panel = screen.getByTestId('agent-side-question-panel')
    await user.click(within(panel).getByRole('button', {name: '展开旁问 渲染测试'}))
    expect(within(panel).getByText('加粗内容').tagName).toBe('STRONG')
    expect(within(panel).getByText('列表项').tagName).toBe('LI')
    expect(within(panel).getByText('const answer = 1')).toBeInTheDocument()
    expect(panel.querySelector('b')).toBeNull()
  })

  it('旁问面板空状态提示用法并随会话切换只显示当前会话记录', () => {
    const view = renderView({sideQuestionOpen: true, sideQuestions: []})
    expect(screen.getByTestId('agent-side-question-panel')).toHaveTextContent('使用 /btw 问题 向当前会话旁问')
    view.rerender(cloneElement(view.element, {
      sideQuestions: [{id: 'a', question: '会话 A 的问题', answer: '会话 A 的答案'}],
    }))
    expect(screen.getByText('问：会话 A 的问题')).toBeInTheDocument()
    view.rerender(cloneElement(view.element, {
      sideQuestions: [{id: 'b', question: '会话 B 的问题', answer: '会话 B 的答案'}],
    }))
    expect(screen.getByText('问：会话 B 的问题')).toBeInTheDocument()
    expect(screen.queryByText('问：会话 A 的问题')).not.toBeInTheDocument()
  })

  it('旁问面板支持单条删除和清空确认', async () => {
    const user = userEvent.setup()
    const view = renderView({
      sideQuestionOpen: true,
      sideQuestions: [
        {id: 'done', question: '已完成问题', answer: '答案'},
        {id: 'waiting', question: '等待中问题', pending: true},
      ],
    })
    const panel = screen.getByTestId('agent-side-question-panel')
    // 等待中的旁问默认展开，已完成的默认收起。
    expect(within(panel).getAllByLabelText('删除旁问')).toHaveLength(1)
    await user.click(within(panel).getByLabelText('删除旁问'))
    expect(view.onDeleteSideQuestion).toHaveBeenCalledWith('waiting')
    await user.click(within(panel).getByRole('button', {name: '展开旁问 已完成问题'}))
    const deleteButtons = within(panel).getAllByLabelText('删除旁问')
    expect(deleteButtons).toHaveLength(2)
    await user.click(deleteButtons[0])
    expect(view.onDeleteSideQuestion).toHaveBeenCalledWith('done')

    const clearButton = within(panel).getByLabelText('清空旁问列表')
    await user.click(clearButton)
    let confirmDialog = screen.getByRole('dialog', {name: '清空旁问记录？'})
    await user.click(within(confirmDialog).getByRole('button', {name: '取消'}))
    await waitFor(() => expect(screen.queryByRole('dialog', {name: '清空旁问记录？'})).not.toBeInTheDocument())
    expect(view.onClearSideQuestions).not.toHaveBeenCalled()
    await user.click(clearButton)
    confirmDialog = screen.getByRole('dialog', {name: '清空旁问记录？'})
    await user.click(within(confirmDialog).getByRole('button', {name: '清空旁问记录'}))
    expect(view.onClearSideQuestions).toHaveBeenCalledTimes(1)
  })

  it('旁问列表为空时清空操作不可用', () => {
    renderView({sideQuestionOpen: true, sideQuestions: []})
    expect(screen.getByLabelText('清空旁问列表')).toBeDisabled()
  })
})

describe('聊天窗口保活', () => {
  it('隐藏的聊天窗口冻结渲染并在重新选中时补齐最新消息', () => {
    const initialChat = chatState([{id: 'm1', kind: 'assistant', text: '旧回复'}])
    const updatedChat = chatState([
      {id: 'm1', kind: 'assistant', text: '旧回复'},
      {id: 'm2', kind: 'assistant', text: '后台新增回复'},
    ])
    const view = renderView({view: KeepAliveAgentChatView, chat: initialChat})
    expect(screen.getByText('旧回复')).toBeInTheDocument()
    const before = markdownRenderCounter.count

    view.rerender(cloneElement(view.element, {visible: false, chat: updatedChat}))
    expect(markdownRenderCounter.count).toBe(before)
    expect(screen.queryByText('后台新增回复')).not.toBeInTheDocument()

    view.rerender(cloneElement(view.element, {visible: true, chat: updatedChat}))
    expect(screen.getByText('后台新增回复')).toBeInTheDocument()
    expect(markdownRenderCounter.count).toBeGreaterThan(before)
  })

  it('重新显示时恢复隐藏前的滚动位置', () => {
    const view = renderView({
      view: KeepAliveAgentChatView,
      chat: chatState([{id: 'u1', kind: 'user', text: '消息'}]),
    })
    const timeline = screen.getByTestId('agent-chat-timeline')
    Object.defineProperty(timeline, 'scrollHeight', {configurable: true, get: () => 1000})
    Object.defineProperty(timeline, 'clientHeight', {configurable: true, get: () => 100})
    timeline.scrollTop = 300
    fireEvent.scroll(timeline)

    view.rerender(cloneElement(view.element, {visible: false}))
    timeline.scrollTop = 0
    fireEvent.scroll(timeline)
    view.rerender(cloneElement(view.element, {visible: true}))
    expect(timeline.scrollTop).toBe(300)
  })

  it('隐藏前位于底部时重新显示后跟随最新消息', () => {
    const firstChat = chatState([{id: 'u1', kind: 'user', text: '消息一'}])
    const nextChat = chatState([
      {id: 'u1', kind: 'user', text: '消息一'},
      {id: 'u2', kind: 'user', text: '隐藏期间新消息'},
    ])
    const view = renderView({view: KeepAliveAgentChatView, chat: firstChat})
    const timeline = screen.getByTestId('agent-chat-timeline')
    let height = 1000
    Object.defineProperty(timeline, 'scrollHeight', {configurable: true, get: () => height})
    Object.defineProperty(timeline, 'clientHeight', {configurable: true, get: () => 100})
    timeline.scrollTop = 900
    fireEvent.scroll(timeline)

    view.rerender(cloneElement(view.element, {visible: false, chat: nextChat}))
    timeline.scrollTop = 0
    height = 1200
    view.rerender(cloneElement(view.element, {visible: true, chat: nextChat}))
    expect(screen.getByText('隐藏期间新消息')).toBeInTheDocument()
    expect(timeline.scrollTop).toBe(1200)
  })

  it('切走后保留展开的卡片、输入草稿和附件', async () => {
    const user = userEvent.setup()
    const onSelectAttachments = vi.fn().mockResolvedValue([
      {id: 'att1', name: 'a.txt', path: '/tmp/a.txt', kind: 'file', size: 1, copied: false},
    ])
    const view = renderView({
      view: KeepAliveAgentChatView,
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '思考内容'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success', input: {command: 'ls'}},
      ]),
      onSelectAttachments,
    })
    const expandButton = screen.getByRole('button', {name: /\[思考\]/})
    fireEvent.click(expandButton)
    expect(expandButton).toHaveAttribute('aria-expanded', 'true')
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '未发送草稿')
    await user.click(screen.getByLabelText('添加附件'))
    expect(await screen.findByLabelText('移除附件 a.txt')).toBeInTheDocument()

    view.rerender(cloneElement(view.element, {visible: false}))
    expect(screen.getByRole('button', {name: /\[思考\]/})).toHaveAttribute('aria-expanded', 'true')
    view.rerender(cloneElement(view.element, {visible: true}))
    expect(screen.getByRole('button', {name: /\[思考\]/})).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('代理聊天输入框')).toHaveValue('未发送草稿')
    expect(screen.getByLabelText('移除附件 a.txt')).toBeInTheDocument()
  })

  it('keeps messages, draft, attachments and session state when switching display style', async () => {
    const user = userEvent.setup()
    const onSelectAttachments = vi.fn().mockResolvedValue([
      {id: 'att1', name: 'a.txt', path: '/tmp/a.txt', kind: 'file', size: 1, copied: false},
    ])
    const view = renderView({
      displayStyle: 'detailed',
      session: session({state: 'idle', mode: 'bypass'}),
      onSelectAttachments,
      chat: chatState([
        {id: 'u1', kind: 'user', text: '保留的消息'},
        {id: 'a1', kind: 'assistant', text: '保留的回复'},
        {id: 'r1', kind: 'reasoning', text: '思考内容'},
        {id: 't1', kind: 'tool', name: 'Bash', title: 'ls', status: 'success', input: {command: 'ls'}},
      ]),
    })
    await user.type(screen.getByLabelText('代理聊天输入框'), '切换样式草稿')
    await user.click(screen.getByLabelText('添加附件'))
    expect(await screen.findByLabelText('移除附件 a.txt')).toBeInTheDocument()

    view.rerender(cloneElement(view.element, {displayStyle: 'compact'}))
    expect(screen.getByTestId('agent-chat-view')).toHaveAttribute('data-display-style', 'compact')
    expect(screen.getByText('保留的消息')).toBeInTheDocument()
    expect(screen.getByText('保留的回复')).toBeInTheDocument()
    expect(screen.getByLabelText('代理聊天输入框')).toHaveValue('切换样式草稿')
    expect(screen.getByLabelText('移除附件 a.txt')).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '代理权限模式'})).toHaveTextContent('跳过权限')

    view.rerender(cloneElement(view.element, {displayStyle: 'detailed'}))
    expect(screen.getByTestId('agent-chat-view')).toHaveAttribute('data-display-style', 'detailed')
    expect(screen.getByText('保留的消息')).toBeInTheDocument()
    expect(screen.getByLabelText('代理聊天输入框')).toHaveValue('切换样式草稿')
    expect(screen.getByLabelText('移除附件 a.txt')).toBeInTheDocument()
  })
})

describe('AgentChatView 用户消息编辑与删除', () => {
  it('点击用户消息气泡只显示该消息的操作并支持切换与收起', () => {
    const view = renderView({
      chat: chatState([
        {id: 'u1', kind: 'user', text: '第一句'},
        {id: 'a1', kind: 'assistant', text: '回复一'},
        {id: 'u2', kind: 'user', text: '第二句'},
      ]),
    })
    expect(screen.queryByRole('button', {name: '编辑消息'})).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('第一句'))
    expect(screen.getByTestId('agent-user-message-actions-u1')).toBeInTheDocument()
    expect(screen.queryByTestId('agent-user-message-actions-u2')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', {name: '编辑消息'})).toHaveLength(1)
    expect(screen.getAllByRole('button', {name: '删除消息'})).toHaveLength(1)

    fireEvent.click(screen.getByText('第二句'))
    expect(screen.queryByTestId('agent-user-message-actions-u1')).not.toBeInTheDocument()
    expect(screen.getByTestId('agent-user-message-actions-u2')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('agent-chat-timeline'))
    expect(screen.queryByTestId('agent-user-message-actions-u2')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('第一句'))
    fireEvent.click(screen.getByText('第一句'))
    expect(screen.queryByTestId('agent-user-message-actions-u1')).not.toBeInTheDocument()
    expect(view.onPlanTruncate).not.toHaveBeenCalled()
  })

  it('拖动选择文字不弹出消息操作', () => {
    vi.spyOn(window, 'getSelection').mockReturnValue({
      isCollapsed: false,
      toString: () => '第一句',
    } as unknown as Selection)
    renderView({chat: chatState([{id: 'u1', kind: 'user', text: '第一句'}])})
    fireEvent.click(screen.getByText('第一句'))
    expect(screen.queryByTestId('agent-user-message-actions-u1')).not.toBeInTheDocument()
  })

  it('精简样式支持点击用户消息显示操作', () => {
    renderView({
      displayStyle: 'compact',
      chat: chatState([{id: 'u1', kind: 'user', text: '精简消息'}]),
    })
    fireEvent.click(screen.getByText('精简消息'))
    expect(screen.getByTestId('agent-user-message-actions-u1')).toBeInTheDocument()
  })

  it('启动中、已退出和只读会话不显示操作按钮', () => {
    for (const overrides of [
      {state: 'starting' as const},
      {state: 'exited' as const},
      {state: 'idle' as const, readOnly: true},
    ]) {
      const view = renderView({
        session: session(overrides),
        chat: chatState([{id: 'u1', kind: 'user', text: '不可操作消息'}]),
      })
      fireEvent.click(screen.getByText('不可操作消息'))
      expect(screen.queryByTestId('agent-user-message-actions-u1')).not.toBeInTheDocument()
      view.unmount()
    }
  })

  it('编辑最后一条用户消息原地修改并保存重发，保留原附件', async () => {
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 1, adjustedForTurnBoundary: false})
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onResendEditedMessage = vi.fn().mockResolvedValue(true)
    renderView({
      chat: chatState([
        {id: 'u1', kind: 'user', text: '第一句'},
        {id: 'a1', kind: 'assistant', text: '回复'},
        {
          id: 'u2', kind: 'user', text: '第二句', nativeRef: 'native-u2',
          attachments: [{id: 'img1', name: '图.png', path: '/tmp/图.png', kind: 'image', size: 10, previewDataUrl: 'data:image/png;base64,abc', copied: true}],
        },
      ]),
      onPlanTruncate,
      onTruncateMessage,
      onResendEditedMessage,
    })
    fireEvent.click(screen.getByText('第二句'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    const editor = screen.getByLabelText('编辑用户消息') as HTMLTextAreaElement
    expect(editor).toHaveValue('第二句')
    expect(screen.getByAltText('图.png')).toBeInTheDocument()
    fireEvent.change(editor, {target: {value: '第二句修改'}})

    fireEvent.keyDown(editor, {key: 'Enter', code: 'Enter'})
    expect(onTruncateMessage).not.toHaveBeenCalled()
    fireEvent.keyDown(editor, {key: 'Enter', code: 'Enter', ctrlKey: true})
    await waitFor(() => expect(onResendEditedMessage).toHaveBeenCalled())
    expect(onPlanTruncate).toHaveBeenCalledWith('u2')
    expect(onTruncateMessage).toHaveBeenCalledWith('u2')
    expect(onResendEditedMessage).toHaveBeenCalledWith(expect.objectContaining({id: 'u2'}), '第二句修改')
    await waitFor(() => expect(screen.queryByLabelText('编辑用户消息')).not.toBeInTheDocument())
  })

  it('取消编辑不修改记录，空文本禁用保存', () => {
    const onTruncateMessage = vi.fn()
    renderView({
      chat: chatState([{id: 'u1', kind: 'user', text: '原始内容'}]),
      onTruncateMessage,
    })
    fireEvent.click(screen.getByText('原始内容'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    let editor = screen.getByLabelText('编辑用户消息') as HTMLTextAreaElement
    fireEvent.change(editor, {target: {value: ''}})
    expect(screen.getByRole('button', {name: '保存并重发'})).toBeDisabled()
    fireEvent.change(editor, {target: {value: '修改后'}})
    fireEvent.click(screen.getByRole('button', {name: '取消'}))
    expect(screen.queryByLabelText('编辑用户消息')).not.toBeInTheDocument()
    expect(screen.getByText('原始内容')).toBeInTheDocument()
    expect(onTruncateMessage).not.toHaveBeenCalled()
  })

  it('编辑前面的旧消息先确认并在取消时保留编辑框', async () => {
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 4, adjustedForTurnBoundary: false})
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onResendEditedMessage = vi.fn().mockResolvedValue(true)
    renderView({
      chat: chatState([
        {id: 'u1', kind: 'user', text: '第一句'},
        {id: 'a1', kind: 'assistant', text: '回复一'},
        {id: 'u2', kind: 'user', text: '第二句'},
        {id: 'a2', kind: 'assistant', text: '回复二'},
      ]),
      onPlanTruncate,
      onTruncateMessage,
      onResendEditedMessage,
    })
    fireEvent.click(screen.getByText('第一句'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    fireEvent.change(screen.getByLabelText('编辑用户消息'), {target: {value: '第一句修改'}})
    fireEvent.click(screen.getByRole('button', {name: '保存并重发'}))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('保存并重新发送？')).toBeInTheDocument()
    expect(within(dialog).getByText(/这条消息之后的 3 条内容/)).toBeInTheDocument()
    expect(within(dialog).getByText(/不会还原 Agent 已经改动的文件/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', {name: '取消'}))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByLabelText('编辑用户消息')).toHaveValue('第一句修改')
    expect(onTruncateMessage).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', {name: '保存并重发'}))
    const confirmDialog = await screen.findByRole('dialog')
    fireEvent.click(within(confirmDialog).getByRole('button', {name: '保存并重发'}))
    await waitFor(() => expect(onResendEditedMessage).toHaveBeenCalledWith(expect.objectContaining({id: 'u1'}), '第一句修改'))
    expect(onTruncateMessage).toHaveBeenCalledWith('u1')
  })

  it('编辑回合中追加的最后一条消息时确认框说明完整回合边界', async () => {
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 5, adjustedForTurnBoundary: true})
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    renderView({
      chat: chatState([
        {id: 'u1', kind: 'user', text: '回合开始'},
        {id: 'u2', kind: 'user', text: '执行中追加', nativeRef: 'turn-1'},
      ]),
      onPlanTruncate,
      onTruncateMessage,
    })
    fireEvent.click(screen.getByText('执行中追加'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    fireEvent.change(screen.getByLabelText('编辑用户消息'), {target: {value: '修改追加内容'}})
    fireEvent.click(screen.getByRole('button', {name: '保存并重发'}))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/回合中间/)).toBeInTheDocument()
    expect(within(dialog).getByText(/完整回合边界/)).toBeInTheDocument()
    expect(within(dialog).getByText(/共影响 5 条内容/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', {name: '取消'}))
    expect(onTruncateMessage).not.toHaveBeenCalled()
    expect(onPlanTruncate).toHaveBeenCalledWith('u2')
  })

  it('删除消息先确认，执行中提示停止回复', async () => {
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 2, adjustedForTurnBoundary: false})
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    renderView({
      session: session({state: 'working'}),
      chat: chatState([{id: 'u1', kind: 'user', text: '要删除的消息'}]),
      onPlanTruncate,
      onTruncateMessage,
    })
    fireEvent.click(screen.getByText('要删除的消息'))
    fireEvent.click(screen.getByRole('button', {name: '删除消息'}))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('删除这条消息？')).toBeInTheDocument()
    expect(within(dialog).getByText(/共 2 条内容/)).toBeInTheDocument()
    expect(within(dialog).getByText(/正在回复的内容也会被停止并删除/)).toBeInTheDocument()
    expect(within(dialog).getByText(/不会还原 Agent 已经改动的文件/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', {name: '取消'}))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(onTruncateMessage).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', {name: '删除消息'}))
    const confirmDialog = await screen.findByRole('dialog')
    fireEvent.click(within(confirmDialog).getByRole('button', {name: '删除'}))
    await waitFor(() => expect(onTruncateMessage).toHaveBeenCalledWith('u1'))
    await waitFor(() => expect(screen.queryByTestId('agent-user-message-actions-u1')).not.toBeInTheDocument())
  })

  it('重新发送失败保留编辑框并显示错误，重试不再截断', async () => {
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onResendEditedMessage = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    renderView({
      chat: chatState([{id: 'u1', kind: 'user', text: '第二句'}]),
      onTruncateMessage,
      onResendEditedMessage,
    })
    fireEvent.click(screen.getByText('第二句'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    fireEvent.change(screen.getByLabelText('编辑用户消息'), {target: {value: '第二句修改'}})
    fireEvent.click(screen.getByRole('button', {name: '保存并重发'}))
    expect(await screen.findByText('发送失败，请重试发送')).toBeInTheDocument()
    expect(onTruncateMessage).toHaveBeenCalledTimes(1)
    expect(onResendEditedMessage).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', {name: '重试发送'}))
    await waitFor(() => expect(onResendEditedMessage).toHaveBeenCalledTimes(2))
    expect(onTruncateMessage).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByLabelText('编辑用户消息')).not.toBeInTheDocument())
  })

  it('截断后原消息消失时保留独立编辑框并支持重试', async () => {
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onResendEditedMessage = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const view = renderView({
      chat: chatState([{id: 'u1', kind: 'user', text: '会被截断的消息'}]),
      onTruncateMessage,
      onResendEditedMessage,
    })
    fireEvent.click(screen.getByText('会被截断的消息'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    fireEvent.change(screen.getByLabelText('编辑用户消息'), {target: {value: '修改后的内容'}})
    fireEvent.click(screen.getByRole('button', {name: '保存并重发'}))
    expect(await screen.findByText('发送失败，请重试发送')).toBeInTheDocument()

    view.rerender(cloneElement(view.element, {chat: chatState([])}))
    expect(screen.getByTestId('agent-message-editor-standalone')).toBeInTheDocument()
    expect(screen.getByLabelText('编辑用户消息')).toHaveValue('修改后的内容')
    fireEvent.click(screen.getByRole('button', {name: '重试发送'}))
    await waitFor(() => expect(onResendEditedMessage).toHaveBeenCalledTimes(2))
    expect(onTruncateMessage).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByTestId('agent-message-editor-standalone')).not.toBeInTheDocument())
  })

  it('已发送图片附件显示缩略图并可放大查看，非图片显示文件名', () => {
    renderView({
      chat: chatState([{
        id: 'u1', kind: 'user', text: '带附件消息',
        attachments: [
          {id: 'img1', name: '截图.png', path: '/tmp/截图.png', kind: 'image', size: 10, previewDataUrl: 'data:image/png;base64,abc', copied: true},
          {id: 'img2', name: '大图.png', path: '/tmp/大图.png', kind: 'image', size: 1000, copied: true},
          {id: 'file1', name: '说明.txt', path: '/tmp/说明.txt', kind: 'text', size: 10, copied: true},
        ],
      }]),
    })
    expect(screen.getByAltText('截图.png')).toHaveAttribute('src', 'data:image/png;base64,abc')
    expect(screen.queryByAltText('大图.png')).not.toBeInTheDocument()
    expect(screen.getByText('大图.png')).toBeInTheDocument()
    expect(screen.getByText('说明.txt')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', {name: '放大查看图片 截图.png'}))
    expect(screen.getByTestId('agent-image-lightbox')).toBeInTheDocument()
    expect(within(screen.getByTestId('agent-image-lightbox')).getByAltText('截图.png')).toBeInTheDocument()
    expect(screen.queryByTestId('agent-user-message-actions-u1')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('agent-image-lightbox'))
    expect(screen.queryByTestId('agent-image-lightbox')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', {name: '放大查看图片 截图.png'}))
    fireEvent.keyDown(window, {key: 'Escape'})
    expect(screen.queryByTestId('agent-image-lightbox')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', {name: '放大查看图片 截图.png'}))
    fireEvent.click(screen.getByRole('button', {name: '关闭图片预览'}))
    expect(screen.queryByTestId('agent-image-lightbox')).not.toBeInTheDocument()
  })
})

describe('AgentChatView 附件校验', () => {
  it('附件不可用时保存失败且不截断会话', async () => {
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 1, adjustedForTurnBoundary: false})
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onValidateMessageAttachments = vi.fn().mockResolvedValue(false)
    renderView({
      chat: chatState([{
        id: 'u1', kind: 'user', text: '带附件消息',
        attachments: [{id: 'img1', name: '图.png', path: '/tmp/图.png', kind: 'image', size: 10, previewDataUrl: 'data:image/png;base64,abc', copied: true}],
      }]),
      onPlanTruncate,
      onTruncateMessage,
      onValidateMessageAttachments,
    })
    fireEvent.click(screen.getByText('带附件消息'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    fireEvent.change(screen.getByLabelText('编辑用户消息'), {target: {value: '修改后的文字'}})
    fireEvent.click(screen.getByRole('button', {name: '保存并重发'}))
    await waitFor(() => expect(onValidateMessageAttachments).toHaveBeenCalledWith(['img1']))
    expect(onPlanTruncate).not.toHaveBeenCalled()
    expect(onTruncateMessage).not.toHaveBeenCalled()
    expect(screen.getByLabelText('编辑用户消息')).toHaveValue('修改后的文字')
  })
})

describe('AgentChatView 悬浮消息操作', () => {
  it('消息操作和编辑操作使用悬浮图标', () => {
    renderView({chat: chatState([{id: 'u1', kind: 'user', text: '悬浮操作消息'}])})
    fireEvent.click(screen.getByText('悬浮操作消息'))
    const actions = screen.getByTestId('agent-user-message-actions-u1')
    expect(actions.className).toContain('absolute')
    expect(screen.getByRole('button', {name: '编辑消息'}).textContent).toBe('')
    expect(screen.getByRole('button', {name: '删除消息'}).textContent).toBe('')
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    const editorActions = screen.getByTestId('agent-user-message-editor-actions')
    expect(editorActions.className).toContain('absolute')
    expect(screen.getByRole('button', {name: '取消'}).textContent).toBe('')
    expect(screen.getByRole('button', {name: '保存并重发'}).textContent).toBe('')
  })
})

describe('AgentChatView 模型请求重试提示', () => {
  it('显示模型请求失败和重试次数', () => {
    const view = renderView({
      chat: {...chatState([{id: 'u1', kind: 'user', text: '你好'}]), requestError: {message: '502 upstream_error', attempt: 2, maxRetries: 9, retrying: true}},
    })
    const banner = screen.getByTestId('agent-request-error')
    expect(banner).toHaveTextContent('模型请求失败，正在重试（2/9）：502 upstream_error')
    view.rerender(cloneElement(view.element, {chat: chatState([{id: 'u1', kind: 'user', text: '你好'}])}))
    expect(screen.queryByTestId('agent-request-error')).not.toBeInTheDocument()
  })

  it('非重试失败显示模型请求失败提示', () => {
    renderView({
      chat: {...chatState(), requestError: {message: '认证失败', retrying: false}},
    })
    expect(screen.getByTestId('agent-request-error')).toHaveTextContent('模型请求失败：认证失败')
  })
})

describe('AgentChatView 扩展工具与压缩展示', () => {
  it('搜索和图片查看工具卡片显示标签、缩略图、省略提示并可放大查看', () => {
    renderView({
      chat: chatState([
        {id: 's1', kind: 'tool', name: 'web-search', title: 'golang', status: 'success'},
        {id: 'i1', kind: 'tool', name: 'image-view', title: '/tmp/a.png', filePath: '/tmp/a.png', status: 'success', images: [{dataUrl: 'data:image/png;base64,abc', name: 'a.png'}], imagesOmitted: 2},
      ]),
    })
    const group = screen.getByTestId('agent-tool-group-s1')
    fireEvent.click(within(group).getByRole('button'))
    const searchCard = screen.getByTestId('agent-tool-s1')
    expect(within(searchCard).getByText('搜索：')).toBeInTheDocument()
    expect(within(searchCard).getByText('golang')).toBeInTheDocument()

    const imageCard = screen.getByTestId('agent-tool-i1')
    expect(within(imageCard).getByText('图片：')).toBeInTheDocument()
    expect(within(imageCard).getByAltText('a.png')).toHaveAttribute('src', 'data:image/png;base64,abc')
    expect(within(imageCard).getByText('另有 2 张图片已省略')).toBeInTheDocument()

    fireEvent.click(within(imageCard).getByRole('button', {name: '查看图片 a.png'}))
    expect(screen.getByTestId('agent-image-lightbox')).toBeInTheDocument()
    expect(within(screen.getByTestId('agent-image-lightbox')).getByAltText('a.png')).toBeInTheDocument()
  })

  it('思考分组中的工具图片也可以放大查看', () => {
    renderView({
      chat: chatState([
        {id: 'r1', kind: 'reasoning', text: '先看截图'},
        {id: 'i2', kind: 'tool', name: 'image-view', title: '/tmp/b.png', status: 'success', images: [{dataUrl: 'data:image/png;base64,def', name: 'b.png'}]},
      ]),
    })
    fireEvent.click(within(screen.getByTestId('agent-thinking-tools-r1')).getByRole('button'))
    fireEvent.click(screen.getByRole('button', {name: '查看图片 b.png'}))
    expect(within(screen.getByTestId('agent-image-lightbox')).getByAltText('b.png')).toBeInTheDocument()
  })

  it('压缩边界和失败提示渲染在时间线中', () => {
    renderView({
      chat: chatState([
        {id: 'c1', kind: 'compaction', compaction: {state: 'completed', trigger: 'auto', preTokens: 1234}},
        {id: 'c2', kind: 'compaction', compaction: {state: 'failed', error: '摘要失败'}},
      ]),
    })
    expect(screen.getByTestId('agent-compaction-c1')).toHaveTextContent('上下文已压缩（自动压缩 · 压缩前 1234 tokens）')
    expect(screen.getByTestId('agent-compaction-c2')).toHaveTextContent('上下文压缩失败：摘要失败')
  })

  it('压缩进行中在执行状态区域显示', () => {
    renderView({
      session: session({state: 'working'}),
      chat: {...chatState([]), compacting: true},
    })
    expect(screen.getByTestId('agent-working-status')).toHaveTextContent('正在压缩上下文…')
  })

  it('精简样式也会显示压缩边界条目', () => {
    renderView({
      displayStyle: 'compact',
      chat: chatState([
        {id: 'c1', kind: 'compaction', compaction: {state: 'completed', trigger: 'manual'}},
      ]),
    })
    expect(screen.getByTestId('agent-compaction-c1')).toHaveTextContent('上下文已压缩（手动压缩）')
  })
})

describe('AgentChatView 上下文与用量', () => {
  const usageSession = (overrides: Partial<AgentSessionRecord> = {}) => session({
    usage: {
      source: 'claude', contextUsed: 42000, contextMax: 200000, contextPercentage: 21,
      categories: [{name: 'Messages', tokens: 30000}, {name: 'Free space', tokens: 158000}],
      last: {inputTokens: 120, outputTokens: 30, cachedInputTokens: 40, cacheCreationInputTokens: 5},
      total: {totalTokens: 5600}, costUsd: 0.0123, turns: 2, durationMs: 1500,
      limits: [{kind: 'claude', scope: 'claude', usedPercent: 50, resetsAt: 1798000000, status: 'allowed'}],
    },
    ...overrides,
  })

  it('没有用量数据时不显示入口', () => {
    renderView()
    expect(screen.queryByTestId('agent-usage-button')).not.toBeInTheDocument()
  })

  it('显示上下文入口并在面板展示上下文、分类、最近一轮、累计和限额', () => {
    renderView({session: usageSession()})
    const button = screen.getByTestId('agent-usage-button')
    expect(button).toHaveTextContent('上下文 21%')
    fireEvent.click(button)
    const panel = screen.getByTestId('agent-usage-panel')
    expect(within(panel).getByText('42k / 200k · 21%')).toBeInTheDocument()
    expect(within(panel).getByText('Messages')).toBeInTheDocument()
    expect(within(panel).getByText('Free space')).toBeInTheDocument()
    expect(within(panel).getByText('120')).toBeInTheDocument()
    expect(within(panel).getByText('30')).toBeInTheDocument()
    expect(within(panel).getByText('$0.0123')).toBeInTheDocument()
    expect(within(panel).getByText('2 轮 · 2 秒')).toBeInTheDocument()
    expect(within(panel).getByText('50%')).toBeInTheDocument()
    expect(within(panel).getByText(/重置时间：/)).toBeInTheDocument()
  })

  it('用量面板刷新在空闲时发送 /context 并显示刷新中', () => {
    const view = renderView({session: usageSession()})
    fireEvent.click(screen.getByTestId('agent-usage-button'))
    fireEvent.click(screen.getByTestId('agent-usage-refresh'))
    expect(view.onSend).toHaveBeenCalledWith([{type: 'text', text: '/context'}], '/context', [])
    expect(screen.getByTestId('agent-usage-refresh')).toHaveTextContent('刷新中…')
    expect(screen.getByTestId('agent-usage-refresh')).toBeDisabled()
  })

  it('会话执行中禁用刷新并提示', () => {
    renderView({session: usageSession({state: 'working', status: 'working'})})
    fireEvent.click(screen.getByTestId('agent-usage-button'))
    expect(screen.getByTestId('agent-usage-refresh-hint')).toHaveTextContent('会话执行中，暂不能刷新')
    expect(screen.getByTestId('agent-usage-refresh')).toBeDisabled()
  })

  it('切换会话时显示对应会话的用量', () => {
    const first = renderView({session: usageSession({id: 'session-1'})})
    expect(screen.getByTestId('agent-usage-button')).toHaveTextContent('上下文 21%')
    const second = session({id: 'session-2', usage: {source: 'codex', contextUsed: 1000, contextMax: 10000}})
    first.rerender(cloneElement(first.element, {session: second}))
    expect(screen.getByTestId('agent-usage-button')).toHaveTextContent('上下文 10%')
  })

  it('未知字段隐藏对应区块，只有用量时显示用量入口', () => {
    renderView({session: session({usage: {source: 'codex', total: {totalTokens: 5600}}})})
    const button = screen.getByTestId('agent-usage-button')
    expect(button).toHaveTextContent('用量')
    fireEvent.click(button)
    const panel = screen.getByTestId('agent-usage-panel')
    expect(within(panel).queryByTestId('agent-usage-context')).not.toBeInTheDocument()
    expect(within(panel).queryByTestId('agent-usage-last')).not.toBeInTheDocument()
    expect(within(panel).queryByTestId('agent-usage-limits')).not.toBeInTheDocument()
    expect(within(panel).getByText('5600')).toBeInTheDocument()
  })
})

describe('AgentChatView 命令面板与提示卡片', () => {
  it('Claude 命令面板包含 /context，Codex 不包含', async () => {
    const user = userEvent.setup()
    const claude = renderView()
    await user.type(screen.getByLabelText('代理聊天输入框'), '/')
    const claudePalette = await screen.findByTestId('agent-command-palette')
    expect(within(claudePalette).getByText('/context')).toBeInTheDocument()
    claude.unmount()

    renderView({session: session({agent: 'codex'})})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/')
    const codexPalette = await screen.findByTestId('agent-command-palette')
    expect(within(codexPalette).queryByText('/context')).not.toBeInTheDocument()
  })

  it('输入 /context 并发送时作为文本命令发送', async () => {
    const user = userEvent.setup()
    const view = renderView()
    await user.type(screen.getByLabelText('代理聊天输入框'), '/context ')
    await user.keyboard('{Enter}')
    expect(view.onSend).toHaveBeenCalledWith([{type: 'text', text: '/context'}], '/context', [])
  })

  it('提示卡片展示文本和详情且不显示错误重试按钮', () => {
    renderView({
      chat: chatState([
        {id: 'n1', kind: 'notice', notice: {kind: 'rate-limit', level: 'error', text: 'Codex 账号限额已触发', details: 'rateLimitReached'}},
        {id: 'n2', kind: 'notice', notice: {kind: 'config-warning', level: 'warning', text: '配置已弃用', details: '/tmp/config.toml'}},
      ]),
      onRetryLastMessage: vi.fn(),
    })
    expect(screen.getByTestId('agent-notice-n1')).toHaveTextContent('Codex 账号限额已触发')
    expect(screen.getByTestId('agent-notice-n1')).toHaveTextContent('rateLimitReached')
    expect(screen.getByTestId('agent-notice-n2')).toHaveTextContent('配置已弃用')
    expect(screen.queryByRole('button', {name: '重试上一条消息'})).not.toBeInTheDocument()
  })
})

describe('AgentChatView 计划面板', () => {
  const plan = {
    steps: [
      {id: 's1', text: '第一步', status: 'pending' as const},
      {id: 's2', text: '第二步', status: 'in_progress' as const},
      {id: 's3', text: '第三步', status: 'completed' as const},
    ],
    explanation: '先做核心',
    text: '计划正文内容',
  }

  it('显示计划步骤、完成数量和说明，支持折叠', () => {
    renderView({chat: {...chatState([]), plan}})
    const panel = screen.getByTestId('agent-plan-panel')
    expect(within(panel).getByTestId('agent-plan-progress')).toHaveTextContent('1/3')
    expect(within(panel).getByText('先做核心')).toBeInTheDocument()
    expect(within(panel).getByTestId('agent-plan-step-s1')).toHaveAttribute('data-status', 'pending')
    expect(within(panel).getByTestId('agent-plan-step-s2')).toHaveAttribute('data-status', 'in_progress')
    expect(within(panel).getByTestId('agent-plan-step-s3')).toHaveAttribute('data-status', 'completed')
    expect(within(panel).getByText('第一步')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('agent-plan-toggle'))
    expect(screen.queryByText('第一步')).not.toBeInTheDocument()
    expect(screen.getByTestId('agent-plan-progress')).toHaveTextContent('1/3')
  })

  it('状态更新实时反映完成数量', () => {
    const view = renderView({chat: {...chatState([]), plan}})
    const updated = {...plan, steps: plan.steps.map((step) => step.id === 's2' ? {...step, status: 'completed' as const} : step)}
    view.rerender(cloneElement(view.element, {chat: {...chatState([]), plan: updated}}))
    expect(screen.getByTestId('agent-plan-progress')).toHaveTextContent('2/3')
  })

  it('计划正文在步骤存在时默认折叠并可展开', () => {
    renderView({chat: {...chatState([]), plan}})
    expect(screen.queryByText('计划正文内容')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('展开计划正文'))
    expect(screen.getByTestId('agent-plan-text')).toHaveTextContent('计划正文内容')
  })

  it('没有计划内容时不显示面板', () => {
    renderView({chat: chatState([])})
    expect(screen.queryByTestId('agent-plan-panel')).not.toBeInTheDocument()
  })

  it('精简样式也显示计划面板并支持无步骤正文', () => {
    renderView({displayStyle: 'compact', chat: {...chatState([]), plan: {text: '只有正文', draft: true}}})
    const panel = screen.getByTestId('agent-plan-panel')
    expect(within(panel).getByText('只有正文')).toBeInTheDocument()
    expect(within(panel).getByText('生成中')).toBeInTheDocument()
  })

  it('切换会话互不影响', () => {
    const view = renderView({chat: {...chatState([]), plan}})
    expect(screen.getByTestId('agent-plan-panel')).toBeInTheDocument()
    view.rerender(cloneElement(view.element, {chat: chatState([])}))
    expect(screen.queryByTestId('agent-plan-panel')).not.toBeInTheDocument()
    view.rerender(cloneElement(view.element, {chat: {...chatState([]), plan}}))
    expect(screen.getByTestId('agent-plan-panel')).toBeInTheDocument()
  })
})

describe('AgentChatView 后台任务与子代理', () => {
  const tasks = [
    {id: 't2', description: '后台构建', status: 'completed', summary: '构建成功'},
    {
      id: 't1', kind: 'subagent', description: '探索代码', subagentType: 'Explore', status: 'running',
      stoppable: true, tokens: 1200, toolUses: 2, lastToolName: 'Bash', durationMs: 1500,
    },
  ]

  it('显示后台任务面板、数量和详情，点击停止调用回调', () => {
    const view = renderView({session: session({tasks}), onStopTask: vi.fn().mockResolvedValue(undefined)})
    const panel = screen.getByTestId('agent-task-panel')
    expect(within(panel).getByTestId('agent-task-running-count')).toHaveTextContent('运行中 1')
    expect(within(panel).getByTestId('agent-task-completed-count')).toHaveTextContent('完成 1')
    const row = within(panel).getByTestId('agent-task-t1')
    expect(row).toHaveAttribute('data-status', 'running')
    expect(within(row).getByText('探索代码')).toBeInTheDocument()
    expect(within(row).getByText('Explore')).toBeInTheDocument()
    expect(within(row).getByText(/1200 tokens · 2 个工具 · 最近：Bash/)).toBeInTheDocument()
    expect(within(row).getByText('2 秒')).toBeInTheDocument()
    expect(within(panel).queryByTestId('agent-task-t2')).not.toBeInTheDocument()
    fireEvent.click(within(row).getByTestId('agent-task-stop-t1'))
    expect(view.onStopTask).toHaveBeenCalledWith('t1')
  })

  it('停止中任务显示停止中按钮并禁用', () => {
    renderView({session: session({tasks: [{id: 't1', description: '构建', status: 'stopping', stoppable: true}]})})
    const button = screen.getByTestId('agent-task-stop-t1')
    expect(button).toHaveTextContent('停止中…')
    expect(button).toBeDisabled()
  })

  it('支持折叠和状态更新，无任务时隐藏，精简样式可用', () => {
    const view = renderView({session: session({tasks})})
    fireEvent.click(screen.getByTestId('agent-task-toggle'))
    expect(screen.queryByTestId('agent-task-t1')).not.toBeInTheDocument()
    expect(screen.getByTestId('agent-task-running-count')).toHaveTextContent('运行中 1')
    const completed = tasks.map((task) => task.id === 't1' ? {...task, status: 'completed'} : task)
    view.rerender(cloneElement(view.element, {session: session({tasks: completed})}))
    expect(screen.queryByTestId('agent-task-panel')).toBeInTheDocument()
    expect(screen.getByTestId('agent-task-running-count')).toHaveTextContent('运行中 0')
    view.rerender(cloneElement(view.element, {session: session({tasks: []})}))
    expect(screen.queryByTestId('agent-task-panel')).not.toBeInTheDocument()
    view.rerender(cloneElement(view.element, {session: session({tasks}), displayStyle: 'compact'}))
    expect(screen.getByTestId('agent-task-panel')).toBeInTheDocument()
  })

  it('工具卡片显示子代理过程，默认折叠并可展开，失败时自动展开', () => {
    renderView({chat: chatState([
      {id: 'agent-1', kind: 'tool', name: 'Agent', title: '探索代码', status: 'success', subagentItems: [
        {id: 'sub-1', kind: 'assistant', text: '隐藏的子代理回复'},
      ]},
      {id: 'a-mid', kind: 'assistant', text: '中间回复'},
      {id: 'agent-2', kind: 'tool', name: 'Agent', title: '失败任务', status: 'success', subagentItems: [
        {id: 'sub-2', kind: 'reasoning', text: '子代理思考'},
        {id: 'sub-tool', kind: 'tool', name: 'Bash', title: 'ls', status: 'error', output: 'failed'},
      ]},
    ])})
    const collapsed = screen.getByTestId('agent-subagent-agent-1')
    expect(within(collapsed).getByText('子代理过程（1）')).toBeInTheDocument()
    expect(screen.queryByText('隐藏的子代理回复')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('agent-subagent-toggle-agent-1'))
    expect(screen.getByText('隐藏的子代理回复')).toBeInTheDocument()

    const failed = screen.getByTestId('agent-subagent-agent-2')
    expect(within(failed).getByText('含失败步骤')).toBeInTheDocument()
    expect(screen.getByText('子代理思考')).toBeInTheDocument()
    expect(screen.getByTestId('agent-tool-sub-tool')).toBeInTheDocument()
  })

  it('运行中的工具显示耗时', () => {
    renderView({chat: chatState([{id: 't1', kind: 'tool', name: 'Bash', title: 'npm test', status: 'running', durationMs: 1500}])})
    expect(screen.getByTestId('agent-tool-t1')).toHaveTextContent('执行中 1.5s')
  })
})

describe('AgentChatView 权限模式与审批', () => {
  it('Claude 头部下拉显示六个模式及说明并提交新模式', async () => {
    const user = userEvent.setup()
    const onSetMode = vi.fn()
    renderView({onSetMode})
    await user.click(screen.getByRole('button', {name: '代理权限模式'}))
    for (const label of ['跳过权限', '需要审批', '自动接受编辑', '仅规划', '不询问直接拒绝', '自动审查']) {
      expect(await screen.findByRole('menuitemradio', {name: label})).toBeInTheDocument()
    }
    expect(screen.getByText('自动允许文件修改，命令仍需审批')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitemradio', {name: '自动接受编辑'}))
    expect(onSetMode).toHaveBeenCalledWith('acceptEdits')
  })

  it('Codex 头部下拉只显示模式表内的三个模式', async () => {
    const user = userEvent.setup()
    const onSetMode = vi.fn()
    renderView({session: session({agent: 'codex'}), onSetMode})
    await user.click(screen.getByRole('button', {name: '代理权限模式'}))
    for (const label of ['跳过权限', '需要审批', '只读分析']) {
      expect(await screen.findByRole('menuitemradio', {name: label})).toBeInTheDocument()
    }
    expect(screen.queryByRole('menuitemradio', {name: '自动接受编辑'})).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitemradio', {name: '仅规划'})).not.toBeInTheDocument()
    expect(screen.getByText('只读沙箱，修改文件需审批')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitemradio', {name: '只读分析'}))
    expect(onSetMode).toHaveBeenCalledWith('readOnly')
  })

  it('模式切换失败后恢复原模式并显示提示', () => {
    const onSetMode = vi.fn()
    const view = renderView({session: session({mode: 'bypass'}), onSetMode})
    const noticeChat = chatState([{
      id: 'notice-0', kind: 'notice',
      notice: {kind: 'permission-mode', level: 'error', text: '切换权限模式失败：auto 模式不可用', details: 'auto 模式不可用', key: 'permission-mode:req-1'},
    }])
    // 后端确认失败后发出 session.state 恢复原模式并附带 notice 提示。
    view.rerender(cloneElement(view.element, {session: session({mode: 'bypass'}), chat: noticeChat}))
    expect(screen.getByRole('button', {name: '代理权限模式'})).toHaveTextContent('跳过权限')
    expect(screen.getByText('切换权限模式失败：auto 模式不可用')).toBeInTheDocument()
  })

  it('只读会话禁用权限模式选择器', () => {
    renderView({session: session({readOnly: true, mode: 'acceptEdits'})})
    expect(screen.getByRole('button', {name: '代理权限模式'})).toBeDisabled()
    expect(screen.getByRole('button', {name: '代理权限模式'})).toHaveTextContent('自动接受编辑')
  })

  it('Claude 无建议规则时隐藏始终允许按钮', () => {
    renderView({chat: chatState([{
      id: 'a1', kind: 'approval',
      request: {
        requestId: 'a1', kind: 'tool', title: '执行命令', options: ['allow-once', 'deny', 'deny-interrupt'], allowSession: false,
        blockedPath: '/work/a.go', decisionReason: '需要审批', agentId: 'agent-1', toolUseId: 'tool-1',
      },
    }])})
    expect(screen.getByRole('button', {name: '允许一次'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '本次会话始终允许'})).not.toBeInTheDocument()
    expect(screen.getByText('/work/a.go')).toBeInTheDocument()
    expect(screen.getByText('需要审批')).toBeInTheDocument()
    expect(screen.getByText('agent-1')).toBeInTheDocument()
    expect(screen.getByText('tool-1')).toBeInTheDocument()
  })

  it('Codex 命令审批展示详情并提交 execpolicy 决策', () => {
    const onRespondApproval = vi.fn()
    renderView({
      onRespondApproval,
      chat: chatState([{
        id: 'a1', kind: 'approval',
        request: {
          requestId: 'a1', kind: 'command', title: '执行命令', description: '需要联网',
          approvalKind: 'command', cwd: '/work',
          commandActions: [{type: 'unknown', name: 'curl', command: 'curl https://example.com', path: '/work'}],
          execPolicyAmendment: ['curl https://example.com'],
          networkPolicyAmendments: [{action: 'allow', host: 'example.com'}],
          options: ['allow-once', 'allow-session', 'allow-execpolicy', 'allow-network', 'deny', 'deny-interrupt'],
        },
      }]),
    })
    expect(screen.getByText('/work')).toBeInTheDocument()
    expect(screen.getByText('命令')).toBeInTheDocument()
    expect(screen.getByText('curl · curl https://example.com · /work')).toBeInTheDocument()
    expect(screen.getByText('curl https://example.com')).toBeInTheDocument()
    expect(screen.getAllByText(/example\.com/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', {name: '以后允许同类命令'}))
    expect(onRespondApproval).toHaveBeenCalledWith('a1', 'allow-execpolicy')
  })

  it('Codex 网络放行按钮提交 allow-network 决策', () => {
    const onRespondApproval = vi.fn()
    renderView({
      onRespondApproval,
      chat: chatState([{
        id: 'a1', kind: 'approval',
        request: {
          requestId: 'a1', kind: 'command', title: '执行命令',
          options: ['allow-once', 'allow-session', 'allow-network', 'deny', 'deny-interrupt'],
        },
      }]),
    })
    fireEvent.click(screen.getByRole('button', {name: '允许该主机'}))
    expect(onRespondApproval).toHaveBeenCalledWith('a1', 'allow-network')
  })

  it('受管人工命令只显示三个操作', () => {
    const onRespondApproval = vi.fn()
    renderView({
      onRespondApproval,
      chat: chatState([{
        id: 'a1', kind: 'approval',
        request: {
          requestId: 'a1', kind: 'command', title: '受管人工命令', approvalKind: 'humanCommand',
          options: ['allow-once', 'deny', 'deny-interrupt'],
        },
      }]),
    })
    expect(screen.getByTestId('agent-approval-a1')).toHaveTextContent('受管人工命令')
    expect(screen.getByRole('button', {name: '允许'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '拒绝并继续'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '拒绝并中断'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '本次会话始终允许'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '允许一次'})).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: '允许'}))
    expect(onRespondApproval).toHaveBeenCalledWith('a1', 'allow-once')
  })

  it('计划审批渲染 Markdown 正文并提供三个计划操作', () => {
    const onRespondApproval = vi.fn()
    renderView({
      onRespondApproval,
      chat: chatState([{
        id: 'plan-1', kind: 'approval',
        request: {
          requestId: 'plan-1', kind: 'plan', title: '计划审批',
          plan: '# 实施计划\n\n- 第一步',
          options: ['plan-approve-auto', 'plan-approve-manual', 'plan-continue'],
          allowSession: false,
        },
      }]),
    })
    expect(screen.getByRole('heading', {name: '实施计划'})).toBeInTheDocument()
    expect(screen.getByText('第一步')).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '批准并自动接受编辑'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '批准并逐项审批'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '继续规划'})).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: '批准并自动接受编辑'}))
    expect(onRespondApproval).toHaveBeenCalledWith('plan-1', 'plan-approve-auto')
  })

  it('计划审批提交逐项审批与继续规划决策', () => {
    const onRespondApproval = vi.fn()
    const view = renderView({
      onRespondApproval,
      chat: chatState([{
        id: 'plan-1', kind: 'approval',
        request: {
          requestId: 'plan-1', kind: 'plan', title: '计划审批', plan: '# 计划',
          options: ['plan-approve-auto', 'plan-approve-manual', 'plan-continue'],
        },
      }]),
    })
    fireEvent.click(screen.getByRole('button', {name: '批准并逐项审批'}))
    expect(onRespondApproval).toHaveBeenCalledWith('plan-1', 'plan-approve-manual')

    view.rerender(cloneElement(view.element, {
      onRespondApproval,
      chat: chatState([{
        id: 'plan-2', kind: 'approval',
        request: {
          requestId: 'plan-2', kind: 'plan', title: '计划审批', plan: '# 计划',
          options: ['plan-approve-auto', 'plan-approve-manual', 'plan-continue'],
        },
      }]),
    }))
    fireEvent.click(screen.getByRole('button', {name: '继续规划'}))
    expect(onRespondApproval).toHaveBeenCalledWith('plan-2', 'plan-continue')
  })

  it('计划正文缺失时显示提示和原始输入', () => {
    renderView({chat: chatState([{
      id: 'plan-1', kind: 'approval',
      request: {
        requestId: 'plan-1', kind: 'plan', title: '计划审批',
        input: {note: '原始计划输入'},
        options: ['plan-approve-auto', 'plan-approve-manual', 'plan-continue'],
      },
    }])})
    expect(screen.getByText('未提供计划正文，以下为原始输入。')).toBeInTheDocument()
    expect(screen.getByText(/原始计划输入/)).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '继续规划'})).toBeInTheDocument()
  })

  it('Codex 权限申请与文件审批展示详情', () => {
    renderView({chat: chatState([
      {id: 'a1', kind: 'approval', request: {
        requestId: 'a1', kind: 'permissions', title: '申请权限', description: '需要访问网络', cwd: '/work',
        permissions: {fileSystem: {write: ['/tmp']}, network: {enabled: true}},
        options: ['allow-once', 'allow-session', 'deny', 'deny-interrupt'],
      }},
      {id: 'a2', kind: 'approval', request: {
        requestId: 'a2', kind: 'file-change', title: '修改文件', description: '需要写入源码', grantRoot: '/work',
        options: ['allow-once', 'allow-session', 'deny', 'deny-interrupt'],
      }},
    ])})
    expect(screen.getAllByText('/work')).toHaveLength(2)
    expect(screen.getByText(/\"enabled\": true/)).toBeInTheDocument()
    expect(screen.getByText(/\/tmp/)).toBeInTheDocument()
    expect(screen.getByText('授权根目录')).toBeInTheDocument()
  })

  it('permission_denied 提示卡片不显示重试按钮', () => {
    renderView({chat: chatState([{
      id: 'notice-0', kind: 'notice',
      notice: {
        kind: 'permission-denied', level: 'warning', text: '权限被拒绝：Bash',
        details: '原因：deny 规则禁止\n决定来源：rule', toolUseId: 'tool-1',
      },
    }])})
    expect(screen.getByText('权限被拒绝：Bash')).toBeInTheDocument()
    expect(screen.getByText(/决定来源：rule/)).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: /重试/})).not.toBeInTheDocument()
  })

  it('permission_denied 字段缺失时显示兜底提示', () => {
    renderView({chat: chatState([{
      id: 'notice-0', kind: 'notice',
      notice: {kind: 'permission-denied', level: 'warning', text: '权限被拒绝'},
    }])})
    expect(screen.getByText('权限被拒绝')).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: /重试/})).not.toBeInTheDocument()
  })
})

describe('AgentChatView 文件还原、MCP 与 Codex 控制', () => {
  const rewindResult = {canRewind: true, filesChanged: ['/work/a.go'], insertions: 2, deletions: 1, skippedLinks: 1}

  it('删除消息勾选还原文件时先还原再截断', async () => {
    const onRewindFiles = vi.fn().mockResolvedValue(rewindResult)
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 1, adjustedForTurnBoundary: false})
    renderView({
      onPlanTruncate,
      onTruncateMessage,
      onRewindFiles,
      chat: chatState([{id: 'u1', kind: 'user', text: '要删除的消息'}]),
    })
    fireEvent.click(screen.getByText('要删除的消息'))
    fireEvent.click(screen.getByRole('button', {name: '删除消息'}))
    const dialog = await screen.findByRole('dialog')
    const checkbox = within(dialog).getByRole('checkbox', {name: '同时还原文件改动'})
    expect(checkbox).not.toBeChecked()
    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()
    fireEvent.click(within(dialog).getByRole('button', {name: '删除'}))
    await waitFor(() => expect(onTruncateMessage).toHaveBeenCalledWith('u1'))
    expect(onRewindFiles).toHaveBeenCalledWith('u1')
    expect(onRewindFiles.mock.invocationCallOrder[0]).toBeLessThan(onTruncateMessage.mock.invocationCallOrder[0])
  })

  it('不勾选还原时只截断对话', async () => {
    const onRewindFiles = vi.fn().mockResolvedValue(rewindResult)
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 1, adjustedForTurnBoundary: false})
    renderView({
      onPlanTruncate,
      onTruncateMessage,
      onRewindFiles,
      chat: chatState([{id: 'u1', kind: 'user', text: '要删除的消息'}]),
    })
    fireEvent.click(screen.getByText('要删除的消息'))
    fireEvent.click(screen.getByRole('button', {name: '删除消息'}))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', {name: '删除'}))
    await waitFor(() => expect(onTruncateMessage).toHaveBeenCalledWith('u1'))
    expect(onRewindFiles).not.toHaveBeenCalled()
  })

  it('还原失败时中止截断并保留确认框显示错误', async () => {
    const onRewindFiles = vi.fn().mockRejectedValue(new Error('这条消息没有可用的文件检查点'))
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 1, adjustedForTurnBoundary: false})
    renderView({
      onPlanTruncate,
      onTruncateMessage,
      onRewindFiles,
      chat: chatState([{id: 'u1', kind: 'user', text: '要删除的消息'}]),
    })
    fireEvent.click(screen.getByText('要删除的消息'))
    fireEvent.click(screen.getByRole('button', {name: '删除消息'}))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('checkbox', {name: '同时还原文件改动'}))
    fireEvent.click(within(dialog).getByRole('button', {name: '删除'}))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('还原文件失败：这条消息没有可用的文件检查点')
    expect(onTruncateMessage).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('Codex 会话禁用还原选项并说明原因，只读会话不提供编辑删除操作', async () => {
    const view = renderView({
      session: session({agent: 'codex'}),
      onRewindFiles: vi.fn().mockResolvedValue(rewindResult),
      chat: chatState([{id: 'u1', kind: 'user', text: '消息'}]),
    })
    fireEvent.click(screen.getByText('消息'))
    fireEvent.click(screen.getByRole('button', {name: '删除消息'}))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('checkbox', {name: '同时还原文件改动'})).toBeDisabled()
    expect(within(dialog).getByText('Codex 会话不支持还原文件改动。')).toBeInTheDocument()
    view.unmount()

    renderView({
      session: session({readOnly: true}),
      chat: chatState([{id: 'u1', kind: 'user', text: '只读消息'}]),
    })
    fireEvent.click(screen.getByText('只读消息'))
    expect(screen.queryByRole('button', {name: '删除消息'})).not.toBeInTheDocument()
    expect(screen.queryByTestId('agent-rewind-unavailable')).not.toBeInTheDocument()
  })

  it('Claude 实时会话编辑最后一条消息也弹出确认框并可还原', async () => {
    const onRewindFiles = vi.fn().mockResolvedValue(rewindResult)
    const onPlanTruncate = vi.fn().mockResolvedValue({deleteCount: 1, adjustedForTurnBoundary: false})
    const onTruncateMessage = vi.fn().mockResolvedValue(true)
    const onResendEditedMessage = vi.fn().mockResolvedValue(true)
    renderView({
      onRewindFiles,
      onPlanTruncate,
      onTruncateMessage,
      onResendEditedMessage,
      chat: chatState([{id: 'u1', kind: 'user', text: '旧内容'}]),
    })
    fireEvent.click(screen.getByText('旧内容'))
    fireEvent.click(screen.getByRole('button', {name: '编辑消息'}))
    fireEvent.change(screen.getByLabelText('编辑用户消息'), {target: {value: '新内容'}})
    fireEvent.click(screen.getByRole('button', {name: '保存并重发'}))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('保存并重新发送？')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('checkbox', {name: '同时还原文件改动'}))
    fireEvent.click(within(dialog).getByRole('button', {name: '保存并重发'}))
    await waitFor(() => expect(onResendEditedMessage).toHaveBeenCalledWith(expect.objectContaining({id: 'u1'}), '新内容'))
    expect(onRewindFiles).toHaveBeenCalledWith('u1')
    expect(onTruncateMessage).toHaveBeenCalledWith('u1')
  })

  it('文件还原成功摘要作为提示卡片显示', () => {
    renderView({chat: chatState([{
      id: 'notice-0', kind: 'notice',
      notice: {
        kind: 'file-rewind', level: 'info',
        text: '已还原文件改动：2 个文件（+3 -1），跳过 1 个链接',
        details: '仅还原主对话中 Write/Edit/NotebookEdit 的改动；Bash 命令和子代理的修改不在还原范围内。',
      },
    }])})
    expect(screen.getByText('已还原文件改动：2 个文件（+3 -1），跳过 1 个链接')).toBeInTheDocument()
    expect(screen.getByText(/仅还原主对话中 Write\/Edit\/NotebookEdit 的改动/)).toBeInTheDocument()
  })

  it('MCP 面板显示服务详情并支持刷新', async () => {
    const onRefreshMCP = vi.fn().mockResolvedValue([{name: 'fs', status: 'failed', toolCount: 0, error: '刷新后错误'}])
    renderView({
      onRefreshMCP,
      session: session({
        mcpServers: [{name: 'fs', status: 'connected', authStatus: 'oAuth', toolCount: 2, error: '旧错误'}],
      }),
    })
    fireEvent.click(screen.getByTestId('agent-mcp-button'))
    expect(await screen.findByTestId('agent-mcp-panel')).toBeInTheDocument()
    expect(screen.getByText('已连接')).toBeInTheDocument()
    expect(screen.getByText('认证：OAuth')).toBeInTheDocument()
    expect(screen.getByText('工具数：2')).toBeInTheDocument()
    expect(screen.getByText('旧错误')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: '刷新 MCP 状态'}))
    await waitFor(() => expect(onRefreshMCP).toHaveBeenCalled())
    expect(await screen.findByText('刷新后错误')).toBeInTheDocument()
    expect(screen.getByText('连接失败')).toBeInTheDocument()
  })

  it('MCP 刷新失败保留旧数据并显示错误，没有服务时隐藏入口', async () => {
    const onRefreshMCP = vi.fn().mockRejectedValue(new Error('网络失败'))
    const view = renderView({
      onRefreshMCP,
      session: session({mcpServers: [{name: 'fs', status: 'connected', toolCount: 1}]}),
    })
    fireEvent.click(screen.getByTestId('agent-mcp-button'))
    fireEvent.click(screen.getByRole('button', {name: '刷新 MCP 状态'}))
    expect(await screen.findByRole('alert')).toHaveTextContent('刷新失败：网络失败')
    expect(screen.getByTestId('agent-mcp-server-fs')).toBeInTheDocument()

    view.rerender(cloneElement(view.element, {session: session({mcpServers: []})}))
    expect(screen.queryByTestId('agent-mcp-button')).not.toBeInTheDocument()
  })

  it('wraps long MCP error text and limits popover height', async () => {
    const longError = `stacktrace/${'a'.repeat(200)}`
    const onRefreshMCP = vi.fn().mockRejectedValue(new Error(longError))
    renderView({
      onRefreshMCP,
      session: session({mcpServers: [{name: 'fs', status: 'failed', error: longError}]}),
    })
    fireEvent.click(screen.getByTestId('agent-mcp-button'))
    const serverCard = await screen.findByTestId('agent-mcp-server-fs')
    expect(within(serverCard).getByText(longError).className).toContain('break-all')
    fireEvent.click(screen.getByRole('button', {name: '刷新 MCP 状态'}))
    const alert = await screen.findByRole('alert')
    expect(alert.className).toContain('break-all')
    const popoverContent = screen.getByTestId('agent-mcp-panel').parentElement
    expect(popoverContent?.className).toContain('max-h-[70vh]')
    expect(popoverContent?.className).toContain('overflow-y-auto')
  })

  it('表单模式 MCP 授权校验必填与类型并提交内容', async () => {
    const onRespondElicitation = vi.fn().mockResolvedValue(true)
    renderView({
      onRespondElicitation,
      chat: chatState([{
        id: 'el-1', kind: 'elicitation',
        elicitation: {
          requestId: 'el-1', serverName: 'demo', message: '请填写信息', mode: 'form',
          schema: {fields: [
            {name: 'name', title: '名称', type: 'string', required: true},
            {name: 'age', title: '年龄', type: 'integer'},
            {name: 'agree', title: '同意', type: 'boolean'},
            {name: 'env', title: '环境', type: 'enum', required: true, options: [{value: 'dev', label: '开发'}, {value: 'prod', label: '生产'}]},
            {name: 'tags', title: '标签', type: 'multiSelect', options: [{value: 'a', label: 'A'}, {value: 'b', label: 'B'}]},
          ]},
        },
      }]),
    })
    expect(screen.getByText('MCP 授权请求')).toBeInTheDocument()
    expect(screen.getByText('请填写信息')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: '接受'}))
    expect(screen.getByRole('alert')).toHaveTextContent('请填写名称')
    expect(onRespondElicitation).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('名称'), {target: {value: 'demo'}})
    fireEvent.change(screen.getByLabelText('环境'), {target: {value: 'prod'}})
    fireEvent.change(screen.getByLabelText('年龄'), {target: {value: '1.5'}})
    fireEvent.click(screen.getByRole('button', {name: '接受'}))
    expect(screen.getByRole('alert')).toHaveTextContent('年龄必须是整数')

    fireEvent.change(screen.getByLabelText('年龄'), {target: {value: '3'}})
    fireEvent.click(screen.getByLabelText('同意'))
    fireEvent.click(screen.getByLabelText('标签 A'))
    fireEvent.click(screen.getByRole('button', {name: '接受'}))
    await waitFor(() => expect(onRespondElicitation).toHaveBeenCalledWith('el-1', 'accept', {
      name: 'demo', age: 3, agree: true, env: 'prod', tags: ['a'],
    }))
    expect(await screen.findByText('已提交：接受')).toBeInTheDocument()
  })

  it('URL 模式 MCP 授权支持打开链接以及接受拒绝取消', async () => {
    const onRespondElicitation = vi.fn().mockResolvedValue(true)
    const view = renderView({
      onRespondElicitation,
      chat: chatState([{
        id: 'el-url', kind: 'elicitation',
        elicitation: {requestId: 'el-url', serverName: 'demo', mode: 'url', message: '请授权', url: 'https://example.com/auth', elicitationId: 'auth-1'},
      }]),
    })
    expect(screen.getByText('https://example.com/auth')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: '打开链接'}))
    expect(runtime.BrowserOpenURL).toHaveBeenCalledWith('https://example.com/auth')
    fireEvent.click(screen.getByRole('button', {name: '拒绝'}))
    await waitFor(() => expect(onRespondElicitation).toHaveBeenCalledWith('el-url', 'decline', undefined))
    view.unmount()

    const second = vi.fn().mockResolvedValue(true)
    renderView({
      onRespondElicitation: second,
      chat: chatState([
        {id: 'el-a', kind: 'elicitation', elicitation: {requestId: 'el-a', mode: 'url', message: 'A', url: 'https://a', elicitationId: 'a'}},
        {id: 'el-b', kind: 'elicitation', elicitation: {requestId: 'el-b', mode: 'unsupported', message: 'B'}},
      ]),
    })
    expect(screen.getAllByTestId(/^agent-elicitation-/).map((item) => item.getAttribute('data-testid'))).toEqual(['agent-elicitation-el-a', 'agent-elicitation-el-b'])
    // 不支持的授权模式不显示接受按钮，仅允许拒绝或取消。
    const cardB = screen.getByTestId('agent-elicitation-el-b')
    expect(within(cardB).queryByRole('button', {name: '接受'})).not.toBeInTheDocument()
    fireEvent.click(within(cardB).getByRole('button', {name: '取消'}))
    await waitFor(() => expect(second).toHaveBeenCalledWith('el-b', 'cancel', undefined))
  })

  it('MCP 授权提交失败时显示错误并允许重试', async () => {
    const onRespondElicitation = vi.fn().mockResolvedValue(false)
    renderView({
      onRespondElicitation,
      chat: chatState([{
        id: 'el-1', kind: 'elicitation',
        elicitation: {requestId: 'el-1', mode: 'url', message: '请授权', url: 'https://example.com'},
      }]),
    })
    fireEvent.click(screen.getByRole('button', {name: '接受'}))
    expect(await screen.findByRole('alert')).toHaveTextContent('提交失败，请重试')
    expect(onRespondElicitation).toHaveBeenCalledWith('el-1', 'accept', undefined)
  })

  it('切换会话后未处理的 MCP 授权请求仍可操作', async () => {
    const onRespondElicitation = vi.fn().mockResolvedValue(true)
    const pendingItem: AgentChatItem = {
      id: 'el-1', kind: 'elicitation',
      elicitation: {requestId: 'el-1', mode: 'url', message: '请授权', url: 'https://example.com'},
    }
    const view = renderView({
      session: session({id: 'session-1'}),
      onRespondElicitation,
      chat: chatState([pendingItem]),
    })
    view.rerender(cloneElement(view.element, {
      session: session({id: 'session-2'}),
      chat: chatState([{id: 'other', kind: 'assistant', text: '另一个会话'}]),
    }))
    expect(screen.queryByTestId('agent-elicitation-el-1')).not.toBeInTheDocument()
    view.rerender(cloneElement(view.element, {
      session: session({id: 'session-1'}),
      chat: chatState([pendingItem]),
    }))
    fireEvent.click(screen.getByRole('button', {name: '接受'}))
    await waitFor(() => expect(onRespondElicitation).toHaveBeenCalledWith('el-1', 'accept', undefined))
  })

  it('/review 打开审查目标对话框并校验后提交', async () => {
    const onStartReview = vi.fn().mockResolvedValue(true)
    renderView({session: session({agent: 'codex'}), onStartReview})
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.change(input, {target: {value: '/review '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('代码审查')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByLabelText('基准分支'))
    fireEvent.click(within(dialog).getByRole('button', {name: '开始审查'}))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('请填写基准分支')
    expect(onStartReview).not.toHaveBeenCalled()
    fireEvent.change(within(dialog).getByLabelText('基准分支名称'), {target: {value: 'main'}})
    fireEvent.click(within(dialog).getByRole('button', {name: '开始审查'}))
    await waitFor(() => expect(onStartReview).toHaveBeenCalledWith({type: 'baseBranch', branch: 'main'}))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('/review 支持提交与自定义目标并显示审查标记', async () => {
    const onStartReview = vi.fn().mockResolvedValue(true)
    const view = renderView({session: session({agent: 'codex'}), onStartReview})
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.change(input, {target: {value: '/review '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    let dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByLabelText('提交'))
    fireEvent.change(within(dialog).getByLabelText('提交 SHA'), {target: {value: 'abc123'}})
    fireEvent.click(within(dialog).getByRole('button', {name: '开始审查'}))
    await waitFor(() => expect(onStartReview).toHaveBeenCalledWith({type: 'commit', sha: 'abc123'}))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.change(input, {target: {value: '/review '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByLabelText('自定义说明'))
    fireEvent.change(within(dialog).getByLabelText('自定义审查说明'), {target: {value: '检查错误处理'}})
    fireEvent.click(within(dialog).getByRole('button', {name: '开始审查'}))
    await waitFor(() => expect(onStartReview).toHaveBeenCalledWith({type: 'custom', instructions: '检查错误处理'}))
    view.rerender(cloneElement(view.element, {chat: chatState([{
      id: 'review-1', kind: 'notice',
      notice: {kind: 'review', level: 'info', text: '开始代码审查', details: '未提交变更'},
    }])}))
    expect(screen.getByTestId('agent-review-review-1')).toHaveTextContent('开始代码审查（未提交变更）')
  })

  it('会话目标面板显示目标、状态和用量，无目标时隐藏', () => {
    const view = renderView({
      session: session({
        agent: 'codex',
        goal: {objective: '完成重构', status: 'active', tokensUsed: 120, tokenBudget: 5000, timeUsedSeconds: 65},
      }),
    })
    expect(screen.getByTestId('agent-goal-panel')).toBeInTheDocument()
    expect(screen.getByTestId('agent-goal-objective')).toHaveTextContent('完成重构')
    expect(screen.getByText('进行中')).toBeInTheDocument()
    expect(screen.getByTestId('agent-goal-tokens')).toHaveTextContent('120 / 5000 tokens')
    expect(screen.getByTestId('agent-goal-time')).toHaveTextContent('耗时 1 分 5 秒')

    view.rerender(cloneElement(view.element, {session: session({agent: 'codex'})}))
    expect(screen.queryByTestId('agent-goal-panel')).not.toBeInTheDocument()
  })

  it('/goal 设置、清除和查看目标', async () => {
    const onSetGoal = vi.fn().mockResolvedValue(true)
    const onClearGoal = vi.fn().mockResolvedValue(true)
    const view = renderView({session: session({agent: 'codex'}), onSetGoal, onClearGoal})
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.change(input, {target: {value: '/goal 完成重构'}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    await waitFor(() => expect(onSetGoal).toHaveBeenCalledWith('完成重构'))
    fireEvent.change(input, {target: {value: '/goal clear'}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    await waitFor(() => expect(onClearGoal).toHaveBeenCalled())

    view.rerender(cloneElement(view.element, {session: session({agent: 'codex', goal: {objective: '目标A', status: 'paused'}})}))
    fireEvent.change(input, {target: {value: '/goal '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    expect(await screen.findByTestId('agent-composer-notice')).toHaveTextContent('当前目标：目标A（已暂停）')
  })

  it('/rename、/archive、/delete 命令和二次确认', async () => {
    const onRenameChat = vi.fn().mockResolvedValue(true)
    const onArchiveChat = vi.fn().mockResolvedValue(true)
    const onDeleteChat = vi.fn().mockResolvedValue(true)
    renderView({session: session({agent: 'codex'}), onRenameChat, onArchiveChat, onDeleteChat})
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.change(input, {target: {value: '/rename 新名称'}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    await waitFor(() => expect(onRenameChat).toHaveBeenCalledWith('新名称'))
    fireEvent.change(input, {target: {value: '/rename '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    expect(await screen.findByTestId('agent-composer-notice')).toHaveTextContent('用法：/rename 新名称')

    fireEvent.change(input, {target: {value: '/archive '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('归档当前会话？')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', {name: '取消'}))
    expect(onArchiveChat).not.toHaveBeenCalled()
    fireEvent.change(input, {target: {value: '/archive '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', {name: '归档'}))
    await waitFor(() => expect(onArchiveChat).toHaveBeenCalled())

    fireEvent.change(input, {target: {value: '/delete '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('删除当前会话？')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', {name: '继续删除'}))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('再次确认删除？')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', {name: '取消'}))
    expect(onDeleteChat).not.toHaveBeenCalled()
    fireEvent.change(input, {target: {value: '/delete '}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', {name: '继续删除'}))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', {name: '确认删除'}))
    await waitFor(() => expect(onDeleteChat).toHaveBeenCalled())
  })

  it('命令面板显示压缩说明、审查、重命名、归档、删除和目标入口', async () => {
    const user = userEvent.setup()
    const view = renderView({session: session({agent: 'codex', commands: []})})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/')
    for (const name of ['/compact', '/review', '/rename', '/archive', '/delete', '/goal']) {
      expect(screen.getByText(name)).toBeInTheDocument()
    }
    view.unmount()

    const claude = renderView({session: session({commands: []})})
    await user.type(screen.getByLabelText('代理聊天输入框'), '/')
    expect(screen.getByText('/compact')).toBeInTheDocument()
    expect(screen.queryByText('/review')).not.toBeInTheDocument()
    claude.unmount()
  })

  it('Claude 支持带说明压缩，Codex 带说明时提示将忽略', async () => {
    const onCompact = vi.fn()
    const claude = renderView({onCompact})
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.change(input, {target: {value: '/compact 保留接口设计'}})
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    expect(onCompact).toHaveBeenCalledWith('保留接口设计')
    claude.unmount()

    const codexCompact = vi.fn()
    renderView({session: session({agent: 'codex'}), onCompact: codexCompact})
    const codexInput = screen.getByLabelText('代理聊天输入框')
    fireEvent.change(codexInput, {target: {value: '/compact 保留接口设计'}})
    fireEvent.keyDown(codexInput, {key: 'Enter', code: 'Enter'})
    expect(codexCompact).toHaveBeenCalledWith('保留接口设计')
    expect(screen.getByTestId('agent-composer-notice')).toHaveTextContent('Codex 不支持压缩说明，将忽略说明并执行普通压缩')
  })

  it('技能列表更新后命令面板显示刷新后的技能', async () => {
    const user = userEvent.setup()
    const view = renderView({session: session({agent: 'codex', commands: [], skills: []})})
    view.rerender(cloneElement(view.element, {
      session: session({agent: 'codex', commands: [], skills: [{name: 'fresh-skill', description: '新技能'}]}),
    }))
    await user.type(screen.getByLabelText('代理聊天输入框'), '/fresh')
    expect(screen.getByText('/fresh-skill')).toBeInTheDocument()
  })

  describe('本地文件链接', () => {
    const imageLink: AgentFileLink = {kind: 'image', name: '截图.png', path: '截图.png', url: '/agent-task-files/task-1/%E6%88%AA%E5%9B%BE.png', size: 1234}
    const htmlLink: AgentFileLink = {kind: 'html', name: 'demo.html', path: 'demo.html', url: '/agent-task-files/task-1/demo.html', size: 2048}
    const fileLink: AgentFileLink = {kind: 'file', name: '报告.pdf', path: '报告.pdf', url: '/agent-task-files/task-1/%E6%8A%A5%E5%91%8A.pdf', size: 4096}

    it('识别本地路径并过滤危险协议，外部链接保持原行为', async () => {
      const resolveAgentFileLink = vi.fn(async (_taskId: string, target: string) => ({...fileLink, name: target}))
      renderView({
        chat: chatState([{id: 'a1', kind: 'assistant', text: '[绝对](/tmp/a.txt) [文件](file:///tmp/b.txt) [Windows](<C:\\tmp\\c.txt>) ![图](<my file.png>) [危险](javascript:alert(1)) [数据](data:text/html,hi) [外链](https://example.com)'}]),
        resolveAgentFileLink,
      })
      await waitFor(() => expect(resolveAgentFileLink).toHaveBeenCalledWith('task-1', '/tmp/a.txt'))
      expect(resolveAgentFileLink.mock.calls.map((call) => call[1])).toEqual(expect.arrayContaining(['/tmp/a.txt', 'file:///tmp/b.txt', 'C:\\tmp\\c.txt', 'my file.png']))
      expect(screen.queryByRole('link', {name: '危险'})).not.toBeInTheDocument()
      expect(screen.queryByRole('link', {name: '数据'})).not.toBeInTheDocument()
      const external = screen.getByRole('link', {name: '外链'})
      fireEvent.click(external)
      expect(runtime.BrowserOpenURL).toHaveBeenCalledWith('https://example.com')
    })

    it('流式输出期间不解析本地文件链接，完成后才解析', async () => {
      const resolveAgentFileLink = vi.fn(async () => fileLink)
      const view = renderView({
        chat: chatState([{id: 'a1', kind: 'assistant', text: '[报告](报告.pdf)', streaming: true}]),
        resolveAgentFileLink,
      })
      expect(screen.getByRole('link', {name: '报告'})).toBeInTheDocument()
      expect(resolveAgentFileLink).not.toHaveBeenCalled()
      view.rerender(cloneElement(view.element, {
        chat: chatState([{id: 'a1', kind: 'assistant', text: '[报告](报告.pdf)', streaming: false}]),
      }))
      await waitFor(() => expect(resolveAgentFileLink).toHaveBeenCalledWith('task-1', '报告.pdf'))
    })

    it('本地图片内嵌显示、点击复用图片放大弹层，加载失败退回原链接', async () => {
      const resolveAgentFileLink = vi.fn(async () => imageLink)
      renderView({
        chat: chatState([{id: 'a1', kind: 'assistant', text: '![截图](截图.png)'}]),
        resolveAgentFileLink,
      })
      const image = await screen.findByRole('img', {name: '截图'})
      expect(image).toHaveAttribute('src', imageLink.url)
      expect(image).toHaveAttribute('loading', 'lazy')
      fireEvent.click(image)
      expect(screen.getByTestId('agent-image-lightbox')).toBeInTheDocument()
      fireEvent.click(screen.getByLabelText('关闭图片预览'))
      expect(screen.queryByTestId('agent-image-lightbox')).not.toBeInTheDocument()
      fireEvent.error(image)
      expect(screen.getByRole('link', {name: '截图'})).toBeInTheDocument()
    })

    it('本地 HTML 使用隔离 sandbox iframe，支持放大关闭与失败重试', async () => {
      const resolveAgentFileLink = vi.fn(async () => htmlLink)
      renderView({
        chat: chatState([{id: 'a1', kind: 'assistant', text: '[页面](demo.html)'}]),
        resolveAgentFileLink,
      })
      const frame = await screen.findByTitle('页面预览 demo.html')
      expect(frame).toHaveAttribute('src', htmlLink.url)
      expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-popups allow-modals')
      expect(frame.getAttribute('referrerpolicy')).toBe('unsafe-url')
      expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
      fireEvent.click(screen.getByRole('button', {name: /放大/}))
      expect(screen.getByTestId('agent-html-lightbox')).toBeInTheDocument()
      fireEvent.click(screen.getByLabelText('关闭页面预览'))
      expect(screen.queryByTestId('agent-html-lightbox')).not.toBeInTheDocument()
      fireEvent.error(screen.getByTitle('页面预览 demo.html'))
      expect(screen.getByText('页面无法预览')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', {name: '重试'}))
      expect(screen.getByTitle('页面预览 demo.html')).toBeInTheDocument()
    })

    it('其他本地文件点击触发另存为，展示成功与失败提示', async () => {
      const resolveAgentFileLink = vi.fn(async () => fileLink)
      const saveAgentFile = vi.fn().mockResolvedValueOnce('/home/demo/报告.pdf').mockRejectedValueOnce(new Error('磁盘已满'))
      renderView({
        chat: chatState([{id: 'a1', kind: 'assistant', text: '[报告](报告.pdf)'}]),
        resolveAgentFileLink,
        saveAgentFile,
      })
      const link = await screen.findByRole('link', {name: '报告'})
      fireEvent.click(link)
      await waitFor(() => expect(screen.getByTestId('agent-file-notice')).toHaveTextContent('已保存文件：/home/demo/报告.pdf'))
      fireEvent.click(screen.getByRole('link', {name: '报告'}))
      await waitFor(() => expect(screen.getByTestId('agent-file-notice')).toHaveTextContent('保存文件失败：磁盘已满'))
    })

    it('另存为取消不显示失败提示，重复渲染复用解析结果且不可见时不加载', async () => {
      let observerCallback: IntersectionObserverCallback | undefined
      class MockIntersectionObserver {
        constructor(callback: IntersectionObserverCallback) { observerCallback = callback }
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
      const resolveAgentFileLink = vi.fn(async () => fileLink)
      const saveAgentFile = vi.fn().mockResolvedValue('')
      const view = renderView({
        chat: chatState([{id: 'a1', kind: 'assistant', text: '[报告](报告.pdf)'}]),
        resolveAgentFileLink,
        saveAgentFile,
      })
      expect(resolveAgentFileLink).not.toHaveBeenCalled()
      act(() => {
        observerCallback?.([{isIntersecting: true} as IntersectionObserverEntry], {} as IntersectionObserver)
      })
      const link = await screen.findByRole('link', {name: '报告'})
      expect(resolveAgentFileLink).toHaveBeenCalledTimes(1)
      fireEvent.click(link)
      await waitFor(() => expect(saveAgentFile).toHaveBeenCalledWith('task-1', '报告.pdf'))
      expect(screen.queryByTestId('agent-file-notice')).not.toBeInTheDocument()
      view.rerender(cloneElement(view.element, {
        chat: chatState([{id: 'a1', kind: 'assistant', text: '[报告](报告.pdf)'}]),
      }))
      expect(resolveAgentFileLink).toHaveBeenCalledTimes(1)
      vi.unstubAllGlobals()
    })
  })
})
