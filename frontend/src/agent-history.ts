import type {AgentChatPermissionMode, AgentKind} from './types'

const historyPrefix = 'taskai.agent-history.'

export interface AgentHistoryRecord {
  taskId: string
  agent: AgentKind
  sessionRef: string
  command?: string
  title?: string
  alias?: string
  mode: AgentChatPermissionMode
  updatedAt: number
}

export function saveAgentHistory(record: AgentHistoryRecord): void {
  const store = historyStorage()
  if (!record.sessionRef || !store) {
    return
  }
  try {
    store.setItem(historyKey(record.taskId, record.agent, record.sessionRef), JSON.stringify(record))
  } catch {
    // Metadata is small; quota or privacy settings must not break chat.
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
    }
  } catch {
    return undefined
  }
}
