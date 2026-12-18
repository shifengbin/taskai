const storageKey = 'taskai.open-terminals'

export interface SavedTerminalRef {
  taskId: string
  terminalId: string
  alias?: string
}

export interface OpenTerminalState {
  terminals: SavedTerminalRef[]
  selected?: {taskId: string; terminalId: string}
}

/** 读取本端上次打开的终端列表与选中项。 */
export function loadOpenTerminalState(): OpenTerminalState {
  const store = terminalStorage()
  if (!store) {
    return {terminals: []}
  }
  try {
    const raw = store.getItem(storageKey)
    if (!raw) {
      return {terminals: []}
    }
    const value = JSON.parse(raw) as Partial<OpenTerminalState>
    const seen = new Set<string>()
    const terminals: SavedTerminalRef[] = []
    for (const item of Array.isArray(value.terminals) ? value.terminals : []) {
      if (!item || typeof item.taskId !== 'string' || !item.taskId || typeof item.terminalId !== 'string' || !item.terminalId) {
        continue
      }
      const key = `${item.taskId}.${item.terminalId}`
      if (seen.has(key)) {
        continue
      }
      seen.add(key)
      terminals.push({
        taskId: item.taskId,
        terminalId: item.terminalId,
        alias: typeof item.alias === 'string' ? item.alias : undefined,
      })
    }
    const selected = value.selected && typeof value.selected.taskId === 'string' && typeof value.selected.terminalId === 'string'
      && seen.has(`${value.selected.taskId}.${value.selected.terminalId}`)
      ? {taskId: value.selected.taskId, terminalId: value.selected.terminalId}
      : undefined
    return {terminals, selected}
  } catch {
    return {terminals: []}
  }
}

/** 保存本端打开的终端列表与选中项，供重开应用时接回。 */
export function saveOpenTerminalState(state: OpenTerminalState): void {
  const store = terminalStorage()
  if (!store) {
    return
  }
  try {
    store.setItem(storageKey, JSON.stringify(state))
  } catch {
    // 本地存储失败不应影响终端运行。
  }
}

function terminalStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}
