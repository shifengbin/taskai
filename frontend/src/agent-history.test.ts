import {beforeEach, describe, expect, it} from 'vitest'

import {loadAgentHistory, loadAllAgentHistories, removeAgentHistory, removeTaskAgentHistories, saveAgentHistory} from './agent-history'

const record = {
  taskId: 'task-1',
  agent: 'claude' as const,
  sessionRef: 'ref-1',
  title: '测试会话',
  mode: 'bypass' as const,
  updatedAt: 1,
  items: [
    {id: 'u1', kind: 'user' as const, text: '你好'},
    {id: 't1', kind: 'tool' as const, name: 'Bash', title: 'ls', status: 'running'},
    {id: 'a1', kind: 'approval' as const, request: {requestId: 'a1', kind: 'tool', title: 'Bash', options: []}},
  ],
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

  it('saves and loads a session history with interrupted tools sanitized', () => {
    saveAgentHistory(record)
    const loaded = loadAgentHistory('task-1', 'claude', 'ref-1')
    expect(loaded).toMatchObject({sessionRef: 'ref-1', title: '测试会话'})
    expect(loaded?.items).toHaveLength(2)
    expect(loaded?.items[1]).toMatchObject({id: 't1', status: 'error', error: '会话已中断'})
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
})
