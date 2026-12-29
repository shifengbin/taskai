import type {AgentChatItem, AgentChatState} from '../agent-chat'
import {createAgentChatState} from '../agent-chat'
import type {
  AgentTimelineEntry,
  AgentTimelineFileChange,
  AgentTimelineStep,
  AgentTimelineStepDetail,
  AgentTimelineTurn,
} from '../agent-timeline'
import {timelineTurnsItems} from '../agent-timeline'

type LegacyVariants = {
  compact: AgentTimelineTurn[]
  detailed: AgentTimelineTurn[]
}

const legacyVariants = new WeakMap<AgentChatState, LegacyVariants>()

/** 用旧版扁平条目构造时间线聊天状态，模拟后端已投影的轮次、步骤和详情。 */
export function chatStateFromItems(
  items: AgentChatItem[] = [],
  options: {durationMs?: number} = {},
): AgentChatState {
  const groups = splitItemsIntoTurns(items)
  const compactTurns: AgentTimelineTurn[] = []
  const detailedTurns: AgentTimelineTurn[] = []
  const stepLists: Record<string, AgentTimelineStep[]> = {}
  const stepDetails: Record<string, AgentTimelineStepDetail> = {}
  const fileChangeLists: Record<string, AgentTimelineFileChange[]> = {}

  for (const group of groups) {
    const compact = buildTurn(group, 'compact', stepLists, stepDetails, fileChangeLists, options.durationMs)
    const detailed = buildTurn(group, 'detailed', stepLists, stepDetails, fileChangeLists, options.durationMs)
    if (compact && detailed) {
      compactTurns.push(compact)
      detailedTurns.push(detailed)
    }
  }
  const state: AgentChatState = {
    ...createAgentChatState(),
    turns: detailedTurns,
    items: timelineTurnsItems(detailedTurns, stepDetails),
    stepLists,
    stepDetails,
    fileChangeLists,
  }
  legacyVariants.set(state, {compact: compactTurns, detailed: detailedTurns})
  return state
}

/** 按当前显示样式取旧版测试状态的对应视图，并按会话状态补充执行标记。 */
export function resolveTimelineTestChat(
  chat: AgentChatState,
  displayStyle: 'compact' | 'detailed',
  working: boolean,
): AgentChatState {
  const variants = legacyVariants.get(chat)
  if (!variants) {
    return chat
  }
  const turns = variants[displayStyle]
  if (!working || turns.length === 0) {
    return {...chat, turns, items: timelineTurnsItems(turns, chat.stepDetails)}
  }
  const last = turns[turns.length - 1]
  const status = 'running'
  const nextTurns = [
    ...turns.slice(0, -1),
    {
      ...last,
      status,
      stepsSummary: last.stepsSummary ? {...last.stepsSummary, status} : last.stepsSummary,
    },
  ]
  return {...chat, turns: nextTurns, items: timelineTurnsItems(nextTurns, chat.stepDetails)}
}

function splitItemsIntoTurns(items: AgentChatItem[]): AgentChatItem[][] {
  const groups: AgentChatItem[][] = []
  let current: AgentChatItem[] = []
  for (const item of items) {
    if (item.kind === 'user' && current.length > 0) {
      groups.push(current)
      current = []
    }
    current.push(item)
  }
  if (current.length > 0) {
    groups.push(current)
  }
  return groups
}

function buildTurn(
  group: AgentChatItem[],
  view: 'compact' | 'detailed',
  stepLists: Record<string, AgentTimelineStep[]>,
  stepDetails: Record<string, AgentTimelineStepDetail>,
  fileChangeLists: Record<string, AgentTimelineFileChange[]>,
  durationMs?: number,
): AgentTimelineTurn | undefined {
  if (group.length === 0) {
    return undefined
  }
  const steps = group.filter((item) => item.kind === 'reasoning' || item.kind === 'tool')
  const firstStep = steps[0]
  const turnId = firstStep?.id ?? group[0].id
  for (const item of group) {
    if (item.kind === 'reasoning' || item.kind === 'tool') {
      stepDetails[item.id] = buildStepDetail(item, turnId)
    }
  }
  stepLists[turnId] = steps.map((item) => buildStep(item, turnId))
  const files = buildFileChanges(group)
  if (files.length > 0) {
    fileChangeLists[turnId] = files
  }
  const running = group.some((item) => item.status === 'running' || item.streaming === true)
  const latestStep = steps[steps.length - 1]
  const failedCount = steps.filter((item) => item.kind === 'tool' && item.status === 'error').length
  return {
    id: turnId,
    status: running ? 'running' : 'completed',
    durationMs: durationMs !== undefined ? durationMs : undefined,
    entries: view === 'compact' ? buildCompactEntries(group) : buildDetailedEntries(group),
    stepsSummary: {
      stepCount: steps.length,
      status: running ? 'running' : 'completed',
      durationMs: durationMs !== undefined ? durationMs : undefined,
      failedCount,
      latestStep: latestStep ? {
        stepId: latestStep.id,
        kind: latestStep.kind,
        title: stepTitle(latestStep),
        status: latestStep.status ?? 'success',
      } : undefined,
    },
    fileChanges: files.length > 0
      ? {
        fileCount: files.length,
        additions: files.reduce((total, file) => total + file.additions, 0),
        deletions: files.reduce((total, file) => total + file.deletions, 0),
      }
      : undefined,
  }
}

function stepTitle(item: AgentChatItem): string {
  if (item.summary?.trim()) {
    return item.summary.trim()
  }
  if (item.kind === 'reasoning') {
    return oneLine(item.text ?? '', 60) || 'reasoning'
  }
  const input = item.input && typeof item.input === 'object' ? item.input as Record<string, unknown> : undefined
  const description = typeof input?.description === 'string' ? input.description.trim() : ''
  return description || item.title || item.name || item.kind
}

function buildCompactEntries(group: AgentChatItem[]): AgentTimelineEntry[] {
  const allowed = new Set(['user', 'assistant', 'approval', 'question', 'elicitation', 'privilege', 'error', 'notice', 'compaction'])
  return group.filter((item) => allowed.has(item.kind)).map((item) => itemToEntry(item))
}

function buildDetailedEntries(group: AgentChatItem[]): AgentTimelineEntry[] {
  const entries: AgentTimelineEntry[] = []
  let index = 0
  while (index < group.length) {
    const item = group[index]
    if (item.kind === 'reasoning') {
      const reasonings: AgentChatItem[] = []
      while (index < group.length && group[index].kind === 'reasoning') {
        reasonings.push(group[index])
        index += 1
      }
      const tools: AgentChatItem[] = []
      while (index < group.length && group[index].kind === 'tool' && !isDiffFileChange(group[index])) {
        tools.push(group[index])
        index += 1
      }
      const text = reasonings.map((entry) => entry.text ?? '').filter((part) => part.trim() !== '').join('\n\n')
      if (!text.trim()) {
        appendToolEntries(entries, tools)
        continue
      }
      const first = reasonings[0]
      const preview = oneLine(text, 100)
      entries.push({
        id: first.id,
        kind: 'thinking-tools',
        preview,
        previewTruncated: text !== preview,
        streaming: reasonings.some((entry) => entry.streaming === true),
        stepIds: reasonings.map((entry) => entry.id),
        children: tools.map((tool) => itemToEntry(tool)),
      })
      continue
    }
    if (item.kind === 'tool') {
      if (isDiffFileChange(item)) {
        entries.push(itemToEntry(item))
        index += 1
        continue
      }
      const tools: AgentChatItem[] = []
      while (index < group.length && group[index].kind === 'tool' && !isDiffFileChange(group[index])) {
        tools.push(group[index])
        index += 1
      }
      appendToolEntries(entries, tools)
      continue
    }
    entries.push(itemToEntry(item))
    index += 1
  }
  return entries
}

function appendToolEntries(entries: AgentTimelineEntry[], tools: AgentChatItem[]): void {
  if (tools.length === 0) {
    return
  }
  if (tools.length === 1) {
    entries.push(itemToEntry(tools[0]))
    return
  }
  entries.push({
    id: `tool-group-${tools[0].id}`,
    kind: 'tool-group',
    children: tools.map((tool) => itemToEntry(tool)),
  })
}

function isDiffFileChange(item: AgentChatItem): boolean {
  return Boolean(item.diff?.trim())
}

function itemToEntry(item: AgentChatItem): AgentTimelineEntry {
  const entry: AgentTimelineEntry = {
    id: item.id,
    kind: item.kind,
    text: item.text,
    preview: item.preview,
    streaming: item.streaming,
    name: item.name,
    title: item.title,
    summary: item.summary,
    status: item.status,
    fileChange: item.fileChange,
    filePath: item.filePath,
    additions: item.additions,
    deletions: item.deletions,
    exitCode: item.exitCode,
    durationMs: item.durationMs,
    parentToolUseId: item.parentToolUseId,
    attachments: item.attachments,
    nativeRef: item.nativeRef,
    decision: item.decision,
    submitted: item.submitted,
    approval: item.request,
    questions: item.questions,
    elicitation: item.elicitation,
    notice: item.notice,
    compaction: item.compaction,
    privilege: item.privilege,
  }
  if (item.subagentItems?.length) {
    entry.children = item.subagentItems.map((child) => itemToEntry(child))
  }
  return entry
}

function buildStep(item: AgentChatItem, turnId: string): AgentTimelineStep {
  return {
    id: item.id,
    turnId,
    kind: item.kind,
    name: item.name,
    title: item.title,
    summary: item.summary,
    status: item.status,
    preview: item.preview,
    streaming: item.streaming,
    fileChange: item.fileChange,
    filePath: item.filePath,
    additions: item.additions,
    deletions: item.deletions,
    exitCode: item.exitCode,
    durationMs: item.durationMs,
    parentStepId: item.parentToolUseId,
  }
}

function buildStepDetail(item: AgentChatItem, turnId: string): AgentTimelineStepDetail {
  const detail: AgentTimelineStepDetail = {
    stepId: item.id,
    turnId,
    kind: item.kind,
    name: item.name,
    title: item.title,
    summary: item.summary,
    status: item.status,
    text: item.kind === 'reasoning' ? item.text : undefined,
    input: item.input,
    output: item.output,
    diff: item.diff,
    error: item.error,
    exitCode: item.exitCode,
    durationMs: item.durationMs,
    filePath: item.filePath,
    additions: item.additions,
    deletions: item.deletions,
    images: item.images,
    imagesOmitted: item.imagesOmitted,
  }
  if (item.subagentItems?.length) {
    detail.children = item.subagentItems.map((child) => ({
      stepId: child.id,
      turnId,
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
    }))
  }
  return detail
}

function buildFileChanges(group: AgentChatItem[]): AgentTimelineFileChange[] {
  const byPath = new Map<string, AgentTimelineFileChange>()
  for (const item of group) {
    if (item.kind !== 'tool') {
      continue
    }
    const hasDiff = Boolean(item.diff?.trim())
    if (!hasDiff && item.name !== 'file-change' && !item.fileChange) {
      continue
    }
    const path = item.filePath || diffFilePath(item.diff) || item.title || item.name || item.id
    const derived = hasDiff ? diffCounts(item.diff ?? '') : {additions: 0, deletions: 0}
    const additions = item.additions ?? derived.additions
    const deletions = item.deletions ?? derived.deletions
    const existing = byPath.get(path)
    if (existing) {
      existing.additions += additions
      existing.deletions += deletions
    } else {
      byPath.set(path, {path, additions, deletions})
    }
  }
  return Array.from(byPath.values())
}

function diffFilePath(diff?: string): string {
  if (!diff) {
    return ''
  }
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).split('\t')[0].replace(/^b\//, '').trim()
      if (path && path !== '/dev/null') {
        return path
      }
    }
  }
  return ''
}

function diffCounts(diff: string): {additions: number; deletions: number} {
  let additions = 0
  let deletions = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) {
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

function oneLine(value: string, limit: number): string {
  const single = value.replace(/\s+/g, ' ').trim()
  return single.length > limit ? `${single.slice(0, limit)}…` : single
}
