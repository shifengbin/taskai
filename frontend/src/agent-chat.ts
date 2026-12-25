import type {AgentChatPermissionMode, AgentKind, RealtimeStatus} from './types'

export type AgentSessionState = 'starting' | 'idle' | 'working' | 'exited'
export type AgentSessionStatus = 'idle' | 'working' | 'unread' | 'error' | 'question'

export interface AgentCommand {
  name: string
  description?: string
  argumentHint?: string
  builtin?: boolean
  kind: 'command' | 'skill'
}

export interface AgentSkill {
  name: string
  description?: string
  path?: string
}

export interface AgentEffortLevel {
  value: string
  description?: string
}

export interface AgentModel {
  value: string
  displayName: string
  description?: string
  resolvedModel?: string
  supportsEffort?: boolean
  effortLevels?: AgentEffortLevel[]
}

export interface AgentSessionInfo {
  id: string
  taskId: string
  agent: AgentKind
  command?: string
  state: AgentSessionState
  mode: AgentChatPermissionMode
  sessionRef?: string
  title?: string
  model?: string
  effort?: string
  models?: AgentModel[]
  commands?: AgentCommand[]
  skills?: AgentSkill[]
}

export interface AgentSessionRecord extends AgentSessionInfo {
  status: AgentSessionStatus
  alias?: string
  readOnly?: boolean
  error?: string
}

/** 返回模型可用的思考等级列表；不支持或缺少元数据时返回空数组。 */
export function agentModelEffortLevels(model?: AgentModel): AgentEffortLevel[] {
  if (!model?.supportsEffort) {
    return []
  }
  return model.effortLevels ?? []
}

/** 判断模型列表中的模型是否支持指定思考等级；空等级始终有效。 */
export function agentEffortSupported(
  models: AgentModel[] | undefined,
  model: string | undefined,
  effort: string | undefined,
): boolean {
  if (!effort) {
    return true
  }
  const selected = (models ?? []).find((item) => item.value === model || (item.resolvedModel !== undefined && item.resolvedModel === model))
  if (!selected) {
    return false
  }
  return agentModelEffortLevels(selected).some((level) => level.value === effort)
}

export interface AgentHistorySummary {
  agent: AgentKind
  sessionRef: string
  cwd: string
  title: string
  updatedAt: string
  alias?: string
}

export interface AgentHistoryPage {
  items: AgentChatItem[]
  nextCursor: string
  hasMore: boolean
}

export interface AgentTruncatePlan {
  deleteCount: number
  adjustedForTurnBoundary: boolean
  deleteFromMessageId?: string
}

export interface AgentAttachmentPathCheck {
  path: string
  kind: 'file' | 'dir' | 'missing'
  size: number
}

export interface AgentAttachment {
  id: string
  name: string
  path: string
  kind: string
  size: number
  previewDataUrl?: string
  copied: boolean
}

export interface AgentInputPart {
  type: 'text' | 'skill' | 'attachment'
  text?: string
  name?: string
  path?: string
  attachmentId?: string
  messageId?: string
}

export interface QueuedAgentMessage {
  id: string
  text: string
  parts: AgentInputPart[]
  attachments: AgentAttachment[]
}

/** 向 Claude 传递的旁问历史问答对。 */
export interface AgentSideQuestionHistory {
  question: string
  response: string
}

/** 旁问面板中的一条记录，只保存在应用内存中。 */
export interface AgentSideQuestionEntry {
  id: string
  question: string
  answer?: string
  error?: string
  pending?: boolean
}

/** 替换排队消息的文字，保留 skill 和附件的原有顺序；文字为空时移除文字部分。 */
export function queuedMessageWithText(message: QueuedAgentMessage, text: string): QueuedAgentMessage {
  const value = text.trim()
  const parts: AgentInputPart[] = []
  let replaced = false
  for (const part of message.parts) {
    if (part.type !== 'text') {
      parts.push(part)
      continue
    }
    if (!replaced) {
      if (value) {
        parts.push({type: 'text', text})
      }
      replaced = true
    }
  }
  if (!replaced && value) {
    parts.push({type: 'text', text})
  }
  return {...message, text, parts}
}

/** 判断一轮结束后是否应该自动发送队首的排队消息。 */
export function queuedMessageToSend(
  previousState: AgentSessionState | undefined,
  session: Pick<AgentSessionRecord, 'state' | 'status'>,
  queue: QueuedAgentMessage[],
): QueuedAgentMessage | undefined {
  if (previousState !== 'working' || session.state !== 'idle' || session.status === 'question') {
    return undefined
  }
  return queue[0]
}

/** 判断工具调用完成后是否应该把队首消息附加到当前回合。 */
export function queuedMessageToSteer(
  session: Pick<AgentSessionRecord, 'state' | 'status'>,
  queue: QueuedAgentMessage[],
): QueuedAgentMessage | undefined {
  if (session.state !== 'working' || session.status === 'question') {
    return undefined
  }
  return queue[0]
}

export interface AgentApproval {
  requestId: string
  kind: string
  title: string
  description?: string
  toolName?: string
  input?: unknown
  options: string[]
}

export interface AgentQuestion {
  id: string
  header?: string
  question: string
  options?: string[]
  optionDescriptions?: string[]
  multiSelect?: boolean
  secret?: boolean
}

export interface AgentQuestionAnswer {
  questionId: string
  answers: string[]
}

/** 管理员授权请求的聊天条目数据，不包含密码。 */
export interface AgentPrivilegeRequest {
  requestId: string
  command: string
  message?: string
  error?: string
  agent?: string
}

export interface AgentChatItem {
  id: string
  kind: 'user' | 'assistant' | 'reasoning' | 'tool' | 'error' | 'approval' | 'question' | 'privilege'
  text?: string
  streaming?: boolean
  name?: string
  title?: string
  status?: string
  input?: unknown
  output?: string
  error?: string
  exitCode?: number
  durationMs?: number
  filePath?: string
  additions?: number
  deletions?: number
  diff?: string
  request?: AgentApproval
  questions?: AgentQuestion[]
  privilege?: AgentPrivilegeRequest
  decision?: string
  submitted?: boolean
  attachments?: AgentAttachment[]
  nativeRef?: string
}

export interface AgentRequestError {
  message: string
  attempt?: number
  maxRetries?: number
  retrying?: boolean
}

export interface AgentChatState {
  items: AgentChatItem[]
  pendingApprovals: string[]
  requestError?: AgentRequestError
  lastError?: string
}

export interface AgentEvent {
  taskId: string
  sessionId: string
  agent: AgentKind
  type: string
  data?: any
  seq?: number
}

export interface AgentSessionReadyData {
  model?: string
  effort?: string
  models?: AgentModel[]
  sessionRef?: string
  mode?: AgentChatPermissionMode
  commands?: AgentCommand[]
  skills?: AgentSkill[]
}

export interface AgentSessionStateData {
  state?: AgentSessionState
  mode?: AgentChatPermissionMode
}

export interface AgentSessionTitleData {
  title?: string
}

export interface AgentMessageData {
  itemId: string
  text: string
}

export interface AgentToolData {
  itemId: string
  name?: string
  title?: string
  status?: string
  input?: unknown
  output?: string
  outputDelta?: string
  diff?: string
  error?: string
  exitCode?: number
  durationMs?: number
  filePath?: string
  additions?: number
  deletions?: number
}

export interface AgentTurnData {
  turnId?: string
  status?: string
  error?: string
  queued?: boolean
}

export interface AgentApprovalData {
  requestId: string
  kind: string
  title: string
  description?: string
  toolName?: string
  input?: unknown
  options: string[]
}

export interface AgentQuestionData {
  requestId: string
  questions: AgentQuestion[]
}

export interface AgentErrorData {
  message: string
  code?: string
}

export interface AgentExitedData {
  exitCode?: number
  reason?: string
}

export function createAgentChatState(): AgentChatState {
  return {items: [], pendingApprovals: []}
}

export function createAgentSessionRecord(info: AgentSessionInfo): AgentSessionRecord {
  const status: AgentSessionStatus = info.state === 'working' ? 'working' : info.state === 'exited' ? 'error' : 'idle'
  return {...info, status}
}

export function applyAgentSessionEvent(session: AgentSessionRecord, event: AgentEvent): AgentSessionRecord {
  const data = event.data ?? {}
  switch (event.type) {
    case 'session.ready':
      return {
        ...session,
        state: 'idle',
        mode: normalizeMode(data.mode ?? session.mode),
        sessionRef: data.sessionRef ?? session.sessionRef,
        model: data.model ?? session.model,
        effort: data.effort ?? session.effort,
        models: data.models ?? session.models,
        commands: data.commands ?? session.commands,
        skills: data.skills ?? session.skills,
        status: session.status === 'question' || session.status === 'unread' ? session.status : 'idle',
      }
    case 'session.state':
      return {
        ...session,
        state: data.state ?? session.state,
        mode: normalizeMode(data.mode ?? session.mode),
        status: data.state === 'exited'
          ? 'error'
          : session.status === 'question'
            ? 'question'
            : data.state === 'working'
              ? 'working'
              : session.status === 'unread'
                ? 'unread'
                : 'idle',
      }
    case 'commands.updated':
      return {
        ...session,
        commands: data.commands ?? session.commands,
        skills: data.skills ?? session.skills,
        models: data.models ?? session.models,
        model: data.model ?? session.model,
        effort: data.effort ?? session.effort,
      }
    case 'session.title': {
      const title = typeof data.title === 'string' ? data.title.trim() : ''
      if (!title || title === session.title) {
        return session
      }
      return {...session, title}
    }
    case 'turn.started':
      return {...session, state: 'working', status: 'working'}
    case 'turn.completed':
      if (data.queued) {
        // 附加到当前回合的消息还没处理完，继续保持执行中，避免队列提前自动发送。
        return {...session, state: 'working', status: 'working'}
      }
      return {...session, state: 'idle', status: data.error ? 'error' : 'idle'}
    case 'approval.requested':
    case 'question.requested':
      return {...session, status: 'question'}
    case 'approval.resolved':
    case 'question.answered':
      if (session.status !== 'question') {
        return session
      }
      return {...session, status: session.state === 'working' ? 'working' : 'idle'}
    case 'error':
      return {...session, status: 'error'}
    case 'exited':
      return {...session, state: 'exited', status: 'error'}
    default:
      return session
  }
}

/** 应用事件更新会话列表；没有任何会话变化时返回原数组，避免无关重渲染。 */
export function applyAgentSessionEventToSessions(
  sessions: AgentSessionRecord[],
  event: AgentEvent,
  selectedSessionID?: string,
): AgentSessionRecord[] {
  let changed = false
  const next = sessions.map((session): AgentSessionRecord => {
    if (session.id !== event.sessionId) {
      return session
    }
    const updated = applyAgentSessionEvent(session, event)
    if (event.type === 'turn.completed' && !event.data?.queued && selectedSessionID !== session.id) {
      changed = true
      return {...updated, status: updated.status === 'error' ? 'error' : 'unread'}
    }
    if (updated !== session) {
      changed = true
    }
    return updated
  })
  return changed ? next : sessions
}

export function agentStatusDotStatus(status: AgentSessionStatus): RealtimeStatus {
  return status === 'question' ? 'unread' : status
}

export function applyAgentEvent(state: AgentChatState, event: AgentEvent): AgentChatState {
  const data = event.data ?? {}
  switch (event.type) {
    case 'request.error':
      return {
        ...state,
        requestError: {
          message: typeof data.message === 'string' && data.message ? data.message : '模型请求失败',
          attempt: typeof data.attempt === 'number' ? data.attempt : undefined,
          maxRetries: typeof data.maxRetries === 'number' ? data.maxRetries : undefined,
          retrying: data.retrying === true,
        },
      }
    case 'message.delta':
      return data.text ? clearRequestError(appendToItem(state, data.itemId, 'assistant', data.text, {streaming: true})) : state
    case 'message.completed':
      return clearRequestError(completeItem(state, data.itemId, 'assistant', data.text ?? ''))
    case 'reasoning.delta':
      return data.text ? clearRequestError(appendToItem(state, data.itemId, 'reasoning', data.text, {streaming: true})) : state
    case 'reasoning.completed':
      return clearRequestError(completeItem(state, data.itemId, 'reasoning', data.text ?? ''))
    case 'tool.started':
      return clearRequestError(upsertItem(state, {
        id: data.itemId, kind: 'tool', name: data.name, title: data.title,
        status: data.status ?? 'running', input: data.input, output: '',
        filePath: data.filePath, additions: data.additions, deletions: data.deletions, diff: data.diff,
      }))
    case 'tool.updated':
      return clearRequestError(updateTool(state, data))
    case 'tool.completed':
      return clearRequestError(completeTool(state, data))
    case 'turn.started':
    case 'turn.completed':
      return clearRequestError(state)
    case 'approval.requested': {
      const approval: AgentApproval = {
        requestId: data.requestId, kind: data.kind, title: data.title,
        description: data.description, toolName: data.toolName, input: data.input, options: data.options ?? [],
      }
      const next = upsertItem(state, {id: data.requestId, kind: 'approval', request: approval})
      return {...next, pendingApprovals: Array.from(new Set([...next.pendingApprovals, data.requestId]))}
    }
    case 'question.requested': {
      const next = upsertItem(state, {id: data.requestId, kind: 'question', questions: data.questions ?? []})
      return {...next, pendingApprovals: Array.from(new Set([...next.pendingApprovals, data.requestId]))}
    }
    case 'privilege.requested': {
      const requestId = typeof data.requestId === 'string' ? data.requestId : ''
      if (!requestId) {
        return state
      }
      const privilege: AgentPrivilegeRequest = {
        requestId,
        command: typeof data.command === 'string' ? data.command : '',
        message: typeof data.message === 'string' ? data.message : undefined,
        error: typeof data.error === 'string' && data.error ? data.error : undefined,
        agent: typeof data.agent === 'string' ? data.agent : undefined,
      }
      return upsertItem(state, {id: `privilege-${requestId}`, kind: 'privilege', privilege})
    }
    case 'privilege.resolved': {
      const requestId = typeof data.requestId === 'string' ? data.requestId : ''
      if (!requestId) {
        return state
      }
      return {
        ...state,
        items: state.items.filter((item) => !(item.kind === 'privilege' && item.privilege?.requestId === requestId)),
      }
    }
    case 'user.message': {
      const messageId = typeof data.messageId === 'string' && data.messageId ? data.messageId : `user-${state.items.length}`
      const text = typeof data.text === 'string' ? data.text : ''
      const index = state.items.findIndex((item) => item.id === messageId && item.kind === 'user')
      const existingAttachments = index >= 0 ? state.items[index].attachments ?? [] : []
      const attachments: AgentAttachment[] = Array.isArray(data.attachments)
        ? data.attachments.map((entry: {id?: string; name?: string; kind?: string; size?: number; previewDataUrl?: string}, entryIndex: number) => {
            const existing = existingAttachments.find((item) => item.id === String(entry?.id ?? '')) ?? existingAttachments[entryIndex]
            return {
              id: String(entry?.id ?? ''),
              name: String(entry?.name ?? ''),
              path: existing?.path ?? '',
              kind: String(entry?.kind ?? ''),
              size: Number(entry?.size ?? 0),
              previewDataUrl: typeof entry?.previewDataUrl === 'string' && entry.previewDataUrl
                ? entry.previewDataUrl
                : existing?.previewDataUrl,
              copied: existing?.copied ?? true,
            }
          })
        : []
      const nativeRef = typeof data.nativeRef === 'string' && data.nativeRef
        ? data.nativeRef
        : index >= 0 ? state.items[index].nativeRef : undefined
      if (index >= 0) {
        const items = state.items.slice()
        items[index] = {...items[index], text, attachments, nativeRef}
        return {...state, items}
      }
      return appendItem(state, {id: messageId, kind: 'user', text, attachments, nativeRef})
    }
    case 'approval.resolved': {
      if (typeof data.requestId !== 'string') {
        return state
      }
      return resolveAgentApproval(state, data.requestId, typeof data.decision === 'string' ? data.decision : '')
    }
    case 'question.answered': {
      if (typeof data.requestId !== 'string') {
        return state
      }
      return resolveAgentQuestion(state, data.requestId)
    }
    case 'error': {
      const message = agentErrorMessage(event.agent, data.message ?? '代理发生错误')
      return clearRequestError(appendItem(state, {
        id: `error-${state.items.length}`, kind: 'error', text: message,
      }, {lastError: message}))
    }
    case 'exited':
      if (event.data?.reason === 'closed') {
        return state
      }
      return clearRequestError({...state})
    default:
      return state
  }
}

export function appendUserMessage(state: AgentChatState, id: string, text: string, attachments: AgentAttachment[] = []): AgentChatState {
  return appendItem(state, {id, kind: 'user', text, attachments})
}

// clearRequestError 在模型恢复响应或回合结束时清除重试提示。
function clearRequestError(state: AgentChatState): AgentChatState {
  if (!state.requestError) {
    return state
  }
  const {...rest} = state
  delete rest.requestError
  return rest
}

/** 组合会话历史条目与服务端事件回放，避免历史中已存在的消息、思考和工具卡重复出现。 */
export function applyAgentReplay(items: AgentChatItem[], events: AgentEvent[]): AgentChatState {
  // 先独立回放事件，让同一回合的流式片段与完成事件在回放状态内正确合并。
  let replayState: AgentChatState = {items: [], pendingApprovals: []}
  for (const event of events) {
    replayState = applyAgentEvent(replayState, event)
  }
  if (items.length === 0) {
    return replayState
  }
  const merged = items.map((item) => ({...item}))
  const matchedHistory = new Set<number>()
  for (const replayItem of replayState.items) {
    const index = findMatchingHistoryItem(merged, replayItem, matchedHistory)
    if (index < 0) {
      merged.push(replayItem)
      continue
    }
    matchedHistory.add(index)
    if (replayItem.kind === 'tool') {
      merged[index] = mergeToolItem(merged[index], replayItem)
    }
  }
  return {...replayState, items: merged}
}

// findMatchingHistoryItem 找出回放条目对应的历史条目，优先按 ID 匹配，其次按内容匹配。
function findMatchingHistoryItem(items: AgentChatItem[], replayItem: AgentChatItem, matched: Set<number>): number {
  const sameKind = (index: number) => !matched.has(index) && items[index].kind === replayItem.kind
  const byID = items.findIndex((item, index) => sameKind(index) && item.id === replayItem.id)
  if (byID >= 0) {
    return byID
  }
  if (replayItem.kind === 'user' || replayItem.kind === 'assistant' || replayItem.kind === 'reasoning' || replayItem.kind === 'error') {
    const text = (replayItem.text ?? '').trim()
    if (!text) {
      return -1
    }
    return items.findIndex((item, index) => sameKind(index) && (item.text ?? '').trim() === text)
  }
  return -1
}

// mergeToolItem 用回放中的工具状态更新历史工具卡，保留历史中已有的非空输出。
function mergeToolItem(historyItem: AgentChatItem, replayItem: AgentChatItem): AgentChatItem {
  return {
    ...historyItem,
    ...replayItem,
    output: replayItem.output || historyItem.output,
    error: replayItem.error || historyItem.error,
  }
}

export function resolveAgentApproval(state: AgentChatState | undefined, requestId: string, decision: string): AgentChatState {
  const current = state ?? createAgentChatState()
  return {
    ...current,
    pendingApprovals: current.pendingApprovals.filter((id) => id !== requestId),
    items: current.items.map((item) => item.id === requestId && item.kind === 'approval' ? {...item, decision} : item),
  }
}

export function resolveAgentQuestion(state: AgentChatState | undefined, requestId: string): AgentChatState {
  const current = state ?? createAgentChatState()
  return {
    ...current,
    pendingApprovals: current.pendingApprovals.filter((id) => id !== requestId),
    items: current.items.map((item) => item.id === requestId && item.kind === 'question' ? {...item, submitted: true} : item),
  }
}

function appendToItem(state: AgentChatState, id: string, kind: AgentChatItem['kind'], text: string, extra: Partial<AgentChatItem> = {}): AgentChatState {
  const index = state.items.findIndex((item) => item.id === id && item.kind === kind)
  if (index < 0) {
    return appendItem(state, {id, kind, text, ...extra})
  }
  const items = state.items.slice()
  const item = items[index]
  items[index] = {...item, text: (item.text ?? '') + text, ...extra}
  return {...state, items}
}

function completeItem(state: AgentChatState, id: string, kind: AgentChatItem['kind'], text: string): AgentChatState {
  let index = state.items.findIndex((item) => item.id === id && item.kind === kind)
  if (index < 0 && text) {
    // A resumed CLI can complete a message under a different item id than the
    // streamed deltas. Reuse the last streaming item when the text matches.
    for (let current = state.items.length - 1; current >= 0; current -= 1) {
      const item = state.items[current]
      if (item.kind !== kind || !item.streaming) {
        continue
      }
      const streamed = item.text ?? ''
      if (!streamed || text.startsWith(streamed) || streamed.startsWith(text)) {
        index = current
        break
      }
    }
  }
  if (index < 0) {
    return appendItem(state, {id, kind, text, streaming: false})
  }
  const items = state.items.slice()
  items[index] = {...items[index], text, streaming: false}
  return {...state, items}
}

function updateTool(state: AgentChatState, data: AgentToolData): AgentChatState {
  const index = state.items.findIndex((item) => item.id === data.itemId && item.kind === 'tool')
  if (index < 0) {
    const counts = toolCounts(data)
    return appendItem(state, {
      id: data.itemId, kind: 'tool', name: data.name, title: data.title,
      status: data.status ?? 'running', input: data.input, output: data.outputDelta ?? '',
      filePath: data.filePath, additions: counts.additions, deletions: counts.deletions, diff: data.diff,
    })
  }
  const items = state.items.slice()
  const item = items[index]
  const counts = toolCounts(data, item)
  items[index] = {
    ...item,
    name: data.name ?? item.name,
    title: data.title ?? item.title,
    status: data.status ?? item.status,
    input: data.input ?? item.input,
    output: (item.output ?? '') + (data.outputDelta ?? ''),
    filePath: data.filePath ?? item.filePath,
    additions: counts.additions,
    deletions: counts.deletions,
    diff: data.diff ?? item.diff,
  }
  return {...state, items}
}

/** 统计 diff 中的新增和删除行数，忽略文件头行。 */
function countDiffLines(diff: string): {additions: number; deletions: number} {
  let additions = 0
  let deletions = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) {
      continue
    }
    if (line.startsWith('+')) {
      additions += 1
    } else if (line.startsWith('-')) {
      deletions += 1
    }
  }
  return {additions, deletions}
}

/** 计算工具更新的增删行数；带 diff 的更新从 diff 推导缺失值，避免沿用旧行数。 */
function toolCounts(data: AgentToolData, current?: {additions?: number; deletions?: number}): {additions?: number; deletions?: number} {
  if (data.diff !== undefined) {
    const derived = countDiffLines(data.diff)
    return {
      additions: data.additions ?? derived.additions,
      deletions: data.deletions ?? derived.deletions,
    }
  }
  return {
    additions: data.additions ?? current?.additions,
    deletions: data.deletions ?? current?.deletions,
  }
}

function completeTool(state: AgentChatState, data: AgentToolData): AgentChatState {
  const status = data.status === 'failed' || data.status === 'declined' ? 'error' : data.status === 'inProgress' ? 'running' : 'success'
  const index = state.items.findIndex((item) => item.id === data.itemId && item.kind === 'tool')
  if (index < 0) {
    const counts = toolCounts(data)
    return appendItem(state, {
      id: data.itemId, kind: 'tool', name: data.name, title: data.title, status,
      input: data.input, output: data.output, error: data.error, exitCode: data.exitCode,
      durationMs: data.durationMs, filePath: data.filePath, additions: counts.additions, deletions: counts.deletions,
      diff: data.diff,
    })
  }
  const items = state.items.slice()
  const counts = toolCounts(data, items[index])
  items[index] = {
    ...items[index], name: data.name ?? items[index].name, title: data.title ?? items[index].title,
    status, input: data.input ?? items[index].input, output: data.output ?? items[index].output,
    error: data.error, exitCode: data.exitCode, durationMs: data.durationMs,
    filePath: data.filePath ?? items[index].filePath,
    additions: counts.additions,
    deletions: counts.deletions,
    diff: data.diff ?? items[index].diff,
  }
  return {...state, items}
}

function upsertItem(state: AgentChatState, item: AgentChatItem): AgentChatState {
  const index = state.items.findIndex((current) => current.id === item.id)
  if (index < 0) {
    return appendItem(state, item)
  }
  const items = state.items.slice()
  items[index] = {...items[index], ...item}
  return {...state, items}
}

function appendItem(state: AgentChatState, item: AgentChatItem, extra: Partial<AgentChatState> = {}): AgentChatState {
  return {...state, ...extra, items: [...state.items, item]}
}

function normalizeMode(mode: unknown): AgentChatPermissionMode {
  return mode === 'approval' ? 'approval' : 'bypass'
}

export function agentErrorMessage(agent: AgentKind, message: string): string {
  if (agent === 'codex' && /Upstream gateway error|stream disconnected before completion/i.test(message)) {
    return `${message}\n\n提示：这是 Codex 上游模型网关返回的错误，不是聊天记录加载失败。可以重新发送，或在会话标题栏切换模型后再试。`
  }
  return message
}
