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

/** 工具执行行优先显示后端步骤摘要，旧数据回退到 description 或调用命令的前 30 个字符。 */
export function toolExecutionSummary(tool: AgentChatItem): string {
  if (tool.summary && tool.summary.trim()) {
    return oneLine(tool.summary, 120)
  }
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
