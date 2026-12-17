import {beforeEach, describe, expect, it} from 'vitest'

import {loadAgentOpenState, saveAgentOpenState} from './agent-session-state'

describe('agent open state storage', () => {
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

  it('saves and loads open sessions with the selected session', () => {
    saveAgentOpenState({
      sessions: [
        {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1', title: '任务一'},
        {taskId: 'task-2', agent: 'codex', sessionRef: 'ref-2', alias: '代码助手'},
      ],
      selected: {taskId: 'task-2', agent: 'codex', sessionRef: 'ref-2'},
    })

    expect(loadAgentOpenState()).toEqual({
      sessions: [
        {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1', title: '任务一'},
        {taskId: 'task-2', agent: 'codex', sessionRef: 'ref-2', alias: '代码助手'},
      ],
      selected: {taskId: 'task-2', agent: 'codex', sessionRef: 'ref-2'},
    })
  })

  it('keeps the launch command for custom chat sessions', () => {
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-custom', command: '/opt/claude/bin/claude'}],
    })

    expect(loadAgentOpenState().sessions).toEqual([
      {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-custom', command: '/opt/claude/bin/claude'},
    ])
  })

  it('filters invalid sessions and removes duplicates', () => {
    saveAgentOpenState({
      sessions: [
        {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1'},
        {taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1'},
        {taskId: '', agent: 'claude', sessionRef: 'ref-2'},
        {taskId: 'task-3', agent: 'codex' as 'codex', sessionRef: ''},
      ],
    })

    expect(loadAgentOpenState().sessions).toEqual([{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1'}])
  })

  it('drops a selected session that is not open', () => {
    saveAgentOpenState({
      sessions: [{taskId: 'task-1', agent: 'claude', sessionRef: 'ref-1'}],
      selected: {taskId: 'task-2', agent: 'claude', sessionRef: 'ref-2'},
    })

    expect(loadAgentOpenState().selected).toBeUndefined()
  })

  it('saves and loads more than 20 open sessions without truncation', () => {
    const sessions = Array.from({length: 25}, (_, index) => ({
      taskId: `task-${index}`,
      agent: 'claude' as const,
      sessionRef: `ref-${index}`,
    }))
    saveAgentOpenState({sessions, selected: {taskId: 'task-24', agent: 'claude', sessionRef: 'ref-24'}})

    const loaded = loadAgentOpenState()
    expect(loaded.sessions).toHaveLength(25)
    expect(loaded.sessions).toEqual(sessions)
    expect(loaded.selected).toEqual({taskId: 'task-24', agent: 'claude', sessionRef: 'ref-24'})
  })

  it('returns an empty state for malformed storage data', () => {
    window.localStorage.setItem('taskai.agent-open-state', '{bad json')
    expect(loadAgentOpenState()).toEqual({sessions: []})
  })
})
