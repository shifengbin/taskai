import type {AgentChatItem} from './agent-chat'
import type {AgentChatPermissionMode, AgentKind} from './types'

const historyPrefix = 'taskai.agent-history.'
const maxHistoryItems = 200
const maxItemText = 20000

export interface AgentHistoryRecord {
  taskId: string
  agent: AgentKind
  sessionRef: string
  command?: string
  title?: string
  alias?: string
  mode: AgentChatPermissionMode
  updatedAt: number
  items: AgentChatItem[]
}

export function saveAgentHistory(record: AgentHistoryRecord): void {
  const store = historyStorage()
  if (!record.sessionRef || !store) {
    return
  }
  try {
    const items = sanitizeHistoryItems(record.items).slice(-maxHistoryItems)
    store.setItem(historyKey(record.taskId, record.agent, record.sessionRef), JSON.stringify({...record, items}))
  } catch {
    // History is a convenience; quota or privacy settings must not break chat.
  }
}

export function loadAgentHistory(taskId: string, agent: AgentKind, sessionRef: string): AgentHistoryRecord | undefined {
  const store = historyStorage()
  if (!store) {
    return undefined
  }
  try {
    const raw = store.getItem(historyKey(taskId, agent, sessionRef))
    return raw ? parseHistoryRecord(raw) : undefined
  } catch {
    return undefined
  }
}

export function loadAllAgentHistories(): AgentHistoryRecord[] {
  const store = historyStorage()
  if (!store) {
    return []
  }
  const records: AgentHistoryRecord[] = []
  try {
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index)
      if (!key?.startsWith(historyPrefix)) {
        continue
      }
      const raw = store.getItem(key)
      const record = raw ? parseHistoryRecord(raw) : undefined
      if (record) {
        records.push(record)
      }
    }
  } catch {
    return []
  }
  return records
}

export function removeAgentHistory(taskId: string, agent: AgentKind, sessionRef: string): void {
  const store = historyStorage()
  if (!store) {
    return
  }
  try {
    store.removeItem(historyKey(taskId, agent, sessionRef))
  } catch {
    // Ignore unavailable storage.
  }
}

export function removeTaskAgentHistories(taskId: string): void {
  const store = historyStorage()
  if (!store) {
    return
  }
  try {
    const prefix = `${historyPrefix}${taskId}.`
    const keys: string[] = []
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index)
      if (key?.startsWith(prefix)) {
        keys.push(key)
      }
    }
    for (const key of keys) {
      store.removeItem(key)
    }
  } catch {
    // Ignore unavailable storage.
  }
}

function historyKey(taskId: string, agent: AgentKind, sessionRef: string): string {
  return `${historyPrefix}${taskId}.${agent}.${encodeURIComponent(sessionRef)}`
}

function historyStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}

function parseHistoryRecord(raw: string): AgentHistoryRecord | undefined {
  try {
    const value = JSON.parse(raw) as Partial<AgentHistoryRecord>
    if (!value || typeof value.taskId !== 'string' || (value.agent !== 'claude' && value.agent !== 'codex') || typeof value.sessionRef !== 'string' || !value.sessionRef) {
      return undefined
    }
    return {
      taskId: value.taskId,
      agent: value.agent,
      sessionRef: value.sessionRef,
      command: typeof value.command === 'string' && value.command.trim() ? value.command : undefined,
      title: typeof value.title === 'string' ? value.title : undefined,
      alias: typeof value.alias === 'string' ? value.alias : undefined,
      mode: value.mode === 'approval' ? 'approval' : 'bypass',
      updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
      items: Array.isArray(value.items) ? value.items.filter(isChatItem) as AgentChatItem[] : [],
    }
  } catch {
    return undefined
  }
}

function isChatItem(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && typeof (value as {id?: unknown}).id === 'string' && typeof (value as {kind?: unknown}).kind === 'string')
}

function sanitizeHistoryItems(items: AgentChatItem[]): AgentChatItem[] {
  return items
    .filter((item) => item.kind !== 'approval' && item.kind !== 'question')
    .map((item) => {
      const next: AgentChatItem = {...item}
      if (next.kind === 'tool' && next.status === 'running') {
        next.status = 'error'
        next.error = '会话已中断'
      }
      if (next.streaming) {
        next.streaming = false
      }
      next.text = limitText(next.text)
      next.output = limitText(next.output)
      next.diff = limitText(next.diff)
      next.error = limitText(next.error)
      if (next.input !== undefined) {
        const serialized = typeof next.input === 'string' ? next.input : JSON.stringify(next.input)
        if (serialized && serialized.length > maxItemText) {
          next.input = `${serialized.slice(0, maxItemText)}…`
        }
      }
      if (next.attachments) {
        next.attachments = next.attachments.map((attachment) => ({
          id: attachment.id, name: attachment.name, path: attachment.path,
          kind: attachment.kind, size: attachment.size, copied: attachment.copied,
        }))
      }
      return next
    })
}

function limitText(value: string | undefined): string | undefined {
  if (!value || value.length <= maxItemText) {
    return value
  }
  return `${value.slice(0, maxItemText)}…`
}
