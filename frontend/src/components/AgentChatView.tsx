import {createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import ReactMarkdown, {type Components} from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {AlertCircle, Bell, Bot, ChevronDown, ChevronRight, ClipboardCopy, Copy, FileText, History, Image as ImageIcon, ListPlus, MessageSquarePlus, Paperclip, Pencil, Puzzle, RotateCcw, Send, Sparkles, Square, TextCursorInput, Trash2, X} from 'lucide-react'
import {copyTextToClipboard, openExternalURL, readTextFromClipboard, subscribeFilePathDrop} from '../platform'
import {api} from '../api'
import {agentFileMarkdownUrlTransform, isLocalAgentFileTarget, normalizeLocalAgentFileTarget} from '../agent-file-links'

import type {AgentAttachment, AgentAttachmentPathCheck, AgentChatItem, AgentChatState, AgentCommand, AgentElicitationData, AgentElicitationField, AgentFileLink, AgentFileRewindResult, AgentGoal, AgentHistorySummary, AgentInputPart, AgentMCPServer, AgentPlan, AgentQuestionAnswer, AgentRateLimit, AgentRequestError, AgentReviewTarget, AgentSessionRecord, AgentSideQuestionEntry, AgentSkill, AgentTaskEntry, AgentToolImage, AgentTruncatePlan, AgentUsage, QueuedAgentMessage} from '../agent-chat'
import {agentAppCommands, agentFeatureSupported, agentHandlesAppCommand, agentKindLabel, agentLimitLabel, agentModelEffortLevels, agentPermissionModeLabel, agentPermissionModeOptions} from '../agent-chat'
import type {AgentTimelineEntry, AgentTimelineStep, AgentTimelineStepDetail, AgentTimelineStepsSummary, AgentTimelineTurn, AgentTimelineWatch} from '../agent-timeline'
import {timelineEntriesToViewEntries, timelineEntryToChatItem, timelineTurnsItems} from '../agent-timeline'
import type {AgentChatDisplayStyle, AgentChatPermissionMode, TerminalNoteTemplate} from '../types'
import {PrivilegeCard} from './PrivilegeCard'
import {AgentSelectionActions} from './AgentSelectionActions'
import {AgentCompactAvatar, type AgentCompactAvatarMood} from './AgentCompactAvatar'
import {composeQuotedMessage} from '../agent-selection-actions'
import {usePrefersReducedMotion} from '../motion'
import {parseAgentSystemNotification} from '../agent-notification'
import {toolExecutionSummary} from '../agent-thinking-tools'
import {defaultTerminalNoteTemplate, formatTerminalNotes, type TerminalNote} from '../terminal-notes'
import {
  Button as SnapButton,
  Checkbox as SnapCheckbox,
  Dialog as SnapDialog,
  DialogContent as SnapDialogContent,
  DialogDescription as SnapDialogDescription,
  DialogFooter as SnapDialogFooter,
  DialogHeader as SnapDialogHeader,
  DialogTitle as SnapDialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  IconButton,
  Popover as SnapPopover,
  PopoverContent as SnapPopoverContent,
  PopoverTrigger as SnapPopoverTrigger,
  Textarea as SnapTextarea,
  cn,
} from './ui'

const HISTORY_LOAD_THRESHOLD = 80

type UserMessageEditState = {
  message: AgentChatItem
  text: string
  submitting: boolean
  truncated: boolean
  error?: string
}

type UserMessageConfirmAction = {
  action: 'edit' | 'delete'
  message: AgentChatItem
  plan: AgentTruncatePlan
  editText?: string
}

type UserMessageHandlers = {
  onSelect(item: AgentChatItem): void
  onEdit(item: AgentChatItem): void
  onDelete(item: AgentChatItem): void
  onOpenImage(attachment: AgentAttachment): void
  onEditTextChange(text: string): void
  onCancelEdit(): void
  onSubmitEdit(): void
}

export interface AgentChatViewProps {
  session: AgentSessionRecord
  chat: AgentChatState
  displayStyle?: AgentChatDisplayStyle
  queuedMessages: QueuedAgentMessage[]
  onSend(parts: AgentInputPart[], text: string, attachments: AgentAttachment[]): void
  onQueue(parts: AgentInputPart[], text: string, attachments: AgentAttachment[]): void
  onEditQueued(messageID: string, text: string): void
  onRemoveQueued(messageID: string): void
  onSteerQueued(messageID: string): void
  onStop(): void
  onNewSession(): void
  onClose(): void
  onSetMode(mode: AgentChatPermissionMode): void
  onRespondApproval(requestId: string, decision: string): void
  onAnswerQuestion(requestId: string, answers: AgentQuestionAnswer[]): void
  onRespondPrivilege?(requestId: string, password: string, cancelled: boolean): Promise<void>
  taskTitle?: string
  onSelectAttachments(): Promise<AgentAttachment[]>
  onAddAttachmentPaths(paths: string[]): Promise<AgentAttachment[]>
  onAddAttachmentData(name: string, mediaType: string, data: string): Promise<AgentAttachment[]>
  onRemoveAttachment(attachmentId: string): void
  onCompact(instruction?: string): void
  onRewindFiles?(messageID: string): Promise<AgentFileRewindResult>
  resolveAgentFileLink?(taskId: string, target: string): Promise<AgentFileLink>
  saveAgentFile?(taskId: string, target: string): Promise<string>
  onRefreshMCP?(): Promise<AgentMCPServer[]>
  onRespondElicitation?(requestId: string, action: string, content?: Record<string, unknown>): Promise<boolean> | boolean
  onStartReview?(target: AgentReviewTarget): Promise<boolean> | boolean
  onRenameChat?(name: string): Promise<boolean> | boolean
  onArchiveChat?(): Promise<boolean> | boolean
  onDeleteChat?(): Promise<boolean> | boolean
  onSetGoal?(objective: string): Promise<boolean> | boolean
  onClearGoal?(): Promise<boolean> | boolean
  onSetModel(model: string): void
  onSetEffort?(effort: string): void
  externalSessions: AgentHistorySummary[]
  externalSessionsLoading: boolean
  externalSessionsError?: string
  onLoadExternalSessions(): void
  onRestoreExternalSession(session: AgentHistorySummary): void
  historyHasMore?: boolean
  historyLoading?: boolean
  onLoadOlderHistory?(): void
  onRetryRestore?(): void
  focusRequest?: number
  onCheckAttachmentPaths(paths: string[]): Promise<AgentAttachmentPathCheck[]>
  onClearChat(): void
  onRetryLastMessage(): void
  onPlanTruncate?(messageID: string): Promise<AgentTruncatePlan | undefined>
  onTruncateMessage?(messageID: string): Promise<boolean>
  onValidateMessageAttachments?(attachmentIDs: string[]): Promise<boolean>
  onResendEditedMessage?(message: AgentChatItem, text: string): Promise<boolean>
  notes?: TerminalNote[]
  noteTemplate?: TerminalNoteTemplate
  clearNotesAfterAction?: boolean
  onAddNote?(note: TerminalNote): void
  onClearNotes?(): void
  onClearNotesAfterActionChange?(clearAfterAction: boolean): void
  visible?: boolean
  sideQuestions?: AgentSideQuestionEntry[]
  sideQuestionOpen?: boolean
  onOpenSideQuestion?(): void
  onCloseSideQuestion?(): void
  onAskSideQuestion?(question: string): void
  onConfirmSideQuestion?(entry: AgentSideQuestionEntry): void
  onDeleteSideQuestion?(entryID: string): void
  onClearSideQuestions?(): void
  onFork?(prompt: string): void
  onStopTask?(backgroundTaskID: string): Promise<void> | void
  onLoadTurnSteps?(turnId: string, cursor?: string): void
  onLoadStepDetail?(stepId: string, turnId: string): void
  onLoadTurnFileChanges?(turnId: string): void
  onSetDetailWatch?(watch: AgentTimelineWatch): void
}

function AgentChatViewImpl({
  session,
  chat,
  displayStyle = 'detailed',
  queuedMessages,
  onSend,
  onQueue,
  onEditQueued,
  onRemoveQueued,
  onSteerQueued,
  onStop,
  onNewSession,
  onClose,
  onSetMode,
  onRespondApproval,
  onAnswerQuestion,
  onRespondPrivilege = async () => {},
  taskTitle,
  onSelectAttachments,
  onAddAttachmentPaths,
  onAddAttachmentData,
  onRemoveAttachment,
  onCompact,
  onRewindFiles,
  resolveAgentFileLink,
  saveAgentFile: saveAgentFileProp,
  onRefreshMCP,
  onRespondElicitation = async () => false,
  onStartReview = async () => false,
  onRenameChat = async () => false,
  onArchiveChat = async () => false,
  onDeleteChat = async () => false,
  onSetGoal = async () => false,
  onClearGoal = async () => false,
  onSetModel,
  onSetEffort,
  externalSessions,
  externalSessionsLoading,
  externalSessionsError,
  onLoadExternalSessions,
  onRestoreExternalSession,
  historyHasMore = false,
  historyLoading = false,
  onLoadOlderHistory = () => {},
  onRetryRestore,
  focusRequest = 0,
  onCheckAttachmentPaths,
  onClearChat,
  onRetryLastMessage,
  onPlanTruncate = async () => undefined,
  onTruncateMessage = async () => false,
  onValidateMessageAttachments = async () => true,
  onResendEditedMessage = async () => false,
  notes = [],
  noteTemplate = defaultTerminalNoteTemplate,
  clearNotesAfterAction = true,
  onAddNote = () => {},
  onClearNotes = () => {},
  onClearNotesAfterActionChange = () => {},
  visible = true,
  sideQuestions = [],
  sideQuestionOpen = false,
  onOpenSideQuestion = () => {},
  onCloseSideQuestion = () => {},
  onAskSideQuestion = () => {},
  onConfirmSideQuestion = () => {},
  onDeleteSideQuestion = () => {},
  onClearSideQuestions = () => {},
  onFork = () => {},
  onStopTask,
  onLoadTurnSteps = () => {},
  onLoadStepDetail = () => {},
  onLoadTurnFileChanges = () => {},
  onSetDetailWatch = () => {},
}: AgentChatViewProps) {
  const [showJump, setShowJump] = useState(false)
  const [effortPreview, setEffortPreview] = useState<string | undefined>()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<AgentComposerHandle | null>(null)
  const prependRef = useRef<{height: number; top: number} | null>(null)
  const atBottomRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const historyRequestRef = useRef(false)
  const [notesPanelOpen, setNotesPanelOpen] = useState(false)
  const [clearSideQuestionsDialogOpen, setClearSideQuestionsDialogOpen] = useState(false)
  const [usageRefreshing, setUsageRefreshing] = useState(false)
  const [stoppingTaskIDs, setStoppingTaskIDs] = useState<Record<string, boolean>>({})
  const stopBackgroundTask = (backgroundTaskID: string) => {
    if (!onStopTask || stoppingTaskIDs[backgroundTaskID]) {
      return
    }
    setStoppingTaskIDs((current) => ({...current, [backgroundTaskID]: true}))
    Promise.resolve(onStopTask(backgroundTaskID)).catch(() => {}).finally(() => {
      setStoppingTaskIDs((current) => {
        const next = {...current}
        delete next[backgroundTaskID]
        return next
      })
    })
  }
  const usage = session.usage
  const usagePercent = usageContextPercentage(usage)
  const hasUsage = Boolean(usage && (usage.contextUsed !== undefined || usage.contextMax !== undefined || usagePercent !== undefined || usage.last || usage.total || usage.costUsd !== undefined || usage.turns !== undefined || (usage.limits?.length ?? 0) > 0))
  const usageContextSignature = `${usage?.contextUsed ?? ''}:${usage?.contextMax ?? ''}:${usage?.contextPercentage ?? ''}:${usage?.categories?.length ?? 0}`
  const canRefreshUsage = agentFeatureSupported(session.agent, 'refreshUsage') && session.state === 'idle' && !session.readOnly && !usageRefreshing
  const refreshUsage = () => {
    if (!canRefreshUsage) {
      return
    }
    setUsageRefreshing(true)
    onSend([{type: 'text', text: '/context'}], '/context', [])
  }
  useEffect(() => {
    setUsageRefreshing(false)
  }, [usageContextSignature, session.id])
  useEffect(() => {
    if (session.status === 'error') {
      setUsageRefreshing(false)
    }
  }, [session.status])
  useEffect(() => {
    if (!usageRefreshing) {
      return
    }
    const timer = window.setTimeout(() => setUsageRefreshing(false), 45000)
    return () => window.clearTimeout(timer)
  }, [usageRefreshing])
  const [selectionNote, setSelectionNote] = useState<{original: string; left: number; top: number}>()
  const [noteDialogOpen, setNoteDialogOpen] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [quotedSelection, setQuotedSelection] = useState<string>()
  const [actionMessageID, setActionMessageID] = useState<string>()
  const [editingMessage, setEditingMessage] = useState<UserMessageEditState>()
  const [confirmMessageAction, setConfirmMessageAction] = useState<UserMessageConfirmAction>()
  const [rewindFilesChecked, setRewindFilesChecked] = useState(false)
  const [rewindSubmitting, setRewindSubmitting] = useState(false)
  const [confirmError, setConfirmError] = useState<string>()
  const [mcpRefreshing, setMcpRefreshing] = useState(false)
  const [mcpError, setMcpError] = useState<string>()
  const [mcpOverride, setMcpOverride] = useState<AgentMCPServer[]>()
  const [actionLoadingID, setActionLoadingID] = useState<string>()
  useEffect(() => {
    setRewindFilesChecked(false)
    setConfirmError(undefined)
    setRewindSubmitting(false)
  }, [confirmMessageAction?.action, confirmMessageAction?.message.id])
  const mcpServers = mcpOverride ?? session.mcpServers ?? []
  useEffect(() => {
    setMcpOverride(undefined)
    setMcpError(undefined)
  }, [session.id, session.mcpServers])
  const refreshMCP = async () => {
    if (!onRefreshMCP || mcpRefreshing) {
      return
    }
    setMcpRefreshing(true)
    setMcpError(undefined)
    try {
      const updated = await onRefreshMCP()
      if (Array.isArray(updated)) {
        setMcpOverride(updated)
      }
    } catch (error) {
      setMcpError(viewErrorMessage(error))
    } finally {
      setMcpRefreshing(false)
    }
  }
  const [zoomedImage, setZoomedImage] = useState<{src: string; name: string}>()
  const [fileNotice, setFileNotice] = useState<string>()
  const [modeNextTurnNoticeVersion, setModeNextTurnNoticeVersion] = useState(0)
  useEffect(() => {
    setModeNextTurnNoticeVersion(0)
  }, [session.id])
  useEffect(() => {
    if (!modeNextTurnNoticeVersion) {
      return
    }
    const timer = window.setTimeout(() => setModeNextTurnNoticeVersion(0), 8000)
    return () => window.clearTimeout(timer)
  }, [modeNextTurnNoticeVersion])
  const fileLinkCacheRef = useRef(new Map<string, AgentFileCacheEntry>())
  useEffect(() => {
    fileLinkCacheRef.current.clear()
  }, [session.id, session.taskId])
  useEffect(() => {
    if (!fileNotice) {
      return
    }
    const timer = window.setTimeout(() => setFileNotice(undefined), 8000)
    return () => window.clearTimeout(timer)
  }, [fileNotice])
  const resolveAgentFile = useMemo(
    () => resolveAgentFileLink ?? ((taskId: string, target: string) => api.resolveAgentFileLink(taskId, target)),
    [resolveAgentFileLink],
  )
  const saveAgentFile = useMemo(
    () => saveAgentFileProp ?? ((taskId: string, target: string) => api.saveAgentFile(taskId, target)),
    [saveAgentFileProp],
  )
  const fileMarkdownContext = useMemo<AgentFileMarkdownContextValue>(() => ({
    taskId: session.taskId,
    streaming: false,
    cache: fileLinkCacheRef.current,
    resolveFile: resolveAgentFile,
    saveFile: saveAgentFile,
    onOpenImage: (src: string, name: string) => setZoomedImage({src, name}),
    onNotice: (message: string) => setFileNotice(message),
  }), [session.taskId, resolveAgentFile, saveAgentFile])
  const reducedMotion = usePrefersReducedMotion()
  const timelineTurns = chat.turns ?? []
  const items = useMemo(
    () => timelineTurnsItems(timelineTurns, chat.stepDetails),
    [timelineTurns, chat.stepDetails],
  )
  const entries = useMemo(
    () => displayStyle === 'detailed'
      ? timelineTurns.flatMap((turn) => timelineEntriesToViewEntries(turn.entries ?? [], turn.id, chat.stepDetails ?? {}))
      : [],
    [displayStyle, timelineTurns, chat.stepDetails],
  )
  const [compactExpandedTurns, setCompactExpandedTurns] = useState<Record<string, boolean>>({})
  const [compactExpandedFiles, setCompactExpandedFiles] = useState<Record<string, boolean>>({})
  const [compactExpandedSteps, setCompactExpandedSteps] = useState<Record<string, boolean>>({})
  const [timelineNow, setTimelineNow] = useState(() => Date.now())
  const timelineWatchRef = useRef<{turnIds: Set<string>; stepIds: Set<string>; fileChangeTurnIds: Set<string>}>({
    turnIds: new Set(), stepIds: new Set(), fileChangeTurnIds: new Set(),
  })
  const stepsRefreshSignatureRef = useRef<Record<string, string>>({})
  const syncTimelineWatch = () => {
    onSetDetailWatch({
      turnIds: Array.from(timelineWatchRef.current.turnIds),
      stepIds: Array.from(timelineWatchRef.current.stepIds),
      fileChangeTurnIds: Array.from(timelineWatchRef.current.fileChangeTurnIds),
    })
  }
  useEffect(() => {
    timelineWatchRef.current = {turnIds: new Set(), stepIds: new Set(), fileChangeTurnIds: new Set()}
    stepsRefreshSignatureRef.current = {}
    setCompactExpandedTurns({})
    setCompactExpandedFiles({})
    setCompactExpandedSteps({})
    onSetDetailWatch({})
    return () => {
      timelineWatchRef.current = {turnIds: new Set(), stepIds: new Set(), fileChangeTurnIds: new Set()}
      onSetDetailWatch({})
    }
  }, [session.id])
  const hasRunningTimelineTurn = displayStyle === 'compact'
    && timelineTurns.some((turn) => turn.status === 'running')
  useEffect(() => {
    if (!hasRunningTimelineTurn) {
      return
    }
    const timer = window.setInterval(() => setTimelineNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [hasRunningTimelineTurn])
  // 固定传给消息条目的回调引用，避免上层重渲染导致所有条目 memo 失效。
  const chatHandlersRef = useRef({onRespondApproval, onAnswerQuestion, onRespondElicitation, onRetryLastMessage, onRespondPrivilege})
  chatHandlersRef.current = {onRespondApproval, onAnswerQuestion, onRespondElicitation, onRetryLastMessage, onRespondPrivilege}
  const userMessageHandlersRef = useRef<UserMessageHandlers>({
    onSelect: () => {},
    onEdit: () => {},
    onDelete: () => {},
    onOpenImage: () => {},
    onEditTextChange: () => {},
    onCancelEdit: () => {},
    onSubmitEdit: () => {},
  })
  const chatItemHandlers = useMemo(() => ({
    onRespondApproval: (requestId: string, decision: string) => chatHandlersRef.current.onRespondApproval(requestId, decision),
    onAnswerQuestion: (requestId: string, answers: AgentQuestionAnswer[]) => chatHandlersRef.current.onAnswerQuestion(requestId, answers),
    onRespondElicitation: (requestId: string, action: string, content?: Record<string, unknown>) => chatHandlersRef.current.onRespondElicitation(requestId, action, content),
    onRespondPrivilege: (requestId: string, password: string, cancelled: boolean) => chatHandlersRef.current.onRespondPrivilege(requestId, password, cancelled),
    onRetryLastMessage: () => chatHandlersRef.current.onRetryLastMessage(),
    onSelectUserMessage: (item: AgentChatItem) => userMessageHandlersRef.current.onSelect(item),
    onEditUserMessage: (item: AgentChatItem) => userMessageHandlersRef.current.onEdit(item),
    onDeleteUserMessage: (item: AgentChatItem) => userMessageHandlersRef.current.onDelete(item),
    onOpenImage: (attachment: AgentAttachment) => userMessageHandlersRef.current.onOpenImage(attachment),
    onEditTextChange: (text: string) => userMessageHandlersRef.current.onEditTextChange(text),
    onCancelEdit: () => userMessageHandlersRef.current.onCancelEdit(),
    onSubmitEdit: () => userMessageHandlersRef.current.onSubmitEdit(),
  }), [])
  // 工具图片复用用户图片的放大预览，保持稳定引用以避免分组卡片重复渲染。
  const openToolImage = useMemo(() => (image: AgentToolImage) => {
    userMessageHandlersRef.current.onOpenImage({
      id: `tool-image-${image.name ?? 'image'}`, name: image.name || '工具图片', path: '', kind: 'image', size: 0,
      previewDataUrl: image.dataUrl, copied: true,
    })
  }, [])

  // 内容变化时在布局阶段同步跟随底部，避免旧滚动位置在高度增长后被误判成“用户向上滚动”。
  useLayoutEffect(() => {
    if (!visible || !atBottomRef.current) {
      return
    }
    const element = scrollRef.current
    if (!element) {
      return
    }
    element.scrollTop = element.scrollHeight
    lastScrollTopRef.current = element.scrollTop
    setShowJump(false)
  }, [items, session.state, session.status])

  useLayoutEffect(() => {
    const element = scrollRef.current
    const pending = prependRef.current
    if (!element || !pending) {
      return
    }
    prependRef.current = null
    element.scrollTop = pending.top + (element.scrollHeight - pending.height)
  }, [items])

  useEffect(() => {
    if (!historyLoading) {
      prependRef.current = null
      historyRequestRef.current = false
    }
  }, [historyLoading])

  useEffect(() => {
    lastScrollTopRef.current = 0
    historyRequestRef.current = false
  }, [session.id])

  // 从隐藏恢复显示时恢复滚动位置；之前在底部则继续跟随最新消息。
  useLayoutEffect(() => {
    if (!visible) {
      return
    }
    const element = scrollRef.current
    if (!element) {
      return
    }
    if (atBottomRef.current) {
      scrollToBottom()
    } else {
      const target = lastScrollTopRef.current
      lastScrollTopRef.current = target
      element.scrollTop = target
    }
  }, [visible])

  const sessionTitle = session.alias?.trim() || session.title?.trim() || '新会话'
  const agentAvatarSeed = `${session.agent}:${session.id}`
  const agentAvatarMood: AgentCompactAvatarMood = session.status === 'question'
    ? 'waiting'
    : session.state === 'working'
      ? 'working'
      : session.state === 'starting'
        ? 'thinking'
        : session.state === 'exited' || session.error
          ? 'failed'
          : 'idle'
  const selectedModel = session.models?.find((model) => model.value === session.model || model.resolvedModel === session.model)
  const modelLabel = selectedModel?.displayName || session.model || '默认模型'
  const modelSelectionDisabled = session.readOnly || session.state !== 'idle' || (session.models?.length ?? 0) === 0
  const effortLevels = agentModelEffortLevels(selectedModel)
  const effortOptions = ['', ...effortLevels.map((level) => level.value)]
  const effortPreviewValue = effortPreview !== undefined && effortOptions.includes(effortPreview) ? effortPreview : undefined
  const effortValue = effortPreviewValue ?? (session.effort && effortOptions.includes(session.effort) ? session.effort : '')
  const effortLabel = effortValue || '默认'
  const effortDescription = effortLevels.find((level) => level.value === effortValue)?.description
  const effortSelectionDisabled = modelSelectionDisabled || effortLevels.length === 0
  const activity = workingActivity(session, chat)

  /** 松手后提交滑块的预览等级；成功后由上层乐观更新会话状态。 */
  const commitEffort = () => {
    if (effortPreview === undefined) {
      return
    }
    const next = effortPreview
    setEffortPreview(undefined)
    if (next !== (session.effort ?? '')) {
      onSetEffort?.(next)
    }
  }

  const scrollToBottom = () => {
    const element = scrollRef.current
    if (element) {
      element.scrollTop = element.scrollHeight
      lastScrollTopRef.current = element.scrollTop
    }
  }

  /** 用户主动发送或附加消息时总是回到底部，确保新消息和后续指示器在可视区域内。 */
  const followLatestMessage = () => {
    atBottomRef.current = true
    setShowJump(false)
    requestAnimationFrame(() => {
      scrollToBottom()
      requestAnimationFrame(() => {
        if (atBottomRef.current) {
          scrollToBottom()
        }
      })
    })
  }

  const loadOlderHistory = () => {
    const element = scrollRef.current
    if (element) {
      prependRef.current = {height: element.scrollHeight, top: element.scrollTop}
    }
    onLoadOlderHistory()
  }

  /** 自动加载更早历史；同一页只发起一次请求。 */
  const requestOlderHistory = () => {
    if (!historyHasMore || historyLoading || historyRequestRef.current) {
      return
    }
    historyRequestRef.current = true
    loadOlderHistory()
  }

  const handleScroll = () => {
    const element = scrollRef.current
    if (!element || !visible) {
      return
    }
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48
    atBottomRef.current = atBottom
    setShowJump(!atBottom)
    setSelectionNote(undefined)
    const previousScrollTop = lastScrollTopRef.current
    lastScrollTopRef.current = element.scrollTop
    // 程序触发的滚动只会让 scrollTop 变大，不会误判为向上翻。
    if (element.scrollTop <= HISTORY_LOAD_THRESHOLD && element.scrollTop < previousScrollTop) {
      requestOlderHistory()
    }
  }

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const element = scrollRef.current
    if (!element || event.deltaY >= 0 || element.scrollTop > HISTORY_LOAD_THRESHOLD) {
      return
    }
    requestOlderHistory()
  }

  // 鼠标选中时把按钮放在松开位置附近；键盘选中时退回选区位置。
  const captureSelection = (anchor?: {x: number; y: number}) => {
    const element = scrollRef.current
    const selection = window.getSelection()
    const original = selection?.toString().trim() ?? ''
    if (!element || !selection || selection.rangeCount === 0 || !original) {
      setSelectionNote(undefined)
      return
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) {
      setSelectionNote(undefined)
      return
    }
    const position = anchor ?? {x: rect.left, y: rect.bottom}
    setSelectionNote({
      original,
      left: Math.min(Math.max(position.x + 8, 8), Math.max(8, window.innerWidth - 48)),
      top: Math.min(Math.max(position.y + 8, 8), Math.max(8, window.innerHeight - 48)),
    })
  }

  const closeNoteDialog = () => {
    setNoteDialogOpen(false)
    setNoteText('')
    setSelectionNote(undefined)
    window.getSelection()?.removeAllRanges()
  }

  const saveNote = () => {
    if (!selectionNote || !noteText.trim()) {
      return
    }
    onAddNote({original: selectionNote.original, note: noteText})
    closeNoteDialog()
  }

  const completeNotesAction = () => {
    if (clearNotesAfterAction) {
      onClearNotes()
    }
    setNotesPanelOpen(false)
  }

  const copyNotes = async () => {
    try {
      await copyTextToClipboard(formatTerminalNotes(notes, noteTemplate))
    } finally {
      completeNotesAction()
    }
  }

  const insertNotesToInput = () => {
    if (notes.length === 0 || session.state === 'starting' || session.state === 'exited') {
      return
    }
    composerRef.current?.insertText(formatTerminalNotes(notes, noteTemplate).trim())
    completeNotesAction()
  }

  const sendCompactSelectionInstruction = (body: string) => {
    const parts = [{type: 'text' as const, text: body}]
    if (session.state === 'working') {
      onQueue(parts, body, [])
    } else {
      followLatestMessage()
      onSend(parts, body, [])
    }
  }

  useEffect(() => {
    setQuotedSelection(undefined)
  }, [session.id])

  useEffect(() => {
    setEffortPreview(undefined)
  }, [session.id, session.effort, session.model])

  useEffect(() => {
    if (session.readOnly || session.state === 'exited' || session.state === 'starting') {
      setQuotedSelection(undefined)
    }
  }, [session.readOnly, session.state])

  useEffect(() => {
    setActionMessageID(undefined)
    setEditingMessage(undefined)
    setConfirmMessageAction(undefined)
    setActionLoadingID(undefined)
    setZoomedImage(undefined)
  }, [session.id])

  useEffect(() => {
    if (!zoomedImage) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setZoomedImage(undefined)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [zoomedImage])

  const editableSession = !session.readOnly && (session.state === 'idle' || session.state === 'working')
  const lastUserMessageID = useMemo(() => {
    for (let index = items.length - 1; index >= 0; index -= 1) {
      if (items[index].kind === 'user') {
        return items[index].id
      }
    }
    return undefined
  }, [items])

  const selectUserMessage = (item: AgentChatItem) => {
    if (!editableSession || editingMessage) {
      return
    }
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.toString().trim()) {
      return
    }
    setActionMessageID((current) => current === item.id ? undefined : item.id)
  }

  const startEditUserMessage = (item: AgentChatItem) => {
    if (!editableSession || editingMessage) {
      return
    }
    setActionMessageID(undefined)
    setEditingMessage({message: item, text: item.text ?? '', submitting: false, truncated: false})
  }

  const changeEditText = (text: string) => {
    setEditingMessage((current) => current ? {...current, text, error: undefined} : current)
  }

  const cancelEditUserMessage = () => {
    if (!editingMessage || editingMessage.submitting) {
      return
    }
    setEditingMessage(undefined)
  }

  const resendEditedMessage = async (message: AgentChatItem, text: string) => {
    setEditingMessage((current) => current && current.message.id === message.id ? {...current, submitting: true, error: undefined} : current)
    const sent = await onResendEditedMessage(message, text)
    if (sent) {
      setEditingMessage((current) => current && current.message.id === message.id ? undefined : current)
      return
    }
    setEditingMessage((current) => current && current.message.id === message.id ? {...current, submitting: false, error: '发送失败，请重试发送'} : current)
  }

  const truncateAndResendEditedMessage = async (message: AgentChatItem, text: string) => {
    setEditingMessage((current) => current && current.message.id === message.id ? {...current, text, submitting: true, truncated: false, error: undefined} : current)
    const truncated = await onTruncateMessage(userMessageTargetID(message))
    if (!truncated) {
      setEditingMessage((current) => current && current.message.id === message.id ? {...current, submitting: false} : current)
      return
    }
    setEditingMessage((current) => current && current.message.id === message.id ? {...current, truncated: true, submitting: true, error: undefined} : current)
    const sent = await onResendEditedMessage(message, text)
    if (sent) {
      setEditingMessage((current) => current && current.message.id === message.id ? undefined : current)
    } else {
      setEditingMessage((current) => current && current.message.id === message.id ? {...current, submitting: false, error: '发送失败，请重试发送'} : current)
    }
  }

  const submitEditUserMessage = () => {
    if (!editingMessage || editingMessage.submitting) {
      return
    }
    const text = editingMessage.text.trim()
    if (!text) {
      return
    }
    const current = editingMessage
    if (current.truncated) {
      void resendEditedMessage(current.message, text)
      return
    }
    setEditingMessage((item) => item && item.message.id === current.message.id ? {...item, submitting: true, error: undefined} : item)
    void (async () => {
      const attachmentIDs = (current.message.attachments ?? []).map((attachment) => attachment.id).filter(Boolean)
      if (attachmentIDs.length > 0) {
        let valid = false
        try {
          valid = await onValidateMessageAttachments(attachmentIDs)
        } catch {
          valid = false
        }
        if (!valid) {
          setEditingMessage((item) => item && item.message.id === current.message.id ? {...item, submitting: false} : item)
          return
        }
      }
      let plan: AgentTruncatePlan | undefined
      try {
        plan = await onPlanTruncate(userMessageTargetID(current.message))
      } catch {
        plan = undefined
      }
      if (!plan) {
        setEditingMessage((item) => item && item.message.id === current.message.id ? {...item, submitting: false} : item)
        return
      }
      // Claude 实时会话即使编辑最后一条消息也弹出确认框，以提供“同时还原文件改动”选项。
      const rewindCapable = Boolean(onRewindFiles) && agentFeatureSupported(session.agent, 'rewindFiles')
        && !session.readOnly && session.state !== 'exited' && session.state !== 'starting'
      if (current.message.id !== lastUserMessageID || plan.adjustedForTurnBoundary || rewindCapable) {
        setEditingMessage((item) => item && item.message.id === current.message.id ? {...item, submitting: false} : item)
        setConfirmMessageAction({action: 'edit', message: current.message, plan, editText: text})
        return
      }
      await truncateAndResendEditedMessage(current.message, text)
    })()
  }

  const deleteUserMessage = (item: AgentChatItem) => {
    if (!editableSession || actionLoadingID) {
      return
    }
    setActionLoadingID(item.id)
    void (async () => {
      let plan: AgentTruncatePlan | undefined
      try {
        plan = await onPlanTruncate(userMessageTargetID(item))
      } catch {
        plan = undefined
      }
      setActionLoadingID(undefined)
      if (!plan) {
        return
      }
      setConfirmMessageAction({action: 'delete', message: item, plan})
    })()
  }

  const executeDeleteUserMessage = async (item: AgentChatItem) => {
    setConfirmMessageAction(undefined)
    setActionLoadingID(item.id)
    const success = await onTruncateMessage(userMessageTargetID(item))
    setActionLoadingID(undefined)
    if (success) {
      setActionMessageID(undefined)
      setEditingMessage((current) => current && current.message.id === item.id ? undefined : current)
    }
  }

  const confirmUserMessageAction = () => {
    const pending = confirmMessageAction
    if (!pending || rewindSubmitting) {
      return
    }
    const runAfterRewind = async (): Promise<boolean> => {
      if (!rewindSupported || !rewindFilesChecked || !onRewindFiles) {
        return true
      }
      setRewindSubmitting(true)
      setConfirmError(undefined)
      try {
        await onRewindFiles(userMessageTargetID(pending.message))
        return true
      } catch (error) {
        setConfirmError(`还原文件失败：${viewErrorMessage(error)}`)
        return false
      } finally {
        setRewindSubmitting(false)
      }
    }
    void (async () => {
      if (!(await runAfterRewind())) {
        return
      }
      setConfirmMessageAction(undefined)
      if (pending.action === 'delete') {
        void executeDeleteUserMessage(pending.message)
        return
      }
      const text = (pending.editText ?? editingMessage?.text ?? '').trim()
      if (!text) {
        return
      }
      void truncateAndResendEditedMessage(pending.message, text)
    })()
  }

  const confirmLaterCount = confirmMessageAction
    ? Math.max(0, items.length - items.findIndex((item) => item.id === confirmMessageAction.message.id) - 1)
    : 0
  const confirmBoundaryNote = confirmMessageAction?.plan.adjustedForTurnBoundary
    ? `这条消息位于执行中的回合中间，实际会从完整回合边界开始删除${confirmMessageAction.plan.deleteCount > 0 ? `（共影响 ${confirmMessageAction.plan.deleteCount} 条内容）` : '，同一回合中更早的内容也会一起删除'}。`
    : ''
  const confirmWorkingNote = session.state === 'working' ? '正在回复的内容也会被停止并删除。' : ''
  const rewindUnavailableReason = rewindMessageUnavailableReason(session, onRewindFiles, confirmMessageAction?.message)
  const rewindSupported = rewindUnavailableReason === ''
  const confirmFileNote = rewindSupported
    ? '默认只修改对话记录；不勾选“同时还原文件改动”时不会还原 Agent 已经改动的文件。'
    : '此操作只修改对话记录，不会还原 Agent 已经改动的文件。'
  const permissionModeOptions = agentPermissionModeOptions(session.agent)
  const permissionModeLabel = agentPermissionModeLabel(session.mode, session.agent)

  userMessageHandlersRef.current = {
    onSelect: selectUserMessage,
    onEdit: startEditUserMessage,
    onDelete: deleteUserMessage,
    onOpenImage: (attachment) => {
      if (attachment.previewDataUrl) {
        setZoomedImage({src: attachment.previewDataUrl, name: attachment.name})
      }
    },
    onEditTextChange: changeEditText,
    onCancelEdit: cancelEditUserMessage,
    onSubmitEdit: submitEditUserMessage,
  }

  const detailStateForIDs = (ids: string[]) => {
    const loading = ids.some((id) => chat.detailLoading?.[id])
    const error = ids.map((id) => chat.detailErrors?.[id]).find((value): value is string => Boolean(value))
    return {loading, error}
  }
  const requestStepDetail = (stepId: string, turnId: string) => {
    if (!chat.stepDetails?.[stepId] && !chat.detailLoading?.[stepId]) {
      onLoadStepDetail(stepId, turnId)
    }
  }
  const toggleStepWatch = (stepId: string, turnId: string, expanded: boolean) => {
    if (expanded) {
      timelineWatchRef.current.stepIds.add(stepId)
      requestStepDetail(stepId, turnId)
    } else {
      timelineWatchRef.current.stepIds.delete(stepId)
    }
    syncTimelineWatch()
  }
  const toggleGroupWatch = (item: AgentChatItem, expanded: boolean) => {
    const stepIDs = item.stepIds ?? (item.stepId ? [item.stepId] : [])
    for (const stepId of stepIDs) {
      if (expanded) {
        timelineWatchRef.current.stepIds.add(stepId)
        if (item.turnId) {
          requestStepDetail(stepId, item.turnId)
        }
      } else {
        timelineWatchRef.current.stepIds.delete(stepId)
      }
    }
    syncTimelineWatch()
  }
  const toggleDetailIDs = (ids: string[], turnId: string, expanded: boolean) => {
    for (const stepId of ids) {
      if (expanded) {
        timelineWatchRef.current.stepIds.add(stepId)
        requestStepDetail(stepId, turnId)
      } else {
        timelineWatchRef.current.stepIds.delete(stepId)
      }
    }
    syncTimelineWatch()
  }
  const renderChatItem = (item: AgentChatItem, key: string, enableDetail = false) => {
    const stepIDs = item.stepIds ?? (item.stepId ? [item.stepId] : [])
    const {loading, error} = enableDetail ? detailStateForIDs(stepIDs) : {loading: false, error: undefined as string | undefined}
    const isEditingItem = editingMessage?.message.id === item.id
    return <ChatItemView
      key={key}
      item={item}
      displayStyle={displayStyle}
      onRespondApproval={chatItemHandlers.onRespondApproval}
      onAnswerQuestion={chatItemHandlers.onAnswerQuestion}
      onRespondElicitation={chatItemHandlers.onRespondElicitation}
      onRespondPrivilege={chatItemHandlers.onRespondPrivilege}
      privilegeAgentLabel={agentLabel(session.agent)}
      privilegeSessionLabel={sessionTitle}
      privilegeTaskTitle={taskTitle}
      onRetryLastMessage={chatItemHandlers.onRetryLastMessage}
      editableSession={editableSession}
      selectedUserMessageID={actionMessageID}
      actionPending={actionLoadingID === item.id}
      editingText={isEditingItem ? editingMessage?.text : undefined}
      editSubmitting={isEditingItem ? editingMessage?.submitting : undefined}
      editTruncated={isEditingItem ? editingMessage?.truncated : undefined}
      editError={isEditingItem ? editingMessage?.error : undefined}
      onSelectUserMessage={chatItemHandlers.onSelectUserMessage}
      onEditUserMessage={chatItemHandlers.onEditUserMessage}
      onDeleteUserMessage={chatItemHandlers.onDeleteUserMessage}
      onOpenImage={chatItemHandlers.onOpenImage}
      onEditTextChange={chatItemHandlers.onEditTextChange}
      onCancelEdit={chatItemHandlers.onCancelEdit}
      onSubmitEdit={chatItemHandlers.onSubmitEdit}
      detailLoading={loading}
      detailError={error}
      onRetryDetail={enableDetail && stepIDs.length === 1 && item.turnId ? () => requestStepDetail(stepIDs[0], item.turnId ?? '') : undefined}
      onExpandChange={enableDetail && stepIDs.length === 1 && item.turnId ? (expanded) => toggleStepWatch(stepIDs[0], item.turnId ?? '', expanded) : undefined}
    />
  }
  const renderStepDetail = (detail: AgentTimelineStepDetail) => {
    if (detail.kind === 'reasoning') {
      return <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-snap-surface-2 p-2 font-sans text-xs text-snap-ink">{detail.text || '（无内容）'}</pre>
    }
    const input = detail.input !== undefined ? (typeof detail.input === 'string' ? detail.input : JSON.stringify(detail.input, null, 2)) : ''
    return (
      <div className="grid gap-1 rounded bg-snap-surface-2 p-2 text-xs">
        {input && <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono">{input}</pre>}
        {detail.filePath && <div className="break-all font-mono">{detail.filePath}{detail.additions !== undefined ? ` +${detail.additions}` : ''}{detail.deletions !== undefined ? ` -${detail.deletions}` : ''}</div>}
        {detail.diff && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono">{detail.diff}</pre>}
        {detail.output && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono">{detail.output}</pre>}
        {detail.error && <div className="whitespace-pre-wrap break-words text-snap-error">{detail.error}</div>}
        {detail.summary && !detail.output && !detail.diff && !detail.text && <div className="text-snap-muted">{detail.summary}</div>}
      </div>
    )
  }
  const toggleCompactSteps = (turnId: string) => {
    const next = !compactExpandedTurns[turnId]
    setCompactExpandedTurns((current) => ({...current, [turnId]: next}))
    if (next) {
      // 同一轮只展开一个汇总面板：打开步骤时收起文件更改。
      setCompactExpandedFiles((current) => current[turnId] ? {...current, [turnId]: false} : current)
      timelineWatchRef.current.fileChangeTurnIds.delete(turnId)
      timelineWatchRef.current.turnIds.add(turnId)
      // 每次展开都重新拉取第一页，避免复用运行早期缓存的少量步骤。
      onLoadTurnSteps(turnId)
    } else {
      timelineWatchRef.current.turnIds.delete(turnId)
    }
    syncTimelineWatch()
  }
  const toggleCompactStepsExpanded = (turnId: string, stepId: string) => {
    const next = !compactExpandedSteps[stepId]
    setCompactExpandedSteps((current) => ({...current, [stepId]: next}))
    toggleStepWatch(stepId, turnId, next)
  }
  const toggleCompactFiles = (turnId: string) => {
    const next = !compactExpandedFiles[turnId]
    setCompactExpandedFiles((current) => ({...current, [turnId]: next}))
    if (next) {
      // 同一轮只展开一个汇总面板：打开文件更改时收起步骤。
      setCompactExpandedTurns((current) => current[turnId] ? {...current, [turnId]: false} : current)
      timelineWatchRef.current.turnIds.delete(turnId)
      timelineWatchRef.current.fileChangeTurnIds.add(turnId)
      if (!chat.fileChangeLists?.[turnId] && !chat.detailLoading?.[`files:${turnId}`]) {
        onLoadTurnFileChanges(turnId)
      }
    } else {
      timelineWatchRef.current.fileChangeTurnIds.delete(turnId)
    }
    syncTimelineWatch()
  }
  // 已展开的步骤列表在步数或最新步骤变化时刷新，避免沿用运行早期缓存的少量步骤。
  useEffect(() => {
    if (displayStyle !== 'compact') {
      return
    }
    for (const turn of timelineTurns) {
      if (!compactExpandedTurns[turn.id]) {
        continue
      }
      const summary = turn.stepsSummary
      const steps = chat.stepLists?.[turn.id]
      if (!summary || !steps || chat.detailLoading?.[`steps:${turn.id}`]) {
        continue
      }
      const stepCount = summary.stepCount ?? 0
      const latestStepID = summary.latestStep?.stepId ?? ''
      const hasMore = Boolean(chat.stepListMore?.[turn.id]?.hasMore)
      const staleCount = stepCount > steps.length && !hasMore
      const staleLatest = Boolean(latestStepID) && steps.length > 0 && steps[steps.length - 1]?.id !== latestStepID
      if (!staleCount && !staleLatest) {
        continue
      }
      const signature = `${stepCount}:${latestStepID}`
      if (stepsRefreshSignatureRef.current[turn.id] === signature) {
        continue
      }
      stepsRefreshSignatureRef.current[turn.id] = signature
      onLoadTurnSteps(turn.id)
    }
  }, [displayStyle, timelineTurns, compactExpandedTurns, chat.stepLists, chat.stepListMore, chat.detailLoading, onLoadTurnSteps])

  const renderCompactTurn = (turn: AgentTimelineTurn) => {
    const running = turn.status === 'running'
    const summary = turn.stepsSummary
    const stepCount = summary?.stepCount ?? 0
    const entries = turn.entries ?? []
    const lastEntry = entries[entries.length - 1]
    const lastStreamingAssistant = lastEntry?.kind === 'assistant' && lastEntry.streaming === true
    // 只有会话仍在执行且轮次等待首个输出时才显示“思考中…”，已空闲的空卡片轮次不显示。
    const pending = running && stepCount === 0 && !lastStreamingAssistant && session.status !== 'question' && session.state === 'working'
    const showSteps = pending || stepCount > 0
    const hasDuration = !pending && (turn.durationMs !== undefined || (running && turn.startedAt !== undefined))
    const durationMS = turn.durationMs !== undefined
      ? turn.durationMs
      : running && turn.startedAt ? Math.max(0, timelineNow - turn.startedAt) : 0
    const durationText = hasDuration ? formatCompactDuration(durationMS) : ''
    const countText = stepCount > 0 ? `共 ${stepCount} 步` : '思考中…'
    const summaryText = running
      ? compactActivityText(summary)
      : [countText, durationText].filter(Boolean).join(' · ')
    const failedCount = summary?.failedCount ?? 0
    const stepsExpanded = Boolean(compactExpandedTurns[turn.id])
    const stepsLoading = Boolean(chat.detailLoading?.[`steps:${turn.id}`])
    const stepsError = chat.detailErrors?.[`steps:${turn.id}`]
    const steps = chat.stepLists?.[turn.id] ?? []
    const stepsMore = chat.stepListMore?.[turn.id]
    const fileSummary = turn.fileChanges
    const hasFiles = Boolean(fileSummary && fileSummary.fileCount > 0)
    const filesExpanded = Boolean(compactExpandedFiles[turn.id])
    const filesLoading = Boolean(chat.detailLoading?.[`files:${turn.id}`])
    const filesError = chat.detailErrors?.[`files:${turn.id}`]
    const files = chat.fileChangeLists?.[turn.id] ?? []
    const legacyActivityTestId = pending ? 'agent-compact-activity-thinking' : `agent-compact-activity-${turn.id}`

    const stepsToggle = showSteps && (
      <button
        type="button"
        aria-expanded={stepsExpanded}
        aria-label={`${stepsExpanded ? '收起步骤' : '展开步骤'}：${summaryText}`}
        onClick={() => toggleCompactSteps(turn.id)}
        className="agent-compact-activity-toggle"
        data-testid={`agent-timeline-steps-${turn.id}`}
      >
        <span className="agent-compact-activity-label">
          {running ? summaryText : (
            <>
              {countText}
              {durationText && <> · <span data-testid="agent-compact-step-duration">{durationText}</span></>}
            </>
          )}
          {running && <ActivityShine text={summaryText}/>}
        </span>
        {failedCount > 0 && <span className="agent-compact-steps-failed">失败 {failedCount} 个</span>}
        <ChevronRight className="agent-compact-chevron" aria-hidden="true"/>
      </button>
    )

    const filesToggle = hasFiles && fileSummary && (
      <button
        type="button"
        aria-expanded={filesExpanded}
        onClick={() => toggleCompactFiles(turn.id)}
        className="agent-compact-activity-toggle agent-compact-activity-toggle--files"
        data-testid={`agent-timeline-files-${turn.id}`}
      >
        <span className="agent-compact-activity-label">
          文件更改：{fileSummary.fileCount} 个文件 · <span data-testid="agent-compact-step-changes"><span className="agent-compact-steps-add">+{fileSummary.additions}</span>{' '}<span className="agent-compact-steps-del">-{fileSummary.deletions}</span></span>
        </span>
        <ChevronRight className="agent-compact-chevron" aria-hidden="true"/>
      </button>
    )

    const stepsPanel = stepsExpanded && (
      <div className="agent-compact-steps-panel" data-testid={`agent-timeline-steps-panel-${turn.id}`}>
        {stepsLoading && !steps.length && <div className="px-3 py-2 text-xs text-snap-muted">正在加载步骤…</div>}
        {stepsError && (
          <div className="px-3 py-2 text-xs text-snap-error">{stepsError}
            <button type="button" className="ml-2 font-bold underline" onClick={() => onLoadTurnSteps(turn.id)}>重试</button>
          </div>
        )}
        {steps.length > 0 && (
          <ol aria-label="助手的步骤" className="agent-compact-steps-list">
            {steps.map((step) => {
              const expanded = Boolean(compactExpandedSteps[step.id])
              const detail = chat.stepDetails?.[step.id]
              const loading = Boolean(chat.detailLoading?.[step.id])
              const error = chat.detailErrors?.[step.id]
              const label = step.kind === 'reasoning' ? '思考' : step.name === 'file-change' ? '文件修改' : '工具'
              const title = step.summary || step.title || step.name || ''
              return (
                <li key={step.id} className="agent-compact-step" data-kind={step.kind} data-testid={`agent-timeline-step-${step.id}`}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => toggleCompactStepsExpanded(turn.id, step.id)}
                    className="flex w-full min-w-0 items-center gap-2 text-left text-xs"
                  >
                    {expanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0"/> : <ChevronRight className="h-3.5 w-3.5 shrink-0"/>}
                    {step.kind === 'reasoning' ? <Sparkles className="agent-compact-step-icon" aria-hidden="true"/> : <Puzzle className="agent-compact-step-icon" aria-hidden="true"/>}
                    <span className="shrink-0 font-bold">{label}</span>
                    <span className="min-w-0 flex-1 truncate text-snap-muted">{title}</span>
                  </button>
                  {expanded && (
                    <div className="agent-compact-step-detail min-w-0">
                      {loading && <div className="text-xs text-snap-muted">正在加载详情…</div>}
                      {error && (
                        <div className="text-xs text-snap-error">{error}
                          <button type="button" className="ml-2 font-bold underline" onClick={() => requestStepDetail(step.id, turn.id)}>重试</button>
                        </div>
                      )}
                      {detail ? renderStepDetail(detail) : (!loading && !error && step.preview ? <div className="whitespace-pre-wrap text-xs text-snap-muted">{step.preview}</div> : null)}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        )}
        {stepsMore?.hasMore && (
          <button type="button" className="px-3 py-2 text-xs font-bold underline" onClick={() => onLoadTurnSteps(turn.id, stepsMore.cursor)}>加载更多步骤</button>
        )}
      </div>
    )

    const filesPanel = filesExpanded && (
      <div className="agent-compact-steps-panel" data-testid={`agent-timeline-files-panel-${turn.id}`}>
        {filesLoading && !files.length && <div className="px-3 py-2 text-xs text-snap-muted">正在加载文件更改…</div>}
        {filesError && (
          <div className="px-3 py-2 text-xs text-snap-error">{filesError}
            <button type="button" className="ml-2 font-bold underline" onClick={() => onLoadTurnFileChanges(turn.id)}>重试</button>
          </div>
        )}
        {files.map((file) => (
          <div key={file.path} className="min-w-0 break-all px-3 py-1 text-xs leading-5" data-testid={`agent-timeline-file-${file.path}`}>
            <span className="font-mono text-snap-ink">{file.path}</span>
            <span className="ml-2 inline-flex items-baseline gap-1 tabular-nums">
              <span className="agent-compact-steps-add">+{file.additions}</span>
              <span className="agent-compact-steps-del">-{file.deletions}</span>
            </span>
          </div>
        ))}
      </div>
    )

    return (
      <div key={turn.id} className="grid min-w-0 gap-3" data-testid={`agent-timeline-turn-${turn.id}`}>
        {entries.filter((entry) => entry.kind !== 'thinking-tools' && entry.kind !== 'tool-group').map((entry) => renderChatItem(timelineEntryToChatItem(entry, turn.id, chat.stepDetails), `turn-${turn.id}-${entry.kind}-${entry.id}`))}
        {(showSteps || hasFiles) && (
          running ? (
            <div data-testid={legacyActivityTestId} data-live="">
              {pending ? (
                <div className="agent-compact-activity" data-live="" data-testid={`agent-timeline-steps-${turn.id}`}>
                  <div className="agent-compact-activity-content" role="status" aria-label="思考中…">
                    <AgentCompactAvatar seed={agentAvatarSeed} mood="thinking" size={36} className="agent-compact-activity-avatar"/>
                    <span className="agent-compact-activity-label">
                      思考中…
                      <ActivityShine text="思考中…"/>
                    </span>
                  </div>
                </div>
              ) : showSteps && (
                <div className="agent-compact-activity" data-live="" data-avatar="">
                  <div className="agent-compact-activity-content">
                    <AgentCompactAvatar seed={agentAvatarSeed} mood="working" size={36} className="agent-compact-activity-avatar"/>
                    {stepsToggle}
                  </div>
                  {stepsPanel}
                </div>
              )}
              {hasFiles && fileSummary && (
                <div className="agent-compact-activity">
                  <div className="agent-compact-activity-content">
                    {filesToggle}
                  </div>
                  {filesPanel}
                </div>
              )}
            </div>
          ) : (
            <div className="agent-compact-activity" data-testid={legacyActivityTestId}>
              <div className="agent-compact-activity-content agent-compact-activity-content--summary">
                {stepsToggle}
                {filesToggle}
              </div>
              {stepsPanel}
              {filesPanel}
            </div>
          )
        )}
      </div>
    )
  }

  return (
    <div
      className="taskai-agent-chat relative h-full min-h-0 min-w-0 overflow-hidden bg-snap-surface text-snap-ink"
      data-testid="agent-chat-view"
      data-display-style={displayStyle}
      style={{'--wails-drop-target': 'drop'} as CSSProperties}
      onPaste={(event) => composerRef.current?.handlePaste(event)}
    >
      <AgentFileMarkdownContext.Provider value={fileMarkdownContext}>
      {/* 内容层位于右侧内容区公共背景和遮罩之上。 */}
      <div className="relative z-10 flex h-full min-h-0 min-w-0">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className={cn('agent-compact-header flex items-center gap-2 px-3 py-2', displayStyle === 'compact' ? 'border-b border-snap-outline/60' : 'border-b-2 border-snap-outline')}>
        {displayStyle === 'compact' ? (
          <AgentCompactAvatar seed={agentAvatarSeed} mood={agentAvatarMood} size={28} className="agent-compact-header-avatar"/>
        ) : (
          <Bot className="h-5 w-5 text-snap-cobalt" strokeWidth={2.25}/>
        )}
        <div className="min-w-0 flex-1">
          <span className="block truncate font-display text-sm font-bold">{sessionTitle}</span>
          <span className="block truncate text-xs text-snap-muted">{sessionStatusLabel(session)}</span>
        </div>
        <SnapPopover>
          <SnapPopoverTrigger asChild>
            <button
              type="button"
              aria-label="切换模型"
              disabled={modelSelectionDisabled}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-snap border-2 border-snap-outline bg-snap-surface px-2 py-1 text-xs font-bold text-snap-ink disabled:opacity-50"
            >
              <span>{modelLabel}{effortLevels.length > 0 && <span className="text-snap-muted"> · {effortLabel}</span>}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0"/>
            </button>
          </SnapPopoverTrigger>
          <SnapPopoverContent align="end" className="w-80 p-2">
            <div role="menu" aria-label="模型" className="max-h-72 overflow-y-auto overscroll-contain rounded-snap-sm p-1">
              {(session.models ?? []).map((model) => {
                const selected = selectedModel?.value === model.value
                return (
                  <button
                    key={model.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      if (!selected) {
                        onSetModel(model.value)
                      }
                    }}
                    className={cn(
                      'flex w-full items-start gap-2 rounded-snap-sm px-2.5 py-1.5 text-left text-sm font-semibold outline-none transition-colors hover:bg-snap-cobalt hover:text-white focus-visible:bg-snap-cobalt focus-visible:text-white',
                      selected && 'bg-snap-cobalt/10',
                    )}
                  >
                    <span aria-hidden className={cn('mt-1 flex h-3 w-3 shrink-0 items-center justify-center rounded-full border-2 border-current', selected && 'bg-snap-cobalt')}/>
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="truncate">{model.displayName || model.value}</span>
                      {model.description && <span className="block truncate text-xs font-normal text-snap-muted">{model.description}</span>}
                    </span>
                  </button>
                )
              })}
            </div>
            {effortLevels.length > 0 && (
              <div className="mt-1 border-t-2 border-snap-outline/20 px-1 pb-1 pt-2">
                <div className="flex items-center justify-between gap-2 pb-1">
                  <span className="font-display text-xs font-extrabold uppercase tracking-wide text-snap-muted">思考等级</span>
                  <span className="truncate text-xs font-bold text-snap-ink">{effortLabel}</span>
                </div>
                <input
                  type="range"
                  aria-label="思考等级"
                  aria-valuetext={effortLabel}
                  min={0}
                  max={effortOptions.length - 1}
                  step={1}
                  value={Math.max(0, effortOptions.indexOf(effortValue))}
                  disabled={effortSelectionDisabled}
                  onChange={(event) => setEffortPreview(effortOptions[Number(event.target.value)] ?? '')}
                  onPointerUp={commitEffort}
                  onTouchEnd={commitEffort}
                  onKeyUp={commitEffort}
                  onBlur={commitEffort}
                  className="w-full accent-snap-cobalt disabled:opacity-50"
                />
                <div className="flex justify-between gap-1 text-[10px] font-bold text-snap-muted">
                  {effortOptions.map((option) => (
                    <span key={option || 'default'} className="truncate">{option || '默认'}</span>
                  ))}
                </div>
                {effortDescription && <p className="mt-1 truncate text-xs text-snap-muted">{effortDescription}</p>}
              </div>
            )}
          </SnapPopoverContent>
        </SnapPopover>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="代理权限模式"
              disabled={session.readOnly}
              className="flex items-center gap-1 rounded-snap border-2 border-snap-outline bg-snap-surface px-2 py-1 text-xs font-bold text-snap-ink disabled:opacity-50"
            >
              <span>{permissionModeLabel}</span>
              <ChevronDown className="h-3.5 w-3.5"/>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup value={session.mode} onValueChange={(value) => {
              const nextMode = value as AgentChatPermissionMode
              if (nextMode === session.mode) {
                return
              }
              onSetMode(nextMode)
              if (agentFeatureSupported(session.agent, 'modeNextTurn')) {
                setModeNextTurnNoticeVersion((current) => current + 1)
              }
            }}>
              {permissionModeOptions.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value} aria-label={option.label}>
                  <span className="grid gap-0.5">
                    <span className="font-bold">{option.label}</span>
                    <span className="text-xs font-normal text-snap-muted">{option.description}</span>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {mcpServers.length > 0 && (
          <SnapPopover>
            <SnapPopoverTrigger asChild>
              <button
                type="button"
                aria-label="MCP 服务"
                data-testid="agent-mcp-button"
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-snap border-2 border-snap-outline bg-snap-surface px-2 py-1 text-xs font-bold text-snap-ink"
              >
                <span>MCP {mcpServers.length}</span>
              </button>
            </SnapPopoverTrigger>
            <SnapPopoverContent align="end" className="w-96 max-h-[70vh] overflow-y-auto p-3">
              <AgentMCPPanel servers={mcpServers} refreshing={mcpRefreshing} error={mcpError} onRefresh={() => void refreshMCP()}/>
            </SnapPopoverContent>
          </SnapPopover>
        )}
        {hasUsage && usage && (
          <SnapPopover>
            <SnapPopoverTrigger asChild>
              <button
                type="button"
                aria-label="上下文与用量"
                data-testid="agent-usage-button"
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-snap border-2 border-snap-outline bg-snap-surface px-2 py-1 text-xs font-bold text-snap-ink"
              >
                <span>{usageButtonLabel(usage, usagePercent)}</span>
              </button>
            </SnapPopoverTrigger>
            <SnapPopoverContent align="end" className="w-80 p-3">
              <AgentUsagePanel session={session} usage={usage} refreshing={usageRefreshing} onRefresh={refreshUsage}/>
            </SnapPopoverContent>
          </SnapPopover>
        )}
        {displayStyle === 'detailed' && (
          <SnapPopover open={notesPanelOpen} onOpenChange={setNotesPanelOpen}>
            <SnapPopoverTrigger asChild>
              <IconButton aria-label={`对话备注（${notes.length} 条）`} title={`对话备注（${notes.length} 条）`} size="sm" className="relative">
                <MessageSquarePlus className="h-4 w-4"/>
                {notes.length > 0 && <span aria-hidden className="absolute -right-1 -top-1 min-w-4 rounded-full bg-snap-cobalt px-1 text-[10px] font-bold leading-4 text-snap-surface">{notes.length}</span>}
              </IconButton>
            </SnapPopoverTrigger>
            <SnapPopoverContent align="end" className="w-96 p-3" onFocusOutside={(event) => event.preventDefault()}>
              <div className="grid gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold text-snap-ink">对话备注</span>
                  <span className="text-xs text-snap-muted">{notes.length} 条</span>
                </div>
                {notes.length === 0 ? <p className="py-3 text-sm text-snap-muted">还没有备注。选中聊天内容后点出现的备注按钮。</p> : <div className="grid max-h-64 gap-2 overflow-y-auto pr-1">
                  {notes.map((note, index) => <div key={`${note.original}-${note.note}-${index}`} className="grid gap-1 rounded-snap border border-snap-outline bg-snap-surface p-2 text-sm">
                    <p className="whitespace-pre-wrap break-words text-snap-ink">原文：{note.original}</p>
                    <p className="whitespace-pre-wrap break-words text-snap-muted">备注：{note.note}</p>
                  </div>)}
                </div>}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <label className="mr-auto flex cursor-pointer items-center gap-2 text-xs font-bold text-snap-ink">
                    <SnapCheckbox id={`agent-note-clear-${session.id}`} checked={clearNotesAfterAction} onCheckedChange={(checked) => onClearNotesAfterActionChange(checked === true)}/>
                    <span>操作后清空</span>
                  </label>
                  <SnapButton variant="secondary" size="sm" disabled={notes.length === 0} onClick={() => void copyNotes()}><ClipboardCopy className="h-4 w-4"/>复制</SnapButton>
                  <SnapButton variant="primary" size="sm" disabled={notes.length === 0 || session.state === 'starting' || session.state === 'exited'} onClick={insertNotesToInput}><TextCursorInput className="h-4 w-4"/>填入输入框</SnapButton>
                </div>
              </div>
            </SnapPopoverContent>
          </SnapPopover>
        )}
        {displayStyle === 'detailed' && session.sessionRef && (
          <IconButton title="复制会话 ID" aria-label="复制会话 ID" size="sm" onClick={() => void copyTextToClipboard(session.sessionRef ?? '')}>
            <Copy className="h-4 w-4"/>
          </IconButton>
        )}
        <IconButton title="关闭会话" aria-label="关闭会话" size="sm" onClick={onClose}>
          <X className="h-4 w-4"/>
        </IconButton>
      </div>
      {session.readOnly && (
        <div className="flex items-center gap-2 border-b border-snap-outline/40 bg-snap-error/5 px-3 py-2 text-xs text-snap-error" data-testid="agent-read-only-banner">
          <AlertCircle className="h-4 w-4 shrink-0"/>
          <span className="min-w-0 flex-1">无法恢复实时会话，当前只显示历史记录。{session.error ? ` ${session.error}` : ''}</span>
          {onRetryRestore && <button type="button" className="shrink-0 font-bold underline" onClick={onRetryRestore}>重试恢复</button>}
        </div>
      )}
      {agentFeatureSupported(session.agent, 'modeNextTurn') && modeNextTurnNoticeVersion > 0 && (
        <div className="border-b border-snap-outline/40 px-3 py-1 text-xs text-snap-muted" data-testid="agent-codex-mode-notice">{agentKindLabel(session.agent)} 权限模式切换从下一个回合开始生效。</div>
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onClick={() => setActionMessageID(undefined)}
        onMouseDown={() => {
          if (displayStyle === 'detailed') {
            setSelectionNote(undefined)
          }
        }}
        onMouseUp={(event) => {
          if (displayStyle !== 'detailed') {
            return
          }
          const anchor = {x: event.clientX, y: event.clientY}
          requestAnimationFrame(() => captureSelection(anchor))
        }}
        onKeyUp={() => {
          if (displayStyle === 'detailed') {
            requestAnimationFrame(() => captureSelection())
          }
        }}
        className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-3"
        data-testid="agent-chat-timeline"
      >
        {items.length === 0 && timelineTurns.length === 0 && (
          <div className="flex h-full items-center justify-center text-sm text-snap-muted">
            输入消息开始与 {agentKindLabel(session.agent)} 对话
          </div>
        )}
        {historyLoading && (
          <div role="status" className="mb-3 flex justify-center text-xs text-snap-muted">
            正在加载更早消息…
          </div>
        )}
        <div className="grid min-w-0 gap-3">
          {displayStyle === 'compact'
            ? timelineTurns.map((turn) => renderCompactTurn(turn))
            : entries.map((entry) => {
              if (entry.kind === 'thinking-tools') {
                const ids = [...(entry.thinking.stepIds ?? []), ...entry.tools.map((tool) => tool.stepId).filter((id): id is string => Boolean(id))]
                const turnId = entry.thinking.turnId ?? entry.tools[0]?.turnId ?? ''
                const detail = detailStateForIDs(ids)
                return <ToolExecutionCard
                  key={entry.key}
                  thinking={entry.thinking}
                  tools={entry.tools}
                  reducedMotion={reducedMotion}
                  displayStyle={displayStyle}
                  onOpenImage={openToolImage}
                  onExpandChange={(expanded) => toggleDetailIDs(ids, turnId, expanded)}
                  detailLoading={detail.loading}
                  detailError={detail.error}
                  onRetryDetail={() => ids.forEach((id) => requestStepDetail(id, turnId))}
                />
              }
              if (entry.kind === 'tool-group') {
                const ids = entry.tools.map((tool) => tool.stepId).filter((id): id is string => Boolean(id))
                const turnId = entry.tools[0]?.turnId ?? ''
                const detail = detailStateForIDs(ids)
                return <ToolExecutionCard
                  key={entry.key}
                  tools={entry.tools}
                  reducedMotion={reducedMotion}
                  displayStyle={displayStyle}
                  onOpenImage={openToolImage}
                  onExpandChange={(expanded) => toggleDetailIDs(ids, turnId, expanded)}
                  detailLoading={detail.loading}
                  detailError={detail.error}
                  onRetryDetail={() => ids.forEach((id) => requestStepDetail(id, turnId))}
                />
              }
              return renderChatItem(entry.item, entry.key, true)
            })}
        {editingMessage && !items.some((item) => item.id === editingMessage.message.id) && (
            <div className="flex justify-end" data-testid="agent-message-editor-standalone">
              <UserMessageEditor
                displayStyle={displayStyle}
                text={editingMessage.text}
                attachments={editingMessage.message.attachments ?? []}
                submitting={editingMessage.submitting}
                truncated={editingMessage.truncated}
                error={editingMessage.error}
                onChange={chatItemHandlers.onEditTextChange}
                onCancel={chatItemHandlers.onCancelEdit}
                onSubmit={chatItemHandlers.onSubmitEdit}
                onOpenImage={chatItemHandlers.onOpenImage}
              />
            </div>
          )}
        </div>
        {showJump && (
          <button
            type="button"
            onClick={() => {
              atBottomRef.current = true
              scrollToBottom()
              setShowJump(false)
            }}
            className="agent-compact-jump sticky bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full border-2 border-snap-outline bg-snap-surface px-3 py-1 text-xs font-bold text-snap-ink shadow-snap"
          >
            回到底部
          </button>
        )}
      </div>

      {sideQuestionOpen && (
        <aside
          className={cn('absolute inset-y-0 right-0 z-30 flex w-96 max-w-[90%] flex-col bg-snap-drawer shadow-2xl', displayStyle === 'compact' ? 'border-l border-snap-outline/60' : 'border-l-2 border-snap-outline')}
          aria-label="旁问面板"
          data-testid="agent-side-question-panel"
        >
          <div className={cn('flex items-center justify-between gap-2 px-3 py-2 bg-snap-drawer-header', displayStyle === 'compact' ? 'border-b border-snap-outline/60' : 'border-b-2 border-snap-outline')}>
            <span className="font-display text-sm font-bold">旁问</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="清空旁问列表"
                title="清空当前会话的旁问记录"
                disabled={sideQuestions.length === 0}
                className="text-xs font-bold text-snap-error disabled:opacity-40"
                onClick={() => setClearSideQuestionsDialogOpen(true)}
              >
                清空
              </button>
              <IconButton aria-label="关闭旁问面板" title="关闭旁问面板" size="sm" onClick={onCloseSideQuestion}>
                <X className="h-4 w-4"/>
              </IconButton>
            </div>
          </div>
          <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto p-3">
            {sideQuestions.length === 0 ? (
              <p className="text-sm text-snap-muted">使用 /btw 问题 向当前会话旁问，不会写入主对话记录。</p>
            ) : sideQuestions.map((entry) => (
              <SideQuestionItem
                key={entry.id}
                entry={entry}
                onConfirm={onConfirmSideQuestion}
                onDelete={onDeleteSideQuestion}
              />
            ))}
          </div>
        </aside>
      )}
      </div>

      {displayStyle === 'detailed' && selectionNote && (
        <IconButton
          aria-label="添加备注"
          title="添加备注"
          className="fixed z-40 h-8 w-8 border-snap-cobalt bg-snap-overlay text-snap-cobalt shadow-snap"
          style={{left: selectionNote.left, top: selectionNote.top}}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setNoteDialogOpen(true)}
        >
          <MessageSquarePlus className="h-4 w-4"/>
        </IconButton>
      )}

      {displayStyle === 'compact' && (
        <AgentSelectionActions
          contextKey={session.id}
          disabled={!visible || session.readOnly || session.state === 'exited' || session.state === 'starting'}
          onSendInstruction={sendCompactSelectionInstruction}
          onQuote={(text) => {
            setQuotedSelection(text)
            composerRef.current?.focus()
          }}
        />
      )}

      {session.tasks && session.tasks.length > 0 && (
        <AgentTaskPanel tasks={session.tasks} displayStyle={displayStyle} stoppingIDs={stoppingTaskIDs} onStop={stopBackgroundTask}/>
      )}
      {session.goal && <AgentGoalPanel goal={session.goal} displayStyle={displayStyle}/>}
      {chat.plan && <AgentPlanPanel plan={chat.plan} displayStyle={displayStyle}/>}
      {fileNotice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="agent-file-notice"
          className="flex min-w-0 shrink-0 items-center gap-2 border-t border-snap-outline/60 bg-snap-surface px-4 py-1.5 text-xs text-snap-ink"
        >
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{fileNotice}</span>
          <button type="button" aria-label="关闭文件提示" title="关闭" className="shrink-0 text-snap-muted hover:text-snap-ink" onClick={() => setFileNotice(undefined)}>
            <X className="h-3.5 w-3.5"/>
          </button>
        </div>
      )}

      {(session.status === 'question' || (displayStyle === 'detailed' && (session.state === 'working' || session.state === 'starting'))) && (
        <div
          className={cn('flex min-w-0 shrink-0 items-center gap-2 px-4 py-1.5 text-sm', session.status === 'question' ? 'text-snap-violet' : 'text-snap-cobalt')}
          data-testid="agent-working-status"
        >
          {session.status === 'question' ? (
            <span className="shrink-0 font-bold">
              {items.some((item) => item.kind === 'question' && !item.submitted) ? '等待你的回答' : '等待你的确认'}
            </span>
          ) : (
            <>
              <span className="agent-thinking-dots" aria-hidden><span/><span/><span/></span>
              <span className="min-w-0 truncate">{activity}</span>
            </>
          )}
        </div>
      )}

      {chat.requestError && (
        <div
          role="status"
          aria-live="polite"
          data-testid="agent-request-error"
          className="flex min-w-0 shrink-0 items-start gap-2 border-t border-snap-error/30 bg-snap-error/5 px-4 py-2 text-xs text-snap-error"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0"/>
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{agentRequestErrorText(chat.requestError)}</span>
        </div>
      )}

      <AgentComposer
        apiRef={composerRef}
        visible={visible}
        session={session}
        quotedSelection={quotedSelection}
        onClearQuote={() => setQuotedSelection(undefined)}
        queuedMessages={queuedMessages}
        onSend={(parts, text, attachments) => {
          followLatestMessage()
          onSend(parts, text, attachments)
        }}
        onQueue={onQueue}
        onEditQueued={onEditQueued}
        onRemoveQueued={onRemoveQueued}
        onSteerQueued={(messageID) => {
          followLatestMessage()
          onSteerQueued(messageID)
        }}
        onStop={onStop}
        onNewSession={onNewSession}
        onCompact={onCompact}
        onStartReview={onStartReview}
        onRenameChat={onRenameChat}
        onArchiveChat={onArchiveChat}
        onDeleteChat={onDeleteChat}
        onSetGoal={onSetGoal}
        onClearGoal={onClearGoal}
        onSelectAttachments={onSelectAttachments}
        onAddAttachmentPaths={onAddAttachmentPaths}
        onAddAttachmentData={onAddAttachmentData}
        onRemoveAttachment={onRemoveAttachment}
        onCheckAttachmentPaths={onCheckAttachmentPaths}
        onLoadExternalSessions={onLoadExternalSessions}
        onRestoreExternalSession={onRestoreExternalSession}
        externalSessions={externalSessions}
        externalSessionsLoading={externalSessionsLoading}
        externalSessionsError={externalSessionsError}
        onClearChat={onClearChat}
        focusRequest={focusRequest}
        sideQuestions={sideQuestions}
        displayStyle={displayStyle}
        onOpenSideQuestion={onOpenSideQuestion}
        onAskSideQuestion={onAskSideQuestion}
        onFork={onFork}
      />

      <SnapDialog open={noteDialogOpen} onOpenChange={(open) => { if (!open) closeNoteDialog() }}>
        <SnapDialogContent onPointerDown={(event) => event.stopPropagation()}>
          <SnapDialogHeader>
            <SnapDialogTitle>添加对话备注</SnapDialogTitle>
          </SnapDialogHeader>
          <div className="grid gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-snap-muted">原文</span>
            <pre className="max-h-40 max-w-full overflow-auto whitespace-pre-wrap rounded-snap border border-snap-outline bg-snap-surface p-3 font-mono text-sm text-snap-ink">{selectionNote?.original}</pre>
            <SnapTextarea aria-label="备注内容" rows={4} placeholder="输入备注…" value={noteText} onChange={(event) => setNoteText(event.target.value)}/>
          </div>
          <SnapDialogFooter>
            <SnapButton variant="secondary" onClick={closeNoteDialog}>取消</SnapButton>
            <SnapButton variant="primary" disabled={!noteText.trim()} onClick={saveNote}>保存备注</SnapButton>
          </SnapDialogFooter>
        </SnapDialogContent>
      </SnapDialog>

      <SnapDialog open={clearSideQuestionsDialogOpen} onOpenChange={setClearSideQuestionsDialogOpen}>
        <SnapDialogContent className="max-w-md">
          <SnapDialogHeader>
            <SnapDialogTitle>清空旁问记录？</SnapDialogTitle>
            <SnapDialogDescription>确认后将清空当前会话的全部旁问记录（包括等待中的），此操作无法撤销。</SnapDialogDescription>
          </SnapDialogHeader>
          <SnapDialogFooter>
            <SnapButton variant="secondary" onClick={() => setClearSideQuestionsDialogOpen(false)}>取消</SnapButton>
            <SnapButton
              variant="danger"
              onClick={() => {
                setClearSideQuestionsDialogOpen(false)
                onClearSideQuestions()
              }}
            >
              清空旁问记录
            </SnapButton>
          </SnapDialogFooter>
        </SnapDialogContent>
      </SnapDialog>

      <SnapDialog open={Boolean(confirmMessageAction)} onOpenChange={(open) => { if (!open) setConfirmMessageAction(undefined) }}>
        <SnapDialogContent className="max-w-md">
          <SnapDialogHeader>
            <SnapDialogTitle>{confirmMessageAction?.action === 'delete' ? '删除这条消息？' : '保存并重新发送？'}</SnapDialogTitle>
            <SnapDialogDescription>
              {confirmMessageAction?.action === 'delete'
                ? `将删除这条消息及之后的所有内容${confirmMessageAction?.plan.deleteCount && confirmMessageAction.plan.deleteCount > 0 ? `（共 ${confirmMessageAction.plan.deleteCount} 条内容）` : ''}，此操作无法撤销。`
                : confirmLaterCount > 0
                  ? `保存后将删除这条消息之后的 ${confirmLaterCount} 条内容（这条消息会被修改后的内容替换）。`
                  : '保存后将重新发送修改后的这条消息，并截断之后的内容。'}
              {' '}{confirmBoundaryNote}{confirmWorkingNote}{confirmFileNote}
            </SnapDialogDescription>
          </SnapDialogHeader>
          <div className="mt-3 grid gap-1 rounded-snap border border-snap-outline bg-snap-surface-2 p-2 text-xs">
            <label htmlFor="agent-confirm-rewind-files" className="flex cursor-pointer items-center gap-2 font-bold text-snap-ink">
              <SnapCheckbox
                id="agent-confirm-rewind-files"
                checked={rewindSupported && rewindFilesChecked}
                disabled={!rewindSupported || rewindSubmitting}
                onCheckedChange={(checked) => setRewindFilesChecked(checked === true)}
              />
              <span>同时还原文件改动</span>
            </label>
            {rewindSupported ? (
              <p className="text-snap-muted">仅还原主对话中的 Write/Edit/NotebookEdit 文件改动，Bash 命令和子代理修改不在范围内。</p>
            ) : (
              <p className="text-snap-muted" data-testid="agent-rewind-unavailable">{rewindUnavailableReason}</p>
            )}
          </div>
          {confirmError && <div role="alert" className="mt-2 text-xs font-bold text-snap-error">{confirmError}</div>}
          <SnapDialogFooter>
            <SnapButton variant="secondary" disabled={rewindSubmitting} onClick={() => setConfirmMessageAction(undefined)}>取消</SnapButton>
            <SnapButton variant={confirmMessageAction?.action === 'delete' ? 'danger' : 'primary'} disabled={rewindSubmitting} onClick={confirmUserMessageAction}>
              {rewindSubmitting ? '正在还原文件…' : confirmMessageAction?.action === 'delete' ? '删除' : '保存并重发'}
            </SnapButton>
          </SnapDialogFooter>
        </SnapDialogContent>
      </SnapDialog>

      {zoomedImage && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="图片预览"
          data-testid="agent-image-lightbox"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
          onClick={(event) => { if (event.target === event.currentTarget) setZoomedImage(undefined) }}
        >
          <button type="button" aria-label="关闭图片预览" title="关闭" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-snap-surface text-snap-ink shadow-snap" onClick={() => setZoomedImage(undefined)}>
            <X className="h-4 w-4"/>
          </button>
          <img src={zoomedImage.src} alt={zoomedImage.name} className="max-h-[90vh] max-w-[90vw] rounded object-contain shadow-2xl"/>
        </div>,
        document.body,
      )}
      </div>
      </div>
      </AgentFileMarkdownContext.Provider>
    </div>
  )
}

// 回调由外层替换成稳定引用，数据未变化时不重渲染聊天窗口。
export const AgentChatView = memo(AgentChatViewImpl)

/** 把 props 中的函数替换为稳定引用，调用时总是执行最新一次渲染的实现。 */
function useStableHandlers<T extends object>(props: T): Partial<T> {
  const propsRef = useRef(props)
  propsRef.current = props
  return useMemo(() => {
    const handlers: Record<string, unknown> = {}
    for (const key of Object.keys(props)) {
      if (typeof (props as Record<string, unknown>)[key] !== 'function') {
        continue
      }
      handlers[key] = (...args: unknown[]) => {
        const handler = (propsRef.current as Record<string, unknown>)[key]
        return typeof handler === 'function' ? (handler as (...args: unknown[]) => unknown)(...args) : undefined
      }
    }
    return handlers as Partial<T>
  }, [])
}

/** 让聊天窗口只接收稳定的回调引用，后台会话事件不会触发其重渲染。 */
export function SelectedAgentChatView(props: AgentChatViewProps) {
  const handlers = useStableHandlers(props)
  return <AgentChatView {...props} {...handlers} />
}

/** 隐藏时冻结聊天窗口的 props，避免后台会话事件触发隐藏窗口重渲染；显示时用最新 props 补齐。 */
export function KeepAliveAgentChatView({visible = true, ...props}: AgentChatViewProps) {
  const frozenPropsRef = useRef(props)
  if (visible) {
    frozenPropsRef.current = props
  }
  return <SelectedAgentChatView {...(visible ? props : frozenPropsRef.current)} visible={visible}/>
}

type AgentComposerHandle = {
  handlePaste(event: React.ClipboardEvent<HTMLElement>): void
  insertText(text: string): void
  focus(): void
}

type AgentComposerProps = {
  apiRef: React.MutableRefObject<AgentComposerHandle | null>
  visible?: boolean
  session: AgentSessionRecord
  displayStyle: AgentChatDisplayStyle
  quotedSelection?: string
  onClearQuote(): void
  queuedMessages: QueuedAgentMessage[]
  onSend(parts: AgentInputPart[], text: string, attachments: AgentAttachment[]): void
  onQueue(parts: AgentInputPart[], text: string, attachments: AgentAttachment[]): void
  onEditQueued(messageID: string, text: string): void
  onRemoveQueued(messageID: string): void
  onSteerQueued(messageID: string): void
  onStop(): void
  onNewSession(): void
  onCompact(instruction?: string): void
  onStartReview?(target: AgentReviewTarget): Promise<boolean> | boolean
  onRenameChat?(name: string): Promise<boolean> | boolean
  onArchiveChat?(): Promise<boolean> | boolean
  onDeleteChat?(): Promise<boolean> | boolean
  onSetGoal?(objective: string): Promise<boolean> | boolean
  onClearGoal?(): Promise<boolean> | boolean
  onSelectAttachments(): Promise<AgentAttachment[]>
  onAddAttachmentPaths(paths: string[]): Promise<AgentAttachment[]>
  onAddAttachmentData(name: string, mediaType: string, data: string): Promise<AgentAttachment[]>
  onRemoveAttachment(attachmentId: string): void
  onCheckAttachmentPaths(paths: string[]): Promise<AgentAttachmentPathCheck[]>
  onLoadExternalSessions(): void
  onRestoreExternalSession(session: AgentHistorySummary): void
  externalSessions: AgentHistorySummary[]
  externalSessionsLoading: boolean
  externalSessionsError?: string
  onClearChat(): void
  focusRequest?: number
  sideQuestions?: AgentSideQuestionEntry[]
  onOpenSideQuestion?(): void
  onAskSideQuestion?(question: string): void
  onFork?(prompt: string): void
}

// 输入区独立组件：输入、附件和命令面板的状态只影响自身，不重渲染消息时间线。
function AgentComposer({
  apiRef,
  visible = true,
  session,
  displayStyle,
  quotedSelection,
  onClearQuote,
  queuedMessages,
  onSend,
  onQueue,
  onEditQueued,
  onRemoveQueued,
  onSteerQueued,
  onStop,
  onNewSession,
  onCompact,
  onStartReview = async () => false,
  onRenameChat = async () => false,
  onArchiveChat = async () => false,
  onDeleteChat = async () => false,
  onSetGoal = async () => false,
  onClearGoal = async () => false,
  onSelectAttachments,
  onAddAttachmentPaths,
  onAddAttachmentData,
  onRemoveAttachment,
  onCheckAttachmentPaths,
  onLoadExternalSessions,
  onRestoreExternalSession,
  externalSessions,
  externalSessionsLoading,
  externalSessionsError,
  onClearChat,
  focusRequest = 0,
  sideQuestions = [],
  onOpenSideQuestion = () => {},
  onAskSideQuestion = () => {},
  onFork = () => {},
}: AgentComposerProps) {
  const [input, setInput] = useState('')
  const [notice, setNotice] = useState('')
  const [attachments, setAttachments] = useState<AgentAttachment[]>([])
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [paletteDismissed, setPaletteDismissed] = useState(false)
  const [resumeDialogOpen, setResumeDialogOpen] = useState(false)
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const [reviewType, setReviewType] = useState<AgentReviewTarget['type']>('uncommittedChanges')
  const [reviewBranch, setReviewBranch] = useState('')
  const [reviewSha, setReviewSha] = useState('')
  const [reviewInstructions, setReviewInstructions] = useState('')
  const [reviewSubmitting, setReviewSubmitting] = useState(false)
  const [reviewError, setReviewError] = useState<string>()
  const [chatActionDialog, setChatActionDialog] = useState<'archive' | 'delete' | 'delete-final'>()
  const [chatActionSubmitting, setChatActionSubmitting] = useState(false)
  const [chatActionError, setChatActionError] = useState<string>()
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const paletteRef = useRef<HTMLDivElement | null>(null)
  const composingRef = useRef(false)
  const addPathsRef = useRef(onAddAttachmentPaths)

  useEffect(() => {
    addPathsRef.current = onAddAttachmentPaths
  }, [onAddAttachmentPaths])

  useEffect(() => {
    if (!visible) {
      return
    }
    const unsubscribe = subscribeFilePathDrop((_x, _y, paths) => {
      if (!paths || paths.length === 0) {
        return
      }
      void addPathsRef.current(paths)
        .then((added) => setAttachments((current) => [...current, ...added]))
        .catch(() => {})
    }, true)
    return () => unsubscribe()
  }, [visible])

  useEffect(() => {
    setPaletteIndex(0)
    setPaletteDismissed(false)
  }, [input])

  // 输入框随内容自动增高，最多显示 10 行，超过后在框内滚动。
  useEffect(() => {
    const textarea = inputRef.current
    if (!textarea) {
      return
    }
    textarea.style.height = 'auto'
    const computed = window.getComputedStyle(textarea)
    const lineHeight = parseFloat(computed.lineHeight) || 20
    const padding = (parseFloat(computed.paddingTop) || 0) + (parseFloat(computed.paddingBottom) || 0)
    const border = (parseFloat(computed.borderTopWidth) || 0) + (parseFloat(computed.borderBottomWidth) || 0)
    const maxHeight = lineHeight * 10 + padding + border
    textarea.style.height = `${Math.min(textarea.scrollHeight + border, maxHeight)}px`
    textarea.style.overflowY = textarea.scrollHeight + border > maxHeight ? 'auto' : 'hidden'
  }, [input])

  useEffect(() => {
    if (focusRequest <= 0) {
      return
    }
    const textarea = inputRef.current
    if (!textarea || textarea.disabled) {
      return
    }
    textarea.focus()
  }, [focusRequest, session.id])

  const paletteItems = useMemo(() => {
    const appCommands: AgentCommand[] = agentAppCommands(session.agent)
    return buildPalette(appCommands, session.commands ?? [], session.skills ?? [])
  }, [session.agent, session.commands, session.skills])
  const slashToken = slashQuery(input)
  const paletteOpen = slashToken !== undefined && !paletteDismissed
  const filteredPalette = slashToken !== undefined && paletteOpen
    ? paletteItems.filter((item) => item.name.toLocaleLowerCase().includes(slashToken.toLocaleLowerCase()))
    : []

  // 键盘切换选中项时，让选中项保持在命令面板的可视区域内。
  useEffect(() => {
    if (!paletteOpen) {
      return
    }
    const selected = paletteRef.current?.querySelector<HTMLElement>(`[data-palette-index="${paletteIndex}"]`)
    selected?.scrollIntoView?.({block: 'nearest'})
  }, [paletteIndex, paletteOpen])

  const selectPaletteItem = (item: AgentCommand) => {
    const token = slashToken ?? ''
    const rest = input.slice(1 + token.length)
    setInput(`/${item.name} ${rest.trimStart()}`)
    setPaletteDismissed(true)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || composingRef.current) {
      return
    }
    if (paletteOpen && filteredPalette.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setPaletteIndex((current) => (current + 1) % filteredPalette.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setPaletteIndex((current) => (current - 1 + filteredPalette.length) % filteredPalette.length)
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        selectPaletteItem(filteredPalette[Math.min(paletteIndex, filteredPalette.length - 1)])
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        selectPaletteItem(filteredPalette[Math.min(paletteIndex, filteredPalette.length - 1)])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setPaletteDismissed(true)
        return
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendMessage()
    }
  }

  /** 按当前输入构造发送给代理的内容部分。 */
  const composeParts = (text: string, commandMatch: RegExpExecArray | null): AgentInputPart[] => {
    const parts: AgentInputPart[] = []
    if (commandMatch) {
      const skill = (session.skills ?? []).find((item) => item.name === commandMatch[1])
      if (skill) {
        parts.push({type: 'skill', name: skill.name, path: skill.path})
        const rest = (commandMatch[2] ?? '').trim()
        if (rest) {
          parts.push({type: 'text', text: rest})
        }
        for (const attachment of attachments) {
          parts.push({type: 'attachment', attachmentId: attachment.id})
        }
        return parts
      }
    }
    if (text) {
      parts.push({type: 'text', text})
    }
    for (const attachment of attachments) {
      parts.push({type: 'attachment', attachmentId: attachment.id})
    }
    return parts
  }

  const sendMessage = () => {
    if (session.state === 'starting' || session.state === 'exited') {
      return
    }
    const text = input.trim()
    const hasQuote = displayStyle === 'compact' && Boolean(quotedSelection)
    if (!text && !hasQuote && attachments.length === 0) {
      return
    }
    const commandMatch = hasQuote ? null : /^\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(text)
    if (commandMatch && isAppLevelCommand(session.agent, commandMatch[1])) {
      const name = commandMatch[1]
      // 旁问和 fork 允许在执行中直接调用，其它应用级命令只在空闲时执行。
      const allowDuringWorking = name === 'btw' || name === 'fork'
      if (session.state !== 'idle' && !allowDuringWorking) {
        return
      }
      setNotice('')
      if (name === 'resume') {
        onLoadExternalSessions()
        setResumeDialogOpen(true)
        setInput('')
        return
      }
      if (name === 'clear') {
        if (agentFeatureSupported(session.agent, 'clearInPlace')) {
          onSend([{type: 'text', text: '/clear'}], '/clear', [])
          onClearChat()
        } else {
          onNewSession()
        }
        setInput('')
        setAttachments([])
        return
      }
      if (name === 'new') {
        onNewSession()
        setInput('')
        setAttachments([])
        return
      }
      if (name === 'compact') {
        const instruction = (commandMatch[2] ?? '').trim()
        if (!agentFeatureSupported(session.agent, 'compactInstruction') && instruction) {
          setNotice(`${agentKindLabel(session.agent)} 不支持压缩说明，将忽略说明并执行普通压缩`)
        }
        onCompact(instruction)
        setInput('')
        setAttachments([])
        return
      }
      if (name === 'stop') {
        onStop()
        setInput('')
        return
      }
      if (name === 'btw') {
        if ((sideQuestions ?? []).some((entry) => entry.pending)) {
          setNotice('当前会话已有旁问正在等待答案，请稍后再试')
          setInput('')
          return
        }
        const question = (commandMatch[2] ?? '').trim()
        if (question) {
          onAskSideQuestion(question)
          setInput('')
          setAttachments([])
          return
        }
        if ((sideQuestions ?? []).length > 0) {
          onOpenSideQuestion?.()
          setInput('')
          return
        }
        setNotice('用法：/btw 问题')
        setInput('')
        return
      }
      if (name === 'fork') {
        onFork?.((commandMatch[2] ?? '').trim())
        setInput('')
        setAttachments([])
        return
      }
      if (name === 'review') {
        setReviewError(undefined)
        setReviewDialogOpen(true)
        setInput('')
        return
      }
      if (name === 'rename') {
        const nextName = (commandMatch[2] ?? '').trim()
        setInput('')
        if (!nextName) {
          setNotice('用法：/rename 新名称')
          return
        }
        void (async () => {
          const ok = await onRenameChat(nextName)
          if (!ok) setNotice('重命名会话失败，请稍后重试')
        })()
        return
      }
      if (name === 'archive') {
        setChatActionError(undefined)
        setChatActionDialog('archive')
        setInput('')
        return
      }
      if (name === 'delete') {
        setChatActionError(undefined)
        setChatActionDialog('delete')
        setInput('')
        return
      }
      if (name === 'goal') {
        const rest = (commandMatch[2] ?? '').trim()
        setInput('')
        if (!rest) {
          if (session.goal) {
            setNotice(`当前目标：${session.goal.objective}（${goalStatusLabel(session.goal.status)}）`)
          } else {
            setNotice('当前会话没有设置目标')
          }
          return
        }
        if (rest.toLowerCase() === 'clear') {
          void (async () => {
            const ok = await onClearGoal()
            if (!ok) setNotice('清除会话目标失败')
          })()
          return
        }
        void (async () => {
          const ok = await onSetGoal(rest)
          if (!ok) setNotice('设置会话目标失败')
        })()
        return
      }
    }
    const messageText = hasQuote ? composeQuotedMessage(quotedSelection ?? '', text) : text
    const parts = composeParts(messageText, commandMatch)
    if (session.state === 'working') {
      onQueue(parts, messageText, attachments)
    } else {
      onSend(parts, messageText || '（附件）', attachments)
    }
    setInput('')
    setAttachments([])
    if (hasQuote) {
      onClearQuote()
    }
  }

  const selectAttachments = () => {
    void onSelectAttachments()
      .then((added) => setAttachments((current) => [...current, ...added]))
      .catch(() => {})
  }

  const removeAttachment = (attachment: AgentAttachment) => {
    onRemoveAttachment(attachment.id)
    setAttachments((current) => current.filter((item) => item.id !== attachment.id))
  }

  const addFiles = async (files: File[]) => {
    const added: AgentAttachment[] = []
    for (const file of files) {
      const path = (file as File & {path?: string}).path
      if (path) {
        try {
          added.push(...await onAddAttachmentPaths([path]))
        } catch {
          // The backend reports rejected attachments through the agent event stream.
        }
        continue
      }
      try {
        const dataURL = await readFileAsDataURL(file)
        const comma = dataURL.indexOf(',')
        if (comma < 0) {
          continue
        }
        added.push(...await onAddAttachmentData(file.name || '粘贴的附件', file.type || 'application/octet-stream', dataURL.slice(comma + 1)))
      } catch {
        // The backend reports rejected attachments through the agent event stream.
      }
    }
    if (added.length > 0) {
      setAttachments((current) => [...current, ...added])
    }
  }

  const addPaths = async (paths: string[]): Promise<AgentAttachment[]> => {
    if (paths.length === 0) {
      return []
    }
    try {
      const added = await onAddAttachmentPaths(paths)
      if (added.length > 0) {
        setAttachments((current) => [...current, ...added])
      }
      return added
    } catch {
      // The backend reports rejected attachments through the agent event stream.
      return []
    }
  }

  const insertTextAtCursor = (text: string) => {
    const textarea = inputRef.current
    if (!textarea) {
      setInput((current) => current + text)
      return
    }
    const start = textarea.selectionStart ?? textarea.value.length
    const end = textarea.selectionEnd ?? start
    setInput((current) => current.slice(0, start) + text + current.slice(end))
    requestAnimationFrame(() => {
      textarea.focus()
      const position = start + text.length
      textarea.setSelectionRange(position, position)
    })
  }

  const pastePathEntries = async (entries: Array<{path: string; text: string}>) => {
    let checks: AgentAttachmentPathCheck[]
    try {
      checks = await onCheckAttachmentPaths(entries.map((entry) => entry.path))
    } catch {
      const added = await addPaths(entries.map((entry) => entry.path))
      if (added.length === 0) {
        insertTextAtCursor(entries.map((entry) => entry.text).join('\n'))
      }
      return
    }
    const added: AgentAttachment[] = []
    const textParts: string[] = []
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index]
      const check = checks[index]
      if (!check || check.kind !== 'file') {
        textParts.push(entry.text)
        continue
      }
      try {
        const current = await onAddAttachmentPaths([entry.path])
        if (current.length > 0) {
          added.push(...current)
        } else {
          textParts.push(entry.text)
        }
      } catch {
        textParts.push(entry.text)
      }
    }
    if (added.length > 0) {
      setAttachments((current) => [...current, ...added])
    }
    if (textParts.length > 0) {
      insertTextAtCursor(textParts.join('\n'))
    }
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLElement>) => {
    const target = event.target
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target !== inputRef.current) {
      return
    }
    const files = Array.from(event.clipboardData?.files ?? [])
    if (files.length === 0) {
      for (const item of Array.from(event.clipboardData?.items ?? [])) {
        if (item.kind !== 'file') {
          continue
        }
        const file = item.getAsFile()
        if (file) {
          files.push(file)
        }
      }
    }
    if (files.length > 0) {
      event.preventDefault()
      void addFiles(files)
      return
    }

    const eventURI = event.clipboardData?.getData('text/uri-list') ?? ''
    const eventText = event.clipboardData?.getData('text/plain') ?? ''
    event.preventDefault()
    void (async () => {
      let nativeText = ''
      try {
        nativeText = await readTextFromClipboard()
      } catch {
        // Native clipboard is unavailable in browser development.
      }
      for (const candidate of [eventURI, eventText, nativeText]) {
        const entries = clipboardPathEntries(candidate)
        if (entries.length > 0) {
          await pastePathEntries(entries)
          return
        }
      }
      const inserted = eventText || nativeText
      if (inserted) {
        insertTextAtCursor(inserted)
      }
    })()
  }

  /** 校验审查目标并提交给后端。 */
  const submitReview = async () => {
    if (reviewSubmitting) return
    let target: AgentReviewTarget
    if (reviewType === 'baseBranch') {
      const branch = reviewBranch.trim()
      if (!branch) {
        setReviewError('请填写基准分支')
        return
      }
      target = {type: 'baseBranch', branch}
    } else if (reviewType === 'commit') {
      const sha = reviewSha.trim()
      if (!sha) {
        setReviewError('请填写提交 SHA')
        return
      }
      target = {type: 'commit', sha}
    } else if (reviewType === 'custom') {
      const instructions = reviewInstructions.trim()
      if (!instructions) {
        setReviewError('请填写自定义审查说明')
        return
      }
      target = {type: 'custom', instructions}
    } else {
      target = {type: 'uncommittedChanges'}
    }
    setReviewSubmitting(true)
    setReviewError(undefined)
    try {
      const ok = await onStartReview(target)
      if (!ok) {
        setReviewError('启动代码审查失败，请稍后重试')
        return
      }
      setReviewDialogOpen(false)
      setReviewType('uncommittedChanges')
      setReviewBranch('')
      setReviewSha('')
      setReviewInstructions('')
    } catch (error) {
      setReviewError(viewErrorMessage(error))
    } finally {
      setReviewSubmitting(false)
    }
  }

  /** 处理归档/删除确认；删除需要经过二次确认。 */
  const runChatAction = async () => {
    if (!chatActionDialog || chatActionSubmitting) return
    if (chatActionDialog === 'delete') {
      setChatActionError(undefined)
      setChatActionDialog('delete-final')
      return
    }
    setChatActionSubmitting(true)
    setChatActionError(undefined)
    try {
      const ok = chatActionDialog === 'archive' ? await onArchiveChat() : await onDeleteChat()
      if (!ok) {
        setChatActionError(chatActionDialog === 'archive' ? '归档会话失败，请稍后重试' : '删除会话失败，请稍后重试')
        return
      }
      setChatActionDialog(undefined)
    } catch (error) {
      setChatActionError(viewErrorMessage(error))
    } finally {
      setChatActionSubmitting(false)
    }
  }

  // 把输入区的粘贴、插入和聚焦能力暴露给聊天窗口根节点、备注面板和引用卡片。
  useEffect(() => {
    apiRef.current = {
      handlePaste,
      insertText: insertTextAtCursor,
      focus: () => inputRef.current?.focus(),
    }
  })

  return (
    <>
      <div className={cn('agent-compact-composer relative p-3', displayStyle === 'compact' ? 'border-t border-snap-outline/60' : 'border-t-2 border-snap-outline')} data-testid="agent-chat-composer">
        {notice && (
          <div className="mb-2 text-xs font-bold text-snap-muted" role="status" data-testid="agent-composer-notice">{notice}</div>
        )}
        {displayStyle === 'compact' && quotedSelection && (
          <div className="agent-compact-quote-card" data-testid="agent-composer-quote">
            <div className="agent-compact-quote-body">
              <span className="agent-compact-quote-label">引用</span>
              <span className="agent-compact-quote-text">{quotedSelection}</span>
            </div>
            <button type="button" className="agent-compact-quote-close" aria-label="取消引用" title="取消引用" onClick={onClearQuote}>
              <X className="h-3.5 w-3.5"/>
            </button>
          </div>
        )}
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {attachments.map((attachment) => (
              <div key={attachment.id} data-testid={`agent-attachment-${attachment.id}`} className="flex max-w-full items-center gap-2 rounded-snap border border-snap-outline px-2 py-1 text-xs">
                {attachment.previewDataUrl ? (
                  <img src={attachment.previewDataUrl} alt={attachment.name} className="h-8 w-8 rounded object-cover"/>
                ) : (
                  <FileText className="h-4 w-4 text-snap-muted"/>
                )}
                <span className="max-w-[180px] truncate">{attachment.name}</span>
                <button type="button" aria-label={`移除附件 ${attachment.name}`} className="text-snap-muted hover:text-snap-ink" onClick={() => removeAttachment(attachment)}>
                  <X className="h-3.5 w-3.5"/>
                </button>
              </div>
            ))}
          </div>
        )}

        {queuedMessages.length > 0 && (
          <div className="mb-2 grid gap-1" data-testid="agent-message-queue">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-snap-muted">
              <span>待发送队列（{queuedMessages.length}）</span>
              <span className="font-normal">回合结束后自动发送</span>
            </div>
            {queuedMessages.map((message) => (
              <QueuedMessageRow key={message.id} message={message} onEdit={onEditQueued} onRemove={onRemoveQueued} onSteer={onSteerQueued}/>
            ))}
          </div>
        )}

        {paletteOpen && filteredPalette.length > 0 && (
          <div ref={paletteRef} className={cn('absolute bottom-full left-3 right-3 z-30 mb-2 max-h-48 overflow-y-auto rounded-snap bg-snap-surface shadow-snap', displayStyle === 'compact' ? 'border border-snap-outline/70' : 'border-2 border-snap-outline')} data-testid="agent-command-palette">
            {filteredPalette.map((item, index) => (
              <button
                key={`${item.kind}-${item.name}`}
                type="button"
                data-palette-index={index}
                aria-selected={index === paletteIndex}
                onMouseEnter={() => setPaletteIndex(index)}
                onMouseDown={(event) => {
                  event.preventDefault()
                  selectPaletteItem(item)
                }}
                className={cn(
                  'flex w-full items-center gap-2 border-l-4 px-3 py-2 text-left text-sm',
                  index === paletteIndex ? 'border-snap-cobalt bg-snap-cobalt/15' : 'border-transparent hover:bg-snap-surface-2',
                )}
              >
                <span className="font-mono font-bold">/{item.name}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-snap-muted">{item.description || item.argumentHint || ''}</span>
                <span className="text-[10px] uppercase text-snap-muted">{item.kind === 'skill' ? 'skill' : '命令'}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <IconButton title="添加附件" aria-label="添加附件" size="sm" onClick={selectAttachments} disabled={session.state === 'exited'}>
            <Paperclip className="h-4 w-4"/>
          </IconButton>
          <textarea
            ref={inputRef}
            aria-label="代理聊天输入框"
            className={displayStyle === 'compact' ? 'agent-compact-composer-input' : 'min-h-[40px] flex-1 resize-none rounded-snap border-2 border-snap-outline bg-snap-surface px-3 py-2 text-sm text-snap-ink outline-none focus:border-snap-cobalt'}
            rows={1}
            value={input}
            placeholder={session.state === 'starting' ? '会话正在启动…' : session.state === 'working' ? '代理执行中，回车加入队列' : '输入消息，/ 打开命令面板'}
            disabled={session.state === 'starting' || session.state === 'exited'}
            onChange={(event) => {
              setInput(event.target.value)
              setNotice('')
            }}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => { composingRef.current = true }}
            onCompositionEnd={() => { composingRef.current = false }}
          />
          {session.state === 'working' ? (
            <>
              <button type="button" aria-label="加入队列" title="加入队列，回合结束后自动发送" className={cn('flex h-10 w-10 items-center justify-center rounded-snap bg-snap-cobalt text-white disabled:opacity-40', displayStyle === 'compact' ? 'border border-snap-outline/60' : 'border-2 border-snap-outline')} disabled={!input.trim() && !(displayStyle === 'compact' && quotedSelection) && attachments.length === 0} onClick={sendMessage}>
                <ListPlus className="h-4 w-4"/>
              </button>
              <button type="button" aria-label="停止代理回合" title="停止代理回合" className={cn('flex h-10 w-10 items-center justify-center rounded-snap bg-snap-surface text-snap-ink', displayStyle === 'compact' ? 'border border-snap-outline/60' : 'border-2 border-snap-outline')} onClick={onStop}>
                <Square className="h-4 w-4"/>
              </button>
            </>
          ) : (
            <button type="button" aria-label="发送代理消息" title="发送代理消息" className={cn('flex h-10 w-10 items-center justify-center rounded-snap bg-snap-cobalt text-white disabled:opacity-40', displayStyle === 'compact' ? 'border border-snap-outline/60' : 'border-2 border-snap-outline')} disabled={session.state !== 'idle'} onClick={sendMessage}>
              <Send className="h-4 w-4"/>
            </button>
          )}
        </div>
        {session.state === 'exited' && !session.readOnly && (
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-snap-error">
            <span>会话已退出。</span>
            <button type="button" className="font-bold underline" onClick={onNewSession}>重新启动</button>
          </div>
        )}
      </div>

      <SnapDialog open={resumeDialogOpen} onOpenChange={(open) => {
        setResumeDialogOpen(open)
        if (open) {
          onLoadExternalSessions()
        }
      }}>
        <SnapDialogContent>
          <SnapDialogHeader>
            <SnapDialogTitle>恢复历史会话</SnapDialogTitle>
          </SnapDialogHeader>
          {externalSessionsLoading ? (
            <p className="py-3 text-sm text-snap-muted">正在读取当前目录的本机会话…</p>
          ) : externalSessionsError ? (
            <div className="grid gap-2 py-2 text-sm text-snap-error">
              <span>{externalSessionsError}</span>
              <button type="button" className="justify-self-start font-bold underline" onClick={onLoadExternalSessions}>重试</button>
            </div>
          ) : externalSessions.length === 0 ? (
            <p className="py-3 text-sm text-snap-muted">当前任务目录下暂无本机会话记录。</p>
          ) : (
            <div className="grid max-h-80 gap-1 overflow-y-auto">
              {externalSessions.map((history) => (
                <button
                  key={`${history.agent}-${history.sessionRef}`}
                  type="button"
                  onClick={() => {
                    onRestoreExternalSession(history)
                    setResumeDialogOpen(false)
                  }}
                  className="flex items-center gap-2 rounded-snap border border-snap-outline px-3 py-2 text-left text-sm hover:bg-snap-surface-2"
                >
                  <History className="h-4 w-4 shrink-0 text-snap-violet"/>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold text-snap-ink">{history.alias?.trim() || history.title?.trim() || agentLabel(history.agent)}</span>
                    <span className="block truncate text-xs text-snap-muted">{agentLabel(history.agent)} · {history.updatedAt ? new Date(history.updatedAt).toLocaleString() : '历史会话'}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </SnapDialogContent>
      </SnapDialog>

      <SnapDialog open={reviewDialogOpen} onOpenChange={(open) => {
        if (reviewSubmitting) return
        setReviewDialogOpen(open)
        if (!open) setReviewError(undefined)
      }}>
        <SnapDialogContent className="max-w-md">
          <SnapDialogHeader>
            <SnapDialogTitle>代码审查</SnapDialogTitle>
            <SnapDialogDescription>选择代码审查目标，确认后将在当前会话中启动审查。</SnapDialogDescription>
          </SnapDialogHeader>
          <div role="radiogroup" aria-label="审查目标" className="grid gap-2 text-sm">
            {([
              ['uncommittedChanges', '未提交变更'],
              ['baseBranch', '基准分支'],
              ['commit', '提交'],
              ['custom', '自定义说明'],
            ] as Array<[AgentReviewTarget['type'], string]>).map(([value, label]) => (
              <label key={value} className="flex cursor-pointer items-center gap-2 rounded-snap border border-snap-outline px-2 py-1.5">
                <input
                  type="radio"
                  name="agent-review-target"
                  aria-label={label}
                  value={value}
                  checked={reviewType === value}
                  disabled={reviewSubmitting}
                  onChange={() => {
                    setReviewType(value)
                    setReviewError(undefined)
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          {reviewType === 'baseBranch' && (
            <label className="mt-3 grid gap-1 text-xs text-snap-ink">
              <span className="font-bold">基准分支</span>
              <input aria-label="基准分支名称" className="rounded border border-snap-outline bg-snap-surface px-2 py-1 text-sm" value={reviewBranch} disabled={reviewSubmitting} onChange={(event) => setReviewBranch(event.target.value)}/>
            </label>
          )}
          {reviewType === 'commit' && (
            <label className="mt-3 grid gap-1 text-xs text-snap-ink">
              <span className="font-bold">提交 SHA</span>
              <input aria-label="提交 SHA" className="rounded border border-snap-outline bg-snap-surface px-2 py-1 text-sm" value={reviewSha} disabled={reviewSubmitting} onChange={(event) => setReviewSha(event.target.value)}/>
            </label>
          )}
          {reviewType === 'custom' && (
            <label className="mt-3 grid gap-1 text-xs text-snap-ink">
              <span className="font-bold">自定义审查说明</span>
              <SnapTextarea aria-label="自定义审查说明" rows={3} value={reviewInstructions} disabled={reviewSubmitting} onChange={(event) => setReviewInstructions(event.target.value)}/>
            </label>
          )}
          {reviewError && <div role="alert" className="mt-2 text-xs font-bold text-snap-error">{reviewError}</div>}
          <SnapDialogFooter>
            <SnapButton variant="secondary" disabled={reviewSubmitting} onClick={() => setReviewDialogOpen(false)}>取消</SnapButton>
            <SnapButton variant="primary" disabled={reviewSubmitting} onClick={() => void submitReview()}>
              {reviewSubmitting ? '正在启动…' : '开始审查'}
            </SnapButton>
          </SnapDialogFooter>
        </SnapDialogContent>
      </SnapDialog>

      <SnapDialog open={Boolean(chatActionDialog)} onOpenChange={(open) => {
        if (chatActionSubmitting) return
        if (!open) {
          setChatActionDialog(undefined)
          setChatActionError(undefined)
        }
      }}>
        <SnapDialogContent className="max-w-md">
          <SnapDialogHeader>
            <SnapDialogTitle>
              {chatActionDialog === 'archive' ? '归档当前会话？' : chatActionDialog === 'delete-final' ? '再次确认删除？' : '删除当前会话？'}
            </SnapDialogTitle>
            <SnapDialogDescription>
              {chatActionDialog === 'archive'
                ? '归档后将关闭当前会话并从会话列表移除。'
                : chatActionDialog === 'delete-final'
                  ? '会话历史与本地记录将被删除且无法恢复。'
                  : '删除后将关闭当前会话；继续后会再次确认。'}
            </SnapDialogDescription>
          </SnapDialogHeader>
          {chatActionError && <div role="alert" className="mt-2 text-xs font-bold text-snap-error">{chatActionError}</div>}
          <SnapDialogFooter>
            <SnapButton variant="secondary" disabled={chatActionSubmitting} onClick={() => { setChatActionDialog(undefined); setChatActionError(undefined) }}>取消</SnapButton>
            <SnapButton
              variant={chatActionDialog === 'archive' ? 'primary' : 'danger'}
              disabled={chatActionSubmitting}
              onClick={() => void runChatAction()}
            >
              {chatActionSubmitting
                ? '处理中…'
                : chatActionDialog === 'archive' ? '归档' : chatActionDialog === 'delete-final' ? '确认删除' : '继续删除'}
            </SnapButton>
          </SnapDialogFooter>
        </SnapDialogContent>
      </SnapDialog>
    </>
  )
}

function QueuedMessageRow({message, onEdit, onRemove, onSteer}: {
  message: QueuedAgentMessage
  onEdit(messageID: string, text: string): void
  onRemove(messageID: string): void
  onSteer(messageID: string): void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.text)
  useEffect(() => {
    if (!editing) {
      setDraft(message.text)
    }
  }, [message.text, editing])
  const displayText = message.text || '（附件）'
  return (
    <div className="rounded-snap border border-snap-outline bg-snap-surface-2 px-2 py-1.5 text-xs" data-testid={`agent-queued-${message.id}`}>
      {editing ? (
        <div className="grid gap-1">
          <SnapTextarea aria-label="编辑排队消息" rows={2} value={draft} onChange={(event) => setDraft(event.target.value)}/>
          <div className="flex justify-end gap-2">
            <button type="button" className="font-bold text-snap-muted" onClick={() => { setDraft(message.text); setEditing(false) }}>取消</button>
            <button type="button" className="font-bold text-snap-cobalt disabled:opacity-40" disabled={!draft.trim()} onClick={() => { onEdit(message.id, draft.trim()); setEditing(false) }}>保存</button>
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="whitespace-pre-wrap break-words text-snap-ink">{displayText}</div>
            {message.attachments.length > 0 && (
              <div className="mt-1 truncate text-snap-muted">附件：{message.attachments.map((attachment) => attachment.name).join('、')}</div>
            )}
          </div>
          <button type="button" aria-label={`立即发送排队消息 ${displayText}`} className="shrink-0 font-bold text-snap-violet" onClick={() => onSteer(message.id)}>立即发送</button>
          <button type="button" aria-label={`编辑排队消息 ${displayText}`} className="shrink-0 font-bold text-snap-cobalt" onClick={() => { setDraft(message.text); setEditing(true) }}>编辑</button>
          <button type="button" aria-label={`删除排队消息 ${displayText}`} className="shrink-0 text-snap-muted hover:text-snap-error" onClick={() => onRemove(message.id)}><X className="h-3.5 w-3.5"/></button>
        </div>
      )}
    </div>
  )
}

function ChatItemViewComponent({
  item,
  displayStyle,
  onRespondApproval,
  onAnswerQuestion,
  onRespondElicitation,
  onRespondPrivilege,
  privilegeAgentLabel,
  privilegeSessionLabel,
  privilegeTaskTitle,
  onRetryLastMessage,
  editableSession = false,
  selectedUserMessageID,
  actionPending = false,
  editingText,
  editSubmitting = false,
  editTruncated = false,
  editError,
  onSelectUserMessage,
  onEditUserMessage,
  onDeleteUserMessage,
  onOpenImage,
  onEditTextChange,
  onCancelEdit,
  onSubmitEdit,
  detailLoading = false,
  detailError,
  onRetryDetail,
  onExpandChange,
}: {
  item: AgentChatItem
  displayStyle: AgentChatDisplayStyle
  onRespondApproval(requestId: string, decision: string): void
  onAnswerQuestion(requestId: string, answers: AgentQuestionAnswer[]): void
  onRespondElicitation?(requestId: string, action: string, content?: Record<string, unknown>): Promise<boolean> | boolean
  onRespondPrivilege(requestId: string, password: string, cancelled: boolean): Promise<void>
  privilegeAgentLabel?: string
  privilegeSessionLabel?: string
  privilegeTaskTitle?: string
  onRetryLastMessage(): void
  editableSession?: boolean
  selectedUserMessageID?: string
  actionPending?: boolean
  editingText?: string
  editSubmitting?: boolean
  editTruncated?: boolean
  editError?: string
  onSelectUserMessage?(item: AgentChatItem): void
  onEditUserMessage?(item: AgentChatItem): void
  onDeleteUserMessage?(item: AgentChatItem): void
  onOpenImage?(attachment: AgentAttachment): void
  onEditTextChange?(text: string): void
  onCancelEdit?(): void
  onSubmitEdit?(): void
  detailLoading?: boolean
  detailError?: string
  onRetryDetail?: () => void
  onExpandChange?: (expanded: boolean) => void
}) {
  if (item.kind === 'user') {
    if (parseAgentSystemNotification(item.text)) {
      return null
    }
    const editing = editingText !== undefined
    const selected = item.id === selectedUserMessageID
    if (editing) {
      return (
        <div className="flex justify-end" data-testid={`agent-message-${item.id}`} data-agent-user-message={item.id}>
          <UserMessageEditor
            displayStyle={displayStyle}
            text={editingText ?? ''}
            attachments={item.attachments ?? []}
            submitting={editSubmitting}
            truncated={editTruncated}
            error={editError}
            onChange={(text) => onEditTextChange?.(text)}
            onCancel={() => onCancelEdit?.()}
            onSubmit={() => onSubmitEdit?.()}
            onOpenImage={(attachment) => onOpenImage?.(attachment)}
          />
        </div>
      )
    }
    return (
      <div className="relative grid justify-items-end" data-testid={`agent-message-${item.id}`} data-agent-user-message={item.id}>
        <div
          onClick={(event) => {
            event.stopPropagation()
            onSelectUserMessage?.(item)
          }}
          className={cn(
            'min-w-0 max-w-[80%] px-3 py-2 text-sm text-snap-ink',
            displayStyle === 'compact'
              ? 'agent-compact-bubble agent-compact-bubble--user'
              : 'rounded-snap border-2 border-snap-outline bg-snap-surface-2',
            selected && 'cursor-pointer',
          )}
          data-agent-user-message-bubble={item.id}
          data-selection-message-id={displayStyle === 'compact' ? item.id : undefined}
        >
          {displayStyle === 'compact' ? (
            <div className="agent-compact-user-markdown">
              <Markdown text={item.text ?? ''}/>
            </div>
          ) : (
            <div className="whitespace-pre-wrap break-words">{item.text}</div>
          )}
          {item.attachments && item.attachments.length > 0 && (
            <UserMessageAttachmentList attachments={item.attachments} displayStyle={displayStyle} onOpenImage={(attachment) => onOpenImage?.(attachment)}/>
          )}
        </div>
        {selected && editableSession && (
          <div
            className="absolute right-1 top-full z-20 mt-1 flex items-center gap-1 rounded-full border border-snap-outline bg-snap-surface/95 p-1 shadow-snap"
            data-testid={`agent-user-message-actions-${item.id}`}
          >
            <button
              type="button"
              aria-label="编辑消息"
              title="编辑消息"
              disabled={actionPending}
              className="flex h-7 w-7 items-center justify-center rounded-full text-snap-cobalt hover:bg-snap-surface-2 disabled:opacity-40"
              onClick={(event) => {
                event.stopPropagation()
                onEditUserMessage?.(item)
              }}
            >
              <Pencil className="h-3.5 w-3.5"/>
            </button>
            <button
              type="button"
              aria-label="删除消息"
              title="删除消息"
              disabled={actionPending}
              className="flex h-7 w-7 items-center justify-center rounded-full text-snap-error hover:bg-snap-surface-2 disabled:opacity-40"
              onClick={(event) => {
                event.stopPropagation()
                onDeleteUserMessage?.(item)
              }}
            >
              <Trash2 className="h-3.5 w-3.5"/>
            </button>
          </div>
        )}
      </div>
    )
  }
  if (item.kind === 'assistant') {
    if (displayStyle === 'compact') {
      return (
        <div className="agent-compact-message-row--agent" data-testid={`agent-message-${item.id}`}>
          <div className="agent-compact-bubble agent-compact-bubble--agent" data-selection-message-id={item.id}>
            <StreamingMarkdown text={item.text ?? ''} streaming={item.streaming === true}/>
          </div>
        </div>
      )
    }
    return (
      <div className="min-w-0 w-full text-sm" data-testid={`agent-message-${item.id}`}>
        <StreamingMarkdown text={item.text ?? ''} streaming={item.streaming === true}/>
      </div>
    )
  }
  if (item.kind === 'tool') {
    if (item.diff || item.fileChange) {
      return <DiffCard item={item} displayStyle={displayStyle} detailLoading={detailLoading} detailError={detailError} onRetryDetail={onRetryDetail} onExpandChange={onExpandChange}/>
    }
    return (
      <ToolCard
        item={item}
        displayStyle={displayStyle}
        detailLoading={detailLoading}
        detailError={detailError}
        onRetryDetail={onRetryDetail}
        onExpandChange={onExpandChange}
        onOpenImage={(image) => onOpenImage?.({
          id: `tool-image-${item.id}-${image.name ?? 'image'}`, name: image.name || '工具图片', path: '',
          kind: 'image', size: 0, previewDataUrl: image.dataUrl, copied: true,
        })}
      />
    )
  }
  if (item.kind === 'error') {
    return (
      <div className="agent-compact-error-card flex min-w-0 items-start gap-2 rounded-snap border-2 border-snap-error/50 bg-snap-error/5 px-3 py-2 text-sm text-snap-error">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0"/>
        <div className="min-w-0 flex-1">
          <span className="whitespace-pre-wrap break-words">{item.text}</span>
          <button type="button" className="mt-2 block text-xs font-bold underline" onClick={onRetryLastMessage}>重试上一条消息</button>
        </div>
      </div>
    )
  }
  if (item.kind === 'approval' && item.request) {
    return <ApprovalCard item={item} onRespond={onRespondApproval}/>
  }
  if (item.kind === 'question') {
    return <QuestionCard item={item} onAnswer={onAnswerQuestion}/>
  }
  if (item.kind === 'elicitation' && item.elicitation) {
    return <ElicitationCard item={item} elicitation={item.elicitation} onRespond={onRespondElicitation ?? (async () => false)}/>
  }
  if (item.kind === 'compaction' && item.compaction) {
    const {state, trigger, preTokens, error} = item.compaction
    if (state === 'failed') {
      return (
        <div className="flex min-w-0 items-start gap-2 rounded-snap border-2 border-snap-error/50 bg-snap-error/5 px-3 py-2 text-xs text-snap-error" data-testid={`agent-compaction-${item.id}`}>
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0"/>
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">上下文压缩失败{error ? `：${error}` : ''}</span>
        </div>
      )
    }
    const triggerLabel = trigger === 'manual' ? '手动' : trigger === 'auto' ? '自动' : ''
    const details = [triggerLabel ? `${triggerLabel}压缩` : '', preTokens !== undefined ? `压缩前 ${preTokens} tokens` : ''].filter(Boolean).join(' · ')
    return (
      <div className="agent-compaction-divider flex min-w-0 items-center gap-2 py-1 text-xs text-snap-muted" data-testid={`agent-compaction-${item.id}`}>
        <span className="h-px min-w-2 flex-1 bg-snap-outline/50"/>
        <span className="shrink-0">上下文已压缩{details ? `（${details}）` : ''}</span>
        <span className="h-px min-w-2 flex-1 bg-snap-outline/50"/>
      </div>
    )
  }
  if (item.kind === 'notice' && item.notice) {
    const notice = item.notice
    if (notice.kind === 'review') {
      return (
        <div className="agent-compaction-divider flex min-w-0 items-center gap-2 py-1 text-xs text-snap-muted" data-testid={`agent-review-${item.id}`}>
          <span className="h-px min-w-2 flex-1 bg-snap-outline/50"/>
          <span className="min-w-0 break-words text-center">{notice.text}{notice.details ? `（${notice.details}）` : ''}</span>
          <span className="h-px min-w-2 flex-1 bg-snap-outline/50"/>
        </div>
      )
    }
    const tone = notice.level === 'error'
      ? 'border-snap-error/50 bg-snap-error/5 text-snap-error'
      : notice.level === 'info'
        ? 'border-snap-outline/60 bg-snap-surface text-snap-muted'
        : 'border-snap-amber/50 bg-snap-amber/5 text-snap-ink'
    return (
      <div className={cn('flex min-w-0 items-start gap-2 rounded-snap border-2 px-3 py-2 text-xs', tone)} data-testid={`agent-notice-${item.id}`}>
        <Bell className="mt-0.5 h-4 w-4 shrink-0"/>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="break-words font-bold">{notice.text}</span>
          {notice.details && <span className="whitespace-pre-wrap break-words opacity-80">{notice.details}</span>}
        </div>
      </div>
    )
  }
  if (item.kind === 'privilege' && item.privilege) {
    return (
      <PrivilegeCard
        item={item}
        agentLabel={privilegeAgentLabel}
        sessionLabel={privilegeSessionLabel}
        taskTitle={privilegeTaskTitle}
        onRespond={onRespondPrivilege}
      />
    )
  }
  return null
}

// 未变化的消息条目保持原 item 引用，memo 可直接跳过渲染。
const ChatItemView = memo(ChatItemViewComponent)

/** 拼接模型请求失败/重试中的状态提示。 */
function agentRequestErrorText(error: AgentRequestError): string {
  const message = error.message.trim() || '未知错误'
  if (error.retrying && error.attempt && error.maxRetries) {
    return `模型请求失败，正在重试（${error.attempt}/${error.maxRetries}）：${message}`
  }
  if (error.retrying) {
    return `模型请求失败，正在重试：${message}`
  }
  return `模型请求失败：${message}`
}

/** 返回调用后端截断接口时使用的时间线消息标识。 */
function userMessageTargetID(item: AgentChatItem): string {
  return item.id
}

/** 用户消息里的附件展示：图片显示缩略图并可点击放大，其它附件显示文件名。 */
function UserMessageAttachmentList({attachments, onOpenImage}: {
  attachments: AgentAttachment[]
  displayStyle: AgentChatDisplayStyle
  onOpenImage(attachment: AgentAttachment): void
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((attachment) => {
        const isImage = attachment.kind === 'image' || Boolean(attachment.previewDataUrl?.startsWith('data:image/'))
        return (
          <div key={attachment.id} data-testid={`agent-message-attachment-${attachment.id}`} className="flex max-w-full items-center gap-2 rounded border border-snap-outline px-1.5 py-1 text-xs text-snap-muted">
            {isImage && attachment.previewDataUrl ? (
              <button
                type="button"
                aria-label={`放大查看图片 ${attachment.name}`}
                title="点击放大查看"
                className="shrink-0 overflow-hidden rounded border border-snap-outline"
                onClick={(event) => {
                  event.stopPropagation()
                  onOpenImage(attachment)
                }}
              >
                <img src={attachment.previewDataUrl} alt={attachment.name} className="h-14 w-14 object-cover"/>
              </button>
            ) : isImage ? (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-snap-outline text-snap-muted" aria-hidden="true">
                <ImageIcon className="h-4 w-4"/>
              </span>
            ) : (
              <FileText className="h-4 w-4 shrink-0 text-snap-muted"/>
            )}
            <span className="max-w-[180px] truncate">{attachment.name}</span>
          </div>
        )
      })}
    </div>
  )
}

/** 用户消息气泡原地编辑框；回车换行，Ctrl/Cmd+Enter 或按钮提交。 */
function UserMessageEditor({
  displayStyle,
  text,
  attachments,
  submitting,
  truncated,
  error,
  onChange,
  onCancel,
  onSubmit,
  onOpenImage,
}: {
  displayStyle: AgentChatDisplayStyle
  text: string
  attachments: AgentAttachment[]
  submitting: boolean
  truncated: boolean
  error?: string
  onChange(text: string): void
  onCancel(): void
  onSubmit(): void
  onOpenImage(attachment: AgentAttachment): void
}) {
  return (
    <div
      className={cn('relative grid min-w-0 gap-2', displayStyle === 'compact' ? 'w-full max-w-[92%]' : 'w-full max-w-[85%]')}
      data-testid="agent-user-message-editor"
      onClick={(event) => event.stopPropagation()}
    >
      <textarea
        aria-label="编辑用户消息"
        autoFocus
        rows={Math.min(6, Math.max(2, text.split('\n').length))}
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return
          }
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            onSubmit()
          }
        }}
        className="min-h-[64px] w-full resize-y rounded-snap border-2 border-snap-outline bg-snap-surface-2 px-3 py-2 pr-20 text-sm text-snap-ink outline-none focus:border-snap-cobalt"
      />
      <div
        className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-full border border-snap-outline bg-snap-surface/95 p-1 shadow-snap"
        data-testid="agent-user-message-editor-actions"
      >
        <button
          type="button"
          aria-label="取消"
          title="取消"
          disabled={submitting}
          className="flex h-7 w-7 items-center justify-center rounded-full text-snap-muted hover:bg-snap-surface-2 disabled:opacity-40"
          onClick={onCancel}
        >
          <X className="h-3.5 w-3.5"/>
        </button>
        <button
          type="button"
          data-testid="agent-edit-submit"
          aria-label={truncated ? '重试发送' : '保存并重发'}
          title={truncated ? '重试发送' : '保存并重发'}
          disabled={submitting || !text.trim()}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-snap-cobalt text-white disabled:opacity-40"
          onClick={onSubmit}
        >
          {truncated ? <RotateCcw className="h-3.5 w-3.5"/> : <Send className="h-3.5 w-3.5"/>}
        </button>
      </div>
      {attachments.length > 0 && (
        <UserMessageAttachmentList attachments={attachments} displayStyle={displayStyle} onOpenImage={onOpenImage}/>
      )}
      {error && <div role="alert" data-testid="agent-edit-error" className="text-xs font-bold text-snap-error">{error}</div>}
    </div>
  )
}

/** openbot 风格的流光文字动画层。 */
function ActivityShine({text}: {text: string}) {
  return (
    <span className="agent-activity-shine" aria-hidden="true">
      <span className="agent-activity-shine-text">{text}</span>
    </span>
  )
}

function ToolExecutionCardComponent({thinking, tools, reducedMotion, displayStyle, onOpenImage, onExpandChange, detailLoading, detailError, onRetryDetail}: ToolExecutionCardProps) {
  const [expanded, setExpanded] = useState(false)
  const detailIDs = [...(thinking?.stepIds ?? []), ...tools.map((tool) => tool.stepId).filter((id): id is string => Boolean(id))]
  const toggleExpanded = () => setExpanded((current) => {
    const next = !current
    onExpandChange?.(next, detailIDs)
    return next
  })
  const activeIndex = tools.length > 0 ? tools.map((tool) => tool.status).lastIndexOf('running') : -1
  const shownIndex = tools.length > 0 ? (activeIndex >= 0 ? activeIndex : tools.length - 1) : -1
  const shownTool = shownIndex >= 0 ? tools[shownIndex] : undefined
  const failed = tools.some((tool) => tool.status === 'error')
  const fullThinking = thinking?.text ?? ''
  const preview = thinking ? oneLine(fullThinking, 100) || '思考中…' : ''
  const truncated = Boolean(thinking) && fullThinking !== preview
  const expandable = tools.length > 0 || truncated
  const testId = thinking ? `agent-thinking-tools-${thinking.id}` : `agent-tool-group-${tools[0]?.id ?? 'empty'}`
  const execution = shownTool && (
    <>
      <span className="shrink-0 text-sm font-bold leading-6 text-snap-ink">执行:</span>
      <div className="relative h-6 min-w-0 flex-1 overflow-hidden">
        <RollingExecutionText tool={shownTool} reducedMotion={reducedMotion}/>
      </div>
      {tools.length > 1 && <span className="shrink-0 text-xs leading-6 tabular-nums text-snap-muted">{shownIndex + 1}/{tools.length}</span>}
      {activeIndex >= 0 && <span className="shrink-0 text-xs leading-6 text-snap-amber">执行中</span>}
      {activeIndex < 0 && failed && <span className="shrink-0 text-xs leading-6 text-snap-error">失败</span>}
    </>
  )
  const thinkingHeader = (
    <>
      {expandable
        ? (expanded ? <ChevronDown className="h-4 w-4 shrink-0"/> : <ChevronRight className="h-4 w-4 shrink-0"/>)
        : <span className="h-4 w-4 shrink-0"/>}
      <span className="shrink-0 font-bold text-snap-violet">[思考]</span>
      <span className="min-w-0 flex-1 truncate text-snap-muted" title={thinking?.text}>{preview}</span>
    </>
  )
  return (
    <div
      className={cn(
        'min-w-0 overflow-hidden',
        displayStyle === 'compact' ? 'rounded-xl' : 'rounded-snap border-2 border-snap-outline bg-snap-surface',
      )}
      data-testid={testId}
    >
      {thinking ? (
        expandable ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={toggleExpanded}
            className={cn('flex w-full min-w-0 items-center gap-2 px-3 pt-2 text-left text-sm', tools.length === 0 && 'pb-2')}
          >
            {thinkingHeader}
          </button>
        ) : (
          <div className="flex w-full min-w-0 items-center gap-2 px-3 pb-2 pt-2 text-sm">
            {thinkingHeader}
          </div>
        )
      ) : (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={toggleExpanded}
          className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm"
        >
          {expanded ? <ChevronDown className="h-4 w-4 shrink-0"/> : <ChevronRight className="h-4 w-4 shrink-0"/>}
          {execution}
        </button>
      )}
      {expanded && (detailLoading || detailError) && (
        <div className="border-t border-snap-outline/40 px-3 py-2 text-xs text-snap-muted" data-testid="agent-step-detail-status">
          {detailLoading && <span>正在加载详情…</span>}
          {detailError && (
            <span className="text-snap-error">{detailError}
              {onRetryDetail && <button type="button" className="ml-2 font-bold underline" onClick={onRetryDetail}>重试</button>}
            </span>
          )}
        </div>
      )}
      {thinking && execution && (
        <div className="flex min-w-0 items-end gap-2 px-3 py-2">
          {execution}
        </div>
      )}
      {expanded && (
        <div className={cn('grid min-w-0 gap-2 px-3 py-2', displayStyle === 'compact' ? 'border-t border-snap-outline/30' : 'border-t border-snap-outline/40')}>
          {truncated && <div className="whitespace-pre-wrap break-words text-xs text-snap-muted">{thinking?.text}</div>}
          {tools.map((tool) => tool.diff ? <DiffCard key={tool.id} item={tool} displayStyle={displayStyle}/> : <ToolCard key={tool.id} item={tool} displayStyle={displayStyle} onOpenImage={onOpenImage}/>)}
        </div>
      )}
    </div>
  )
}

type ToolExecutionCardProps = {
  thinking?: AgentChatItem
  tools: AgentChatItem[]
  reducedMotion: boolean
  displayStyle: AgentChatDisplayStyle
  onOpenImage?: (image: AgentToolImage) => void
  onExpandChange?: (expanded: boolean, ids: string[]) => void
  detailLoading?: boolean
  detailError?: string
  onRetryDetail?: () => void
}

// 分组每次都会生成新的 tools 数组，按元素引用比较，避免无关的工具组重渲染。
export function toolExecutionCardPropsEqual(previous: ToolExecutionCardProps, next: ToolExecutionCardProps): boolean {
  return previous.thinking === next.thinking
    && previous.reducedMotion === next.reducedMotion
    && previous.displayStyle === next.displayStyle
    && previous.onOpenImage === next.onOpenImage
    && previous.onExpandChange === next.onExpandChange
    && previous.detailLoading === next.detailLoading
    && previous.detailError === next.detailError
    && previous.onRetryDetail === next.onRetryDetail
    && sameToolItems(previous.tools, next.tools)
}

const ToolExecutionCard = memo(ToolExecutionCardComponent, toolExecutionCardPropsEqual)

function sameToolItems(previous: AgentChatItem[], next: AgentChatItem[]): boolean {
  return previous.length === next.length && previous.every((tool, index) => tool === next[index])
}

function RollingExecutionText({tool, reducedMotion}: {tool: AgentChatItem; reducedMotion: boolean}) {
  const text = toolExecutionSummary(tool)
  const [display, setDisplay] = useState({current: text, previous: ''})
  useEffect(() => {
    setDisplay((current) => current.current === text ? current : {current: text, previous: current.current})
  }, [text])
  useEffect(() => {
    if (!display.previous) {
      return
    }
    const timer = window.setTimeout(() => setDisplay((current) => ({current: current.current, previous: ''})), 420)
    return () => window.clearTimeout(timer)
  }, [display.previous])
  if (reducedMotion) {
    return <span className="block truncate font-mono text-sm leading-6 text-snap-ink">{display.current}</span>
  }
  return (
    <>
      {display.previous && (
        <span key={`out-${display.previous}`} className="thinking-tool-line-out absolute inset-x-0 bottom-0 truncate font-mono text-sm leading-6 text-snap-muted">{display.previous}</span>
      )}
      {/* 首次渲染只静态显示；只有真正切换工具时才播放从下方进入的动画。 */}
      <span key={`in-${display.current}`} className={cn('absolute inset-x-0 bottom-0 block truncate font-mono text-sm leading-6 text-snap-ink', display.previous && 'thinking-tool-line-in')}>{display.current}</span>
    </>
  )
}

/** 工具和文件变更条目外观：详细样式用粗边框卡片，精简样式用轻量条目。 */
function toolEntryClassName(displayStyle: AgentChatDisplayStyle): string {
  return displayStyle === 'compact'
    ? 'agent-compact-card min-w-0 max-w-full overflow-hidden'
    : 'min-w-0 max-w-full overflow-hidden rounded-snap border-2 border-snap-outline'
}

function ToolCard({item, displayStyle, onOpenImage, detailLoading = false, detailError, onRetryDetail, onExpandChange}: {
  item: AgentChatItem
  displayStyle: AgentChatDisplayStyle
  onOpenImage?: (image: AgentToolImage) => void
  detailLoading?: boolean
  detailError?: string
  onRetryDetail?: () => void
  onExpandChange?: (expanded: boolean) => void
}) {
  const [open, setOpen] = useState(item.status === 'error' || item.status === 'failed')
  const [subagentOpen, setSubagentOpen] = useState(false)
  const subagentItems = item.subagentItems ?? []
  const hasSubagentError = subagentItems.some((sub) => sub.kind === 'tool' && (sub.status === 'error' || sub.status === 'failed'))
  useEffect(() => {
    if (item.status === 'error' || item.status === 'failed') {
      setOpen(true)
    }
  }, [item.status])
  useEffect(() => {
    if (hasSubagentError) {
      setSubagentOpen(true)
    }
  }, [hasSubagentError])
  const input = item.input ? (typeof item.input === 'string' ? item.input : JSON.stringify(item.input, null, 2)) : ''
  const statusLabel = item.status === 'error' || item.status === 'failed' ? '失败'
    : item.status === 'running' || item.status === 'inProgress' ? '执行中'
      : item.status === 'stopped' || item.status === 'interrupted' ? '已停止'
        : '完成'
  const status = item.status === 'running' && item.durationMs ? `${statusLabel} ${formatToolDuration(item.durationMs)}` : statusLabel
  const label = item.name === 'skill' ? '技能' : item.name === 'file-change' ? '文件修改' : item.name === 'plan' ? '计划' : item.name === 'web-search' ? '搜索' : item.name === 'image-view' ? '图片' : item.name === 'subagent' ? '子代理' : '工具'
  const title = oneLine(item.title ?? '', 120)
  return (
    <div className={toolEntryClassName(displayStyle)} data-testid={`agent-tool-${item.id}`}>
      <button type="button" className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm" onClick={() => setOpen((current) => {
        const next = !current
        onExpandChange?.(next)
        return next
      })}>
        {open ? <ChevronDown className="h-4 w-4 shrink-0"/> : <ChevronRight className="h-4 w-4 shrink-0"/>}
        <span className="shrink-0 font-bold">{title ? `${label}：` : label}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-snap-muted" title={item.title}>{title}</span>
        <span className={cn('shrink-0 text-xs', item.status === 'error' ? 'text-snap-error' : item.status === 'running' ? 'text-snap-amber' : 'text-snap-muted')}>{status}</span>
      </button>
      {subagentItems.length > 0 && (
        <div className="border-t border-snap-outline/40" data-testid={`agent-subagent-${item.id}`}>
          <button
            type="button"
            aria-expanded={subagentOpen}
            data-testid={`agent-subagent-toggle-${item.id}`}
            onClick={() => setSubagentOpen((current) => !current)}
            className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-xs"
          >
            {subagentOpen ? <ChevronDown className="h-4 w-4 shrink-0"/> : <ChevronRight className="h-4 w-4 shrink-0"/>}
            <span className="shrink-0 font-bold text-snap-ink">子代理过程（{subagentItems.length}）</span>
            {hasSubagentError && <span className="shrink-0 text-snap-error">含失败步骤</span>}
          </button>
          {subagentOpen && (
            <div className="grid min-w-0 gap-2 border-t border-snap-outline/30 px-3 py-2">
              {subagentItems.map((sub) => {
                if (sub.kind === 'assistant') {
                  return <div key={sub.id} className="whitespace-pre-wrap break-words text-xs text-snap-ink">{sub.text}</div>
                }
                if (sub.kind === 'reasoning') {
                  return <div key={sub.id} className="whitespace-pre-wrap break-words text-xs text-snap-muted">{sub.text}</div>
                }
                if (sub.kind === 'tool') {
                  return sub.diff
                    ? <DiffCard key={sub.id} item={sub} displayStyle={displayStyle}/>
                    : <ToolCard key={sub.id} item={sub} displayStyle={displayStyle} onOpenImage={onOpenImage}/>
                }
                return null
              })}
            </div>
          )}
        </div>
      )}
      {((item.images && item.images.length > 0) || (item.imagesOmitted ?? 0) > 0) && (
        <div className="grid min-w-0 gap-2 px-3 pb-2" data-testid={`agent-tool-images-${item.id}`}>
          {item.images?.map((image, index) => (
            <button
              key={`${item.id}-image-${index}`}
              type="button"
              aria-label={`查看图片 ${image.name || index + 1}`}
              title={image.name || '查看图片'}
              onClick={() => onOpenImage?.(image)}
              className="block w-fit max-w-full overflow-hidden rounded border-2 border-snap-outline bg-snap-surface-2 text-left"
            >
              <img src={image.dataUrl} alt={image.name || '工具图片'} className="max-h-56 max-w-full object-contain"/>
            </button>
          ))}
          {(item.imagesOmitted ?? 0) > 0 && (
            <span className="text-xs text-snap-muted">另有 {item.imagesOmitted} 张图片已省略</span>
          )}
        </div>
      )}
      {open && (
        <div className="grid min-w-0 gap-2 border-t border-snap-outline/40 px-3 py-2 text-xs">
          {detailLoading && <span className="text-snap-muted" data-testid="agent-step-detail-loading">正在加载详情…</span>}
          {detailError && (
            <span className="text-snap-error" data-testid="agent-step-detail-error">{detailError}
              {onRetryDetail && <button type="button" className="ml-2 font-bold underline" onClick={onRetryDetail}>重试</button>}
            </span>
          )}
          {input && <pre className="max-h-48 max-w-full overflow-auto rounded bg-snap-surface-2 p-2 font-mono">{input}</pre>}
          {item.filePath && <div className="min-w-0 break-all font-mono">{item.filePath} {item.additions !== undefined && <span className="text-snap-cobalt">+{item.additions}</span>} {item.deletions !== undefined && <span className="text-snap-error">-{item.deletions}</span>}</div>}
          {item.output && <pre className="max-h-64 max-w-full overflow-auto whitespace-pre-wrap rounded bg-snap-surface-2 p-2 font-mono">{item.output}</pre>}
          <div className="flex gap-3 text-snap-muted">
            {item.exitCode !== undefined && <span>退出码 {item.exitCode}</span>}
            {item.durationMs ? <span>{Math.round(item.durationMs / 100) / 10}s</span> : null}
          </div>
        </div>
      )}
    </div>
  )
}

function DiffCard({item, displayStyle, detailLoading = false, detailError, onRetryDetail, onExpandChange}: {
  item: AgentChatItem
  displayStyle: AgentChatDisplayStyle
  detailLoading?: boolean
  detailError?: string
  onRetryDetail?: () => void
  onExpandChange?: (expanded: boolean) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const lines = diffLines(item.diff ?? '')
  const derived = diffCounts(lines)
  const additions = item.additions ?? derived.additions
  const deletions = item.deletions ?? derived.deletions
  const fullPath = item.filePath || item.title || ''
  const fileCount = Math.max(diffFileCount(item.diff ?? ''), 1)
  const title = fileCount > 1 ? `${fileCount} 个文件` : fileName(fullPath)
  const status = item.status === 'error' ? '失败' : item.status === 'running' ? '执行中' : '完成'
  return (
    <div className={toolEntryClassName(displayStyle)} data-testid={`agent-diff-${item.id}`}>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => {
          const next = !current
          onExpandChange?.(next)
          return next
        })}
        className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm"
      >
        {expanded ? <ChevronDown className="h-4 w-4 shrink-0"/> : <ChevronRight className="h-4 w-4 shrink-0"/>}
        <span className="shrink-0 font-bold text-snap-cobalt">[文件变更]</span>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 truncate font-mono text-xs text-snap-muted" title={fullPath}>{title}</span>
          <span className="agent-diff-count-add shrink-0 text-xs font-bold">+{additions}</span>
          <span className="agent-diff-count-del shrink-0 text-xs font-bold">-{deletions}</span>
        </div>
        <span className={cn('shrink-0 text-xs', item.status === 'error' ? 'text-snap-error' : 'text-snap-muted')}>{status}</span>
      </button>
      {expanded && (
        <div className="border-t border-snap-outline/40">
          {fullPath && <div className="break-all px-3 py-1 font-mono text-[11px] text-snap-muted">{fullPath}</div>}
          {detailLoading && <div className="px-3 py-2 text-xs text-snap-muted" data-testid="agent-step-detail-loading">正在加载详情…</div>}
          {detailError && (
            <div className="px-3 py-2 text-xs text-snap-error" data-testid="agent-step-detail-error">{detailError}
              {onRetryDetail && <button type="button" className="ml-2 font-bold underline" onClick={onRetryDetail}>重试</button>}
            </div>
          )}
          <div className="agent-diff max-h-[28rem] overflow-auto py-1 font-mono text-xs">
            {lines.map((line, index) => (
              <div key={index} className={cn('agent-diff-line', `agent-diff-line--${line.kind}`)}>{line.text || ' '}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// 文件变更标题只显示文件名，展开后再显示完整路径。
function fileName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

function diffCounts(lines: Array<{kind: DiffLineKind}>): {additions: number; deletions: number} {
  let additions = 0
  let deletions = 0
  for (const line of lines) {
    if (line.kind === 'add') {
      additions += 1
    } else if (line.kind === 'del') {
      deletions += 1
    }
  }
  return {additions, deletions}
}

// 从 diff 的 +++ 头统计涉及的文件数量；解析失败时按一个文件处理。
function diffFileCount(diff: string): number {
  const files = new Set<string>()
  for (const line of diff.split('\n')) {
    if (!line.startsWith('+++ ')) {
      continue
    }
    const path = line.slice(4).split('\t')[0].replace(/^b\//, '').trim()
    if (path && path !== '/dev/null') {
      files.add(path)
    }
  }
  return files.size
}

type DiffLineKind = 'add' | 'del' | 'hunk' | 'header' | 'context'

function diffLines(diff: string): Array<{kind: DiffLineKind; text: string}> {
  return diff.split('\n').map((text) => {
    if (text.startsWith('+++') || text.startsWith('---')) {
      return {kind: 'header', text}
    }
    if (text.startsWith('@@')) {
      return {kind: 'hunk', text}
    }
    if (text.startsWith('+')) {
      return {kind: 'add', text}
    }
    if (text.startsWith('-')) {
      return {kind: 'del', text}
    }
    return {kind: 'context', text}
  })
}

// viewErrorMessage 提取可读错误文案，供对话框和面板展示。
function viewErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return '操作失败，请重试'
}

// rewindMessageUnavailableReason 返回消息不能还原文件的原因；空字符串表示可用。
function rewindMessageUnavailableReason(
  session: AgentSessionRecord,
  onRewindFiles: ((messageID: string) => Promise<AgentFileRewindResult>) | undefined,
  message?: AgentChatItem,
): string {
  if (!agentFeatureSupported(session.agent, 'rewindFiles')) return `${agentKindLabel(session.agent)} 会话不支持还原文件改动。`
  if (session.readOnly || session.state === 'exited' || session.state === 'starting') return '当前会话不是实时会话，无法还原文件改动。'
  if (!onRewindFiles) return '当前窗口未提供文件还原能力。'
  if (!message?.id) return '这条消息没有可用的检查点标识。'
  return ''
}

// mcpStatusLabel 返回 MCP 连接状态的中文名称。
function mcpStatusLabel(status: string): string {
  switch (status) {
    case 'connected': return '已连接'
    case 'pending': return '连接中'
    case 'failed': return '连接失败'
    case 'needs-auth': return '需要认证'
    case 'disabled': return '已停用'
    case 'unknown': return '未知'
    default: return status || '未知'
  }
}

// mcpAuthStatusLabel 返回 MCP 认证状态的中文名称。
function mcpAuthStatusLabel(status: string): string {
  switch (status) {
    case 'oAuth': return 'OAuth'
    case 'bearerToken': return 'Bearer Token'
    case 'notLoggedIn': return '未登录'
    case 'unsupported': return '不支持认证'
    case 'unknown': return '未知'
    default: return status
  }
}

function AgentMCPPanel({servers, refreshing, error, onRefresh}: {
  servers: AgentMCPServer[]
  refreshing: boolean
  error?: string
  onRefresh(): void
}) {
  return (
    <div className="grid min-w-0 gap-2" data-testid="agent-mcp-panel">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="font-display text-sm font-bold text-snap-ink">MCP 服务</span>
        <button
          type="button"
          aria-label="刷新 MCP 状态"
          disabled={refreshing}
          className="rounded-snap border-2 border-snap-outline px-2 py-0.5 text-xs font-bold text-snap-ink disabled:opacity-50"
          onClick={onRefresh}
        >
          {refreshing ? '刷新中…' : '刷新'}
        </button>
      </div>
      {error && <div role="alert" className="min-w-0 whitespace-pre-wrap break-all rounded-snap border border-snap-error/40 bg-snap-error/5 px-2 py-1 text-xs text-snap-error">刷新失败：{error}</div>}
      <div className="grid min-w-0 gap-2">
        {servers.map((server) => (
          <div key={server.name} className="grid min-w-0 gap-0.5 rounded-snap border border-snap-outline bg-snap-surface-2 p-2 text-xs" data-testid={`agent-mcp-server-${server.name}`}>
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="min-w-0 truncate font-bold text-snap-ink">{server.name}</span>
              <span className="shrink-0 text-snap-muted">{mcpStatusLabel(server.status)}</span>
            </div>
            {server.authStatus && <div className="text-snap-muted">认证：{mcpAuthStatusLabel(server.authStatus)}</div>}
            {server.toolCount !== undefined && <div className="text-snap-muted">工具数：{server.toolCount}</div>}
            {server.error && <div className="min-w-0 whitespace-pre-wrap break-all text-snap-error">{server.error}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

// goalStatusLabel 返回 Codex 会话目标状态的中文名称。
function goalStatusLabel(status: string): string {
  switch (status) {
    case 'active': return '进行中'
    case 'paused': return '已暂停'
    case 'blocked': return '受阻'
    case 'usageLimited': return '用量受限'
    case 'budgetLimited': return '预算受限'
    case 'complete': return '已完成'
    default: return status || '未知'
  }
}

function formatGoalDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.floor(seconds % 60)
  return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`
}

function AgentGoalPanel({goal, displayStyle}: {goal: AgentGoal; displayStyle: AgentChatDisplayStyle}) {
  const tokenText = goal.tokensUsed !== undefined || goal.tokenBudget !== undefined
    ? `${formatUsageTokens(goal.tokensUsed ?? 0)}${goal.tokenBudget !== undefined ? ` / ${formatUsageTokens(goal.tokenBudget)}` : ''} tokens`
    : ''
  const duration = goal.timeUsedSeconds !== undefined ? formatGoalDuration(goal.timeUsedSeconds) : ''
  return (
    <div
      className={cn(
        'flex min-w-0 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-xs',
        displayStyle === 'compact' ? 'border-b border-snap-outline/40' : 'border-b border-snap-outline/40 bg-snap-surface-2/60',
      )}
      data-testid="agent-goal-panel"
    >
      <span className="font-display font-bold text-snap-ink">会话目标</span>
      <span className="min-w-0 flex-1 break-words text-snap-ink" data-testid="agent-goal-objective">{goal.objective}</span>
      <span className="rounded-full border border-snap-outline px-2 py-0.5 font-bold text-snap-muted">{goalStatusLabel(goal.status)}</span>
      {tokenText && <span className="text-snap-muted" data-testid="agent-goal-tokens">{tokenText}</span>}
      {duration && <span className="text-snap-muted" data-testid="agent-goal-time">耗时 {duration}</span>}
    </div>
  )
}

// buildElicitationContent 校验表单字段并生成提交给 Codex 的 content 对象。
function buildElicitationContent(fields: AgentElicitationField[], values: Record<string, unknown>): {content?: Record<string, unknown>; error?: string} {
  const content: Record<string, unknown> = {}
  for (const field of fields) {
    const label = field.title?.trim() || field.name
    const raw = values[field.name]
    if (field.type === 'boolean') {
      const boolValue = raw === true
      if (field.required) content[field.name] = boolValue
      else if (raw !== undefined) content[field.name] = boolValue
      continue
    }
    if (field.type === 'multiSelect') {
      const selected = Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === 'string') : []
      if (selected.length === 0) {
        if (field.required) return {error: `请选择${label}`}
        continue
      }
      const allowed = new Set((field.options ?? []).map((option) => option.value))
      if (selected.some((entry) => allowed.size > 0 && !allowed.has(entry))) return {error: `${label}包含无效选项`}
      content[field.name] = selected
      continue
    }
    const text = typeof raw === 'string' ? raw.trim() : ''
    if (!text) {
      if (field.required) return {error: field.type === 'enum' ? `请选择${label}` : `请填写${label}`}
      continue
    }
    switch (field.type) {
      case 'number':
      case 'integer': {
        const numberValue = Number(text)
        if (!Number.isFinite(numberValue)) return {error: `${label}必须是数字`}
        if (field.type === 'integer' && !Number.isInteger(numberValue)) return {error: `${label}必须是整数`}
        content[field.name] = numberValue
        break
      }
      case 'enum': {
        const allowed = new Set((field.options ?? []).map((option) => option.value))
        if (allowed.size > 0 && !allowed.has(text)) return {error: `${label}包含无效选项`}
        content[field.name] = text
        break
      }
      default:
        content[field.name] = text
        break
    }
  }
  return {content}
}

function ElicitationCard({item, elicitation, onRespond}: {
  item: AgentChatItem
  elicitation: AgentElicitationData
  onRespond(requestId: string, action: string, content?: Record<string, unknown>): Promise<boolean> | boolean
}) {
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [error, setError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const [localResolved, setLocalResolved] = useState<string>()
  const resolved = item.decision || localResolved
  const fields = elicitation.schema?.fields ?? []

  const updateValue = (name: string, value: unknown) => {
    setValues((current) => ({...current, [name]: value}))
  }
  const submit = async (action: string) => {
    if (submitting || resolved) return
    setError(undefined)
    let content: Record<string, unknown> | undefined
    if (action === 'accept' && elicitation.mode === 'form') {
      const built = buildElicitationContent(fields, values)
      if (built.error) {
        setError(built.error)
        return
      }
      content = built.content
    }
    setSubmitting(true)
    try {
      const ok = await onRespond(elicitation.requestId, action, content)
      if (ok === false) {
        setError('提交失败，请重试')
        return
      }
      setLocalResolved(action)
    } catch (submitError) {
      setError(viewErrorMessage(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  const actionLabel = resolved === 'accept' ? '接受' : resolved === 'decline' ? '拒绝' : resolved === 'cancel' ? '取消' : ''
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-snap border-2 border-snap-violet/50 bg-snap-violet/5 p-3 text-sm" data-testid={`agent-elicitation-${elicitation.requestId}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="font-display text-sm font-bold text-snap-ink">MCP 授权请求</div>
        {elicitation.serverName && <span className="shrink-0 text-xs font-bold text-snap-muted">{elicitation.serverName}</span>}
      </div>
      {elicitation.message && <div className="mt-1 whitespace-pre-wrap break-words text-xs text-snap-muted">{elicitation.message}</div>}
      {elicitation.mode === 'form' && (
        <div className="mt-2 grid gap-2">
          {fields.map((field) => {
            const label = field.title?.trim() || field.name
            const value = values[field.name]
            if (field.type === 'boolean') {
              return (
                <label key={field.name} className="flex items-center gap-2 text-xs text-snap-ink">
                  <input type="checkbox" aria-label={label} checked={value === true} disabled={Boolean(resolved) || submitting} onChange={(event) => updateValue(field.name, event.target.checked)}/>
                  <span>{label}{field.required ? ' *' : ''}</span>
                </label>
              )
            }
            if (field.type === 'enum') {
              return (
                <label key={field.name} className="grid gap-1 text-xs text-snap-ink">
                  <span className="font-bold">{label}{field.required ? ' *' : ''}</span>
                  <select
                    aria-label={label}
                    className="rounded border border-snap-outline bg-snap-surface px-2 py-1 text-sm"
                    value={typeof value === 'string' ? value : ''}
                    disabled={Boolean(resolved) || submitting}
                    onChange={(event) => updateValue(field.name, event.target.value)}
                  >
                    <option value="">请选择</option>
                    {(field.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
              )
            }
            if (field.type === 'multiSelect') {
              const selected = Array.isArray(value) ? value as string[] : []
              return (
                <fieldset key={field.name} className="grid gap-1 text-xs text-snap-ink">
                  <legend className="font-bold">{label}{field.required ? ' *' : ''}</legend>
                  <div className="flex flex-wrap gap-2">
                    {(field.options ?? []).map((option) => {
                      const checked = selected.includes(option.value)
                      return (
                        <label key={option.value} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            aria-label={`${label} ${option.label}`}
                            checked={checked}
                            disabled={Boolean(resolved) || submitting}
                            onChange={(event) => updateValue(field.name, event.target.checked ? [...selected, option.value] : selected.filter((entry) => entry !== option.value))}
                          />
                          <span>{option.label}</span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              )
            }
            return (
              <label key={field.name} className="grid gap-1 text-xs text-snap-ink">
                <span className="font-bold">{label}{field.required ? ' *' : ''}</span>
                <input
                  type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
                  step={field.type === 'integer' ? 1 : field.type === 'number' ? 'any' : undefined}
                  aria-label={label}
                  className="rounded border border-snap-outline bg-snap-surface px-2 py-1 text-sm"
                  value={typeof value === 'string' ? value : ''}
                  disabled={Boolean(resolved) || submitting}
                  onChange={(event) => updateValue(field.name, event.target.value)}
                />
              </label>
            )
          })}
          {fields.length === 0 && <div className="text-xs text-snap-muted">该表单没有需要填写的字段，可直接接受。</div>}
        </div>
      )}
      {elicitation.mode === 'url' && (
        <div className="mt-2 grid gap-2 rounded bg-snap-surface-2 p-2 text-xs">
          {elicitation.url && <div className="break-all text-snap-muted">{elicitation.url}</div>}
          {elicitation.url && (
            <div>
              <button type="button" className="rounded-snap border-2 border-snap-outline px-2 py-1 font-bold text-snap-cobalt" onClick={() => void openExternalURL(elicitation.url ?? '')}>
                打开链接
              </button>
            </div>
          )}
        </div>
      )}
      {elicitation.mode === 'unsupported' && (
        <div className="mt-2 text-xs text-snap-muted">当前授权表单格式不受支持，只能拒绝或取消。</div>
      )}
      {error && <div role="alert" className="mt-2 text-xs font-bold text-snap-error">{error}</div>}
      <div className="mt-2 flex flex-wrap gap-2">
        {elicitation.mode !== 'unsupported' && (
          <button type="button" disabled={Boolean(resolved) || submitting} className="rounded-snap border-2 border-snap-cobalt bg-snap-cobalt px-2 py-1 text-xs font-bold text-white disabled:opacity-40" onClick={() => void submit('accept')}>
            接受
          </button>
        )}
        <button type="button" disabled={Boolean(resolved) || submitting} className="rounded-snap border-2 border-snap-outline px-2 py-1 text-xs font-bold text-snap-ink disabled:opacity-40" onClick={() => void submit('decline')}>
          拒绝
        </button>
        <button type="button" disabled={Boolean(resolved) || submitting} className="rounded-snap border-2 border-snap-outline px-2 py-1 text-xs font-bold text-snap-ink disabled:opacity-40" onClick={() => void submit('cancel')}>
          取消
        </button>
      </div>
      {resolved && <div className="mt-2 text-xs text-snap-muted">已提交：{actionLabel || resolved}</div>}
    </div>
  )
}

type ApprovalAction = {label: string; value: string; variant: 'primary' | 'secondary' | 'danger'}

// approvalActionsFor 按审批请求的可用操作生成按钮，缺省时兼容旧版四按钮请求。
function approvalActionsFor(request: NonNullable<AgentChatItem['request']>): ApprovalAction[] {
  const isPlan = request.kind === 'plan'
  let values = request.options ?? []
  if (values.length === 0) {
    values = isPlan
      ? ['plan-approve-auto', 'plan-approve-manual', 'plan-continue']
      : ['allow-once', 'allow-session', 'deny', 'deny-interrupt']
  }
  if (!isPlan && request.allowSession === false) {
    values = values.filter((value) => value !== 'allow-session')
  }
  const humanCommand = request.approvalKind === 'humanCommand'
  const actions: ApprovalAction[] = []
  for (const value of values) {
    switch (value) {
      case 'allow-once':
        actions.push({label: humanCommand ? '允许' : '允许一次', value, variant: 'primary'})
        break
      case 'allow-session':
        actions.push({label: '本次会话始终允许', value, variant: 'secondary'})
        break
      case 'deny':
        actions.push({label: '拒绝并继续', value, variant: 'secondary'})
        break
      case 'deny-interrupt':
        actions.push({label: '拒绝并中断', value, variant: 'danger'})
        break
      case 'allow-execpolicy':
        actions.push({label: '以后允许同类命令', value, variant: 'secondary'})
        break
      case 'allow-network':
        actions.push({label: '允许该主机', value, variant: 'secondary'})
        break
      case 'plan-approve-auto':
        actions.push({label: '批准并自动接受编辑', value, variant: 'primary'})
        break
      case 'plan-approve-manual':
        actions.push({label: '批准并逐项审批', value, variant: 'secondary'})
        break
      case 'plan-continue':
        actions.push({label: '继续规划', value, variant: 'secondary'})
        break
      default:
        break
    }
  }
  return actions
}

// formatApprovalValue 把审批详情格式化为便于阅读的文本。
function formatApprovalValue(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (value === undefined || value === null) {
    return ''
  }
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

// formatApprovalCommandActions 把 Codex 命令动作解析数组拼成一行一条的摘要。
function formatApprovalCommandActions(actions: unknown): string {
  if (!Array.isArray(actions)) {
    return formatApprovalValue(actions)
  }
  return actions.map((entry) => {
    if (typeof entry === 'string') {
      return entry
    }
    if (!entry || typeof entry !== 'object') {
      return formatApprovalValue(entry)
    }
    const action = entry as Record<string, unknown>
    const parts: string[] = []
    if (typeof action.name === 'string' && action.name) parts.push(action.name)
    if (typeof action.command === 'string' && action.command) parts.push(action.command)
    if (typeof action.path === 'string' && action.path) parts.push(action.path)
    if (typeof action.query === 'string' && action.query) parts.push(action.query)
    if (parts.length > 0) {
      return parts.join(' · ')
    }
    return typeof action.type === 'string' ? action.type : formatApprovalValue(entry)
  }).join('\n')
}

// approvalKindLabel 返回 Codex 审批类型的可读名称。
function approvalKindLabel(kind: string): string {
  switch (kind) {
    case 'humanCommand':
      return '受管人工命令'
    case 'writeStdin':
      return '终端输入'
    case 'command':
      return '命令'
    default:
      return kind
  }
}

function ApprovalCard({item, onRespond}: {item: AgentChatItem; onRespond(requestId: string, decision: string): void}) {
  const request = item.request!
  const [decision, setDecision] = useState(item.decision)
  useEffect(() => setDecision(item.decision), [item.decision])
  const actions = approvalActionsFor(request)
  const isPlan = request.kind === 'plan'
  const planText = request.plan?.trim()
  const details: Array<{label: string; text: string}> = []
  if (request.cwd) details.push({label: '工作目录', text: request.cwd})
  if (request.approvalKind) details.push({label: '审批类型', text: approvalKindLabel(request.approvalKind)})
  if (request.commandActions !== undefined) {
    const summary = formatApprovalCommandActions(request.commandActions)
    if (summary) details.push({label: '命令动作', text: summary})
  }
  if (request.grantRoot) details.push({label: '授权根目录', text: request.grantRoot})
  if (request.permissions !== undefined && request.permissions !== null) {
    const permissions = formatApprovalValue(request.permissions)
    if (permissions && permissions !== '{}') details.push({label: '申请权限', text: permissions})
  }
  if (request.blockedPath) details.push({label: '阻塞路径', text: request.blockedPath})
  if (request.decisionReason) details.push({label: '决定原因', text: request.decisionReason})
  if (request.agentId) details.push({label: '子代理', text: request.agentId})
  if (request.toolUseId) details.push({label: '工具调用', text: request.toolUseId})
  if (request.execPolicyAmendment && request.execPolicyAmendment.length > 0) {
    details.push({label: '同类命令放行规则', text: request.execPolicyAmendment.join('\n')})
  }
  if (request.networkPolicyAmendments !== undefined && request.networkPolicyAmendments !== null) {
    const network = formatApprovalValue(request.networkPolicyAmendments)
    if (network && network !== '[]') details.push({label: '网络主机规则', text: network})
  }
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-snap border-2 border-snap-amber/60 bg-snap-amber/5 p-3 text-sm" data-testid={`agent-approval-${request.requestId}`}>
      <div className="font-display text-sm font-bold text-snap-ink">{request.title}</div>
      {request.description && <div className="mt-1 whitespace-pre-wrap break-words text-xs text-snap-muted">{request.description}</div>}
      {isPlan && (planText ? (
        <div className="mt-2 max-h-64 max-w-full overflow-auto rounded bg-snap-surface-2 p-2 text-xs" data-testid={`agent-approval-plan-${request.requestId}`}>
          <Markdown text={request.plan ?? ''}/>
        </div>
      ) : (
        <div className="mt-2 text-xs text-snap-muted">未提供计划正文，以下为原始输入。</div>
      ))}
      {details.length > 0 && (
        <dl className="mt-2 grid gap-1 rounded bg-snap-surface-2 p-2 text-xs">
          {details.map((detail) => (
            <div key={detail.label} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
              <dt className="font-bold text-snap-muted">{detail.label}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words text-snap-ink">{detail.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {(!isPlan || !planText) && request.input !== undefined && (
        <pre className="mt-2 max-h-32 max-w-full overflow-auto rounded bg-snap-surface-2 p-2 text-xs">{formatApprovalValue(request.input)}</pre>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {actions.map((action) => (
          <button
            key={action.value}
            type="button"
            data-variant={action.variant}
            disabled={Boolean(decision)}
            onClick={() => {
              setDecision(action.value)
              onRespond(request.requestId, action.value)
            }}
            className={cn(
              'rounded-snap border-2 px-2 py-1 text-xs font-bold disabled:opacity-40',
              action.variant === 'primary' ? 'border-snap-cobalt bg-snap-cobalt text-white' : action.variant === 'danger' ? 'border-snap-error text-snap-error' : 'border-snap-outline text-snap-ink',
            )}
          >
            {action.label}
          </button>
        ))}
      </div>
      {decision && <div className="mt-2 text-xs text-snap-muted">已处理：{decisionLabel(decision)}</div>}
    </div>
  )
}

function QuestionCard({item, onAnswer}: {item: AgentChatItem; onAnswer(requestId: string, answers: AgentQuestionAnswer[]): void}) {
  const questions = item.questions ?? []
  const [values, setValues] = useState<Record<string, string>>({})
  const submitted = item.submitted
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-snap border-2 border-snap-violet/50 bg-snap-violet/5 p-3 text-sm" data-testid={`agent-question-${item.id}`}>
      <div className="font-display text-sm font-bold">需要你的回答</div>
      <div className="mt-2 grid min-w-0 gap-3">
        {questions.map((question) => {
          const selected = (values[question.id] ?? '').split(',').map((value) => value.trim()).filter(Boolean)
          return (
            <div key={question.id} className="grid gap-1">
              {question.header && <span className="text-xs font-bold text-snap-muted">{question.header}</span>}
              <span className="break-words text-sm font-bold">{question.question}</span>
              {question.options && question.options.length > 0 && (
                <div className="grid gap-1">
                  {question.options.map((option, index) => {
                    const isSelected = selected.includes(option)
                    return (
                      <button
                        key={option}
                        type="button"
                        disabled={submitted}
                        aria-pressed={isSelected}
                        className={cn(
                          'grid grid-cols-[minmax(0,40%)_minmax(0,1fr)] items-start gap-2 rounded border px-2 py-1.5 text-left text-xs disabled:opacity-40',
                          isSelected ? 'border-snap-cobalt bg-snap-cobalt/10 font-bold text-snap-cobalt' : 'border-snap-outline',
                        )}
                        onClick={() => {
                          if (question.multiSelect) {
                            const next = isSelected ? selected.filter((value) => value !== option) : [...selected, option]
                            setValues((current) => ({...current, [question.id]: next.join(', ')}))
                          } else {
                            setValues((current) => ({...current, [question.id]: option}))
                          }
                        }}
                      >
                        <span className="min-w-0 break-words font-bold">{option}</span>
                        <span className="min-w-0 break-words text-snap-muted">{question.optionDescriptions?.[index] ?? ''}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              <input
                aria-label={`回答 ${question.question}`}
                className="rounded border-2 border-snap-outline bg-snap-surface px-2 py-1 text-sm"
                type={question.secret ? 'password' : 'text'}
                value={values[question.id] ?? ''}
                disabled={submitted}
                onChange={(event) => setValues((current) => ({...current, [question.id]: event.target.value}))}
              />
            </div>
          )
        })}
      </div>
      <button
        type="button"
        disabled={submitted}
        className="agent-compact-primary-button mt-2 rounded-snap border-2 border-snap-cobalt bg-snap-cobalt px-2 py-1 text-xs font-bold text-white disabled:opacity-40"
        onClick={() => {
          const answers = questions.map((question) => ({questionId: question.id, answers: values[question.id] ? [values[question.id]] : []}))
          onAnswer(item.id, answers)
        }}
      >
        提交回答
      </button>
      {submitted && <div className="mt-2 text-xs text-snap-muted">已提交</div>}
    </div>
  )
}

// 模块级常量：避免每次渲染都创建新的插件列表和组件类型，导致链接/代码块被卸载重建。
const markdownRemarkPlugins = [remarkGfm]

type AgentFileCacheEntry = {
  promise: Promise<AgentFileLink>
  link?: AgentFileLink
}

type AgentFileMarkdownContextValue = {
  taskId?: string
  streaming: boolean
  cache?: Map<string, AgentFileCacheEntry>
  resolveFile?: (taskId: string, target: string) => Promise<AgentFileLink>
  saveFile?: (taskId: string, target: string) => Promise<string>
  onOpenImage?: (src: string, name: string) => void
  onNotice?: (message: string) => void
}

const AgentFileMarkdownContext = createContext<AgentFileMarkdownContextValue>({streaming: false})

type AgentFileResolveState = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  link?: AgentFileLink
  error?: string
}

/** 返回元素引用与是否进入可视区域，用于本地图片和 HTML 预览的按需加载。 */
function useElementVisibility() {
  const elementRef = useRef<HTMLElement | null>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (visible) {
      return
    }
    const element = elementRef.current
    if (!element) {
      return
    }
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, {rootMargin: '200px'})
    observer.observe(element)
    return () => observer.disconnect()
  }, [visible])
  const setElement = (element: HTMLElement | null) => {
    elementRef.current = element
  }
  return {setElement, visible}
}

/** 按任务和原始目标解析本地文件信息，同一条消息重复渲染时复用同一个解析请求。 */
function useResolvedAgentFile(target: string, context: AgentFileMarkdownContextValue, visible: boolean): AgentFileResolveState {
  const [state, setState] = useState<AgentFileResolveState>({status: 'idle'})
  const taskId = context.taskId
  const streaming = context.streaming
  const resolveFile = context.resolveFile
  const cache = context.cache
  const key = taskId ? `${taskId}\u0000${target}` : ''
  const cachedEntry = key ? cache?.get(key) : undefined
  useEffect(() => {
    if (!taskId || !resolveFile || streaming || !visible) {
      return
    }
    const existingEntry = cache?.get(key)
    if (existingEntry?.link) {
      setState({status: 'ready', link: existingEntry.link})
      return
    }
    let active = true
    setState({status: 'loading'})
    let entry = existingEntry
    if (!entry) {
      let promise: Promise<AgentFileLink>
      try {
        promise = Promise.resolve(resolveFile(taskId, target))
      } catch (error) {
        promise = Promise.reject(error)
      }
      entry = {promise}
      cache?.set(key, entry)
    }
    entry.promise.then((link) => {
      entry.link = link
      if (active) {
        setState({status: 'ready', link})
      }
    }).catch((error: unknown) => {
      if (active) {
        setState({status: 'error', error: viewErrorMessage(error)})
      }
    })
    return () => {
      active = false
    }
  }, [cache, key, resolveFile, streaming, target, taskId, visible])
  if (streaming) {
    return {status: 'idle'}
  }
  if (cachedEntry?.link) {
    return {status: 'ready', link: cachedEntry.link}
  }
  return state
}

function agentFileFallbackName(target: string): string {
  const value = target.replace(/^<|>$/g, '').replace(/^file:\/\//i, '').split(/[?#]/)[0]
  const segment = value.split(/[\\/]/).filter(Boolean).pop()
  if (!segment) {
    return value || target
  }
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function reactNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(reactNodeText).join('')
  }
  return ''
}

/** 本地文件处理失败时回退到原链接文字，点击时尝试另存为。 */
function LocalAgentFileFallbackLink({target, label, saving, onSave}: {
  target: string
  label: ReactNode
  saving: boolean
  onSave(): void
}) {
  return (
    <a
      href={target}
      aria-busy={saving}
      onClick={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      {label}
    </a>
  )
}

/** 本地图片：加载失败时退回原链接文字。 */
function LocalAgentFileImage({link, target, alt, label, saving, onSave, context}: {
  link: AgentFileLink
  target: string
  alt: string
  label: ReactNode
  saving: boolean
  onSave(): void
  context: AgentFileMarkdownContextValue
}) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return <LocalAgentFileFallbackLink target={target} label={label} saving={saving} onSave={onSave}/>
  }
  const openImage = () => {
    context.onOpenImage?.(link.url, alt || link.name)
  }
  return (
    <button
      type="button"
      aria-label={`放大查看图片 ${alt || link.name}`}
      title="点击放大查看"
      className="agent-local-file-image block max-w-full cursor-zoom-in overflow-hidden rounded-snap border border-snap-outline bg-snap-surface p-0 text-left"
      onClick={openImage}
    >
      <img
        src={link.url}
        alt={alt || link.name}
        loading="lazy"
        className="max-h-80 max-w-full object-contain"
        onError={() => setFailed(true)}
      />
    </button>
  )
}

/** 本地 HTML 沙箱 iframe，同时监听原生 error 以便测试和加载失败时回退。 */
function LocalAgentHtmlFrame({link, fullscreen, retryToken, onError}: {
  link: AgentFileLink
  fullscreen: boolean
  retryToken: number
  onError(): void
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const errorHandlerRef = useRef(onError)
  errorHandlerRef.current = onError
  useEffect(() => {
    const frame = frameRef.current
    if (!frame) {
      return
    }
    const handleError = () => errorHandlerRef.current()
    frame.addEventListener('error', handleError)
    return () => frame.removeEventListener('error', handleError)
  }, [fullscreen, retryToken])
  return (
    <iframe
      ref={frameRef}
      title={`页面预览 ${link.name}`}
      src={link.url}
      sandbox="allow-scripts allow-forms allow-popups allow-modals"
      referrerPolicy="unsafe-url"
      className={fullscreen ? 'h-full w-full border-0 bg-white' : 'h-64 w-full border-0 bg-white'}
      onError={() => errorHandlerRef.current()}
    />
  )
}

/** 本地 HTML 隔离预览：沙箱 iframe 限制权限，支持放大查看与失败重试。 */
function LocalAgentHtmlPreview({link, label, context}: {
  link: AgentFileLink
  label: ReactNode
  context: AgentFileMarkdownContextValue
}) {
  const [expanded, setExpanded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retryToken, setRetryToken] = useState(0)
  const title = typeof label === 'string' && label.trim() ? label.trim() : link.name
  const retry = () => {
    setFailed(false)
    setRetryToken((current) => current + 1)
  }
  const renderFrame = (fullscreen: boolean) => (
    <LocalAgentHtmlFrame
      key={`${retryToken}-${fullscreen ? 'full' : 'inline'}`}
      link={link}
      fullscreen={fullscreen}
      retryToken={retryToken}
      onError={() => setFailed(true)}
    />
  )
  const renderFailure = () => (
    <div role="alert" data-testid="agent-html-preview-error" className="flex h-64 flex-col items-center justify-center gap-2 bg-snap-surface text-xs text-snap-muted">
      <span>页面无法预览</span>
      <button type="button" className="rounded-snap border border-snap-outline px-2 py-1 font-bold text-snap-ink hover:border-snap-cobalt" onClick={retry}>
        重试
      </button>
    </div>
  )
  return (
    <div data-testid="agent-html-preview" className="agent-local-file-html my-2 w-full overflow-hidden rounded-snap border border-snap-outline bg-snap-surface">
      <div className="flex items-center justify-between gap-2 border-b border-snap-outline/60 px-2 py-1 text-xs">
        <span className="min-w-0 flex-1 truncate font-bold text-snap-ink">{title}</span>
        <button
          type="button"
          aria-label={`放大预览 ${title}`}
          title="全屏查看"
          className="shrink-0 rounded-snap border border-snap-outline px-2 py-0.5 font-bold text-snap-cobalt hover:border-snap-cobalt"
          onClick={() => setExpanded(true)}
        >
          放大
        </button>
      </div>
      {expanded ? <div className="flex h-64 items-center justify-center text-xs text-snap-muted">正在全屏预览…</div> : failed ? renderFailure() : renderFrame(false)}
      {expanded && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`页面预览 ${title}`}
          data-testid="agent-html-lightbox"
          className="fixed inset-0 z-[100] flex flex-col bg-black/70 p-4"
          onClick={(event) => { if (event.target === event.currentTarget) setExpanded(false) }}
        >
          <div className="mb-2 flex items-center justify-between gap-2 rounded-snap bg-snap-surface px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-bold text-snap-ink">{title}</span>
            <button
              type="button"
              aria-label="关闭页面预览"
              title="关闭"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-snap-outline text-snap-ink hover:border-snap-cobalt"
              onClick={() => setExpanded(false)}
            >
              <X className="h-4 w-4"/>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-snap bg-white">
            {failed ? renderFailure() : renderFrame(true)}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

/** Markdown 中的本地文件链接或图片入口：按需解析并渲染图片、HTML 预览或下载链接。 */
function LocalAgentFileEntry({target, label, alt, mode}: {
  target: string
  label?: ReactNode
  alt?: string
  mode: 'link' | 'image'
}) {
  const context = useContext(AgentFileMarkdownContext)
  const fileTarget = normalizeLocalAgentFileTarget(target)
  const {setElement, visible} = useElementVisibility()
  const resolved = useResolvedAgentFile(fileTarget, context, visible)
  const [saving, setSaving] = useState(false)
  const fallbackName = alt || reactNodeText(label) || agentFileFallbackName(fileTarget)
  const fallbackLabel = label ?? fallbackName
  const save = async () => {
    if (saving) {
      return
    }
    if (!context.taskId || !context.saveFile) {
      context.onNotice?.('当前环境不支持另存为')
      return
    }
    setSaving(true)
    try {
      const saved = await context.saveFile(context.taskId, fileTarget)
      if (saved) {
        context.onNotice?.(`已保存文件：${saved}`)
      }
    } catch (error) {
      context.onNotice?.(`保存文件失败：${viewErrorMessage(error)}`)
    } finally {
      setSaving(false)
    }
  }
  const linkLabel = typeof fallbackLabel === 'string' ? fallbackLabel : fallbackName
  const wrapperClass = mode === 'image' || resolved.link?.kind === 'image' || resolved.link?.kind === 'html' ? 'block max-w-full' : 'inline'
  let content: ReactNode
  if (context.streaming || !context.taskId) {
    content = (
      <a href={target} onClick={(event) => { event.preventDefault(); openExternalURL(target) }}>
        {fallbackLabel}
      </a>
    )
  } else if (resolved.status === 'ready' && resolved.link) {
    const link = resolved.link
    if (link.kind === 'image') {
      content = (
        <LocalAgentFileImage
          link={link}
          target={fileTarget}
          alt={alt || reactNodeText(fallbackLabel) || link.name}
          label={fallbackLabel}
          saving={saving}
          onSave={() => void save()}
          context={context}
        />
      )
    } else if (link.kind === 'html') {
      content = <LocalAgentHtmlPreview link={link} label={fallbackLabel} context={context}/>
    } else {
      content = (
        <a
          href={target}
          aria-busy={saving}
          onClick={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          {saving ? '正在保存…' : fallbackLabel}
        </a>
      )
    }
  } else if (resolved.status === 'error') {
    content = <LocalAgentFileFallbackLink target={target} label={fallbackLabel} saving={saving} onSave={() => void save()}/>
  } else if (!visible) {
    content = <span className="agent-local-file-placeholder text-snap-muted" data-testid="agent-local-file-placeholder">{fallbackLabel}</span>
  } else {
    const loadingText = mode === 'image' ? '正在加载图片…' : '正在加载文件…'
    content = <span className="agent-local-file-placeholder text-snap-muted" data-testid="agent-local-file-loading">{loadingText}</span>
  }
  if (mode === 'image') {
    return <span ref={setElement} className={wrapperClass} data-agent-local-file={target}>{content}</span>
  }
  return <span ref={setElement} className={wrapperClass} data-agent-local-file={target}>{content}</span>
}

function MarkdownLink({href, children}: {href?: string; children?: ReactNode}) {
  if (!href) {
    return <span>{children}</span>
  }
  if (isLocalAgentFileTarget(href)) {
    return <LocalAgentFileEntry target={href} label={children} mode="link"/>
  }
  return (
    <a href={href} onClick={(event) => { event.preventDefault(); openExternalURL(href) }}>{children}</a>
  )
}

function MarkdownImage({src, alt}: {src?: string; alt?: string}) {
  if (!src) {
    return null
  }
  if (isLocalAgentFileTarget(src)) {
    return <LocalAgentFileEntry target={src} alt={alt ?? ''} mode="image"/>
  }
  return <img src={src} alt={alt ?? ''} loading="lazy" className="max-w-full rounded-snap"/>
}

const markdownComponents: Components = {
  a: MarkdownLink,
  img: MarkdownImage,
  pre: ({children}) => <CodeBlock>{children}</CodeBlock>,
  table: ({children}) => <div className="agent-table-wrap"><table>{children}</table></div>,
}

// 文本未变化时跳过 Markdown 解析，长对话中只有正在流式输出的那一条会重新解析。
const Markdown = memo(function Markdown({text, streaming = false}: {text: string; streaming?: boolean}) {
  const parentContext = useContext(AgentFileMarkdownContext)
  const context = useMemo(() => ({...parentContext, streaming}), [parentContext, streaming])
  return (
    <AgentFileMarkdownContext.Provider value={context}>
      <div className="agent-markdown">
        <ReactMarkdown remarkPlugins={markdownRemarkPlugins} components={markdownComponents} urlTransform={agentFileMarkdownUrlTransform}>
          {text}
        </ReactMarkdown>
      </div>
    </AgentFileMarkdownContext.Provider>
  )
})

/** 旁问条目：等待答案的条目默认展开，其他条目默认收起，点击标题手动展开或收起。 */
function SideQuestionItem({entry, onConfirm, onDelete}: {
  entry: AgentSideQuestionEntry
  onConfirm(entry: AgentSideQuestionEntry): void
  onDelete(entryID: string): void
}) {
  const [expanded, setExpanded] = useState(entry.pending)
  return (
    <div className="rounded-snap border border-snap-outline bg-snap-surface text-sm" data-testid={`agent-side-question-${entry.id}`}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`${expanded ? '收起' : '展开'}旁问 ${entry.question}`}
        className="flex w-full min-w-0 items-start gap-2 p-2 text-left"
        onClick={() => setExpanded((current) => !current)}
      >
        {expanded ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0"/> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0"/>}
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words font-bold text-snap-ink">问：{entry.question}</span>
        {entry.pending && <span className="shrink-0 text-xs text-snap-muted">正在回答…</span>}
      </button>
      {expanded && (
        <div className="grid gap-2 border-t border-snap-outline/40 p-2">
          {entry.pending ? (
            <div className="text-xs text-snap-muted">正在等待答案…</div>
          ) : entry.error ? (
            <div className="text-xs text-snap-error">{entry.error}</div>
          ) : (
            <div className="grid min-w-0 gap-1">
              <span className="text-xs font-bold text-snap-muted">答：</span>
              <Markdown text={entry.answer ?? ''}/>
            </div>
          )}
          <div className="flex justify-end gap-3">
            {!entry.pending && entry.answer && (
              <button
                type="button"
                aria-label="复制旁问答案"
                title="复制旁问答案"
                className="flex items-center gap-1 text-xs font-bold text-snap-cobalt"
                onClick={() => void copyTextToClipboard(entry.answer ?? '')}
              >
                <ClipboardCopy className="h-3.5 w-3.5"/>复制
              </button>
            )}
            {!entry.pending && (
              <button
                type="button"
                aria-label="在后台确认"
                title="复制当前对话到新后台会话，使用工具确认这个旁问"
                className="text-xs font-bold text-snap-violet"
                onClick={() => onConfirm(entry)}
              >
                在后台确认
              </button>
            )}
            <button
              type="button"
              aria-label="删除旁问"
              title="删除这条旁问"
              className="text-xs font-bold text-snap-muted hover:text-snap-error"
              onClick={() => onDelete(entry.id)}
            >
              删除
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** 流式 Markdown 的最小刷新间隔；按文本长度分档，兼顾流畅度和解析成本。 */
function streamingMarkdownInterval(length: number): number {
  if (length < 8 * 1024) {
    return 100
  }
  if (length < 20 * 1024) {
    return 250
  }
  return 500
}

// 流式期间按长度节流 Markdown 解析；完成时直接使用完整文本，保证最终内容立即生效。
function StreamingMarkdown({text, streaming}: {text: string; streaming: boolean}) {
  const [displayText, setDisplayText] = useState(text)
  const textRef = useRef(text)
  textRef.current = text

  useEffect(() => {
    if (!streaming) {
      setDisplayText(textRef.current)
      return
    }
    let timer = window.setTimeout(function tick() {
      setDisplayText(textRef.current)
      timer = window.setTimeout(tick, streamingMarkdownInterval(textRef.current.length))
    }, streamingMarkdownInterval(textRef.current.length))
    return () => window.clearTimeout(timer)
  }, [streaming])

  return <Markdown text={streaming ? displayText : text} streaming={streaming}/>
}

function CodeBlock({children}: {children: ReactNode}) {
  const ref = useRef<HTMLPreElement | null>(null)
  return (
    <div className="agent-code-block">
      <button type="button" onClick={() => void copyTextToClipboard(ref.current?.innerText ?? '')}>复制</button>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}

function buildPalette(appCommands: AgentCommand[], commands: AgentCommand[], skills: AgentSkill[]): AgentCommand[] {
  const result: AgentCommand[] = []
  const seen = new Set<string>()
  for (const command of [...appCommands, ...commands]) {
    if (!command.name || seen.has(command.name)) {
      continue
    }
    seen.add(command.name)
    result.push({...command, kind: command.kind === 'skill' ? 'skill' : 'command'})
  }
  for (const skill of skills) {
    if (!skill.name || seen.has(skill.name)) {
      continue
    }
    seen.add(skill.name)
    result.push({name: skill.name, description: skill.description, kind: 'skill'})
  }
  return result
}

function slashQuery(value: string): string | undefined {
  if (!value.startsWith('/')) {
    return undefined
  }
  const match = /^\/([^\s/]*)(\s|$)/.exec(value)
  if (!match || match[2]) {
    return undefined
  }
  return match[1]
}

/** 判断斜杠命令是否由聊天窗口自己处理，而不是作为消息发给代理。 */
function isAppLevelCommand(agent: AgentSessionRecord['agent'], name: string): boolean {
  return agentHandlesAppCommand(agent, name)
}

function sessionStatusLabel(session: AgentSessionRecord): string {
  if (session.state === 'starting') {
    return '正在启动'
  }
  if (session.state === 'exited') {
    return '已退出'
  }
  if (session.state === 'working') {
    return '正在执行'
  }
  return session.sessionRef ? `会话 ${session.sessionRef.slice(0, 8)}…` : '空闲'
}

function decisionLabel(decision: string): string {
  switch (decision) {
    case 'allow-once':
      return '允许一次'
    case 'allow-session':
      return '本次会话始终允许'
    case 'deny':
      return '拒绝并继续'
    case 'deny-interrupt':
      return '拒绝并中断'
    case 'allow-execpolicy':
      return '以后允许同类命令'
    case 'allow-network':
      return '允许该主机'
    case 'plan-approve-auto':
      return '批准并自动接受编辑'
    case 'plan-approve-manual':
      return '批准并逐项审批'
    case 'plan-continue':
      return '继续规划'
    default:
      return decision
  }
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}

// File managers put copied files on the clipboard as file:// URIs or as a
// plain absolute path, not always as a File object. Keep each original line
// so a folder path can fall back to text while files become attachments.
function clipboardPathEntries(text: string): Array<{path: string; text: string}> {
  const entries: Array<{path: string; text: string}> = []
  for (const line of text.split(/\r?\n/)) {
    const raw = line.trim()
    const value = unquoteClipboardText(raw)
    if (!value || value.startsWith('#')) {
      continue
    }
    const path = fileURIPath(value)
    if (path) {
      entries.push({path, text: raw})
    }
  }
  if (entries.length > 0) {
    return entries
  }
  const single = unquoteClipboardText(text.trim())
  if (!single || single.includes('\n')) {
    return []
  }
  const uriPath = fileURIPath(single)
  if (uriPath) {
    return [{path: uriPath, text: text.trim()}]
  }
  return isAbsolutePath(single) ? [{path: single, text: text.trim()}] : []
}

function unquoteClipboardText(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1)
  }
  return value
}

function fileURIPath(value: string): string | undefined {
  if (!value.startsWith('file://')) {
    return undefined
  }
  try {
    const url = new URL(value)
    let path = decodeURIComponent(url.pathname)
    if (/^\/[A-Za-z]:/.test(path)) {
      path = path.slice(1)
    }
    return path
  } catch {
    return undefined
  }
}

function isAbsolutePath(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\')
}

function oneLine(value: string, limit: number): string {
  const single = value.replace(/\s+/g, ' ').trim()
  return single.length > limit ? `${single.slice(0, limit)}…` : single
}

function agentLabel(agent: AgentSessionRecord['agent']): string {
  return agentKindLabel(agent)
}

function formatToolDuration(ms: number): string {
  if (ms < 1000) {
    return `${Math.round(ms)}ms`
  }
  return `${Math.round(ms / 100) / 10}s`
}

function taskStatusLabel(status?: string): string {
  switch (status) {
    case 'pending':
      return '等待中'
    case 'running':
      return '运行中'
    case 'stopping':
      return '停止中'
    case 'completed':
      return '已完成'
    case 'failed':
      return '失败'
    case 'stopped':
      return '已停止'
    default:
      return status || '运行中'
  }
}

function taskStatusSymbol(status?: string): string {
  switch (status) {
    case 'completed':
      return '✓'
    case 'failed':
      return '✕'
    case 'stopped':
      return '■'
    case 'stopping':
      return '…'
    case 'pending':
      return '○'
    default:
      return '◐'
  }
}

function AgentTaskPanel({tasks, displayStyle, stoppingIDs, onStop}: {
  tasks: AgentTaskEntry[]
  displayStyle: AgentChatDisplayStyle
  stoppingIDs: Record<string, boolean>
  onStop(backgroundTaskID: string): void
}) {
  const [collapsed, setCollapsed] = useState(false)
  if (tasks.length === 0) {
    return null
  }
  const running = tasks.filter((task) => task.status === 'pending' || task.status === 'running' || task.status === 'stopping').length
  const completed = tasks.filter((task) => task.status === 'completed').length
  const latestTask = tasks[tasks.length - 1]
  return (
    <div
      className={cn(
        'agent-task-panel shrink-0 px-3 py-2 text-sm',
        displayStyle === 'compact' ? 'border-t border-snap-outline/60' : 'border-t-2 border-snap-outline bg-snap-surface',
      )}
      data-testid="agent-task-panel"
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开后台任务' : '折叠后台任务'}
          data-testid="agent-task-toggle"
          onClick={() => setCollapsed((current) => !current)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {collapsed ? <ChevronRight className="h-4 w-4 shrink-0"/> : <ChevronDown className="h-4 w-4 shrink-0"/>}
          <span className="shrink-0 font-display text-xs font-extrabold uppercase tracking-wide text-snap-muted">后台任务</span>
          <span className="shrink-0 text-xs font-bold text-snap-ink" data-testid="agent-task-running-count">运行中 {running}</span>
          <span className="shrink-0 text-xs text-snap-muted" data-testid="agent-task-completed-count">完成 {completed}</span>
        </button>
      </div>
      {!collapsed && latestTask && (
        <div className="mt-2 grid max-h-56 min-w-0 gap-2 overflow-y-auto">
          {(() => {
            const task = latestTask
            const stopping = stoppingIDs[task.id] || task.status === 'stopping'
            const stoppable = task.stoppable && (task.status === 'running' || task.status === 'pending' || task.status === 'stopping')
            const progress = [
              task.tokens !== undefined ? `${formatUsageTokens(task.tokens)} tokens` : '',
              task.toolUses !== undefined ? `${task.toolUses} 个工具` : '',
              task.lastToolName ? `最近：${task.lastToolName}` : '',
            ].filter(Boolean).join(' · ')
            const duration = task.durationMs !== undefined ? formatCompactDuration(task.durationMs) : ''
            return (
              <div
                key={task.id}
                className={cn('grid min-w-0 gap-1 rounded-snap border px-2 py-1.5 text-xs', displayStyle === 'compact' ? 'border-snap-outline/40' : 'border-snap-outline/70')}
                data-testid={`agent-task-${task.id}`}
                data-status={task.status}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span aria-hidden className={cn('shrink-0', task.status === 'failed' ? 'text-snap-error' : task.status === 'running' || task.status === 'stopping' ? 'text-snap-amber' : 'text-snap-muted')}>
                    {taskStatusSymbol(task.status)}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-bold text-snap-ink" title={task.description}>{task.description || task.id}</span>
                  {task.subagentType && <span className="shrink-0 rounded bg-snap-surface-2 px-1 text-[10px] font-bold text-snap-muted">{task.subagentType}</span>}
                  <span className={cn('shrink-0', task.status === 'failed' ? 'text-snap-error' : task.status === 'running' || task.status === 'stopping' ? 'text-snap-amber' : 'text-snap-muted')}>
                    {taskStatusLabel(task.status)}
                  </span>
                  {duration && <span className="shrink-0 tabular-nums text-snap-muted">{duration}</span>}
                  {stoppable && (
                    <button
                      type="button"
                      data-testid={`agent-task-stop-${task.id}`}
                      disabled={stopping}
                      onClick={() => onStop(task.id)}
                      className="shrink-0 rounded border border-snap-outline px-1.5 py-0.5 text-[11px] font-bold text-snap-ink disabled:opacity-50"
                    >
                      {stopping ? '停止中…' : '停止'}
                    </button>
                  )}
                </div>
                {progress && <span className="min-w-0 break-words text-snap-muted">{progress}</span>}
                {(task.error || task.summary) && (
                  <span className={cn('min-w-0 break-words', task.error ? 'text-snap-error' : 'text-snap-muted')}>{task.error || task.summary}</span>
                )}
              </div>
            )
          })()}
        </div>
      )}
    </div>
  )
}

function AgentPlanPanel({plan, displayStyle}: {plan: AgentPlan; displayStyle: AgentChatDisplayStyle}) {
  const [collapsed, setCollapsed] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const steps = plan.steps ?? []
  const explanation = plan.explanation?.trim() ?? ''
  const text = plan.text?.trim() ?? ''
  const completed = steps.filter((step) => step.status === 'completed').length
  if (steps.length === 0 && !explanation && !plan.text) {
    return null
  }
  return (
    <div
      className={cn(
        'agent-plan-panel shrink-0 px-3 py-2 text-sm',
        displayStyle === 'compact' ? 'border-t border-snap-outline/60' : 'border-t-2 border-snap-outline bg-snap-surface',
      )}
      data-testid="agent-plan-panel"
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开计划' : '折叠计划'}
          data-testid="agent-plan-toggle"
          onClick={() => setCollapsed((current) => !current)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {collapsed ? <ChevronRight className="h-4 w-4 shrink-0"/> : <ChevronDown className="h-4 w-4 shrink-0"/>}
          <span className="shrink-0 font-display text-xs font-extrabold uppercase tracking-wide text-snap-muted">计划</span>
          {steps.length > 0 && <span className="shrink-0 text-xs font-bold text-snap-ink" data-testid="agent-plan-progress">{completed}/{steps.length}</span>}
          {plan.draft && <span className="shrink-0 text-xs text-snap-muted">生成中</span>}
        </button>
      </div>
      {!collapsed && (
        <div className="mt-2 grid max-h-48 min-w-0 gap-1 overflow-y-auto">
          {explanation && <p className="whitespace-pre-wrap break-words text-xs text-snap-muted">{explanation}</p>}
          {steps.map((step) => (
            <div
              key={step.id}
              className="flex min-w-0 items-start gap-2 text-xs"
              data-testid={`agent-plan-step-${step.id}`}
              data-status={step.status}
            >
              <span aria-hidden className={cn('mt-0.5 shrink-0 leading-none', step.status === 'completed' ? 'text-snap-cobalt' : step.status === 'in_progress' ? 'text-snap-amber' : 'text-snap-muted')}>
                {step.status === 'completed' ? '✓' : step.status === 'in_progress' ? '◐' : '○'}
              </span>
              <span className={cn('min-w-0 break-words', step.status === 'completed' ? 'text-snap-muted line-through' : 'text-snap-ink')}>{step.text}</span>
            </div>
          ))}
          {plan.text && (
            <div data-testid="agent-plan-text" className="grid gap-1">
              {steps.length > 0 ? (
                <>
                  <button type="button" className="w-fit text-xs font-bold text-snap-cobalt underline" onClick={() => setDetailsOpen((current) => !current)}>
                    {detailsOpen ? '收起计划正文' : '展开计划正文'}
                  </button>
                  {detailsOpen && <div className="whitespace-pre-wrap break-words text-xs text-snap-ink">{text || plan.text}</div>}
                </>
              ) : (
                <div className="whitespace-pre-wrap break-words text-xs text-snap-ink">{plan.text}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function usageContextPercentage(usage?: AgentUsage): number | undefined {
  if (!usage) {
    return undefined
  }
  if (typeof usage.contextPercentage === 'number' && Number.isFinite(usage.contextPercentage)) {
    return usage.contextPercentage
  }
  if (typeof usage.contextUsed === 'number' && typeof usage.contextMax === 'number' && usage.contextMax > 0) {
    return usage.contextUsed / usage.contextMax * 100
  }
  return undefined
}

/** 精简样式运行中轮次的活动文案：优先展示最新步骤的截断摘要，不使用“共 N 步”。 */
function compactActivityText(summary?: AgentTimelineStepsSummary): string {
  const latest = summary?.latestStep
  if (!latest) {
    return '思考中…'
  }
  const title = latest.title?.trim() ?? ''
  if (latest.kind === 'reasoning') {
    return title || '思考中…'
  }
  if (latest.kind === 'tool') {
    const status = latest.status?.trim()
    if (status === 'running') {
      return title ? `正在执行：${title}` : '正在执行…'
    }
    if (status === 'error' || status === 'failed') {
      return '一个工具步骤失败；正在查看结果并决定下一步尝试什么…'
    }
    return '正在分析刚才的工具结果…'
  }
  return title || '思考中…'
}

/** 精简样式总计耗时格式化，与 openbot 的秒/分秒显示一致。 */
function formatCompactDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`
  }
  return `${Math.floor(totalSeconds / 60)} 分 ${String(totalSeconds % 60).padStart(2, '0')} 秒`
}

function formatUsageTokens(value?: number): string {
  if (value === undefined || !Number.isFinite(value)) {
    return ''
  }
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  }
  if (Math.abs(value) >= 10_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`
  }
  return String(Math.round(value))
}

function formatUsagePercent(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`
}

function formatUsageReset(value?: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return ''
  }
  const milliseconds = value > 1e12 ? value : value * 1000
  const date = new Date(milliseconds)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleString()
}

function usageLimitScopeLabel(limit: AgentRateLimit, agent?: AgentSessionRecord['agent']): string {
  return agentLimitLabel(agent, limit)
}

function usageButtonLabel(usage: AgentUsage, percentage?: number): string {
  if (percentage !== undefined) {
    return `上下文 ${formatUsagePercent(percentage)}`
  }
  if (usage.contextUsed !== undefined) {
    return '上下文'
  }
  return '用量'
}

function AgentUsagePanel({session, usage, refreshing, onRefresh}: {session: AgentSessionRecord; usage: AgentUsage; refreshing: boolean; onRefresh(): void}) {
  const percentage = usageContextPercentage(usage)
  const categories = [...(usage.categories ?? [])]
    .filter((entry) => entry.name)
    .sort((left, right) => right.tokens - left.tokens)
    .slice(0, 6)
  const last = usage.last
  const total = usage.total
  const limits = usage.limits ?? []
  const canRefresh = agentFeatureSupported(session.agent, 'refreshUsage')
  const refreshDisabled = session.state !== 'idle' || session.readOnly || refreshing
  const totalTokens = total?.totalTokens ?? (total && (total.inputTokens !== undefined || total.outputTokens !== undefined)
    ? (total.inputTokens ?? 0) + (total.outputTokens ?? 0)
    : undefined)
  return (
    <div className="grid gap-3" data-testid="agent-usage-panel">
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-sm font-bold text-snap-ink">上下文与用量</span>
        {canRefresh && (
          <SnapButton variant="secondary" size="sm" disabled={refreshDisabled} onClick={onRefresh} data-testid="agent-usage-refresh">
            {refreshing ? '刷新中…' : '刷新'}
          </SnapButton>
        )}
      </div>
      {canRefresh && session.state !== 'idle' && (
        <p className="text-xs text-snap-muted" data-testid="agent-usage-refresh-hint">会话执行中，暂不能刷新</p>
      )}
      {(percentage !== undefined || usage.contextUsed !== undefined) && (
        <div className="grid gap-1" data-testid="agent-usage-context">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-snap-ink">上下文</span>
            <span className="text-snap-muted">
              {usage.contextUsed !== undefined && usage.contextMax !== undefined
                ? `${formatUsageTokens(usage.contextUsed)} / ${formatUsageTokens(usage.contextMax)}`
                : formatUsageTokens(usage.contextUsed)}
              {percentage !== undefined ? ` · ${formatUsagePercent(percentage)}` : ''}
            </span>
          </div>
          {percentage !== undefined && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-snap-surface-2">
              <div className="h-full rounded-full bg-snap-cobalt" style={{width: `${Math.min(100, Math.max(0, percentage))}%`}}/>
            </div>
          )}
        </div>
      )}
      {categories.length > 0 && (
        <div className="grid gap-1 text-xs" data-testid="agent-usage-categories">
          <span className="font-bold text-snap-ink">上下文分类</span>
          {categories.map((category) => (
            <div key={category.name} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-snap-muted">{category.name}</span>
              <span className="shrink-0 tabular-nums text-snap-ink">{formatUsageTokens(category.tokens)}</span>
            </div>
          ))}
        </div>
      )}
      {last && (last.inputTokens !== undefined || last.outputTokens !== undefined || last.cachedInputTokens !== undefined || last.cacheCreationInputTokens !== undefined) && (
        <div className="grid gap-1 text-xs" data-testid="agent-usage-last">
          <span className="font-bold text-snap-ink">最近一轮</span>
          {last.inputTokens !== undefined && <div className="flex justify-between gap-2"><span className="text-snap-muted">输入</span><span>{formatUsageTokens(last.inputTokens)}</span></div>}
          {last.outputTokens !== undefined && <div className="flex justify-between gap-2"><span className="text-snap-muted">输出</span><span>{formatUsageTokens(last.outputTokens)}</span></div>}
          {(last.cachedInputTokens !== undefined || last.cacheCreationInputTokens !== undefined) && (
            <div className="flex justify-between gap-2"><span className="text-snap-muted">缓存</span><span>{formatUsageTokens((last.cachedInputTokens ?? 0) + (last.cacheCreationInputTokens ?? 0))}</span></div>
          )}
        </div>
      )}
      {(totalTokens !== undefined || usage.costUsd !== undefined || usage.turns !== undefined || usage.durationMs !== undefined) && (
        <div className="grid gap-1 text-xs" data-testid="agent-usage-total">
          <span className="font-bold text-snap-ink">会话累计</span>
          {totalTokens !== undefined && <div className="flex justify-between gap-2"><span className="text-snap-muted">Token</span><span>{formatUsageTokens(totalTokens)}</span></div>}
          {usage.costUsd !== undefined && <div className="flex justify-between gap-2"><span className="text-snap-muted">估算费用</span><span>${usage.costUsd.toFixed(4)}</span></div>}
          {(usage.turns !== undefined || usage.durationMs !== undefined) && (
            <div className="flex justify-between gap-2">
              <span className="text-snap-muted">轮次 / 耗时</span>
              <span>{[usage.turns !== undefined ? `${usage.turns} 轮` : '', usage.durationMs !== undefined ? formatCompactDuration(usage.durationMs) : ''].filter(Boolean).join(' · ')}</span>
            </div>
          )}
        </div>
      )}
      {limits.length > 0 && (
        <div className="grid gap-1 text-xs" data-testid="agent-usage-limits">
          <span className="font-bold text-snap-ink">限额</span>
          {limits.map((limit, index) => {
            const reset = formatUsageReset(limit.resetsAt)
            return (
              <div key={`${limit.kind ?? ''}-${limit.scope ?? ''}-${limit.name ?? ''}-${index}`} className="grid gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-snap-muted">{usageLimitScopeLabel(limit, session.agent)}</span>
                  <span className={cn('shrink-0 tabular-nums', limit.status === 'reached' ? 'text-snap-error' : 'text-snap-ink')}>
                    {limit.usedPercent !== undefined ? formatUsagePercent(limit.usedPercent) : limit.status === 'reached' ? '已用尽' : ''}
                  </span>
                </div>
                {reset && <span className="text-[11px] text-snap-muted">重置时间：{reset}</span>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function workingActivity(session: AgentSessionRecord, chat: AgentChatState): string {  if (session.state === 'starting') {
    return '正在启动代理…'
  }
  if (chat.compacting) {
    return '正在压缩上下文…'
  }
  const runningTool = [...chat.items].reverse().find((item) => item.kind === 'tool' && item.status === 'running')
  if (runningTool) {
    return `正在执行：${oneLine(runningTool.title || runningTool.name || '工具', 60)}`
  }
  const last = chat.items[chat.items.length - 1]
  if (last?.kind === 'assistant' && last.streaming) {
    return '正在回复…'
  }
  if (last?.kind === 'reasoning') {
    return '正在思考…'
  }
  return '正在思考…'
}
