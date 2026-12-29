import {afterEach, describe, expect, it} from 'vitest'
import {
  appendOptimisticUserMessage,
  applyAgentTimelineEvent,
  createAgentChatStateFromTimeline,
  createEmptyTimelineChatState,
  mergeTimelineStepPage,
  resolveTimelineApproval,
  resolveTimelineQuestion,
  timelineEntriesToViewEntries,
  timelineEntryToChatItem,
  timelineTurnsItems,
  type AgentCatalog,
  type AgentTimelinePage,
} from './agent-timeline'
import {agentAppCommands, agentFeatureSupported, agentKindLabel, agentLimitLabel, agentPermissionModeOptions} from './agent-chat'
import {setAgentCatalogCache} from './agent-capabilities'

afterEach(() => {
  setAgentCatalogCache(undefined)
})

function page(): AgentTimelinePage {
  return {
    view: 'compact',
    seq: 10,
    turns: [
      {
        id: 'turn-1',
        status: 'completed',
        startedAt: 1000,
        durationMs: 12000,
        entries: [
          {id: 'user-1', kind: 'user', text: '修复登录问题'},
          {id: 'a1', kind: 'assistant', text: '我先看看代码'},
          {id: 'q1', kind: 'question', questions: [{id: 'q1', question: '要继续吗？'}]},
          {id: 'a2', kind: 'assistant', text: '问题已修复', final: true},
        ],
        stepsSummary: {stepCount: 3, durationMs: 12000, failedCount: 1, latestStep: {stepId: 't3', kind: 'tool', title: 'go test', status: 'error'}},
        fileChanges: {fileCount: 1, additions: 12, deletions: 3},
      },
    ],
    state: {title: '会话标题', plan: {steps: [{id: '1', text: '步骤一', status: 'pending'}]}},
  }
}

describe('agent timeline state', () => {
  it('uses backend turns, summaries and files without client grouping', () => {
    const state = createAgentChatStateFromTimeline(page(), 'compact')
    expect(state.turns).toHaveLength(1)
    expect(state.turns?.[0].stepsSummary?.stepCount).toBe(3)
    expect(state.turns?.[0].fileChanges).toEqual({fileCount: 1, additions: 12, deletions: 3})
    expect(state.pendingApprovals).toEqual(['q1'])
    expect(state.items.map((item) => item.kind)).toEqual(['user', 'assistant', 'question', 'assistant'])
    expect(state.plan?.steps?.[0].text).toBe('步骤一')
    expect(state.timelineSeq).toBe(10)
  })

  it('applies timeline events, dedupe by seq and accumulates detail deltas', () => {
    let state = createEmptyTimelineChatState('compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.turn', seq: 1,
      data: {turnId: 't1', status: 'running', startedAt: 1000, entry: {id: 'u1', kind: 'user', text: '你好'}},
    }, 'compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.message.delta', seq: 2,
      data: {turnId: 't1', messageId: 'm1', text: '正在'},
    }, 'compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.message.delta', seq: 2,
      data: {turnId: 't1', messageId: 'm1', text: '重复'},
    }, 'compact')
    expect(state.turns?.[0].entries?.find((entry) => entry.id === 'm1')?.text).toBe('正在')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.summary', seq: 3,
      data: {turnId: 't1', stepsSummary: {stepCount: 2, status: 'running', latestStep: {stepId: 'r1', kind: 'reasoning', title: '思考', status: 'running'}}, fileChanges: {fileCount: 1, additions: 5, deletions: 1}},
    }, 'compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.detail', seq: 4,
      data: {turnId: 't1', stepId: 'r1', kind: 'reasoning', textDelta: '思考内容'},
    }, 'compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.detail', seq: 5,
      data: {turnId: 't1', stepId: 'tool-1', kind: 'tool', tool: {itemId: 'tool-1', outputDelta: '第一段', status: 'running'}},
    }, 'compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.detail', seq: 6,
      data: {turnId: 't1', stepId: 'tool-1', kind: 'tool', tool: {itemId: 'tool-1', outputDelta: '第二段'}, done: true},
    }, 'compact')
    expect(state.stepDetails?.r1.text).toBe('思考内容')
    expect(state.stepDetails?.['tool-1'].output).toBe('第一段第二段')
    expect(state.turns?.[0].stepsSummary?.stepCount).toBe(2)
    expect(state.turns?.[0].fileChanges?.additions).toBe(5)
  })

  it('optimistic messages and approval resolution update turns', () => {
    let state = createEmptyTimelineChatState('compact')
    state = appendOptimisticUserMessage(state, 'local-1', '本地消息', [])
    expect(state.turns?.[0].id).toBe('local-1')
    expect(state.items[0].text).toBe('本地消息')
    let withApproval = createAgentChatStateFromTimeline({
      view: 'compact', seq: 1, turns: [{id: 't1', entries: [{id: 'req-1', kind: 'approval', approval: {requestId: 'req-1', kind: 'tool', title: '允许执行', options: ['allow-once', 'deny']}}]}],
    }, 'compact')
    expect(withApproval.pendingApprovals).toEqual(['req-1'])
    withApproval = resolveTimelineApproval(withApproval, 'req-1', 'allow-once')
    expect(withApproval.pendingApprovals).toEqual([])
    const questionState = resolveTimelineQuestion(createAgentChatStateFromTimeline({
      view: 'compact', seq: 1, turns: [{id: 't1', entries: [{id: 'q1', kind: 'question', questions: [{id: 'q1', question: '?'}]}]}],
    }, 'compact'), 'q1')
    expect(questionState.pendingApprovals).toEqual([])
  })

  it('merges loaded step details into detailed view entries', () => {
    const entries = timelineEntriesToViewEntries([
      {id: 'g1', kind: 'thinking-tools', preview: '预览', stepIds: ['r1'], children: [{id: 'tool-1', kind: 'tool', title: '读文件', summary: '读文件', status: 'success'}]},
      {id: 'tool-2', kind: 'tool', title: '/repo/a.ts', filePath: '/repo/a.ts', fileChange: true, additions: 2, deletions: 1, status: 'success'},
    ], 'turn-1', {
      r1: {stepId: 'r1', kind: 'reasoning', text: '完整思考正文'},
      'tool-2': {stepId: 'tool-2', kind: 'tool', diff: '--- a/a.ts\n+++ b/a.ts\n-x\n+y'},
    })
    expect(entries[0].kind).toBe('thinking-tools')
    if (entries[0].kind === 'thinking-tools') {
      expect(entries[0].thinking.text).toBe('完整思考正文')
      expect(entries[0].tools[0].summary).toBe('读文件')
    }
    const item = timelineEntryToChatItem({id: 'tool-2', kind: 'tool', fileChange: true}, 'turn-1', {
      'tool-2': {stepId: 'tool-2', kind: 'tool', diff: '--- a/a.ts\n+++ b/a.ts\n-x\n+y', additions: 2, deletions: 1},
    })
    expect(item.detailLoaded).toBe(true)
    expect(item.diff).toContain('+++ b/a.ts')
    expect(timelineTurnsItems(page().turns).map((entry) => entry.kind)).toEqual(['user', 'assistant', 'question', 'assistant'])
  })
})

describe('agent capability helpers', () => {
  const catalog: AgentCatalog = {
    agents: [
      {
        id: 'gemini', displayName: 'Gemini', color: 'emerald',
        autoMenuId: 'auto.agent.gemini', commandNames: ['gemini'],
        permissionModes: [{value: 'safe', label: '安全模式', description: '只读'}],
        capabilities: {fork: true, compact: true, sideQuestion: false},
        appCommands: [{name: 'clear', description: '清空', kind: 'command'}],
        handledCommands: ['clear'],
        limitKindLabels: {gemini: 'Gemini 限额'},
      },
    ],
  }

  it('reads display, modes, commands and capabilities from backend catalog', () => {
    setAgentCatalogCache(catalog)
    expect(agentKindLabel('gemini')).toBe('Gemini')
    expect(agentPermissionModeOptions('gemini')).toEqual([{value: 'safe', label: '安全模式', description: '只读'}])
    expect(agentFeatureSupported('gemini', 'fork')).toBe(true)
    expect(agentFeatureSupported('gemini', 'rewindFiles')).toBe(false)
    expect(agentAppCommands('gemini').map((command) => command.name)).toEqual(['clear'])
    expect(agentLimitLabel('gemini', {kind: 'gemini'})).toBe('Gemini 限额')
  })

  it('does not guess built-in info without catalog and hides unknown capabilities with catalog', () => {
    setAgentCatalogCache(undefined)
    expect(agentKindLabel('codex')).toBe('codex')
    expect(agentKindLabel('')).toBe('未知代理')
    expect(agentPermissionModeOptions('claude')).toEqual([])
    expect(agentFeatureSupported('claude', 'fork')).toBe(false)
    setAgentCatalogCache({agents: [{...catalog.agents[0], capabilities: {}}]})
    expect(agentFeatureSupported('gemini', 'fork')).toBe(false)
    expect(agentKindLabel('unknown')).toBe('unknown')
  })
})

describe('timeline turn reconciliation by user message id', () => {
  const event = (type: string, data: any, seq: number) => ({
    taskId: 'task-1', sessionId: 'session-1', agent: 'codex', type, data, seq,
  })

  it('merges optimistic message into startup-notice turn and adopts server turn id', () => {
    let state = createEmptyTimelineChatState('compact')
    state = applyAgentTimelineEvent(state, event('timeline.entry', {
      turnId: 'turn-123', entry: {id: 'notice-1', kind: 'notice', notice: {kind: 'config-warning', text: '配置警告'}},
    }, 1), 'compact')
    state = appendOptimisticUserMessage(state, 'client-msg-1', '你好', [])
    state = applyAgentTimelineEvent(state, event('timeline.turn', {
      turnId: 'client-msg-1',
      status: 'running',
      entry: {id: 'client-msg-1', kind: 'user', text: '你好'},
      stepsSummary: {stepCount: 0, status: 'running'},
    }, 2), 'compact')
    expect(state.turns).toHaveLength(1)
    expect(state.turns?.[0].id).toBe('client-msg-1')
    expect(state.turns?.[0].entries?.filter((entry) => entry.kind === 'user')).toHaveLength(1)
    expect(state.turns?.[0].entries?.some((entry) => entry.id === 'notice-1')).toBe(true)
  })

  it('drops optimistic turn when turn/started creates a server turn id first', () => {
    let state = createEmptyTimelineChatState('compact')
    state = appendOptimisticUserMessage(state, 'client-msg-2', '继续', [])
    state = applyAgentTimelineEvent(state, event('timeline.turn', {
      turnId: 'codex-turn-1', status: 'running', stepsSummary: {stepCount: 0, status: 'running'},
    }, 1), 'compact')
    state = applyAgentTimelineEvent(state, event('timeline.turn', {
      turnId: 'codex-turn-1',
      status: 'running',
      entry: {id: 'client-msg-2', kind: 'user', text: '继续'},
      stepsSummary: {stepCount: 0, status: 'running'},
    }, 2), 'compact')
    expect(state.turns).toHaveLength(1)
    expect(state.turns?.[0].id).toBe('codex-turn-1')
    expect(state.turns?.[0].entries?.filter((entry) => entry.kind === 'user')).toHaveLength(1)
  })
})

describe('mergeTimelineStepPage', () => {
  it('replaces steps on the first page and prepends older steps on load more', () => {
    const first = mergeTimelineStepPage(
      [{id: 'stale', kind: 'reasoning'}],
      [{id: 's2', kind: 'reasoning'}, {id: 's3', kind: 'tool'}],
      '',
    )
    expect(first.map((step) => step.id)).toEqual(['s2', 's3'])
    const more = mergeTimelineStepPage(first, [{id: 's1', kind: 'reasoning'}], '1')
    expect(more.map((step) => step.id)).toEqual(['s1', 's2', 's3'])
  })
})
