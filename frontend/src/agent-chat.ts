import type {AgentChatPermissionMode, AgentKind, RealtimeStatus} from './types'
import {parseAgentSystemNotification} from './agent-notification'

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

export interface AgentTokenUsage {
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  cacheCreationInputTokens?: number
  reasoningTokens?: number
  totalTokens?: number
}

export interface AgentUsageCategory {
  name: string
  tokens: number
}

export interface AgentModelUsage {
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  cacheCreationInputTokens?: number
  costUsd?: number
}

export interface AgentRateLimit {
  kind?: string
  scope?: string
  name?: string
  usedPercent?: number
  windowDurationMins?: number
  resetsAt?: number
  status?: string
  severity?: string
}

export interface AgentUsage {
  source?: string
  contextUsed?: number
  contextMax?: number
  contextPercentage?: number
  categories?: AgentUsageCategory[]
  last?: AgentTokenUsage
  total?: AgentTokenUsage
  costUsd?: number
  modelUsage?: Record<string, AgentModelUsage>
  turns?: number
  durationMs?: number
  limits?: AgentRateLimit[]
}

export interface AgentNoticeData {
  kind: string
  level?: 'info' | 'warning' | 'error'
  text: string
  details?: string
  key?: string
  taskId?: string
  toolUseId?: string
  status?: string
  summary?: string
  outputFile?: string
  durationMs?: number
}

export interface AgentTaskEntry {
  id: string
  kind?: string
  description?: string
  subagentType?: string
  status?: string
  isBackgrounded?: boolean
  parentId?: string
  toolUseId?: string
  stoppable?: boolean
  summary?: string
  error?: string
  lastToolName?: string
  tokens?: number
  toolUses?: number
  durationMs?: number
  outputFile?: string
}

export interface AgentMCPServer {
  name: string
  status: string
  authStatus?: string
  toolCount?: number
  error?: string
  url?: string
}

export interface AgentGoal {
  objective: string
  status: string
  tokensUsed?: number
  tokenBudget?: number
  timeUsedSeconds?: number
  updatedAt?: number
}

export interface AgentElicitationOption {
  value: string
  label: string
}

export interface AgentElicitationField {
  name: string
  title?: string
  description?: string
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum' | 'multiSelect'
  required?: boolean
  options?: AgentElicitationOption[]
}

export interface AgentElicitationSchema {
  fields: AgentElicitationField[]
}

export interface AgentElicitationData {
  requestId: string
  serverName?: string
  message?: string
  mode: 'form' | 'url' | 'unsupported'
  schema?: AgentElicitationSchema
  url?: string
  elicitationId?: string
}

export interface AgentReviewTarget {
  type: 'uncommittedChanges' | 'baseBranch' | 'commit' | 'custom'
  branch?: string
  sha?: string
  title?: string
  instructions?: string
}

export interface AgentFileRewindResult {
  canRewind: boolean
  filesChanged?: string[]
  insertions: number
  deletions: number
  skippedLinks: number
}

export interface AgentFileLink {
  kind: 'image' | 'html' | 'file'
  name: string
  path: string
  url: string
  size: number
}

export interface AgentSessionRecord extends AgentSessionInfo {
  status: AgentSessionStatus
  alias?: string
  readOnly?: boolean
  error?: string
  usage?: AgentUsage
  tasks?: AgentTaskEntry[]
  mcpServers?: AgentMCPServer[]
  goal?: AgentGoal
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

export interface AgentPermissionModeOption {
  value: AgentChatPermissionMode
  label: string
  description: string
}

const claudePermissionModeOptions: AgentPermissionModeOption[] = [
  {value: 'bypass', label: '跳过权限', description: '不询问，直接使用完整权限'},
  {value: 'approval', label: '需要审批', description: '执行敏感操作前逐项确认'},
  {value: 'acceptEdits', label: '自动接受编辑', description: '自动允许文件修改，命令仍需审批'},
  {value: 'plan', label: '仅规划', description: '只分析和制定计划，不修改文件'},
  {value: 'dontAsk', label: '不询问直接拒绝', description: '需要审批的操作直接拒绝'},
  {value: 'auto', label: '自动审查', description: '由分类器审查后自动执行'},
]

const codexPermissionModeOptions: AgentPermissionModeOption[] = [
  {value: 'bypass', label: '跳过权限', description: '不询问，直接使用完整权限'},
  {value: 'approval', label: '需要审批', description: '执行敏感操作前逐项确认'},
  {value: 'readOnly', label: '只读分析', description: '只读沙箱，修改文件需审批'},
]

/** 按代理返回会话可选的权限模式及说明。 */
export function agentPermissionModeOptions(agent: AgentKind): AgentPermissionModeOption[] {
  return agent === 'codex' ? codexPermissionModeOptions : claudePermissionModeOptions
}

/** 返回权限模式的展示名称；未知模式回退为原始值。 */
export function agentPermissionModeLabel(mode: AgentChatPermissionMode | string, agent?: AgentKind): string {
  const options = agent
    ? agentPermissionModeOptions(agent)
    : [...claudePermissionModeOptions, ...codexPermissionModeOptions]
  const found = options.find((option) => option.value === mode)
  if (found) {
    return found.label
  }
  return mode || '跳过权限'
}

/** 规范化会话权限模式；未知值或该代理不支持的值回退为跳过权限。 */
export function normalizeAgentPermissionMode(mode: unknown, agent?: AgentKind): AgentChatPermissionMode {
  if (typeof mode !== 'string') {
    return 'bypass'
  }
  const options = agent
    ? agentPermissionModeOptions(agent)
    : [...claudePermissionModeOptions, ...codexPermissionModeOptions]
  return options.some((option) => option.value === mode) ? mode as AgentChatPermissionMode : 'bypass'
}

export interface AgentHistorySummary {
  agent: AgentKind
  sessionRef: string
  cwd: string
  title: string
  updatedAt: string
  alias?: string
}

export interface AgentPlanStep {
  id: string
  text: string
  status: 'pending' | 'in_progress' | 'completed'
}

export interface AgentPlan {
  steps?: AgentPlanStep[]
  explanation?: string
  text?: string
  draft?: boolean
}

export interface AgentHistoryPage {
  items: AgentChatItem[]
  nextCursor: string
  hasMore: boolean
  plan?: AgentPlan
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
  allowSession?: boolean
  cwd?: string
  commandActions?: unknown
  approvalKind?: string
  grantRoot?: string
  permissions?: unknown
  blockedPath?: string
  decisionReason?: string
  agentId?: string
  toolUseId?: string
  execPolicyAmendment?: string[]
  networkPolicyAmendments?: unknown
  plan?: string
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

export interface AgentToolImage {
  mediaType?: string
  dataUrl: string
  name?: string
}

export interface AgentCompaction {
  state: 'started' | 'idle' | 'completed' | 'failed'
  trigger?: string
  preTokens?: number
  error?: string
}

export interface AgentChatItem {
  id: string
  kind: 'user' | 'assistant' | 'reasoning' | 'tool' | 'error' | 'approval' | 'question' | 'elicitation' | 'privilege' | 'compaction' | 'notice'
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
  images?: AgentToolImage[]
  imagesOmitted?: number
  compaction?: AgentCompaction
  notice?: AgentNoticeData
  parentToolUseId?: string
  subagentItems?: AgentChatItem[]
  request?: AgentApproval
  questions?: AgentQuestion[]
  elicitation?: AgentElicitationData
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
  compacting?: boolean
  plan?: AgentPlan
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
  parentToolUseId?: string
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
  images?: AgentToolImage[]
  imagesOmitted?: number
  parentToolUseId?: string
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
  allowSession?: boolean
  cwd?: string
  commandActions?: unknown
  approvalKind?: string
  grantRoot?: string
  permissions?: unknown
  blockedPath?: string
  decisionReason?: string
  agentId?: string
  toolUseId?: string
  execPolicyAmendment?: string[]
  networkPolicyAmendments?: unknown
  plan?: string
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
  return {...info, mode: normalizeAgentPermissionMode(info.mode, info.agent), status}
}

export function applyAgentSessionEvent(session: AgentSessionRecord, event: AgentEvent): AgentSessionRecord {
  const data = event.data ?? {}
  switch (event.type) {
    case 'session.ready':
      return {
        ...session,
        state: 'idle',
        mode: normalizeAgentPermissionMode(data.mode ?? session.mode, session.agent),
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
        mode: normalizeAgentPermissionMode(data.mode ?? session.mode, session.agent),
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
    case 'usage.updated': {
      const usage = mergeAgentUsage(session.usage, data)
      const tasks = data?.reset ? session.tasks?.filter((task) => task.status === 'pending' || task.status === 'running' || task.status === 'stopping') : session.tasks
      if (usage === session.usage && tasks === session.tasks) {
        return session
      }
      return {...session, usage, tasks}
    }
    case 'task.updated': {
      const tasks = normalizeTaskList(data.tasks)
      return {...session, tasks}
    }
    case 'mcp.updated':
      return {...session, mcpServers: normalizeMCPServers(data.servers)}
    case 'goal.updated': {
      const goal = normalizeAgentGoal(data.goal)
      return {...session, goal}
    }
    case 'turn.started':
      return {...session, state: 'working', status: 'working'}
    case 'turn.completed':
      if (data.queued) {
        // 附加到当前回合的消息还没处理完，继续保持执行中，避免队列提前自动发送。
        return {...session, state: 'working', status: 'working'}
      }
      return {
        ...session,
        state: 'idle',
        status: data.error ? 'error' : 'idle',
        tasks: pruneFinishedTasks(session.tasks),
      }
    case 'approval.requested':
    case 'question.requested':
    case 'elicitation.requested':
      return {...session, status: 'question'}
    case 'approval.resolved':
    case 'question.answered':
    case 'elicitation.resolved':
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
      if (data.parentToolUseId) return routeSubagentEvent(state, event.type, data)
      return data.text ? clearRequestError(appendToItem(state, data.itemId, 'assistant', data.text, {streaming: true})) : state
    case 'message.completed':
      if (data.parentToolUseId) return routeSubagentEvent(state, event.type, data)
      return clearRequestError(completeItem(state, data.itemId, 'assistant', data.text ?? ''))
    case 'reasoning.delta':
      if (data.parentToolUseId) return routeSubagentEvent(state, event.type, data)
      return data.text ? clearRequestError(appendToItem(state, data.itemId, 'reasoning', data.text, {streaming: true})) : state
    case 'reasoning.completed':
      if (data.parentToolUseId) return routeSubagentEvent(state, event.type, data)
      return clearRequestError(completeItem(state, data.itemId, 'reasoning', data.text ?? ''))
    case 'tool.started':
      if (data.parentToolUseId) return routeSubagentEvent(state, event.type, data)
      return clearRequestError(upsertItem(state, {
        id: data.itemId, kind: 'tool', name: data.name, title: data.title,
        status: data.status ?? 'running', input: data.input, output: '',
        filePath: data.filePath, additions: data.additions, deletions: data.deletions, diff: data.diff,
      }))
    case 'tool.updated':
      if (data.parentToolUseId) return routeSubagentEvent(state, event.type, data)
      return clearRequestError(updateTool(state, data))
    case 'tool.completed':
      if (data.parentToolUseId) return routeSubagentEvent(state, event.type, data)
      return clearRequestError(completeTool(state, data))
    case 'compaction.state':
      return applyCompactionEvent(state, data)
    case 'notice':
      return applyNoticeEvent(state, data)
    case 'plan.updated': {
      const plan = normalizeAgentPlan(data)
      return {...state, plan}
    }
    case 'turn.started':
    case 'turn.completed':
      return clearRequestError(state)
    case 'approval.requested': {
      const approval: AgentApproval = {
        requestId: data.requestId, kind: data.kind, title: data.title,
        description: data.description, toolName: data.toolName, input: data.input, options: data.options ?? [],
        allowSession: typeof data.allowSession === 'boolean' ? data.allowSession : undefined,
        cwd: typeof data.cwd === 'string' && data.cwd ? data.cwd : undefined,
        commandActions: data.commandActions,
        approvalKind: typeof data.approvalKind === 'string' && data.approvalKind ? data.approvalKind : undefined,
        grantRoot: typeof data.grantRoot === 'string' && data.grantRoot ? data.grantRoot : undefined,
        permissions: data.permissions,
        blockedPath: typeof data.blockedPath === 'string' && data.blockedPath ? data.blockedPath : undefined,
        decisionReason: typeof data.decisionReason === 'string' && data.decisionReason ? data.decisionReason : undefined,
        agentId: typeof data.agentId === 'string' && data.agentId ? data.agentId : undefined,
        toolUseId: typeof data.toolUseId === 'string' && data.toolUseId ? data.toolUseId : undefined,
        execPolicyAmendment: Array.isArray(data.execPolicyAmendment) ? data.execPolicyAmendment.filter((entry: unknown): entry is string => typeof entry === 'string') : undefined,
        networkPolicyAmendments: data.networkPolicyAmendments,
        plan: typeof data.plan === 'string' && data.plan ? data.plan : undefined,
      }
      const next = upsertItem(state, {id: data.requestId, kind: 'approval', request: approval})
      return {...next, pendingApprovals: Array.from(new Set([...next.pendingApprovals, data.requestId]))}
    }
    case 'question.requested': {
      const next = upsertItem(state, {id: data.requestId, kind: 'question', questions: data.questions ?? []})
      return {...next, pendingApprovals: Array.from(new Set([...next.pendingApprovals, data.requestId]))}
    }
    case 'elicitation.requested': {
      const elicitation = normalizeAgentElicitation(data)
      if (!elicitation) {
        return state
      }
      const next = upsertItem(state, {id: elicitation.requestId, kind: 'elicitation', elicitation})
      return {...next, pendingApprovals: Array.from(new Set([...next.pendingApprovals, elicitation.requestId]))}
    }
    case 'elicitation.resolved': {
      if (typeof data.requestId !== 'string') {
        return state
      }
      return resolveAgentElicitation(state, data.requestId, typeof data.action === 'string' ? data.action : '')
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
      // 后台任务通知只更新任务面板，不作为聊天消息插入时间线。
      if (parseAgentSystemNotification(text)) {
        return state
      }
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
      return clearRequestError({...state, compacting: false})
    default:
      return state
  }
}

// replayAgentTasks 从事件回放中恢复会话任务列表，用于重新连接或快照恢复。
export function replayAgentTasks(events: AgentEvent[]): AgentTaskEntry[] {
  let tasks: AgentTaskEntry[] = []
  for (const event of events ?? []) {
    if (event?.type === 'task.updated') {
      tasks = normalizeTaskList(event.data?.tasks)
      continue
    }
    if (event?.type === 'usage.updated' && event.data?.reset) {
      tasks = tasks.filter((task) => task.status === 'pending' || task.status === 'running' || task.status === 'stopping')
      continue
    }
    if (event?.type === 'turn.completed' && !event.data?.queued) {
      tasks = tasks.filter((task) => task.status === 'pending' || task.status === 'running' || task.status === 'stopping')
    }
  }
  return tasks
}

export function appendUserMessage(state: AgentChatState, id: string, text: string, attachments: AgentAttachment[] = []): AgentChatState {
  return appendItem(state, {id, kind: 'user', text, attachments})
}

/** 标记 MCP 授权请求已处理并移除待处理状态。 */
export function resolveAgentElicitation(state: AgentChatState | undefined, requestId: string, action: string): AgentChatState {
  const current = state ?? createAgentChatState()
  return {
    ...current,
    pendingApprovals: current.pendingApprovals.filter((id) => id !== requestId),
    items: current.items.map((item) => item.id === requestId && item.kind === 'elicitation'
      ? {...item, decision: action, submitted: true}
      : item),
  }
}

// normalizeMCPServers 规范化 MCP 状态事件中的服务列表，忽略非法条目。
function normalizeMCPServers(raw: unknown): AgentMCPServer[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const servers: AgentMCPServer[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      continue
    }
    const value = entry as Record<string, unknown>
    const name = typeof value.name === 'string' ? value.name.trim() : ''
    if (!name) {
      continue
    }
    servers.push({
      name,
      status: typeof value.status === 'string' && value.status ? value.status : 'unknown',
      authStatus: typeof value.authStatus === 'string' && value.authStatus ? value.authStatus : undefined,
      toolCount: typeof value.toolCount === 'number' ? value.toolCount : undefined,
      error: typeof value.error === 'string' && value.error ? value.error : undefined,
      url: typeof value.url === 'string' && value.url ? value.url : undefined,
    })
  }
  return servers
}

// normalizeAgentGoal 规范化会话目标，空目标返回 undefined 以隐藏区域。
export function normalizeAgentGoal(raw: unknown): AgentGoal | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const value = raw as Record<string, unknown>
  const objective = typeof value.objective === 'string' ? value.objective.trim() : ''
  const status = typeof value.status === 'string' ? value.status.trim() : ''
  if (!objective && !status) {
    return undefined
  }
  const goal: AgentGoal = {
    objective: objective || '未命名目标',
    status: status || 'active',
  }
  if (typeof value.tokensUsed === 'number') goal.tokensUsed = value.tokensUsed
  if (typeof value.tokenBudget === 'number') goal.tokenBudget = value.tokenBudget
  if (typeof value.timeUsedSeconds === 'number') goal.timeUsedSeconds = value.timeUsedSeconds
  if (typeof value.updatedAt === 'number') goal.updatedAt = value.updatedAt
  return goal
}

// normalizeAgentElicitation 规范化 MCP 授权请求事件，缺少请求 ID 或未知模式时忽略。
function normalizeAgentElicitation(data: any): AgentElicitationData | undefined {
  const requestId = typeof data?.requestId === 'string' && data.requestId ? data.requestId : ''
  if (!requestId) {
    return undefined
  }
  const rawMode = typeof data.mode === 'string' ? data.mode : ''
  const mode: AgentElicitationData['mode'] = rawMode === 'form' || rawMode === 'url' ? rawMode : 'unsupported'
  const elicitation: AgentElicitationData = {
    requestId,
    mode,
    serverName: typeof data.serverName === 'string' && data.serverName ? data.serverName : undefined,
    message: typeof data.message === 'string' && data.message ? data.message : undefined,
    url: typeof data.url === 'string' && data.url ? data.url : undefined,
    elicitationId: typeof data.elicitationId === 'string' && data.elicitationId ? data.elicitationId : undefined,
  }
  if (mode === 'form') {
    elicitation.schema = normalizeAgentElicitationSchema(data.schema)
    if (!elicitation.schema) {
      return undefined
    }
  }
  return elicitation
}

// normalizeAgentElicitationSchema 校验后端解析的表单字段定义。
function normalizeAgentElicitationSchema(raw: any): AgentElicitationSchema | undefined {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.fields)) {
    return undefined
  }
  const allowedTypes = new Set(['string', 'number', 'integer', 'boolean', 'enum', 'multiSelect'])
  const fields: AgentElicitationField[] = []
  for (const entry of raw.fields) {
    if (!entry || typeof entry !== 'object') continue
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    const type = typeof entry.type === 'string' ? entry.type : ''
    if (!name || !allowedTypes.has(type)) continue
    const field: AgentElicitationField = {
      name,
      type: type as AgentElicitationField['type'],
      title: typeof entry.title === 'string' && entry.title ? entry.title : undefined,
      description: typeof entry.description === 'string' && entry.description ? entry.description : undefined,
      required: entry.required === true,
    }
    if ((type === 'enum' || type === 'multiSelect') && Array.isArray(entry.options)) {
      field.options = entry.options
        .filter((option: any) => option && typeof option.value === 'string')
        .map((option: any) => ({
          value: option.value,
          label: typeof option.label === 'string' && option.label ? option.label : option.value,
        }))
    }
    fields.push(field)
  }
  return {fields}
}

// replayAgentSessionState 从事件回放中恢复会话级 MCP 状态和目标，用于重连与快照恢复。
export function replayAgentSessionState(events: AgentEvent[]): {mcpServers?: AgentMCPServer[]; goal?: AgentGoal} {
  let mcpServers: AgentMCPServer[] | undefined
  let goal: AgentGoal | undefined
  for (const event of events ?? []) {
    if (event?.type === 'mcp.updated') {
      mcpServers = normalizeMCPServers(event.data?.servers)
    } else if (event?.type === 'goal.updated') {
      goal = normalizeAgentGoal(event.data?.goal)
    }
  }
  return {mcpServers, goal}
}

/** 处理上下文压缩状态事件，维护进行中标记并追加或合并压缩边界条目。 */
function applyCompactionEvent(state: AgentChatState, data: any): AgentChatState {
  const stateValue = data?.state
  if (stateValue !== 'started' && stateValue !== 'idle' && stateValue !== 'completed' && stateValue !== 'failed') {
    return state
  }
  const compaction: AgentCompaction = {
    state: stateValue,
    trigger: typeof data.trigger === 'string' && data.trigger ? data.trigger : undefined,
    preTokens: typeof data.preTokens === 'number' ? data.preTokens : undefined,
    error: typeof data.error === 'string' && data.error ? data.error : undefined,
  }
  if (stateValue === 'started') {
    return state.compacting ? state : {...state, compacting: true}
  }
  if (stateValue === 'idle') {
    return state.compacting ? {...state, compacting: false} : state
  }
  const next = state.compacting ? {...state, compacting: false} : state
  if (stateValue === 'completed') {
    const last = next.items[next.items.length - 1]
    if (last?.kind === 'compaction' && last.compaction?.state === 'completed'
      && last.compaction.trigger === compaction.trigger && last.compaction.preTokens === compaction.preTokens) {
      return next
    }
  }
  return appendItem(next, {id: `compaction-${next.items.length}`, kind: 'compaction', compaction})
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
  const visibleItems = items.filter((item) => !(item.kind === 'user' && parseAgentSystemNotification(item.text)))
  if (visibleItems.length === 0) {
    return replayState
  }
  const merged = visibleItems.map((item) => ({...item}))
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
      images: data.images, imagesOmitted: data.imagesOmitted, durationMs: data.durationMs,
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
    images: data.images ?? item.images,
    imagesOmitted: data.imagesOmitted ?? item.imagesOmitted,
    durationMs: data.durationMs ?? item.durationMs,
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
  const status = data.status === 'failed' || data.status === 'declined' || data.status === 'error'
    ? 'error'
    : data.status === 'interrupted' || data.status === 'stopped'
      ? 'stopped'
      : data.status === 'inProgress' ? 'running' : 'success'
  const index = state.items.findIndex((item) => item.id === data.itemId && item.kind === 'tool')
  if (index < 0) {
    const counts = toolCounts(data)
    return appendItem(state, {
      id: data.itemId, kind: 'tool', name: data.name, title: data.title, status,
      input: data.input, output: data.output, error: data.error, exitCode: data.exitCode,
      durationMs: data.durationMs, filePath: data.filePath, additions: counts.additions, deletions: counts.deletions,
      diff: data.diff, images: data.images, imagesOmitted: data.imagesOmitted,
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
    images: data.images ?? items[index].images,
    imagesOmitted: data.imagesOmitted ?? items[index].imagesOmitted,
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

// normalizeAgentPlan 校验并规范化计划快照；空快照返回 undefined 以隐藏面板。
export function normalizeAgentPlan(data: any): AgentPlan | undefined {
  if (!data || typeof data !== 'object') {
    return undefined
  }
  const steps: AgentPlanStep[] = []
  if (Array.isArray(data.steps)) {
    data.steps.forEach((entry: any, index: number) => {
      if (!entry || typeof entry.text !== 'string' || !entry.text.trim()) {
        return
      }
      const status = entry.status === 'in_progress' || entry.status === 'inProgress' ? 'in_progress'
        : entry.status === 'completed' ? 'completed'
          : 'pending'
      steps.push({
        id: typeof entry.id === 'string' && entry.id ? entry.id : `step-${index + 1}`,
        text: entry.text,
        status,
      })
    })
  }
  const explanation = typeof data.explanation === 'string' ? data.explanation.trim() : ''
  const text = typeof data.text === 'string' ? data.text : ''
  if (steps.length === 0 && !explanation && !text.trim()) {
    return undefined
  }
  return {
    steps,
    explanation: explanation || undefined,
    text: text || undefined,
    draft: data.draft === true,
  }
}

const maxSubagentItems = 200
const maxSubagentPairs = 100

// normalizeTaskList 校验并规范化任务快照，保持后端顺序并限制数量。
export function normalizeTaskList(raw: unknown): AgentTaskEntry[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const tasks: AgentTaskEntry[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const value = entry as Record<string, unknown>
    const id = typeof value.id === 'string' ? value.id.trim() : ''
    if (!id) continue
    tasks.push({
      id,
      kind: typeof value.kind === 'string' ? value.kind : undefined,
      description: typeof value.description === 'string' ? value.description : undefined,
      subagentType: typeof value.subagentType === 'string' ? value.subagentType : undefined,
      status: typeof value.status === 'string' ? value.status : 'running',
      isBackgrounded: value.isBackgrounded === true,
      parentId: typeof value.parentId === 'string' ? value.parentId : undefined,
      toolUseId: typeof value.toolUseId === 'string' ? value.toolUseId : undefined,
      stoppable: value.stoppable === true,
      summary: typeof value.summary === 'string' ? value.summary : undefined,
      error: typeof value.error === 'string' ? value.error : undefined,
      lastToolName: typeof value.lastToolName === 'string' ? value.lastToolName : undefined,
      tokens: typeof value.tokens === 'number' ? value.tokens : undefined,
      toolUses: typeof value.toolUses === 'number' ? value.toolUses : undefined,
      durationMs: typeof value.durationMs === 'number' ? value.durationMs : undefined,
      outputFile: typeof value.outputFile === 'string' ? value.outputFile : undefined,
    })
  }
  return tasks.slice(0, maxSubagentPairs)
}

// pruneFinishedTasks 移除已完成、失败或已停止的任务，只保留仍在执行的任务。
function pruneFinishedTasks(tasks: AgentTaskEntry[] | undefined): AgentTaskEntry[] | undefined {
  if (!tasks) {
    return undefined
  }
  return tasks.filter((task) => task.status === 'pending' || task.status === 'running' || task.status === 'stopping')
}

// routeSubagentEvent 把带 parentToolUseId 的子代理事件路由到父工具条目的嵌套列表。
function routeSubagentEvent(state: AgentChatState, eventType: string, data: any): AgentChatState {
  const parentId = typeof data.parentToolUseId === 'string' ? data.parentToolUseId.trim() : ''
  if (!parentId) {
    return state
  }
  const parentIndex = state.items.findIndex((item) => item.id === parentId && item.kind === 'tool')
  let items = state.items
  let parent: AgentChatItem
  if (parentIndex >= 0) {
    parent = state.items[parentIndex]
  } else {
    parent = {
      id: parentId, kind: 'tool', name: 'subagent',
      title: parentId.startsWith('forked-command') ? '子代理技能' : '子代理',
      status: 'running', subagentItems: [],
    }
    items = [...state.items, parent]
  }
  const nested = applyAgentEvent(
    {items: parent.subagentItems ?? [], pendingApprovals: []},
    {taskId: '', sessionId: '', agent: 'claude', type: eventType, data: {...data, parentToolUseId: undefined}},
  )
  const subagentItems = limitSubagentItems(parentId, nested.items)
  const updatedParent: AgentChatItem = {...parent, subagentItems}
  const nextItems = parentIndex >= 0
    ? items.map((item, index) => index === parentIndex ? updatedParent : item)
    : [...items.slice(0, -1), updatedParent]
  return {...state, items: nextItems}
}

// limitSubagentItems 限制每个父工具的子代理过程条目数量，超限时保留最近内容。
function limitSubagentItems(parentId: string, items: AgentChatItem[]): AgentChatItem[] {
  if (items.length <= maxSubagentItems) {
    return items
  }
  const markerId = `${parentId}:subagent-truncated`
  const tail = items.slice(-maxSubagentItems).filter((item) => item.id !== markerId)
  return [{id: markerId, kind: 'assistant', text: '子代理过程内容过多，已省略较早的记录'}, ...tail]
}

// mergeRateLimits 按类型/作用域/名称合并限额窗口，未出现的窗口保留旧值。
function mergeRateLimits(current: AgentRateLimit[] | undefined, incoming: AgentRateLimit[]): AgentRateLimit[] {
  const result = (current ?? []).map((entry) => ({...entry}))
  for (const entry of incoming) {
    if (!entry || typeof entry !== 'object') {
      continue
    }
    const key = `${entry.kind ?? ''}:${entry.scope ?? ''}:${entry.name ?? ''}`
    const index = result.findIndex((item) => `${item.kind ?? ''}:${item.scope ?? ''}:${item.name ?? ''}` === key)
    if (index >= 0) {
      result[index] = {...result[index], ...entry}
    } else {
      result.push({...entry})
    }
  }
  return result
}

// mergeAgentUsage 把 usage.updated 的部分字段合并到当前会话用量；reset 时清空累计与上下文数据。
export function mergeAgentUsage(current: AgentUsage | undefined, data: any): AgentUsage | undefined {
  if (!data || typeof data !== 'object') {
    return current
  }
  let next: AgentUsage = data.reset
    ? {source: typeof data.source === 'string' ? data.source : current?.source, limits: current?.limits}
    : {...current}
  if (typeof data.source === 'string' && data.source) {
    next.source = data.source
  }
  if (typeof data.contextUsed === 'number') next.contextUsed = data.contextUsed
  if (typeof data.contextMax === 'number') next.contextMax = data.contextMax
  if (typeof data.contextPercentage === 'number') next.contextPercentage = data.contextPercentage
  if (Array.isArray(data.categories)) {
    next.categories = data.categories
      .filter((entry: any) => entry && typeof entry.name === 'string')
      .map((entry: any) => ({name: entry.name, tokens: Number(entry.tokens) || 0}))
  }
  if (data.last && typeof data.last === 'object') next.last = {...data.last}
  if (data.total && typeof data.total === 'object') next.total = {...data.total}
  if (typeof data.costUsd === 'number') next.costUsd = data.costUsd
  if (data.modelUsage && typeof data.modelUsage === 'object') next.modelUsage = {...data.modelUsage}
  if (typeof data.turns === 'number') next.turns = data.turns
  if (typeof data.durationMs === 'number') next.durationMs = data.durationMs
  if (Array.isArray(data.limits)) next.limits = mergeRateLimits(next.limits, data.limits)
  if (next.contextPercentage === undefined && next.contextUsed !== undefined && next.contextMax && next.contextMax > 0) {
    next.contextPercentage = next.contextUsed / next.contextMax * 100
  }
  if (!current && !data.reset && !next.source && next.contextUsed === undefined && !next.last && !next.total && next.costUsd === undefined && !next.modelUsage && !next.limits) {
    return current
  }
  return next
}

// applyNoticeEvent 追加提示卡片；相邻同 key 提示合并为最新内容。
function applyNoticeEvent(state: AgentChatState, data: any): AgentChatState {
  const text = typeof data?.text === 'string' ? data.text.trim() : ''
  if (!text) {
    return state
  }
  const level = data.level === 'error' ? 'error' : data.level === 'info' ? 'info' : 'warning'
  const notice: AgentNoticeData = {
    kind: typeof data.kind === 'string' && data.kind ? data.kind : 'notice',
    level,
    text,
    details: typeof data.details === 'string' && data.details ? data.details : undefined,
    key: typeof data.key === 'string' && data.key ? data.key : undefined,
    taskId: typeof data.taskId === 'string' && data.taskId ? data.taskId : undefined,
    toolUseId: typeof data.toolUseId === 'string' && data.toolUseId ? data.toolUseId : undefined,
    status: typeof data.status === 'string' && data.status ? data.status : undefined,
    summary: typeof data.summary === 'string' && data.summary ? data.summary : undefined,
    outputFile: typeof data.outputFile === 'string' && data.outputFile ? data.outputFile : undefined,
    durationMs: typeof data.durationMs === 'number' ? data.durationMs : undefined,
  }
  // 结构化任务通知与文本任务通知按任务 ID + 状态去重。
  if (notice.kind === 'task-notification' && notice.taskId && notice.status) {
    const duplicated = state.items.some((item) => {
      if (item.kind !== 'user') return false
      const parsed = parseAgentSystemNotification(item.text)
      return parsed?.kind === 'task-notification' && parsed.taskId === notice.taskId && parsed.status === notice.status
    })
    if (duplicated) {
      return state
    }
  }
  // 后台任务通知不进入聊天时间线，只在任务面板显示；这里仅同步父工具卡片的最终状态。
  let items = state.items
  if (notice.kind === 'task-notification') {
    if (notice.toolUseId && notice.status) {
      const nextStatus = notice.status === 'failed' ? 'error' : notice.status === 'stopped' ? 'stopped' : 'success'
      if (items.some((item) => item.id === notice.toolUseId && item.kind === 'tool')) {
        items = items.map((item) => item.id === notice.toolUseId && item.kind === 'tool' ? {...item, status: nextStatus} : item)
      }
    }
    return items === state.items ? state : {...state, items}
  }
  const noticeKey = (entry: AgentNoticeData) => entry.key ?? `${entry.kind}:${entry.text}`
  const last = items[items.length - 1]
  if (last?.kind === 'notice' && last.notice && noticeKey(last.notice) === noticeKey(notice)) {
    const nextItems = items.slice()
    nextItems[nextItems.length - 1] = {...last, notice}
    return {...state, items: nextItems}
  }
  return {...appendItem({...state, items}, {id: `notice-${items.length}`, kind: 'notice', notice})}
}

export function agentErrorMessage(agent: AgentKind, message: string): string {
  if (agent === 'codex' && /Upstream gateway error|stream disconnected before completion/i.test(message)) {
    return `${message}\n\n提示：这是 Codex 上游模型网关返回的错误，不是聊天记录加载失败。可以重新发送，或在会话标题栏切换模型后再试。`
  }
  return message
}
