import {beforeEach, describe, expect, it} from 'vitest'

import {loadOpenTerminalState, saveOpenTerminalState} from './terminal-session-state'

class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return Array.from(this.values.keys())[index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, String(value)) }
}

describe('terminal-session-state', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {configurable: true, value: new MemoryStorage()})
  })

  it('round-trips open terminals and selected terminal', () => {
    saveOpenTerminalState({
      terminals: [
        {taskId: 'task-1', terminalId: 't1', alias: '服务'},
        {taskId: 'task-2', terminalId: 't2'},
      ],
      selected: {taskId: 'task-1', terminalId: 't1'},
    })
    expect(loadOpenTerminalState()).toEqual({
      terminals: [
        {taskId: 'task-1', terminalId: 't1', alias: '服务'},
        {taskId: 'task-2', terminalId: 't2', alias: undefined},
      ],
      selected: {taskId: 'task-1', terminalId: 't1'},
    })
  })

  it('drops invalid or duplicate records', () => {
    window.localStorage.setItem('taskai.open-terminals', JSON.stringify({
      terminals: [
        {taskId: 'task-1', terminalId: 't1'},
        {taskId: 'task-1', terminalId: 't1'},
        {taskId: '', terminalId: 't2'},
        null,
      ],
      selected: {taskId: 'task-9', terminalId: 'missing'},
    }))
    expect(loadOpenTerminalState()).toEqual({
      terminals: [{taskId: 'task-1', terminalId: 't1', alias: undefined}],
    })
  })

  it('returns empty state for corrupted storage', () => {
    window.localStorage.setItem('taskai.open-terminals', 'not-json')
    expect(loadOpenTerminalState()).toEqual({terminals: []})
  })
})
