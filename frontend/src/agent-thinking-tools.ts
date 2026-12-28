import type {AgentChatItem} from './agent-chat'

export interface AgentChatItemEntry {
  kind: 'item'
  key: string
  item: AgentChatItem
}

export interface ThinkingToolsEntry {
  kind: 'thinking-tools'
  key: string
  thinking: AgentChatItem
  tools: AgentChatItem[]
}

export interface ToolGroupEntry {
  kind: 'tool-group'
  key: string
  tools: AgentChatItem[]
}

export type AgentChatEntry = AgentChatItemEntry | ThinkingToolsEntry | ToolGroupEntry

export interface CompactActivityEntry {
  kind: 'compact-activity'
  key: string
  steps: AgentChatItem[]
}

export type CompactAgentChatEntry = AgentChatItemEntry | CompactActivityEntry

/** 把思考过程和它后面的工具、以及没有思考归属的连续工具合并成条目。 */
export function groupThinkingWithTools(items: AgentChatItem[]): AgentChatEntry[] {
  const entries: AgentChatEntry[] = []
  let index = 0
  while (index < items.length) {
    const item = items[index]
    if (item.kind === 'tool') {
      if (isFileChangeTool(item)) {
        entries.push({kind: 'item', key: `item-${item.id}`, item})
        index += 1
        continue
      }
      const tools: AgentChatItem[] = []
      let next = index
      while (next < items.length && items[next].kind === 'tool' && !isFileChangeTool(items[next])) {
        tools.push(items[next])
        next += 1
      }
      appendToolEntries(entries, tools)
      index = next
      continue
    }
    if (item.kind !== 'reasoning') {
      entries.push({kind: 'item', key: `item-${item.id}`, item})
      index += 1
      continue
    }
    // 连续思考条目（例如 Codex 的摘要与正文）合并成一个思考区域展示。
    const reasonings: AgentChatItem[] = [item]
    let next = index + 1
    while (next < items.length && items[next].kind === 'reasoning') {
      reasonings.push(items[next])
      next += 1
    }
    const tools: AgentChatItem[] = []
    while (next < items.length && items[next].kind === 'tool' && !isFileChangeTool(items[next])) {
      tools.push(items[next])
      next += 1
    }
    const thinking = mergeReasoningItems(reasonings)
    if (!thinking.text?.trim()) {
      appendToolEntries(entries, tools)
      index = next
      continue
    }
    entries.push({kind: 'thinking-tools', key: `thinking-${thinking.id}`, thinking, tools})
    index = next
  }
  return entries
}

/** 合并连续思考条目文本，保留首条 ID 与流式状态。 */
function mergeReasoningItems(items: AgentChatItem[]): AgentChatItem {
  if (items.length === 1) {
    return items[0]
  }
  const text = items.map((item) => item.text ?? '').filter((part) => part.trim() !== '').join('\n\n')
  return {...items[0], text, streaming: items.some((item) => item.streaming === true)}
}

/** 精简样式把连续的思考和工具（含文件变更）聚合成一个可展开的代理活动指示器。 */
export function groupCompactAgentActivity(items: AgentChatItem[]): CompactAgentChatEntry[] {
  const entries: CompactAgentChatEntry[] = []
  let index = 0
  while (index < items.length) {
    const item = items[index]
    if (!isCompactActivityItem(item)) {
      entries.push({kind: 'item', key: `item-${item.id}`, item})
      index += 1
      continue
    }
    const steps: AgentChatItem[] = []
    let next = index
    while (next < items.length && isCompactActivityItem(items[next])) {
      const candidate = items[next]
      if (candidate.kind === 'reasoning' && !candidate.text?.trim()) {
        next += 1
        continue
      }
      steps.push(candidate)
      next += 1
    }
    if (steps.length > 0) {
      entries.push({kind: 'compact-activity', key: `compact-activity-${steps[0].id}`, steps})
    }
    index = next
  }
  return entries
}

function isCompactActivityItem(item: AgentChatItem): boolean {
  return item.kind === 'reasoning' || item.kind === 'tool'
}

/** 带 diff 的文件修改工具必须脱离思考/工具分组，按原顺序单独展示。 */
function isFileChangeTool(item: AgentChatItem): boolean {
  return item.kind === 'tool' && Boolean(item.diff?.trim())
}

function appendToolEntries(entries: AgentChatEntry[], tools: AgentChatItem[]) {
  if (tools.length === 0) {
    return
  }
  if (tools.length === 1) {
    entries.push({kind: 'item', key: `item-${tools[0].id}`, item: tools[0]})
    return
  }
  entries.push({kind: 'tool-group', key: `tool-group-${tools[0].id}`, tools})
}

/** 工具执行行优先显示 description，没有时显示调用命令的前 30 个字符。 */
export function toolExecutionSummary(tool: AgentChatItem): string {
  const input = tool.input && typeof tool.input === 'object' ? tool.input as Record<string, unknown> : undefined
  const description = typeof input?.description === 'string' ? input.description.trim() : ''
  if (description) {
    return oneLine(description, 120)
  }
  const command = [tool.title, input?.command, input?.file_path, input?.pattern, tool.name]
    .find((value): value is string => typeof value === 'string' && value.trim() !== '')
  return oneLine(command ?? '工具', 30)
}

function oneLine(value: string, limit: number): string {
  const single = value.replace(/\s+/g, ' ').trim()
  return single.length > limit ? `${single.slice(0, limit)}…` : single
}
