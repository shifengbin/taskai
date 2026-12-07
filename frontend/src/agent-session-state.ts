import type {AgentKind} from './types'

const storageKey = 'taskai.agent-open-state'
const maxOpenSessions = 20

export interface OpenAgentSession {
  taskId: string
  agent: AgentKind
  sessionRef: string
  command?: string
  title?: string
  alias?: string
}

export interface AgentSessionSelection {
  taskId: string
  agent: AgentKind
  sessionRef: string
}

export interface AgentOpenState {
  sessions: OpenAgentSession[]
  selected?: AgentSessionSelection
}

/** 读取退出前打开的聊天会话和上次选中的会话。 */
export function loadAgentOpenState(): AgentOpenState {
  const store = openStateStorage()
  if (!store) {
    return {sessions: []}
  }
  try {
    const raw = store.getItem(storageKey)
    if (!raw) {
      return {sessions: []}
    }
    const value = JSON.parse(raw) as Partial<AgentOpenState>
    const seen = new Set<string>()
    const sessions: OpenAgentSession[] = []
    for (const session of Array.isArray(value.sessions) ? value.sessions : []) {
      if (!isOpenAgentSession(session)) {
        continue
      }
      const key = sessionKey(session)
      if (seen.has(key)) {
        continue
      }
      seen.add(key)
      sessions.push(session)
      if (sessions.length >= maxOpenSessions) {
        break
      }
    }
    const selected = isSessionSelection(value.selected) && seen.has(sessionKey(value.selected)) ? value.selected : undefined
    return {sessions, selected}
  } catch {
    return {sessions: []}
  }
}

/** 保存当前打开的聊天会话和选中的会话，供下次启动恢复。 */
export function saveAgentOpenState(state: AgentOpenState): void {
  const store = openStateStorage()
  if (!store) {
    return
  }
  try {
    const seen = new Set<string>()
    const sessions = state.sessions.filter((session) => {
      if (!isOpenAgentSession(session)) {
        return false
      }
      const key = sessionKey(session)
      if (seen.has(key)) {
        return false
      }
      seen.add(key)
      return true
    }).slice(0, maxOpenSessions)
    const selected = isSessionSelection(state.selected) && seen.has(sessionKey(state.selected)) ? state.selected : undefined
    store.setItem(storageKey, JSON.stringify({sessions, selected}))
  } catch {
    // Restoring sessions is a convenience; storage errors must not break the app.
  }
}

function sessionKey(value: AgentSessionSelection): string {
  return `${value.taskId}.${value.agent}.${value.sessionRef}`
}

function isOpenAgentSession(value: unknown): value is OpenAgentSession {
  if (!value || typeof value !== 'object') {
    return false
  }
  const session = value as Partial<OpenAgentSession>
  return typeof session.taskId === 'string' && session.taskId !== ''
    && (session.agent === 'claude' || session.agent === 'codex')
    && typeof session.sessionRef === 'string' && session.sessionRef !== ''
    && (session.command === undefined || typeof session.command === 'string')
    && (session.title === undefined || typeof session.title === 'string')
    && (session.alias === undefined || typeof session.alias === 'string')
}

function isSessionSelection(value: unknown): value is AgentSessionSelection {
  if (!value || typeof value !== 'object') {
    return false
  }
  const selection = value as Partial<AgentSessionSelection>
  return typeof selection.taskId === 'string' && selection.taskId !== ''
    && (selection.agent === 'claude' || selection.agent === 'codex')
    && typeof selection.sessionRef === 'string' && selection.sessionRef !== ''
}

function openStateStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}
