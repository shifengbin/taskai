import type {AgentChatPermissionMode, AgentKind, RealtimeStatus} from './types'
import type {
  AgentTimelineFileChange,
  AgentTimelineStep,
  AgentTimelineStepDetail,
  AgentTimelineTurn,
  AgentTimelineView,
} from './agent-timeline'
import {
  agentAppCommandsFor,
  agentDisplayNameFor,
  agentHandledCommandsFor,
  agentLimitKindLabel,
  agentPermissionModesFor,
  agentSupportsFeature,
  allAgentPermissionModes,
} from './agent-capabilities'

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

const defaultPermissionMode = 'bypass'

/** 按代理返回会话可选的权限模式及说明；只读取后端能力描述。 */
export function agentPermissionModeOptions(agent: AgentKind): AgentPermissionModeOption[] {
  const fromCatalog = agentPermissionModesFor(agent)
  if (!fromCatalog) {
    return []
  }
  return fromCatalog.map((option) => ({
    value: option.value as AgentChatPermissionMode,
    label: option.label,
    description: option.description ?? '',
  }))
}

/** 返回代理显示名称；能力目录未声明时显示稳定标识，不按代理名称猜测。 */
export function agentKindLabel(agent: AgentKind | string | undefined): string {
  const id = typeof agent === 'string' ? agent.trim() : ''
  return agentDisplayNameFor(agent, id || '未知代理')
}

/** 返回代理可用的应用级命令；只读取后端能力描述。 */
export function agentAppCommands(agent: AgentKind | string | undefined): AgentCommand[] {
  return agentAppCommandsFor(agent) ?? []
}

/** 判断命令是否由聊天窗口处理；只读取后端能力描述。 */
export function agentHandlesAppCommand(agent: AgentKind | string | undefined, name: string): boolean {
  const handled = agentHandledCommandsFor(agent)
  return Boolean(handled?.includes(name))
}

/** 返回限额类型显示文案；只读取后端能力描述。 */
export function agentLimitLabel(agent: AgentKind | string | undefined, limit: {name?: string; scope?: string; kind?: string}): string {
  const name = limit.name?.trim()
  if (name) {
    return name
  }
  if (limit.scope === 'primary') {
    return '主窗口'
  }
  if (limit.scope === 'secondary') {
    return '次窗口'
  }
  return agentLimitKindLabel(agent, limit.kind, limit.kind?.trim() || '限额')
}

export function agentFeatureSupported(agent: AgentKind | string | undefined, feature: 'refreshUsage' | 'rewindFiles' | 'fork' | 'compact' | 'sideQuestion' | 'goal' | 'review' | 'mcp' | 'skills' | 'messageEdit' | 'messageDelete' | 'backgroundTaskStop' | 'sessionManage' | 'modeNextTurn' | 'clearInPlace' | 'compactInstruction'): boolean {
  return agentSupportsFeature(agent, feature)
}

/** 返回权限模式的展示名称；未知模式回退为原始值。 */
export function agentPermissionModeLabel(mode: AgentChatPermissionMode | string, agent?: AgentKind): string {
  const options = agent ? agentPermissionModesFor(agent) ?? [] : allAgentPermissionModes()
  const found = options.find((option) => option.value === mode)
  return found?.label ?? (mode || '')
}

/** 规范化会话权限模式；仅接受能力目录声明的取值，否则回退到声明的默认模式。 */
export function normalizeAgentPermissionMode(mode: unknown, agent?: AgentKind): AgentChatPermissionMode {
  const options = agent ? agentPermissionModesFor(agent) ?? [] : allAgentPermissionModes()
  if (options.length === 0) {
    return (typeof mode === 'string' && mode.trim() ? mode : defaultPermissionMode) as AgentChatPermissionMode
  }
  if (typeof mode === 'string' && options.some((option) => option.value === mode)) {
    return mode as AgentChatPermissionMode
  }
  const fallback = options.find((option) => option.default) ?? options[0]
  return (fallback?.value ?? defaultPermissionMode) as AgentChatPermissionMode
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
  summary?: string
  preview?: string
  stepId?: string
  stepIds?: string[]
  turnId?: string
  fileChange?: boolean
  detailLoaded?: boolean
  detailLoading?: boolean
  detailError?: string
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
  // 统一时间线视图状态：运行时由后端返回的轮次和详情驱动，items 仅保留为派生查询/兼容视图。
  turns?: AgentTimelineTurn[]
  timelineView?: AgentTimelineView
  timelineSeq?: number
  stepLists?: Record<string, AgentTimelineStep[]>
  stepListMore?: Record<string, {cursor: string; hasMore: boolean}>
  stepDetails?: Record<string, AgentTimelineStepDetail>
  detailLoading?: Record<string, boolean>
  detailErrors?: Record<string, string>
  fileChangeLists?: Record<string, AgentTimelineFileChange[]>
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
): AgentSessionRecord[] {
  let changed = false
  const next = sessions.map((session): AgentSessionRecord => {
    if (session.id !== event.sessionId) {
      return session
    }
    const updated = applyAgentSessionEvent(session, event)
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
  return tasks.slice(0, 100)
}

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
