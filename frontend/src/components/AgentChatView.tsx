import {memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import ReactMarkdown, {type Components} from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {AlertCircle, Bell, Bot, ChevronDown, ChevronRight, ClipboardCopy, Copy, FileText, History, Image as ImageIcon, ListPlus, MessageSquarePlus, Paperclip, Pencil, Puzzle, RotateCcw, Send, Sparkles, Square, TextCursorInput, Trash2, X} from 'lucide-react'
import {copyTextToClipboard, openExternalURL, readTextFromClipboard, subscribeFilePathDrop} from '../platform'

import type {AgentAttachment, AgentAttachmentPathCheck, AgentChatItem, AgentChatState, AgentCommand, AgentHistorySummary, AgentInputPart, AgentQuestionAnswer, AgentRequestError, AgentSessionRecord, AgentSideQuestionEntry, AgentSkill, AgentTruncatePlan, QueuedAgentMessage} from '../agent-chat'
import {agentModelEffortLevels} from '../agent-chat'
import type {AgentChatDisplayStyle, AgentChatPermissionMode, TerminalNoteTemplate} from '../types'
import {PrivilegeCard} from './PrivilegeCard'
import {AgentSelectionActions} from './AgentSelectionActions'
import {AgentCompactAvatar, type AgentCompactAvatarMood} from './AgentCompactAvatar'
import {composeQuotedMessage} from '../agent-selection-actions'
import {usePrefersReducedMotion} from '../motion'
import {agentSystemNotificationTitle, parseAgentSystemNotification, type AgentSystemNotification} from '../agent-notification'
import {groupCompactAgentActivity, groupThinkingWithTools, toolExecutionSummary} from '../agent-thinking-tools'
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
  onCompact(): void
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
  const [selectionNote, setSelectionNote] = useState<{original: string; left: number; top: number}>()
  const [noteDialogOpen, setNoteDialogOpen] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [quotedSelection, setQuotedSelection] = useState<string>()
  const [actionMessageID, setActionMessageID] = useState<string>()
  const [editingMessage, setEditingMessage] = useState<UserMessageEditState>()
  const [confirmMessageAction, setConfirmMessageAction] = useState<UserMessageConfirmAction>()
  const [actionLoadingID, setActionLoadingID] = useState<string>()
  const [zoomedImage, setZoomedImage] = useState<{src: string; name: string}>()
  const [activityDurations, setActivityDurations] = useState<Record<string, number>>({})
  const activityStartsRef = useRef<Map<string, number>>(new Map())
  const pendingTurnStartRef = useRef<number>()
  const trackedSessionRef = useRef(session.id)
  const reducedMotion = usePrefersReducedMotion()
  const entries = useMemo(
    () => displayStyle === 'compact' ? groupCompactAgentActivity(chat.items) : groupThinkingWithTools(chat.items),
    [chat.items, displayStyle],
  )
  // 固定传给消息条目的回调引用，避免上层重渲染导致所有条目 memo 失效。
  const chatHandlersRef = useRef({onRespondApproval, onAnswerQuestion, onRetryLastMessage, onRespondPrivilege})
  chatHandlersRef.current = {onRespondApproval, onAnswerQuestion, onRetryLastMessage, onRespondPrivilege}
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
  }, [chat.items, session.state, session.status])

  useLayoutEffect(() => {
    const element = scrollRef.current
    const pending = prependRef.current
    if (!element || !pending) {
      return
    }
    prependRef.current = null
    element.scrollTop = pending.top + (element.scrollHeight - pending.height)
  }, [chat.items])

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

  // 精简样式：消息发出后、首个思考或工具事件到达前，在时间线末尾立即显示“思考中”指示器。
  const activeAgentSession = session.state === 'working' || session.state === 'starting'
  const lastTimelineEntry = entries[entries.length - 1]
  const lastChatItem = chat.items[chat.items.length - 1]
  const showPendingThinking = displayStyle === 'compact'
    && activeAgentSession
    && session.status !== 'question'
    && lastTimelineEntry?.kind !== 'compact-activity'
    && !(lastChatItem?.kind === 'assistant' && lastChatItem.streaming === true)

  // 精简模式记录每个代理活动块的耗时：从发出消息/出现“思考中”开始，到活动块结束为止。
  useEffect(() => {
    if (trackedSessionRef.current !== session.id) {
      trackedSessionRef.current = session.id
      activityStartsRef.current.clear()
      pendingTurnStartRef.current = undefined
      setActivityDurations({})
      return
    }
    if (showPendingThinking && pendingTurnStartRef.current === undefined) {
      pendingTurnStartRef.current = Date.now()
    }
    const starts = activityStartsRef.current
    const presentKeys = new Set<string>()
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index]
      if (entry.kind !== 'compact-activity') {
        continue
      }
      presentKeys.add(entry.key)
      const live = index === entries.length - 1 && activeAgentSession && session.status !== 'question'
      if (live) {
        if (!starts.has(entry.key)) {
          starts.set(entry.key, pendingTurnStartRef.current ?? Date.now())
          pendingTurnStartRef.current = undefined
        }
        continue
      }
      const start = starts.get(entry.key)
      if (start !== undefined) {
        starts.delete(entry.key)
        const elapsed = Math.max(0, Date.now() - start)
        setActivityDurations((current) => ({...current, [entry.key]: elapsed}))
        continue
      }
      const pendingStart = pendingTurnStartRef.current
      if (pendingStart !== undefined) {
        pendingTurnStartRef.current = undefined
        const elapsed = Math.max(0, Date.now() - pendingStart)
        setActivityDurations((current) => current[entry.key] !== undefined ? current : ({...current, [entry.key]: elapsed}))
      }
    }
    for (const key of Array.from(starts.keys())) {
      if (!presentKeys.has(key)) {
        starts.delete(key)
      }
    }
    if (!activeAgentSession) {
      pendingTurnStartRef.current = undefined
    }
  }, [entries, activeAgentSession, session.status, session.id, showPendingThinking])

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
    for (let index = chat.items.length - 1; index >= 0; index -= 1) {
      if (chat.items[index].kind === 'user') {
        return chat.items[index].id
      }
    }
    return undefined
  }, [chat.items])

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
      if (current.message.id !== lastUserMessageID || plan.adjustedForTurnBoundary) {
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
    if (!pending) {
      return
    }
    if (pending.action === 'delete') {
      void executeDeleteUserMessage(pending.message)
      return
    }
    const text = (pending.editText ?? editingMessage?.text ?? '').trim()
    setConfirmMessageAction(undefined)
    if (!text) {
      return
    }
    void truncateAndResendEditedMessage(pending.message, text)
  }

  const confirmLaterCount = confirmMessageAction
    ? Math.max(0, chat.items.length - chat.items.findIndex((item) => item.id === confirmMessageAction.message.id) - 1)
    : 0
  const confirmBoundaryNote = confirmMessageAction?.plan.adjustedForTurnBoundary
    ? `这条消息位于执行中的回合中间，实际会从完整回合边界开始删除${confirmMessageAction.plan.deleteCount > 0 ? `（共影响 ${confirmMessageAction.plan.deleteCount} 条内容）` : '，同一回合中更早的内容也会一起删除'}。`
    : ''
  const confirmWorkingNote = session.state === 'working' ? '正在回复的内容也会被停止并删除。' : ''
  const confirmFileNote = '此操作只修改对话记录，不会还原 Agent 已经改动的文件。'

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

  return (
    <div
      className="taskai-agent-chat relative h-full min-h-0 min-w-0 overflow-hidden bg-snap-surface text-snap-ink"
      data-testid="agent-chat-view"
      data-display-style={displayStyle}
      style={{'--wails-drop-target': 'drop'} as CSSProperties}
      onPaste={(event) => composerRef.current?.handlePaste(event)}
    >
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
              <span>{session.mode === 'approval' ? '需要审批' : '跳过权限'}</span>
              <ChevronDown className="h-3.5 w-3.5"/>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup value={session.mode} onValueChange={(value) => onSetMode(value === 'approval' ? 'approval' : 'bypass')}>
              <DropdownMenuRadioItem value="bypass">跳过权限</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="approval">需要审批</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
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
      {session.agent === 'codex' && session.mode === 'approval' && (
        <div className="border-b border-snap-outline/40 px-3 py-1 text-xs text-snap-muted">Codex 权限模式切换从下一个回合开始生效。</div>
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
        {chat.items.length === 0 && (
          <div className="flex h-full items-center justify-center text-sm text-snap-muted">
            输入消息开始与 {session.agent === 'codex' ? 'Codex' : 'Claude'} 对话
          </div>
        )}
        {historyLoading && (
          <div role="status" className="mb-3 flex justify-center text-xs text-snap-muted">
            正在加载更早消息…
          </div>
        )}
        <div className="grid min-w-0 gap-3">
          {entries.map((entry, entryIndex) => {
            if (entry.kind === 'compact-activity') {
              const live = entryIndex === entries.length - 1 && activeAgentSession && session.status !== 'question'
              return <CompactAgentActivity key={entry.key} steps={entry.steps} live={live} durationMs={activityDurations[entry.key]} avatarSeed={agentAvatarSeed}/>
            }
            if (entry.kind === 'thinking-tools') {
              return <ToolExecutionCard key={entry.key} thinking={entry.thinking} tools={entry.tools} reducedMotion={reducedMotion} displayStyle={displayStyle}/>
            }
            if (entry.kind === 'tool-group') {
              return <ToolExecutionCard key={entry.key} tools={entry.tools} reducedMotion={reducedMotion} displayStyle={displayStyle}/>
            }
            const isEditingItem = editingMessage?.message.id === entry.item.id
            return <ChatItemView
              key={entry.key}
              item={entry.item}
              displayStyle={displayStyle}
              onRespondApproval={chatItemHandlers.onRespondApproval}
              onAnswerQuestion={chatItemHandlers.onAnswerQuestion}
              onRespondPrivilege={chatItemHandlers.onRespondPrivilege}
              privilegeAgentLabel={agentLabel(session.agent)}
              privilegeSessionLabel={sessionTitle}
              privilegeTaskTitle={taskTitle}
              onRetryLastMessage={chatItemHandlers.onRetryLastMessage}
              editableSession={editableSession}
              selectedUserMessageID={actionMessageID}
              actionPending={actionLoadingID === entry.item.id}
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
            />
          })}
          {editingMessage && !chat.items.some((item) => item.id === editingMessage.message.id) && (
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
          {showPendingThinking && <CompactAgentActivity key="pending-thinking" steps={[]} live avatarSeed={agentAvatarSeed}/>}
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

      {(session.status === 'question' || (displayStyle === 'detailed' && (session.state === 'working' || session.state === 'starting'))) && (
        <div
          className={cn('flex min-w-0 shrink-0 items-center gap-2 px-4 py-1.5 text-sm', session.status === 'question' ? 'text-snap-violet' : 'text-snap-cobalt')}
          data-testid="agent-working-status"
        >
          {session.status === 'question' ? (
            <span className="shrink-0 font-bold">
              {chat.items.some((item) => item.kind === 'question' && !item.submitted) ? '等待你的回答' : '等待你的确认'}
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
          <SnapDialogFooter>
            <SnapButton variant="secondary" onClick={() => setConfirmMessageAction(undefined)}>取消</SnapButton>
            <SnapButton variant={confirmMessageAction?.action === 'delete' ? 'danger' : 'primary'} onClick={confirmUserMessageAction}>
              {confirmMessageAction?.action === 'delete' ? '删除' : '保存并重发'}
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
  onCompact(): void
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
    const appCommands: AgentCommand[] = [
      {name: 'resume', description: '恢复历史会话', kind: 'command'},
      {name: 'clear', description: '清空当前对话', kind: 'command'},
      {name: 'btw', description: '向当前会话旁问，不打断主任务', kind: 'command'},
      {name: 'fork', description: '复制当前会话到后台新会话', kind: 'command'},
    ]
    return buildPalette(appCommands, session.commands ?? [], session.skills ?? [])
  }, [session.commands, session.skills])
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
    if (commandMatch && session.agent === 'codex') {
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
        if (session.agent === 'claude') {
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
        onCompact()
        setInput('')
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
            <p className="py-3 text-sm text-snap-muted">当前任务目录下暂无 Claude/Codex 本机会话记录。</p>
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
}: {
  item: AgentChatItem
  displayStyle: AgentChatDisplayStyle
  onRespondApproval(requestId: string, decision: string): void
  onAnswerQuestion(requestId: string, answers: AgentQuestionAnswer[]): void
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
}) {
  if (item.kind === 'user') {
    const notification = parseAgentSystemNotification(item.text)
    if (notification) {
      return <SystemNotificationCard notification={notification}/>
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
            'min-w-0 max-w-[85%] px-3 py-2 text-sm text-snap-ink',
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
    return item.diff ? <DiffCard item={item} displayStyle={displayStyle}/> : <ToolCard item={item} displayStyle={displayStyle}/>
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

function CompactAgentStepsPanel({steps}: {steps: AgentChatItem[]}) {
  return (
    <div className="agent-compact-steps-panel">
      <div className="agent-compact-steps-viewport">
        <ol aria-label="助手的步骤" className="agent-compact-steps-list">
          {steps.map((step) => (
            <li key={step.id} className="agent-compact-step" data-kind={step.kind}>
              {step.kind === 'reasoning' ? (
                <>
                  <Sparkles className="agent-compact-step-icon" aria-hidden="true"/>
                  <span className="agent-compact-step-text">{step.text}</span>
                </>
              ) : (
                <>
                  <Puzzle className="agent-compact-step-icon" aria-hidden="true"/>
                  {step.diff ? <DiffCard item={step} displayStyle="compact"/> : <ToolCard item={step} displayStyle="compact"/>}
                </>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

/** 累计活动块中文件变更的增删行数，缺少显式行数时从 diff 推导。 */
function compactStepChangeTotals(steps: AgentChatItem[]): {changed: boolean; additions: number; deletions: number} {
  let additions = 0
  let deletions = 0
  let changed = false
  for (const step of steps) {
    if (step.kind !== 'tool') {
      continue
    }
    const hasDiff = Boolean(step.diff?.trim())
    const isFileChange = hasDiff || step.name === 'file-change'
    if (!isFileChange) {
      continue
    }
    const derived = hasDiff ? diffCounts(diffLines(step.diff ?? '')) : {additions: 0, deletions: 0}
    additions += step.additions ?? derived.additions
    deletions += step.deletions ?? derived.deletions
    changed = true
  }
  return {changed, additions, deletions}
}

/** 精简样式总计耗时格式化，与 openbot 的秒/分秒显示一致。 */
function formatCompactDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`
  }
  return `${Math.floor(totalSeconds / 60)} 分 ${String(totalSeconds % 60).padStart(2, '0')} 秒`
}

/** 精简样式的聚合代理活动指示器：执行中显示 openbot 风格活动行和流光文字，完成后显示可展开的步骤摘要。 */
function CompactAgentActivity({steps, live, durationMs, avatarSeed}: {steps: AgentChatItem[]; live: boolean; durationMs?: number; avatarSeed: string}) {
  const [expanded, setExpanded] = useState(false)
  const runningTool = [...steps].reverse().find((step) => step.kind === 'tool' && step.status === 'running')
  const failedCount = steps.filter((step) => step.kind === 'tool' && step.status === 'error').length
  const changeTotals = compactStepChangeTotals(steps)
  const latestTool = [...steps].reverse().find((step) => step.kind === 'tool')
  const durationLabel = !live && durationMs !== undefined ? formatCompactDuration(durationMs) : undefined
  let summary: string
  if (runningTool) {
    summary = `正在执行：${toolExecutionSummary(runningTool)}`
  } else if (!live) {
    summary = `共 ${steps.length} 步`
  } else if (latestTool?.status === 'error') {
    summary = '一个工具步骤失败；正在查看结果并决定下一步尝试什么…'
  } else if (latestTool) {
    // 参考 openbot：工具完成后保持“分析工具结果”状态，不反复切回“思考中…”。
    summary = '正在分析刚才的工具结果…'
  } else {
    summary = '思考中…'
  }
  const actionLabel = expanded ? '收起步骤' : '展开步骤'
  const changesText = changeTotals.changed ? `，+${changeTotals.additions} -${changeTotals.deletions}` : ''
  const ariaLabel = `${actionLabel}：${summary}${changesText}${failedCount > 0 ? `，失败 ${failedCount} 个` : ''}${durationLabel ? `，${durationLabel}` : ''}`
  const changesBadge = changeTotals.changed && (
    <span className="agent-compact-steps-changes" data-testid="agent-compact-step-changes">
      <span className="agent-compact-steps-add">+{changeTotals.additions}</span>
      <span className="agent-compact-steps-del">-{changeTotals.deletions}</span>
    </span>
  )
  const testId = steps.length > 0 ? `agent-compact-activity-${steps[0].id}` : 'agent-compact-activity-thinking'
  if (live && steps.length === 0) {
    return (
      <div className="agent-compact-activity" data-live="" data-testid={testId}>
        <div className="agent-compact-activity-content" role="status" aria-label={summary}>
          <AgentCompactAvatar seed={avatarSeed} mood="thinking" size={36} className="agent-compact-activity-avatar"/>
          <span className="agent-compact-activity-label">
            {summary}
            <ActivityShine text={summary}/>
          </span>
        </div>
      </div>
    )
  }
  if (live) {
    return (
      <div className="agent-compact-activity" data-live="" data-open={expanded ? '' : undefined} data-testid={testId}>
        <div className="agent-compact-activity-content">
          <AgentCompactAvatar seed={avatarSeed} mood={runningTool || latestTool ? 'working' : 'thinking'} size={36} className="agent-compact-activity-avatar"/>
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={ariaLabel}
            onClick={() => setExpanded((current) => !current)}
            className="agent-compact-activity-toggle"
          >
            <span className="agent-compact-activity-label">
              {summary}
              <ActivityShine text={summary}/>
            </span>
            {changesBadge}
            {failedCount > 0 && <span className="agent-compact-steps-failed">失败 {failedCount} 个</span>}
            <ChevronRight className="agent-compact-chevron" aria-hidden="true"/>
          </button>
        </div>
        {expanded && <CompactAgentStepsPanel steps={steps}/>}
      </div>
    )
  }
  const thinkingOnly = steps.every((step) => step.kind === 'reasoning')
  return (
    <div className="agent-compact-activity" data-open={expanded ? '' : undefined} data-testid={testId}>
      <div className="agent-compact-steps">
        <div className="agent-compact-steps-bar">
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={ariaLabel}
            onClick={() => setExpanded((current) => !current)}
            className="agent-compact-steps-header"
          >
            {thinkingOnly && <Sparkles className="agent-compact-icon" aria-hidden="true"/>}
            <span className="agent-compact-steps-summary">{summary}</span>
            {changesBadge}
            {failedCount > 0 && <span className="agent-compact-steps-failed">失败 {failedCount} 个</span>}
            {durationLabel && <span className="agent-compact-steps-duration" data-testid="agent-compact-step-duration">{durationLabel}</span>}
            <ChevronRight className="agent-compact-chevron" aria-hidden="true"/>
          </button>
        </div>
        {expanded && <CompactAgentStepsPanel steps={steps}/>}
      </div>
    </div>
  )
}

function ToolExecutionCardComponent({thinking, tools, reducedMotion, displayStyle}: ToolExecutionCardProps) {
  const [expanded, setExpanded] = useState(false)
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
            onClick={() => setExpanded((current) => !current)}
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
          onClick={() => setExpanded((current) => !current)}
          className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm"
        >
          {expanded ? <ChevronDown className="h-4 w-4 shrink-0"/> : <ChevronRight className="h-4 w-4 shrink-0"/>}
          {execution}
        </button>
      )}
      {thinking && execution && (
        <div className="flex min-w-0 items-end gap-2 px-3 py-2">
          {execution}
        </div>
      )}
      {expanded && (
        <div className={cn('grid min-w-0 gap-2 px-3 py-2', displayStyle === 'compact' ? 'border-t border-snap-outline/30' : 'border-t border-snap-outline/40')}>
          {truncated && <div className="whitespace-pre-wrap break-words text-xs text-snap-muted">{thinking?.text}</div>}
          {tools.map((tool) => tool.diff ? <DiffCard key={tool.id} item={tool} displayStyle={displayStyle}/> : <ToolCard key={tool.id} item={tool} displayStyle={displayStyle}/>)}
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
}

// 分组每次都会生成新的 tools 数组，按元素引用比较，避免无关的工具组重渲染。
export function toolExecutionCardPropsEqual(previous: ToolExecutionCardProps, next: ToolExecutionCardProps): boolean {
  return previous.thinking === next.thinking
    && previous.reducedMotion === next.reducedMotion
    && previous.displayStyle === next.displayStyle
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

function SystemNotificationCard({notification}: {notification: AgentSystemNotification}) {
  return (
    <div className="min-w-0 w-full rounded-snap border border-snap-outline/60 bg-snap-surface px-3 py-2 text-xs text-snap-muted" data-testid="agent-system-notification">
      <details>
        <summary className="flex min-w-0 cursor-pointer items-center gap-2 font-bold text-snap-ink">
          <Bell className="h-4 w-4 shrink-0 text-snap-violet"/>
          <span className="shrink-0">{agentSystemNotificationTitle(notification)}</span>
          {notification.status && <span className="shrink-0 rounded bg-snap-violet/10 px-1 text-[10px] font-bold text-snap-violet">{notification.status}</span>}
          <span className="min-w-0 flex-1 truncate font-normal">{notification.summary || notification.taskId || '点击查看原始内容'}</span>
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-snap-surface-2 p-2 font-mono text-[11px]">{notification.raw}</pre>
      </details>
    </div>
  )
}

/** 工具和文件变更条目外观：详细样式用粗边框卡片，精简样式用轻量条目。 */
function toolEntryClassName(displayStyle: AgentChatDisplayStyle): string {
  return displayStyle === 'compact'
    ? 'agent-compact-card min-w-0 max-w-full overflow-hidden'
    : 'min-w-0 max-w-full overflow-hidden rounded-snap border-2 border-snap-outline'
}

function ToolCard({item, displayStyle}: {item: AgentChatItem; displayStyle: AgentChatDisplayStyle}) {
  const [open, setOpen] = useState(item.status === 'error')
  useEffect(() => {
    if (item.status === 'error') {
      setOpen(true)
    }
  }, [item.status])
  const input = item.input ? (typeof item.input === 'string' ? item.input : JSON.stringify(item.input, null, 2)) : ''
  const status = item.status === 'error' ? '失败' : item.status === 'running' ? '执行中' : '完成'
  const label = item.name === 'skill' ? '技能' : item.name === 'file-change' ? '文件修改' : item.name === 'plan' ? '计划' : '工具'
  const title = oneLine(item.title ?? '', 120)
  return (
    <div className={toolEntryClassName(displayStyle)} data-testid={`agent-tool-${item.id}`}>
      <button type="button" className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm" onClick={() => setOpen((current) => !current)}>
        {open ? <ChevronDown className="h-4 w-4 shrink-0"/> : <ChevronRight className="h-4 w-4 shrink-0"/>}
        <span className="shrink-0 font-bold">{title ? `${label}：` : label}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-snap-muted" title={item.title}>{title}</span>
        <span className={cn('shrink-0 text-xs', item.status === 'error' ? 'text-snap-error' : item.status === 'running' ? 'text-snap-amber' : 'text-snap-muted')}>{status}</span>
      </button>
      {open && (
        <div className="grid min-w-0 gap-2 border-t border-snap-outline/40 px-3 py-2 text-xs">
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

function DiffCard({item, displayStyle}: {item: AgentChatItem; displayStyle: AgentChatDisplayStyle}) {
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
        onClick={() => setExpanded((current) => !current)}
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

function ApprovalCard({item, onRespond}: {item: AgentChatItem; onRespond(requestId: string, decision: string): void}) {  const request = item.request!
  const [decision, setDecision] = useState(item.decision)
  useEffect(() => setDecision(item.decision), [item.decision])
  const actions: Array<{label: string; value: string; variant: 'primary' | 'secondary' | 'danger'}> = [
    {label: '允许一次', value: 'allow-once', variant: 'primary'},
    {label: '本次会话始终允许', value: 'allow-session', variant: 'secondary'},
    {label: '拒绝并继续', value: 'deny', variant: 'secondary'},
    {label: '拒绝并中断', value: 'deny-interrupt', variant: 'danger'},
  ]
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-snap border-2 border-snap-amber/60 bg-snap-amber/5 p-3 text-sm" data-testid={`agent-approval-${request.requestId}`}>
      <div className="font-display text-sm font-bold text-snap-ink">{request.title}</div>
      {request.description && <div className="mt-1 whitespace-pre-wrap break-words text-xs text-snap-muted">{request.description}</div>}
      {request.input !== undefined && <pre className="mt-2 max-h-32 max-w-full overflow-auto rounded bg-snap-surface-2 p-2 text-xs">{typeof request.input === 'string' ? request.input : JSON.stringify(request.input, null, 2)}</pre>}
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

const markdownComponents: Components = {
  a: ({href, children}) => (
    <a href={href} onClick={(event) => { event.preventDefault(); if (href) openExternalURL(href) }}>{children}</a>
  ),
  pre: ({children}) => <CodeBlock>{children}</CodeBlock>,
  table: ({children}) => <div className="agent-table-wrap"><table>{children}</table></div>,
}

// 文本未变化时跳过 Markdown 解析，长对话中只有正在流式输出的那一条会重新解析。
const Markdown = memo(function Markdown({text}: {text: string}) {
  return (
    <div className="agent-markdown">
      <ReactMarkdown remarkPlugins={markdownRemarkPlugins} components={markdownComponents}>
        {text}
      </ReactMarkdown>
    </div>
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

  return <Markdown text={streaming ? displayText : text}/>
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
  if (name === 'resume' || name === 'clear' || name === 'fork' || name === 'btw') {
    return true
  }
  return agent === 'codex' && (name === 'new' || name === 'compact' || name === 'stop')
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
  return agent === 'codex' ? 'Codex' : 'Claude'
}

function workingActivity(session: AgentSessionRecord, chat: AgentChatState): string {  if (session.state === 'starting') {
    return '正在启动代理…'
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
