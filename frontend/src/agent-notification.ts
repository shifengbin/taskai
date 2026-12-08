export interface AgentSystemNotification {
  kind: 'task-notification' | 'system-notification'
  taskId?: string
  toolUseId?: string
  outputFile?: string
  status?: string
  summary?: string
  raw: string
}

const taskNotificationPrefix = '<task-notification>'
const systemNotificationPrefix = '[SYSTEM NOTIFICATION - NOT USER INPUT]'

/** 只识别整条消息开头的后台任务通知/系统通知，用户引用通知文本不会被误判。 */
export function parseAgentSystemNotification(text?: string): AgentSystemNotification | undefined {
  const raw = text?.trim() ?? ''
  if (!raw) {
    return undefined
  }
  const isTask = raw.startsWith(taskNotificationPrefix)
  const isSystem = raw.startsWith(systemNotificationPrefix)
  if (!isTask && !isSystem) {
    return undefined
  }
  return {
    kind: isTask ? 'task-notification' : 'system-notification',
    taskId: tagText(raw, 'task-id'),
    toolUseId: tagText(raw, 'tool-use-id'),
    outputFile: tagText(raw, 'output-file'),
    status: tagText(raw, 'status'),
    summary: tagText(raw, 'summary'),
    raw,
  }
}

export function agentSystemNotificationTitle(notification: AgentSystemNotification): string {
  return notification.kind === 'task-notification' ? '后台任务通知' : '系统通知'
}

function tagText(text: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`).exec(text)
  const value = match?.[1]?.trim()
  return value || undefined
}
