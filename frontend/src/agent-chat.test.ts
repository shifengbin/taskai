import {afterEach, describe, expect, it} from 'vitest'

import {
  agentAppCommands,
  agentEffortSupported,
  agentFeatureSupported,
  agentHandlesAppCommand,
  agentKindLabel,
  agentLimitLabel,
  agentPermissionModeLabel,
  agentPermissionModeOptions,
  agentStatusDotStatus,
  applyAgentSessionEvent,
  applyAgentSessionEventToSessions,
  createAgentSessionRecord,
  mergeAgentUsage,
  normalizeAgentGoal,
  normalizeAgentPermissionMode,
  normalizeAgentPlan,
  normalizeTaskList,
  queuedMessageToSend,
  queuedMessageToSteer,
  queuedMessageWithText,
  type AgentEvent,
  type AgentSessionInfo,
  type QueuedAgentMessage,
} from './agent-chat'
import {setAgentCatalogCache} from './agent-capabilities'
import {applyAgentTimelineSessionEvent, applyAgentTimelineSessionEventToSessions, type AgentCatalog} from './agent-timeline'

const baseSession: AgentSessionInfo = {
  id: 'session-1', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass',
}

function event(type: string, data: Record<string, unknown> = {}): AgentEvent {
  return {taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type, data}
}

afterEach(() => setAgentCatalogCache(undefined))

describe('agent session reducer', () => {
  it('keeps the backend title when creating a session record', () => {
    expect(createAgentSessionRecord({...baseSession, title: '后端标题'}).title).toBe('后端标题')
  })

  it('updates session readiness and mode', () => {
    const session = createAgentSessionRecord(baseSession)
    const ready = applyAgentSessionEvent(session, event('session.ready', {mode: 'approval', sessionRef: 'ref-1', commands: [{name: 'compact', kind: 'command'}]}))
    expect(ready).toMatchObject({state: 'idle', mode: 'approval', sessionRef: 'ref-1'})
    expect(ready.commands).toEqual([{name: 'compact', kind: 'command'}])
  })

  it('syncs session effort from readiness and commands events including clearing to default', () => {
    const models = [{
      value: 'model-a', displayName: 'Model A', supportsEffort: true,
      effortLevels: [{value: 'low'}, {value: 'high', description: '深入思考'}],
    }]
    const session = createAgentSessionRecord({...baseSession, effort: 'high', models})
    const ready = applyAgentSessionEvent(session, event('session.ready', {mode: 'bypass', sessionRef: 'ref-1', effort: ''}))
    expect(ready.effort).toBe('')
    expect(ready.models?.[0].effortLevels).toEqual(models[0].effortLevels)

    const updated = applyAgentSessionEvent(ready, event('commands.updated', {model: 'model-a', effort: 'low', models}))
    expect(updated.effort).toBe('low')

    const cleared = applyAgentSessionEvent(updated, event('commands.updated', {effort: ''}))
    expect(cleared.effort).toBe('')
  })

  it('maps working and exited states to statuses', () => {
    const session = createAgentSessionRecord(baseSession)
    expect(applyAgentSessionEvent(session, event('session.state', {state: 'working'})).status).toBe('working')
    expect(applyAgentSessionEvent(session, event('exited', {reason: 'closed'})).status).toBe('error')
  })

  it('marks a session as waiting for an answer and maps it to the purple dot', () => {
    const session = createAgentSessionRecord(baseSession)
    const waiting = applyAgentTimelineSessionEvent(session, event('timeline.entry', {entry: {id: 'q1', kind: 'question', questions: []}}))
    expect(waiting.status).toBe('question')
    expect(agentStatusDotStatus(waiting.status)).toBe('unread')
  })

  it('updates the automatic title without changing status or alias', () => {
    const session = {
      ...createAgentSessionRecord({...baseSession, title: '第一条消息占位'}),
      alias: '用户标题',
      status: 'unread' as const,
    }
    const updated = applyAgentSessionEvent(session, event('session.title', {title: '自动生成标题'}))
    expect(updated).toMatchObject({title: '自动生成标题', alias: '用户标题', state: 'idle', status: 'unread'})
    const unchanged = applyAgentSessionEvent(updated, event('session.title', {title: '  '}))
    expect(unchanged).toBe(updated)
  })

  it('keeps the session array by reference for chat deltas', () => {
    const sessions = [createAgentSessionRecord(baseSession)]
    const next = applyAgentSessionEventToSessions(sessions, event('message.delta', {itemId: 'm1', text: '你'}))
    expect(next).toBe(sessions)
  })

  it('updates sessions on state events and marks unselected completions unread', () => {
    const sessions = [createAgentSessionRecord(baseSession)]
    const working = applyAgentSessionEventToSessions(sessions, event('session.state', {state: 'working'}))
    expect(working).not.toBe(sessions)
    expect(working[0].state).toBe('working')

    const unread = applyAgentTimelineSessionEventToSessions(working, event('timeline.turn', {turnId: 't1', status: 'completed'}), 'other-session')
    expect(unread).not.toBe(working)
    expect(unread[0].status).toBe('unread')
  })
})

describe('agent message queue', () => {
  const baseMessage: QueuedAgentMessage = {
    id: 'q1', text: '旧文字', attachments: [],
    parts: [{type: 'skill', name: 'my-skill', path: '/tmp/skill'}, {type: 'text', text: '旧文字'}],
  }

  it('replaces the text part without moving skill and attachments', () => {
    const message = {...baseMessage, parts: [...baseMessage.parts, {type: 'attachment' as const, attachmentId: 'a1'}]}
    const edited = queuedMessageWithText(message, '新文字')
    expect(edited.text).toBe('新文字')
    expect(edited.parts).toEqual([
      {type: 'skill', name: 'my-skill', path: '/tmp/skill'},
      {type: 'text', text: '新文字'},
      {type: 'attachment', attachmentId: 'a1'},
    ])
  })

  it('adds a text part when the message only had other parts', () => {
    const edited = queuedMessageWithText({...baseMessage, text: '', parts: [{type: 'attachment', attachmentId: 'a1'}]}, '补充')
    expect(edited.parts).toEqual([{type: 'attachment', attachmentId: 'a1'}, {type: 'text', text: '补充'}])
  })

  it('only sends the first queued message when a working turn becomes idle', () => {
    const queue = [baseMessage]
    expect(queuedMessageToSend('working', {state: 'idle', status: 'idle'}, queue)).toBe(baseMessage)
    expect(queuedMessageToSend('working', {state: 'idle', status: 'unread'}, queue)).toBe(baseMessage)
    expect(queuedMessageToSend('working', {state: 'idle', status: 'question'}, queue)).toBeUndefined()
    expect(queuedMessageToSend('working', {state: 'working', status: 'working'}, queue)).toBeUndefined()
    expect(queuedMessageToSend('idle', {state: 'idle', status: 'idle'}, queue)).toBeUndefined()
    expect(queuedMessageToSend('working', {state: 'idle', status: 'idle'}, [])).toBeUndefined()
  })

  it('attaches the first queued message after a tool completes while working', () => {
    const queue = [baseMessage]
    expect(queuedMessageToSteer({state: 'working', status: 'working'}, queue)).toBe(baseMessage)
    expect(queuedMessageToSteer({state: 'working', status: 'unread'}, queue)).toBe(baseMessage)
    expect(queuedMessageToSteer({state: 'working', status: 'question'}, queue)).toBeUndefined()
    expect(queuedMessageToSteer({state: 'idle', status: 'idle'}, queue)).toBeUndefined()
    expect(queuedMessageToSteer({state: 'working', status: 'working'}, [])).toBeUndefined()
  })
})

describe('agent permission modes', () => {
  it('按代理返回支持的权限模式与说明', () => {
    const claude = agentPermissionModeOptions('claude')
    expect(claude.map((option) => option.value)).toEqual(['bypass', 'approval', 'acceptEdits', 'plan', 'dontAsk', 'auto'])
    expect(claude.every((option) => option.label !== '' && option.description !== '')).toBe(true)
    const codex = agentPermissionModeOptions('codex')
    expect(codex.map((option) => option.value)).toEqual(['bypass', 'approval', 'readOnly'])
    expect(codex.find((option) => option.value === 'readOnly')?.label).toBe('只读分析')
  })

  it('返回模式标签并回退未知值', () => {
    expect(agentPermissionModeLabel('acceptEdits', 'claude')).toBe('自动接受编辑')
    expect(agentPermissionModeLabel('readOnly', 'codex')).toBe('只读分析')
    expect(agentPermissionModeLabel('unknown-mode')).toBe('unknown-mode')
    expect(agentPermissionModeLabel('')).toBe('')
  })

  it('拒绝未知或该代理不支持的模式值', () => {
    expect(normalizeAgentPermissionMode('acceptEdits', 'claude')).toBe('acceptEdits')
    expect(normalizeAgentPermissionMode('readOnly', 'codex')).toBe('readOnly')
    expect(normalizeAgentPermissionMode('readOnly', 'claude')).toBe('bypass')
    expect(normalizeAgentPermissionMode('acceptEdits', 'codex')).toBe('bypass')
    expect(normalizeAgentPermissionMode('unknown', 'claude')).toBe('bypass')
    expect(normalizeAgentPermissionMode(null, 'claude')).toBe('bypass')
  })

  it('会话状态支持新模式并忽略非法值', () => {
    let session = applyAgentSessionEvent(createAgentSessionRecord(baseSession), event('session.state', {state: 'idle', mode: 'acceptEdits'}))
    expect(session.mode).toBe('acceptEdits')
    session = applyAgentSessionEvent(session, event('session.state', {state: 'idle', mode: 'plan'}))
    expect(session.mode).toBe('plan')
    session = applyAgentSessionEvent(session, event('session.state', {state: 'idle', mode: 'invalid'}))
    expect(session.mode).toBe('bypass')

    const codex = applyAgentSessionEvent(createAgentSessionRecord({...baseSession, agent: 'codex'}), event('session.ready', {mode: 'readOnly'}))
    expect(codex.mode).toBe('readOnly')
    const invalidCodex = applyAgentSessionEvent(codex, event('session.state', {state: 'idle', mode: 'acceptEdits'}))
    expect(invalidCodex.mode).toBe('bypass')
  })
})

describe('agent session normalization and capability helpers', () => {
  it('normalizes plan and task snapshots and merges usage snapshots', () => {
    const plan = normalizeAgentPlan({steps: [{id: '1', text: '步骤', status: 'inProgress'}], explanation: '说明'})
    expect(plan?.steps?.[0]).toMatchObject({id: '1', status: 'in_progress'})
    expect(normalizeAgentPlan({steps: [], explanation: '', text: ''})).toBeUndefined()

    const tasks = normalizeTaskList([{id: ' t1 ', status: 'running', description: '后台任务'}, {id: ''}])
    expect(tasks).toEqual([expect.objectContaining({id: 't1', status: 'running', description: '后台任务'})])

    const goal = normalizeAgentGoal({objective: '目标', status: 'active', tokensUsed: 12})
    expect(goal).toMatchObject({objective: '目标', status: 'active', tokensUsed: 12})

    const usage = mergeAgentUsage(undefined, {source: 'claude', contextUsed: 20, contextMax: 100, costUsd: 0.5})
    expect(usage).toMatchObject({source: 'claude', contextUsed: 20, contextMax: 100, costUsd: 0.5})
    expect(usage?.contextPercentage).toBe(20)
    expect(mergeAgentUsage(usage, {reset: true, source: 'claude'})).toMatchObject({source: 'claude'})
    expect(mergeAgentUsage(usage, {reset: true})?.costUsd).toBeUndefined()
  })

  it('drives labels, commands, limits and feature flags from the agent catalog', () => {
    const catalog: AgentCatalog = {
      agents: [{
        id: 'gemini', displayName: 'Gemini', color: 'emerald', autoMenuId: 'auto.agent.gemini',
        permissionModes: [{value: 'safe', label: '安全', description: '只读'}],
        capabilities: {fork: true, compact: true},
        appCommands: [{name: 'clear', description: '清空', kind: 'command'}],
        handledCommands: ['clear'],
        limitKindLabels: {gemini: 'Gemini 限额'},
      }],
    }
    setAgentCatalogCache(catalog)
    expect(agentKindLabel('gemini')).toBe('Gemini')
    expect(agentPermissionModeOptions('gemini')).toEqual([{value: 'safe', label: '安全', description: '只读'}])
    expect(agentFeatureSupported('gemini', 'fork')).toBe(true)
    expect(agentFeatureSupported('gemini', 'rewindFiles')).toBe(false)
    expect(agentAppCommands('gemini').map((command) => command.name)).toEqual(['clear'])
    expect(agentHandlesAppCommand('gemini', 'clear')).toBe(true)
    expect(agentLimitLabel('gemini', {kind: 'gemini'})).toBe('Gemini 限额')
    expect(agentEffortSupported([{value: 'm', displayName: 'M', supportsEffort: true, effortLevels: [{value: 'high'}]}], 'm', 'high')).toBe(true)
  })
})
