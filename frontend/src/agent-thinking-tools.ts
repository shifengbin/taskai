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

export type AgentChatEntry = AgentChatItemEntry | ThinkingToolsEntry

/** 把每条思考过程和它后面连续的工具调用合并成一个条目。 */
export function groupThinkingWithTools(items: AgentChatItem[]): AgentChatEntry[] {
  const entries: AgentChatEntry[] = []
  let index = 0
  while (index < items.length) {
    const item = items[index]
    if (item.kind !== 'reasoning') {
      entries.push({kind: 'item', key: `item-${item.id}`, item})
      index += 1
      continue
    }
    const tools: AgentChatItem[] = []
    let next = index + 1
    while (next < items.length && items[next].kind === 'tool') {
      tools.push(items[next])
      next += 1
    }
    if (!item.text?.trim()) {
      for (const tool of tools) {
        entries.push({kind: 'item', key: `item-${tool.id}`, item: tool})
      }
      index = next
      continue
    }
    entries.push({kind: 'thinking-tools', key: `thinking-${item.id}`, thinking: item, tools})
    index = next
  }
  return entries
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
