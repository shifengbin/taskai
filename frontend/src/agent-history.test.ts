import {beforeEach, describe, expect, it} from 'vitest'

import {loadAgentHistory, loadAllAgentHistories, removeAgentHistory, removeTaskAgentHistories, saveAgentHistory} from './agent-history'

const record = {
  taskId: 'task-1',
  agent: 'claude' as const,
  sessionRef: 'ref-1',
  title: '测试会话',
  mode: 'bypass' as const,
  updatedAt: 1,
}

describe('agent history storage', () => {
  class MemoryStorage implements Storage {
    private values = new Map<string, string>()
    get length() { return this.values.size }
    clear() { this.values.clear() }
    getItem(key: string) { return this.values.get(key) ?? null }
    key(index: number) { return Array.from(this.values.keys())[index] ?? null }
    removeItem(key: string) { this.values.delete(key) }
    setItem(key: string, value: string) { this.values.set(key, String(value)) }
  }

  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {configurable: true, value: new MemoryStorage()})
  })

  it('saves and loads session metadata without chat items', () => {
    saveAgentHistory(record)
    const loaded = loadAgentHistory('task-1', 'claude', 'ref-1')
    expect(loaded).toMatchObject({sessionRef: 'ref-1', title: '测试会话', mode: 'bypass'})
    expect(loaded && 'items' in loaded).toBe(false)
  })

  it('lists all histories and removes them by task', () => {
    saveAgentHistory(record)
    saveAgentHistory({...record, agent: 'codex', sessionRef: 'ref-2'})
    expect(loadAllAgentHistories()).toHaveLength(2)
    removeAgentHistory('task-1', 'codex', 'ref-2')
    expect(loadAllAgentHistories()).toHaveLength(1)
    removeTaskAgentHistories('task-1')
    expect(loadAllAgentHistories()).toHaveLength(0)
  })

  it('keeps the launch command and accepts old records without it', () => {
    saveAgentHistory({...record, command: '/opt/claude/bin/claude'})
    expect(loadAgentHistory('task-1', 'claude', 'ref-1')?.command).toBe('/opt/claude/bin/claude')

    saveAgentHistory({...record, sessionRef: 'ref-old'})
    expect(loadAgentHistory('task-1', 'claude', 'ref-old')?.command).toBeUndefined()
  })

  it('ignores legacy chat items in old records', () => {
    window.localStorage.setItem('taskai.agent-history.task-1.claude.ref-legacy', JSON.stringify({
      ...record, sessionRef: 'ref-legacy', items: [{id: 'u1', kind: 'user', text: '旧消息'}],
    }))
    const loaded = loadAgentHistory('task-1', 'claude', 'ref-legacy')
    expect(loaded).toMatchObject({sessionRef: 'ref-legacy', title: '测试会话'})
    expect(loaded && 'items' in loaded).toBe(false)
  })
})
