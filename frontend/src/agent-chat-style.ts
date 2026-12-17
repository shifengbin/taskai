import type {AgentChatDisplayStyle} from './types'

export const defaultAgentChatDisplayStyle: AgentChatDisplayStyle = 'detailed'

/** 空值或未知值表示用户尚未选择会话界面样式。 */
export function normalizeAgentChatDisplayStyle(value: unknown): AgentChatDisplayStyle | '' {
  return value === 'detailed' || value === 'compact' ? value : ''
}

/** 聊天窗口实际渲染使用的样式，未选择或未知值按详细处理。 */
export function resolvedAgentChatDisplayStyle(value: unknown): AgentChatDisplayStyle {
  return normalizeAgentChatDisplayStyle(value) || defaultAgentChatDisplayStyle
}
