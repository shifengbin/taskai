import type {
  AgentApproval,
  AgentAttachment,
  AgentChatItem,
  AgentChatState,
  AgentCommand,
  AgentCompaction,
  AgentElicitationData,
  AgentEvent,
  AgentGoal,
  AgentMCPServer,
  AgentModel,
  AgentNoticeData,
  AgentQuestion,
  AgentSessionRecord,
  AgentSkill,
  AgentTaskEntry,
  AgentUsage,
} from './agent-chat'
import {normalizeAgentPlan} from './agent-chat'
import type {AgentChatEntry} from './agent-thinking-tools'

export type AgentTimelineView = 'compact' | 'detailed'

export interface AgentTimelineTarget {
  taskId: string
  sessionId?: string
  agent?: string
  sessionRef?: string
}

export interface AgentTimelineLatestStep {
  stepId: string
  kind: string
  title: string
  status: string
}

export interface AgentTimelineStepsSummary {
  stepCount: number
  durationMs?: number
  status?: string
  latestStep?: AgentTimelineLatestStep
  failedCount?: number
}

export interface AgentTimelineFileChangesSummary {
  fileCount: number
  additions: number
  deletions: number
}

export interface AgentTimelineFileChange {
  path: string
  additions: number
  deletions: number
}

export interface AgentTimelineEntry {
  id: string
  kind: string
  text?: string
  preview?: string
  previewTruncated?: boolean
  streaming?: boolean
  final?: boolean
  name?: string
  title?: string
  summary?: string
  status?: string
  fileChange?: boolean
  filePath?: string
  additions?: number
  deletions?: number
  exitCode?: number
  durationMs?: number
  parentToolUseId?: string
  children?: AgentTimelineEntry[]
  stepIds?: string[]
  attachments?: AgentAttachment[]
  nativeRef?: string
  resolved?: boolean
  decision?: string
  submitted?: boolean
  elicitationAction?: string
  approval?: AgentApproval
  questions?: AgentQuestion[]
  elicitation?: AgentElicitationData
  notice?: AgentNoticeData
  compaction?: AgentCompaction
  privilege?: {requestId: string; command: string; message?: string; error?: string; agent?: string}
}

export interface AgentTimelineTurn {
  id: string
  status?: string
  startedAt?: number
  durationMs?: number
  entries?: AgentTimelineEntry[]
  stepsSummary?: AgentTimelineStepsSummary
  fileChanges?: AgentTimelineFileChangesSummary
}

export interface AgentTimelineSessionState {
  title?: string
  state?: string
  mode?: string
  sessionRef?: string
  model?: string
  models?: AgentModel[]
  commands?: AgentCommand[]
  skills?: AgentSkill[]
  effort?: string
  readOnly?: boolean
  compacting?: boolean
  plan?: ReturnType<typeof normalizeAgentPlan>
  tasks?: AgentTaskEntry[]
  mcpServers?: AgentMCPServer[]
  goal?: AgentGoal
  usage?: AgentUsage
}

export interface AgentTimelinePage {
  view: AgentTimelineView
  info?: {
    id: string
    taskId: string
    agent: string
    command?: string
    state?: string
    mode?: string
    sessionRef?: string
    title?: string
    model?: string
    effort?: string
    models?: AgentModel[]
    commands?: AgentCommand[]
    skills?: AgentSkill[]
  }
  state?: AgentTimelineSessionState
  turns: AgentTimelineTurn[]
  nextCursor?: string
  hasMore?: boolean
  seq: number
  plan?: ReturnType<typeof normalizeAgentPlan>
}

export interface AgentTimelineStep {
  id: string
  turnId?: string
  kind: string
  name?: string
  title?: string
  summary?: string
  status?: string
  preview?: string
  previewTruncated?: boolean
  streaming?: boolean
  fileChange?: boolean
  filePath?: string
  additions?: number
  deletions?: number
  exitCode?: number
  durationMs?: number
  parentStepId?: string
  children?: AgentTimelineStep[]
}

export interface AgentTimelineStepListPage {
  turnId: string
  steps: AgentTimelineStep[]
  nextCursor?: string
  hasMore?: boolean
}

/** 合并步骤列表分页：第一页直接替换，加载更多时把更早的步骤插到前面保持发生顺序。 */
export function mergeTimelineStepPage(previous: AgentTimelineStep[], page: AgentTimelineStep[], cursor: string): AgentTimelineStep[] {
  return cursor ? [...page, ...previous] : page
}

export interface AgentTimelineStepDetail {
  stepId: string
  turnId?: string
  kind: string
  name?: string
  title?: string
  summary?: string
  status?: string
  text?: string
  input?: unknown
  output?: string
  diff?: string
  error?: string
  images?: Array<{mediaType?: string; dataUrl: string; name?: string}>
  imagesOmitted?: number
  exitCode?: number
  durationMs?: number
  filePath?: string
  additions?: number
  deletions?: number
  children?: AgentTimelineStepDetail[]
  subEntries?: AgentTimelineEntry[]
}

export interface AgentTimelineDetailPage {
  detail: AgentTimelineStepDetail
  nextCursor?: string
  hasMore?: boolean
  truncated?: boolean
  seq?: number
}

export interface AgentTimelineFileChangesPage {
  turnId: string
  files: AgentTimelineFileChange[]
  summary: AgentTimelineFileChangesSummary
  seq?: number
}

export interface AgentTimelineWatch {
  turnIds?: string[]
  stepIds?: string[]
  fileChangeTurnIds?: string[]
}

export interface AgentCapabilityFlags {
  refreshUsage?: boolean
  rewindFiles?: boolean
  fork?: boolean
  compact?: boolean
  sideQuestion?: boolean
  goal?: boolean
  review?: boolean
  mcp?: boolean
  skills?: boolean
  messageEdit?: boolean
  messageDelete?: boolean
  backgroundTaskStop?: boolean
  sessionManage?: boolean
  modeNextTurn?: boolean
  clearInPlace?: boolean
  compactInstruction?: boolean
}

export interface AgentPermissionModeDescriptor {
  value: string
  label: string
  description?: string
  default?: boolean
}

export interface AgentDescriptor {
  id: string
  displayName: string
  color: string
  menuName?: string
  commandNames?: string[]
  autoMenuId?: string
  autoMenuOrder?: number
  defaultArguments?: string[]
  permissionModes: AgentPermissionModeDescriptor[]
  capabilities: AgentCapabilityFlags
  appCommands?: AgentCommand[]
  handledCommands?: string[]
  limitKindLabels?: Record<string, string>
}

export interface AgentCatalog {
  agents: AgentDescriptor[]
}

/** 把后端轻量条目转换为现有组件使用的聊天条目；完整详情在展开加载后合并。 */
export function timelineEntryToChatItem(
  entry: AgentTimelineEntry,
  turnId: string,
  details: Record<string, AgentTimelineStepDetail> = {},
): AgentChatItem {
  const detail = details[entry.id]
  const item: AgentChatItem = {
    id: entry.id,
    kind: mapEntryKind(entry.kind),
    text: entry.text,
    streaming: entry.streaming,
    name: entry.name,
    title: entry.title,
    summary: entry.summary,
    status: entry.status,
    filePath: entry.filePath,
    additions: entry.additions,
    deletions: entry.deletions,
    exitCode: entry.exitCode,
    durationMs: entry.durationMs,
    attachments: entry.attachments,
    nativeRef: entry.nativeRef,
    stepId: entry.kind === 'tool' || entry.kind === 'reasoning' ? entry.id : undefined,
    stepIds: entry.stepIds,
    turnId,
    fileChange: entry.fileChange,
    decision: entry.decision,
    submitted: entry.submitted,
    request: entry.approval,
    questions: entry.questions,
    elicitation: entry.elicitation,
    notice: entry.notice,
    compaction: entry.compaction,
  }
  if (entry.kind === 'privilege' && entry.privilege) {
    item.privilege = entry.privilege
  }
  if (entry.kind === 'reasoning') {
    item.text = detail?.text ?? entry.preview ?? entry.text ?? ''
    item.preview = entry.preview
    item.streaming = entry.streaming ?? detail?.status === 'running'
  }
  if (entry.kind === 'tool') {
    item.text = undefined
    if (detail) {
      applyDetailToItem(item, detail)
    }
  }
  if (entry.children && entry.children.length > 0) {
    item.subagentItems = entry.children.map((child) => timelineEntryToChatItem(child, turnId, details))
  }
  return item
}

function applyDetailToItem(item: AgentChatItem, detail: AgentTimelineStepDetail): void {
  item.detailLoaded = true
  if (detail.kind === 'reasoning' && detail.text !== undefined) {
    item.text = detail.text
  }
  if (detail.input !== undefined) item.input = detail.input
  if (detail.output !== undefined) item.output = detail.output
  if (detail.diff !== undefined) item.diff = detail.diff
  if (detail.error !== undefined) item.error = detail.error
  if (detail.exitCode !== undefined) item.exitCode = detail.exitCode
  if (detail.durationMs !== undefined) item.durationMs = detail.durationMs
  if (detail.filePath !== undefined) item.filePath = detail.filePath
  if (detail.additions !== undefined) item.additions = detail.additions
  if (detail.deletions !== undefined) item.deletions = detail.deletions
  if (detail.images !== undefined) item.images = detail.images
  if (detail.imagesOmitted !== undefined) item.imagesOmitted = detail.imagesOmitted
  if (detail.status !== undefined) item.status = detail.status
  if (detail.name !== undefined) item.name = detail.name
  if (detail.title !== undefined) item.title = detail.title
  if (detail.summary !== undefined) item.summary = detail.summary
  if (detail.children?.length) {
    item.subagentItems = detail.children.map((child) => {
      const subItem: AgentChatItem = {
        id: child.stepId,
        kind: child.kind === 'assistant' ? 'assistant' : child.kind === 'reasoning' ? 'reasoning' : 'tool',
        text: child.text,
        name: child.name,
        title: child.title,
        summary: child.summary,
        status: child.status,
        output: child.output,
        diff: child.diff,
        error: child.error,
        filePath: child.filePath,
        additions: child.additions,
        deletions: child.deletions,
        images: child.images,
        imagesOmitted: child.imagesOmitted,
        detailLoaded: true,
      }
      return subItem
    })
  }
  if (detail.subEntries?.length) {
    const mapped = detail.subEntries.map((entry) => timelineEntryToChatItem(entry, item.turnId ?? ''))
    item.subagentItems = [...(item.subagentItems ?? []), ...mapped]
  }
}

function mapEntryKind(kind: string): AgentChatItem['kind'] {
  switch (kind) {
    case 'user': return 'user'
    case 'assistant': return 'assistant'
    case 'reasoning': return 'reasoning'
    case 'tool': return 'tool'
    case 'approval': return 'approval'
    case 'question': return 'question'
    case 'elicitation': return 'elicitation'
    case 'privilege': return 'privilege'
    case 'compaction': return 'compaction'
    case 'notice': return 'notice'
    case 'error': return 'error'
    // 未知条目类型不映射为错误卡片，避免显示空白的“重试上一条消息”。
    default: return 'notice'
  }
}

/** 把后端已分组的详细条目转换为视图条目，客户端不再自行分组。 */
export function timelineEntriesToViewEntries(
  entries: AgentTimelineEntry[],
  turnId: string,
  details: Record<string, AgentTimelineStepDetail> = {},
): AgentChatEntry[] {
  const result: AgentChatEntry[] = []
  for (const entry of entries) {
    if (entry.kind === 'thinking-tools') {
      const stepIds = entry.stepIds ?? []
      const fullTexts = stepIds.map((id) => details[id]?.text).filter((text): text is string => typeof text === 'string' && text !== '')
      const thinking: AgentChatItem = {
        id: entry.id,
        kind: 'reasoning',
        text: fullTexts.length > 0 ? fullTexts.join('\n\n') : entry.preview ?? '',
        preview: entry.preview,
        streaming: entry.streaming,
        stepIds,
        turnId,
      }
      const tools = (entry.children ?? []).map((child) => timelineEntryToChatItem(child, turnId, details))
      result.push({kind: 'thinking-tools', key: `thinking-${entry.id}`, thinking, tools})
      continue
    }
    if (entry.kind === 'tool-group') {
      const tools = (entry.children ?? []).map((child) => timelineEntryToChatItem(child, turnId, details))
      result.push({kind: 'tool-group', key: `tool-group-${entry.id}`, tools})
      continue
    }
    result.push({kind: 'item', key: `item-${entry.id}`, item: timelineEntryToChatItem(entry, turnId, details)})
  }
  return result
}

/** 展平轮次中的全部条目，供消息编辑、重试和待处理状态查询使用。 */
export function timelineTurnsItems(
  turns: AgentTimelineTurn[] | undefined,
  details: Record<string, AgentTimelineStepDetail> = {},
): AgentChatItem[] {
  const items: AgentChatItem[] = []
  const visit = (entry: AgentTimelineEntry, turnId: string) => {
    if (entry.kind === 'thinking-tools') {
      const stepIds = entry.stepIds ?? []
      const texts = stepIds.map((id) => details[id]?.text).filter((text): text is string => typeof text === 'string')
      items.push({
        id: entry.id, kind: 'reasoning', text: texts.join('\n\n') || entry.preview || '',
        streaming: entry.streaming, stepIds, turnId,
      })
      for (const child of entry.children ?? []) {
        items.push(timelineEntryToChatItem(child, turnId, details))
      }
      return
    }
    if (entry.kind === 'tool-group') {
      for (const child of entry.children ?? []) {
        items.push(timelineEntryToChatItem(child, turnId, details))
      }
      return
    }
    items.push(timelineEntryToChatItem(entry, turnId, details))
  }
  for (const turn of turns ?? []) {
    for (const entry of turn.entries ?? []) {
      visit(entry, turn.id)
    }
  }
  return items
}

function pendingApprovalIDs(turns: AgentTimelineTurn[]): string[] {
  const pending: string[] = []
  for (const turn of turns) {
    for (const entry of turn.entries ?? []) {
      if ((entry.kind === 'approval' || entry.kind === 'question' || entry.kind === 'elicitation')
        && !entry.resolved && !entry.submitted && !pending.includes(entry.id)) {
        pending.push(entry.id)
      }
    }
  }
  return pending
}

function withTimelineDerived(state: AgentChatState): AgentChatState {
  const turns = state.turns ?? []
  return {
    ...state,
    turns,
    items: timelineTurnsItems(turns, state.stepDetails),
    pendingApprovals: pendingApprovalIDs(turns),
  }
}

/** 用后端时间线页初始化会话聊天状态。 */
export function createAgentChatStateFromTimeline(page: AgentTimelinePage, view: AgentTimelineView): AgentChatState {
  const turns = (page.turns ?? []).map((turn) => ({
    ...turn,
    entries: (turn.entries ?? []).map((entry) => ({...entry})),
  }))
  return withTimelineDerived({
    ...createEmptyChatState(),
    turns,
    timelineView: view,
    timelineSeq: page.seq,
    plan: page.state?.plan ?? page.plan,
    compacting: Boolean(page.state?.compacting),
  })
}

function createEmptyChatState(): AgentChatState {
  return {items: [], pendingApprovals: []}
}

/** 创建空时间线会话状态，用于新建会话和清空对话。 */
export function createEmptyTimelineChatState(view: AgentTimelineView): AgentChatState {
  return withTimelineDerived({...createEmptyChatState(), turns: [], timelineView: view})
}

/** 用后端时间线页中的会话信息与状态更新会话记录。 */
export function applyTimelinePageToSessionRecord(record: AgentSessionRecord, page: AgentTimelinePage): AgentSessionRecord {
  const info = page.info
  const state = page.state
  const next: AgentSessionRecord = {...record}
  if (info) {
    if (info.title !== undefined) next.title = info.title
    if (info.state !== undefined) next.state = info.state as AgentSessionRecord['state']
    if (info.mode !== undefined) next.mode = info.mode as AgentSessionRecord['mode']
    if (info.sessionRef !== undefined) next.sessionRef = info.sessionRef
    if (info.model !== undefined) next.model = info.model
    if (info.effort !== undefined) next.effort = info.effort
    if (info.models !== undefined) next.models = info.models
    if (info.commands !== undefined) next.commands = info.commands
    if (info.skills !== undefined) next.skills = info.skills
  }
  if (state) {
    if (state.title !== undefined) next.title = state.title
    if (state.state !== undefined) next.state = state.state as AgentSessionRecord['state']
    if (state.mode !== undefined) next.mode = state.mode as AgentSessionRecord['mode']
    if (state.sessionRef !== undefined) next.sessionRef = state.sessionRef
    if (state.model !== undefined) next.model = state.model
    if (state.effort !== undefined) next.effort = state.effort
    if (state.models !== undefined) next.models = state.models
    if (state.commands !== undefined) next.commands = state.commands
    if (state.skills !== undefined) next.skills = state.skills
    if (state.readOnly !== undefined) next.readOnly = state.readOnly
    if (state.tasks !== undefined) next.tasks = state.tasks
    if (state.mcpServers !== undefined) next.mcpServers = state.mcpServers
    if (state.goal !== undefined) next.goal = state.goal
    if (state.usage !== undefined) next.usage = state.usage
  }
  return next
}

/** 合并乐观用户消息到当前运行中的轮次；没有运行中轮次时创建本地轮次。 */
export function appendOptimisticUserMessage(
  state: AgentChatState,
  messageId: string,
  text: string,
  attachments: AgentAttachment[] = [],
): AgentChatState {
  const turns = [...(state.turns ?? [])]
  const entry: AgentTimelineEntry = {
    id: messageId, kind: 'user', text, attachments,
  }
  let index = -1
  for (let current = turns.length - 1; current >= 0; current -= 1) {
    if (turns[current].status === 'running') {
      index = current
      break
    }
  }
  if (index < 0) {
    turns.push({
      id: messageId, status: 'running', startedAt: Date.now(), entries: [entry],
      stepsSummary: {stepCount: 0, status: 'running'},
    })
  } else {
    const turn = turns[index]
    const existing = (turn.entries ?? []).some((item) => item.id === messageId)
    turns[index] = {
      ...turn,
      entries: existing
        ? (turn.entries ?? []).map((item) => item.id === messageId ? entry : item)
        : [...(turn.entries ?? []), entry],
    }
  }
  return withTimelineDerived({...state, turns})
}

export function removeOptimisticUserMessage(state: AgentChatState, messageId: string): AgentChatState {
  if (!state.turns) {
    return state
  }
  const turns = state.turns
    .map((turn) => ({...turn, entries: (turn.entries ?? []).filter((entry) => !(entry.id === messageId && entry.kind === 'user'))}))
    .filter((turn) => !(turn.id === messageId && (turn.entries ?? []).length === 0 && turn.status === 'running'))
  return withTimelineDerived({...state, turns})
}

export function replaceChatTurns(state: AgentChatState, turns: AgentTimelineTurn[]): AgentChatState {
  return withTimelineDerived({...state, turns})
}

export function resolveTimelineApproval(state: AgentChatState | undefined, requestId: string, decision: string): AgentChatState {
  const current = state ?? createEmptyChatState()
  const turns = (current.turns ?? []).map((turn) => ({
    ...turn,
    entries: (turn.entries ?? []).map((entry) => entry.id === requestId && entry.kind === 'approval'
      ? {...entry, resolved: true, decision}
      : entry),
  }))
  return withTimelineDerived({...current, turns})
}

export function resolveTimelineQuestion(state: AgentChatState | undefined, requestId: string): AgentChatState {
  const current = state ?? createEmptyChatState()
  const turns = (current.turns ?? []).map((turn) => ({
    ...turn,
    entries: (turn.entries ?? []).map((entry) => entry.id === requestId && entry.kind === 'question'
      ? {...entry, submitted: true, resolved: true}
      : entry),
  }))
  return withTimelineDerived({...current, turns})
}

export function appendPrivilegeEntry(state: AgentChatState, request: {requestId: string; command: string; message?: string; error?: string; agent?: string}): AgentChatState {
  const entry: AgentTimelineEntry = {id: `privilege-${request.requestId}`, kind: 'privilege', privilege: request}
  const turns = [...(state.turns ?? [])]
  if (turns.length === 0) {
    turns.push({id: `privilege-turn-${request.requestId}`, status: 'completed', entries: [entry]})
  } else {
    const last = turns.length - 1
    turns[last] = {...turns[last], entries: [...(turns[last].entries ?? []).filter((item) => item.id !== entry.id), entry]}
  }
  return withTimelineDerived({...state, turns})
}

export function resolvePrivilegeEntry(state: AgentChatState, requestId: string): AgentChatState {
  const entryID = `privilege-${requestId}`
  const turns = (state.turns ?? [])
    .map((turn) => ({
      ...turn,
      entries: (turn.entries ?? []).filter((entry) => entry.id !== entryID),
    }))
    .filter((turn) => !(turn.id.startsWith('privilege-turn-') && (turn.entries ?? []).length === 0))
  return withTimelineDerived({...state, turns})
}

function upsertTurnEntry(turn: AgentTimelineTurn, entry: AgentTimelineEntry): AgentTimelineTurn {
  const entries = [...(turn.entries ?? [])]
  const index = entries.findIndex((current) => current.id === entry.id)
  if (index >= 0) {
    entries[index] = {...entries[index], ...entry}
  } else {
    entries.push(entry)
  }
  return {...turn, entries}
}

function findOrCreateTurn(turns: AgentTimelineTurn[], turnId: string): [AgentTimelineTurn[], number] {
  const next = [...turns]
  let index = next.findIndex((turn) => turn.id === turnId)
  if (index < 0) {
    next.push({id: turnId, status: 'running', startedAt: Date.now(), entries: []})
    index = next.length - 1
  }
  return [next, index]
}

/** 应用带用户条目的 timeline.turn 时按用户消息 ID 合并乐观轮次与临时轮次，避免重复用户消息和残留空轮次。 */
function reconcileUserTurn(
  turns: AgentTimelineTurn[],
  turnId: string,
  entry: AgentTimelineEntry | undefined,
): [AgentTimelineTurn[], number] {
  if (!entry || entry.kind !== 'user' || !entry.id) {
    return findOrCreateTurn(turns, turnId)
  }
  const next = [...turns]
  let targetIndex = next.findIndex((turn) => turn.id === turnId)
  const duplicateIndex = next.findIndex((turn) => (turn.entries ?? []).some((item) => item.kind === 'user' && item.id === entry.id))
  if (targetIndex < 0) {
    if (duplicateIndex >= 0) {
      next[duplicateIndex] = {...next[duplicateIndex], id: turnId}
      return [next, duplicateIndex]
    }
    return findOrCreateTurn(next, turnId)
  }
  if (duplicateIndex >= 0 && duplicateIndex !== targetIndex) {
    const target = next[targetIndex]
    const duplicate = next[duplicateIndex]
    const targetKeys = new Set((target.entries ?? []).map((item) => `${item.kind}:${item.id}`))
    const remaining = (duplicate.entries ?? []).filter((item) => !(item.kind === 'user' && item.id === entry.id))
    const mergedEntries = [...remaining.filter((item) => !targetKeys.has(`${item.kind}:${item.id}`)), ...(target.entries ?? [])]
    next[targetIndex] = {...target, entries: mergedEntries}
    const filtered = next.filter((_, index) => index !== duplicateIndex)
    return [filtered, filtered.findIndex((turn) => turn.id === turnId)]
  }
  return [next, targetIndex]
}

function mergeToolDetail(existing: AgentTimelineStepDetail | undefined, tool: any, turnId: string, stepId: string): AgentTimelineStepDetail {
  const detail: AgentTimelineStepDetail = existing
    ? {...existing}
    : {stepId, turnId, kind: 'tool'}
  if (tool?.name) detail.name = tool.name
  if (tool?.title) detail.title = tool.title
  if (tool?.status) detail.status = tool.status
  if (tool?.input !== undefined) detail.input = tool.input
  if (typeof tool?.outputDelta === 'string') detail.output = (detail.output ?? '') + tool.outputDelta
  if (typeof tool?.output === 'string' && tool.output !== '') detail.output = tool.output
  if (typeof tool?.diff === 'string' && tool.diff !== '') detail.diff = tool.diff
  if (typeof tool?.error === 'string' && tool.error !== '') detail.error = tool.error
  if (typeof tool?.exitCode === 'number') detail.exitCode = tool.exitCode
  if (typeof tool?.durationMs === 'number') detail.durationMs = tool.durationMs
  if (typeof tool?.filePath === 'string' && tool.filePath !== '') detail.filePath = tool.filePath
  if (typeof tool?.additions === 'number' && tool.additions > 0) detail.additions = tool.additions
  if (typeof tool?.deletions === 'number' && tool.deletions > 0) detail.deletions = tool.deletions
  if (Array.isArray(tool?.images)) detail.images = tool.images
  if (typeof tool?.imagesOmitted === 'number') detail.imagesOmitted = tool.imagesOmitted
  return detail
}

/** 应用服务端推送的时间线事件，只做客户端视图状态合并，不重新分组或计算步骤统计。 */
export function applyAgentTimelineEvent(
  state: AgentChatState | undefined,
  event: AgentEvent,
  view: AgentTimelineView,
): AgentChatState {
  const current = state ?? createEmptyChatState()
  const data = (event.data ?? {}) as any
  const seq = typeof event.seq === 'number' ? event.seq : undefined
  if (seq !== undefined) {
    if (current.timelineSeq !== undefined && seq <= current.timelineSeq) {
      return current
    }
  }
  let next: AgentChatState = {...current, timelineSeq: seq ?? current.timelineSeq}
  switch (event.type) {
    case 'timeline.turn': {
      const turnId = String(data.turnId ?? '')
      if (!turnId) return current
      const entry = data.entry as AgentTimelineEntry | undefined
      const [turns, index] = reconcileUserTurn(next.turns ?? [], turnId, entry)
      let turn = turns[index]
      if (entry) {
        turn = upsertTurnEntry(turn, entry)
      }
      if (data.status) turn = {...turn, status: data.status}
      if (typeof data.startedAt === 'number' && data.startedAt > 0) turn = {...turn, startedAt: data.startedAt}
      if (typeof data.durationMs === 'number') turn = {...turn, durationMs: data.durationMs}
      if (data.stepsSummary) turn = {...turn, stepsSummary: data.stepsSummary}
      if (data.fileChanges !== undefined) turn = {...turn, fileChanges: data.fileChanges}
      if (data.finalAssistantId) {
        const finalID = String(data.finalAssistantId)
        turn = {
          ...turn,
          entries: (turn.entries ?? []).map((entry) => entry.kind === 'assistant'
            ? {...entry, final: entry.id === finalID}
            : entry),
        }
      }
      turns[index] = turn
      next = {...next, turns}
      break
    }
    case 'timeline.message.delta': {
      const turnId = String(data.turnId ?? '')
      const messageId = String(data.messageId ?? '')
      if (!turnId || !messageId) return current
      let [turns, index] = findOrCreateTurn(next.turns ?? [], turnId)
      const turn = turns[index]
      const existing = (turn.entries ?? []).find((entry) => entry.id === messageId && entry.kind === 'assistant')
      const entry: AgentTimelineEntry = existing
        ? {...existing, text: (existing.text ?? '') + String(data.text ?? ''), streaming: true}
        : {id: messageId, kind: 'assistant', text: String(data.text ?? ''), streaming: true}
      turns[index] = upsertTurnEntry(turn, entry)
      next = {...next, turns, requestError: undefined}
      break
    }
    case 'timeline.message.completed': {
      const turnId = String(data.turnId ?? '')
      const messageId = String(data.messageId ?? '')
      if (!turnId || !messageId) return current
      let [turns, index] = findOrCreateTurn(next.turns ?? [], turnId)
      const turn = turns[index]
      const existing = (turn.entries ?? []).find((entry) => entry.id === messageId && entry.kind === 'assistant')
      const entry: AgentTimelineEntry = {
        ...(existing ?? {id: messageId, kind: 'assistant'}),
        text: data.text ?? existing?.text ?? '',
        streaming: false,
        final: data.final === true ? true : existing?.final,
      }
      turns[index] = upsertTurnEntry(turn, entry)
      next = {...next, turns, requestError: undefined}
      break
    }
    case 'timeline.summary': {
      const turnId = String(data.turnId ?? '')
      if (!turnId) return current
      let [turns, index] = findOrCreateTurn(next.turns ?? [], turnId)
      const turn = turns[index]
      turns[index] = {
        ...turn,
        stepsSummary: data.stepsSummary ?? turn.stepsSummary,
        fileChanges: data.fileChanges,
        status: data.status ?? turn.status,
      }
      next = {...next, turns}
      break
    }
    case 'timeline.entry': {
      const turnId = String(data.turnId ?? '')
      if (!turnId || !data.entry) return current
      let [turns, index] = findOrCreateTurn(next.turns ?? [], turnId)
      turns[index] = upsertTurnEntry(turns[index], data.entry as AgentTimelineEntry)
      next = {...next, turns}
      break
    }
    case 'timeline.entries': {
      if (view !== 'detailed') return current
      const turnId = String(data.turnId ?? '')
      if (!turnId) return current
      let [turns, index] = findOrCreateTurn(next.turns ?? [], turnId)
      turns[index] = {...turns[index], entries: data.entries ?? []}
      next = {...next, turns}
      break
    }
    case 'timeline.fileChanges': {
      const turnId = String(data.turnId ?? '')
      if (!turnId) return current
      let [turns, index] = findOrCreateTurn(next.turns ?? [], turnId)
      turns[index] = {...turns[index], fileChanges: data.summary}
      next = {...next, turns, fileChangeLists: {...(next.fileChangeLists ?? {}), [turnId]: data.files ?? []}}
      break
    }
    case 'timeline.detail': {
      const stepId = String(data.stepId ?? '')
      const turnId = String(data.turnId ?? '')
      if (!stepId) return current
      const existing = next.stepDetails?.[stepId]
      let detail: AgentTimelineStepDetail
      if (data.kind === 'reasoning') {
        detail = existing ? {...existing} : {stepId, turnId, kind: 'reasoning'}
        if (typeof data.textDelta === 'string') detail.text = (detail.text ?? '') + data.textDelta
      } else {
        detail = mergeToolDetail(existing, data.tool, turnId, stepId)
      }
      const detailLoading = {...(next.detailLoading ?? {})}
      delete detailLoading[stepId]
      const detailErrors = {...(next.detailErrors ?? {})}
      delete detailErrors[stepId]
      next = {
        ...next,
        stepDetails: {...(next.stepDetails ?? {}), [stepId]: detail},
        detailLoading,
        detailErrors,
      }
      break
    }
    case 'plan.updated': {
      next = {...next, plan: normalizeAgentPlan(data)}
      break
    }
    case 'request.error': {
      next = {
        ...next,
        requestError: {
          message: typeof data.message === 'string' && data.message ? data.message : '模型请求失败',
          attempt: typeof data.attempt === 'number' ? data.attempt : undefined,
          maxRetries: typeof data.maxRetries === 'number' ? data.maxRetries : undefined,
          retrying: data.retrying === true,
        },
      }
      break
    }
    case 'compaction.state': {
      if (data.state === 'started') next = {...next, compacting: true}
      if (data.state === 'idle' || data.state === 'completed' || data.state === 'failed') next = {...next, compacting: false}
      break
    }
    case 'error': {
      next = {...next, lastError: String(data.message ?? '代理发生错误')}
      break
    }
    default:
      return current
  }
  next = withTimelineDerived(next)
  if (next === current) {
    return current
  }
  return next
}

// 会话列表状态：按时间线事件更新运行状态和等待回答状态。
export function applyAgentTimelineSessionEvent(
  session: AgentSessionRecord,
  event: AgentEvent,
  selectedSessionID?: string,
): AgentSessionRecord {
  const data = (event.data ?? {}) as any
  switch (event.type) {
    case 'timeline.turn': {
      if (data.status === 'running') {
        return {...session, state: 'working', status: 'working'}
      }
      if (data.status === 'completed' || data.status === 'failed' || data.status === 'interrupted') {
        const status = data.status === 'failed' ? 'error' : selectedSessionID === session.id ? 'idle' : 'unread'
        return {...session, state: session.state === 'exited' ? 'exited' : 'idle', status: status === 'unread' && session.status === 'error' ? 'unread' : status}
      }
      return session
    }
    case 'timeline.entry': {
      const entry = data.entry as AgentTimelineEntry | undefined
      if (!entry) return session
      if ((entry.kind === 'approval' || entry.kind === 'question' || entry.kind === 'elicitation') && !entry.resolved && !entry.submitted) {
        return {...session, status: 'question'}
      }
      if ((entry.kind === 'approval' || entry.kind === 'question' || entry.kind === 'elicitation') && (entry.resolved || entry.submitted)) {
        if (session.status !== 'question') return session
        return {...session, status: session.state === 'working' ? 'working' : 'idle'}
      }
      return session
    }
    default:
      return session
  }
}

export function applyAgentTimelineSessionEventToSessions(
  sessions: AgentSessionRecord[],
  event: AgentEvent,
  selectedSessionID?: string,
): AgentSessionRecord[] {
  let changed = false
  const next = sessions.map((session) => {
    if (session.id !== event.sessionId) {
      return session
    }
    const updated = applyAgentTimelineSessionEvent(session, event, selectedSessionID)
    if (updated !== session) {
      changed = true
    }
    return updated
  })
  return changed ? next : sessions
}
