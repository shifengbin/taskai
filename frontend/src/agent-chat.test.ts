import {describe, expect, it} from 'vitest'

import {
  agentStatusDotStatus,
  agentPermissionModeLabel,
  agentPermissionModeOptions,
  normalizeAgentPermissionMode,
  applyAgentEvent,
  applyAgentReplay,
  replayAgentTasks,
  applyAgentSessionEvent,
  applyAgentSessionEventToSessions,
  replayAgentSessionState,
  resolveAgentElicitation,
  createAgentChatState,
  createAgentSessionRecord,
  queuedMessageToSend,
  queuedMessageToSteer,
  queuedMessageWithText,
  resolveAgentApproval,
  type AgentEvent,
  type AgentSessionInfo,
  type QueuedAgentMessage,
} from './agent-chat'
import {groupThinkingWithTools} from './agent-thinking-tools'

const baseSession: AgentSessionInfo = {
  id: 'session-1',
  taskId: 'task-1',
  agent: 'claude',
  state: 'idle',
  mode: 'bypass',
}

function event(type: string, data: Record<string, unknown> = {}): AgentEvent {
  return {taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type, data}
}

describe('agent chat reducer', () => {
  it('creates and appends assistant text deltas', () => {
    const reasoning = applyAgentEvent(createAgentChatState(), event('reasoning.delta', {itemId: 'same-id', text: '思考'}))
    const completed = applyAgentEvent(reasoning, event('message.completed', {itemId: 'same-id', text: '回复'}))
    expect(completed.items.map((item) => item.kind)).toEqual(['reasoning', 'assistant'])
    expect(completed.items[0].text).toBe('思考')
    const empty = applyAgentEvent(createAgentChatState(), event('reasoning.delta', {itemId: 'r1', text: ''}))
    expect(empty.items).toEqual([])
    const first = applyAgentEvent(createAgentChatState(), event('message.delta', {itemId: 'm1', text: '你'}))
    const second = applyAgentEvent(first, event('message.delta', {itemId: 'm1', text: '好'}))
    expect(second.items).toHaveLength(1)
    expect(second.items[0]).toMatchObject({id: 'm1', kind: 'assistant', text: '你好', streaming: true})
  })

  it('replaces streamed text with the completed message', () => {
    const streamed = applyAgentEvent(createAgentChatState(), event('message.delta', {itemId: 'm1', text: '你'}))
    const completed = applyAgentEvent(streamed, event('message.completed', {itemId: 'm1', text: '你好'}))
    expect(completed.items[0]).toMatchObject({text: '你好', streaming: false})
  })

  it('keeps unchanged items by reference when applying a delta', () => {
    const first = applyAgentEvent(createAgentChatState(), event('message.completed', {itemId: 'm1', text: '第一条'}))
    const second = applyAgentEvent(first, event('message.completed', {itemId: 'm2', text: '第二条'}))
    const streamed = applyAgentEvent(second, event('message.delta', {itemId: 'm2', text: '，继续'}))
    expect(streamed.items[0]).toBe(second.items[0])
    expect(streamed.items[1]).not.toBe(second.items[1])
    expect(streamed.items[1].text).toBe('第二条，继续')
  })

  it('reuses a streamed item when the completed event uses another id', () => {
    const streamed = applyAgentEvent(createAgentChatState(), event('message.delta', {itemId: 'stream-1', text: '你'}))
    const completed = applyAgentEvent(streamed, event('message.completed', {itemId: 'final-1', text: '你好'}))
    expect(completed.items).toHaveLength(1)
    expect(completed.items[0]).toMatchObject({id: 'stream-1', text: '你好', streaming: false})
  })

  it('updates tool cards through their lifecycle', () => {
    const started = applyAgentEvent(createAgentChatState(), event('tool.started', {itemId: 't1', name: 'command', title: 'ls'}))
    const updated = applyAgentEvent(started, event('tool.updated', {itemId: 't1', outputDelta: 'a\n'}))
    const completed = applyAgentEvent(updated, event('tool.completed', {itemId: 't1', status: 'completed', output: 'a\nb', exitCode: 0}))
    expect(completed.items[0]).toMatchObject({kind: 'tool', status: 'success', output: 'a\nb', exitCode: 0})
  })

  it('marks failed tools as errors', () => {
    const completed = applyAgentEvent(createAgentChatState(), event('tool.completed', {itemId: 't1', status: 'failed', output: 'boom'}))
    expect(completed.items[0]).toMatchObject({kind: 'tool', status: 'error', output: 'boom'})
  })

  it('keeps file diffs on tool cards', () => {
    const started = applyAgentEvent(createAgentChatState(), event('tool.started', {
      itemId: 'f1', name: 'file-change', title: 'a.txt', filePath: 'a.txt', additions: 1, deletions: 1,
      diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new',
    }))
    expect(started.items[0]).toMatchObject({kind: 'tool', filePath: 'a.txt', additions: 1, deletions: 1})
    expect(started.items[0].diff).toContain('+new')
  })

  it('updates file change cards from diff updates and resets zero counts', () => {
    const started = applyAgentEvent(createAgentChatState(), event('tool.started', {
      itemId: 'f1', name: 'file-change', title: 'old.txt', filePath: 'old.txt', additions: 3, deletions: 2,
      diff: '--- a/old.txt\n+++ b/old.txt\n@@ -1 +1 @@\n-a\n-b\n-c\n+x\n',
    }))
    const updated = applyAgentEvent(started, event('tool.updated', {
      itemId: 'f1', filePath: 'a.txt',
      diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new',
    }))
    expect(updated.items[0]).toMatchObject({filePath: 'a.txt', additions: 1, deletions: 1})
    expect(updated.items[0].diff).toContain('+new')

    const zeroed = applyAgentEvent(updated, event('tool.updated', {
      itemId: 'f1', filePath: 'a.txt',
      diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n unchanged',
    }))
    expect(zeroed.items[0]).toMatchObject({additions: 0, deletions: 0})
  })

  it('creates a file change card from an update when the card does not exist', () => {
    const updated = applyAgentEvent(createAgentChatState(), event('tool.updated', {
      itemId: 'f1', filePath: '/tmp/project/a.txt',
      diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n+extra',
    }))
    expect(updated.items).toHaveLength(1)
    expect(updated.items[0]).toMatchObject({
      id: 'f1', kind: 'tool', status: 'running', filePath: '/tmp/project/a.txt', additions: 2, deletions: 1,
    })
    expect(updated.items[0].diff).toContain('+extra')
  })

  it('updates multi-file change totals from the latest diff', () => {
    const started = applyAgentEvent(createAgentChatState(), event('tool.started', {
      itemId: 'f1', name: 'file-change', title: 'old.txt', filePath: 'old.txt', additions: 9, deletions: 9,
      diff: '--- a/old.txt\n+++ b/old.txt\n@@ -1 +1 @@\n-x\n',
    }))
    const updated = applyAgentEvent(started, event('tool.updated', {
      itemId: 'f1', filePath: 'a.txt',
      diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n--- a/b.txt\n+++ b/b.txt\n@@ -1 +1 @@\n-before\n+after',
    }))
    expect(updated.items[0]).toMatchObject({filePath: 'a.txt', additions: 2, deletions: 2})
    expect(updated.items[0].diff).toContain('b/b.txt')
  })

  it('tracks and resolves approvals', () => {
    const requested = applyAgentEvent(createAgentChatState(), event('approval.requested', {
      requestId: 'a1', kind: 'tool', title: 'Bash', options: ['allow-once'],
    }))
    expect(requested.pendingApprovals).toEqual(['a1'])
    const resolved = resolveAgentApproval(requested, 'a1', 'allow-once')
    expect(resolved.pendingApprovals).toEqual([])
    expect(resolved.items[0]).toMatchObject({kind: 'approval', decision: 'allow-once'})
  })

  it('adds errors as timeline items', () => {
    const state = applyAgentEvent(createAgentChatState(), event('error', {message: '启动失败'}))
    expect(state.items[0]).toMatchObject({kind: 'error', text: '启动失败'})
    expect(state.lastError).toBe('启动失败')
  })

  it('adds a model-switch hint for codex upstream gateway errors', () => {
    const state = applyAgentEvent(createAgentChatState(), {
      taskId: 'task-1', sessionId: 'session-1', agent: 'codex', type: 'error',
      data: {message: 'stream disconnected before completion: sub2: Upstream gateway error (HTTP 500)'},
    })
    expect(state.items[0].text).toContain('上游模型网关')
    expect(state.items[0].text).toContain('会话标题栏')
  })
})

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
    expect(updated.models?.[0].effortLevels).toEqual(models[0].effortLevels)

    const cleared = applyAgentSessionEvent(updated, event('commands.updated', {effort: ''}))
    expect(cleared.effort).toBe('')
  })

  it('maps working and exited states to statuses', () => {
    const session = createAgentSessionRecord(baseSession)
    expect(applyAgentSessionEvent(session, event('turn.started')).status).toBe('working')
    expect(applyAgentSessionEvent(session, event('exited', {reason: 'closed'})).status).toBe('error')
  })

  it('marks a session as waiting for an answer and maps it to the purple dot', () => {
    const session = createAgentSessionRecord(baseSession)
    const waiting = applyAgentSessionEvent(session, event('question.requested', {requestId: 'q1', questions: []}))
    expect(waiting.status).toBe('question')
    expect(agentStatusDotStatus(waiting.status)).toBe('unread')
  })

  it('keeps working while a completed turn still has attached messages queued', () => {
    const session = createAgentSessionRecord({...baseSession, state: 'working'})
    const completed = applyAgentSessionEvent(session, event('turn.completed', {queued: true}))
    expect(completed).toMatchObject({state: 'working', status: 'working'})
    const finished = applyAgentSessionEvent(completed, event('turn.completed'))
    expect(finished).toMatchObject({state: 'idle', status: 'idle'})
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
    const next = applyAgentSessionEventToSessions(sessions, event('message.delta', {itemId: 'm1', text: '你'}), 'session-1')
    expect(next).toBe(sessions)
  })

  it('updates sessions on state events and marks unselected completions unread', () => {
    const sessions = [createAgentSessionRecord(baseSession)]
    const working = applyAgentSessionEventToSessions(sessions, event('session.state', {state: 'working'}), 'session-1')
    expect(working).not.toBe(sessions)
    expect(working[0].state).toBe('working')

    const unread = applyAgentSessionEventToSessions(working, event('turn.completed'), 'other-session')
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

describe('agent chat user message event', () => {
  it('保留图片附件预览和原生定位标识', () => {
    const initial = applyAgentEvent(createAgentChatState(), event('user.message', {
      messageId: 'user-1',
      text: '看图',
      nativeRef: 'native-1',
      attachments: [{id: 'img1', name: '图.png', kind: 'image', size: 10, previewDataUrl: 'data:image/png;base64,abc'}],
    }))
    const item = initial.items[0]
    expect(item.nativeRef).toBe('native-1')
    expect(item.attachments?.[0]).toMatchObject({id: 'img1', kind: 'image', previewDataUrl: 'data:image/png;base64,abc'})

    const replay = applyAgentEvent(initial, event('user.message', {
      messageId: 'user-1',
      text: '看图',
      attachments: [{id: 'img1', name: '图.png', kind: 'image', size: 10}],
    }))
    expect(replay.items[0].nativeRef).toBe('native-1')
    expect(replay.items[0].attachments?.[0].previewDataUrl).toBe('data:image/png;base64,abc')
  })
})

describe('模型请求失败重试状态', () => {
  it('记录模型请求失败重试状态并在恢复输出后清除', () => {
    const retrying = applyAgentEvent(createAgentChatState(), event('request.error', {
      message: '502 upstream_error', attempt: 2, maxRetries: 9, retrying: true,
    }))
    expect(retrying.requestError).toEqual({message: '502 upstream_error', attempt: 2, maxRetries: 9, retrying: true})

    const recovered = applyAgentEvent(retrying, event('message.delta', {itemId: 'm1', text: '好的'}))
    expect(recovered.requestError).toBeUndefined()
    expect(recovered.items[0].text).toBe('好的')

    const beforeTurnEnd = applyAgentEvent(createAgentChatState(), event('request.error', {message: '失败', retrying: false}))
    expect(beforeTurnEnd.requestError?.message).toBe('失败')
    const ended = applyAgentEvent(beforeTurnEnd, event('turn.completed', {status: 'failed'}))
    expect(ended.requestError).toBeUndefined()
  })
})

describe('agent chat compaction reducer', () => {
  it('追踪压缩进行状态并在边界追加提示，相邻重复边界合并', () => {
    let state = createAgentChatState()
    state = applyAgentEvent(state, event('compaction.state', {state: 'started'}))
    expect(state.compacting).toBe(true)
    state = applyAgentEvent(state, event('compaction.state', {state: 'idle'}))
    expect(state.compacting).toBe(false)
    expect(state.items).toHaveLength(0)
    state = applyAgentEvent(state, event('compaction.state', {state: 'completed', trigger: 'auto', preTokens: 1234}))
    expect(state.compacting).toBe(false)
    expect(state.items).toHaveLength(1)
    expect(state.items[0]).toMatchObject({kind: 'compaction', compaction: {state: 'completed', trigger: 'auto', preTokens: 1234}})
    const repeated = applyAgentEvent(state, event('compaction.state', {state: 'completed', trigger: 'auto', preTokens: 1234}))
    expect(repeated.items).toHaveLength(1)
    const different = applyAgentEvent(state, event('compaction.state', {state: 'completed', trigger: 'manual'}))
    expect(different.items).toHaveLength(2)
  })

  it('压缩失败清除进行状态并追加失败条目', () => {
    let state = applyAgentEvent(createAgentChatState(), event('compaction.state', {state: 'started'}))
    state = applyAgentEvent(state, event('compaction.state', {state: 'failed', error: '摘要失败'}))
    expect(state.compacting).toBe(false)
    expect(state.items[0]).toMatchObject({kind: 'compaction', compaction: {state: 'failed', error: '摘要失败'}})
  })

  it('忽略未知压缩状态', () => {
    const state = createAgentChatState()
    expect(applyAgentEvent(state, event('compaction.state', {state: 'unknown'}))).toBe(state)
  })
})

describe('agent chat tool images', () => {
  it('工具更新和完成保留图片与省略数量', () => {
    let state = applyAgentEvent(createAgentChatState(), event('tool.started', {itemId: 't1', name: 'mcp', title: 'demo'}))
    state = applyAgentEvent(state, event('tool.updated', {itemId: 't1', images: [{dataUrl: 'data:image/png;base64,abc', name: 'a.png'}]}))
    state = applyAgentEvent(state, event('tool.completed', {itemId: 't1', status: 'completed', output: 'ok', imagesOmitted: 1}))
    expect(state.items[0].images).toEqual([{dataUrl: 'data:image/png;base64,abc', name: 'a.png'}])
    expect(state.items[0].imagesOmitted).toBe(1)
  })

  it('error 状态映射为工具失败并保留错误说明', () => {
    let state = applyAgentEvent(createAgentChatState(), event('tool.started', {itemId: 'mcp-1', name: 'mcp', title: 'demo.search'}))
    state = applyAgentEvent(state, event('tool.completed', {itemId: 'mcp-1', status: 'error', error: '连接失败'}))
    expect(state.items[0]).toMatchObject({status: 'error', error: '连接失败'})
  })
})

describe('codex reasoning streams', () => {
  it('摘要和正文作为连续思考条目合并展示', () => {
    let state = createAgentChatState()
    state = applyAgentEvent(state, event('reasoning.delta', {itemId: 'r1:summary', text: '概要'}))
    state = applyAgentEvent(state, event('reasoning.completed', {itemId: 'r1:summary', text: '概要'}))
    state = applyAgentEvent(state, event('reasoning.delta', {itemId: 'r1:content', text: '原始'}))
    state = applyAgentEvent(state, event('reasoning.completed', {itemId: 'r1:content', text: '原始'}))
    expect(state.items.map((item) => item.kind)).toEqual(['reasoning', 'reasoning'])
    const entries = groupThinkingWithTools(state.items)
    expect(entries).toHaveLength(1)
    expect(entries[0].kind === 'thinking-tools' && entries[0].thinking.text).toBe('概要\n\n原始')
  })
})

describe('agent usage reducer', () => {
  it('部分合并用量字段并在 reset 时清空累计与上下文数据', () => {
    let session = createAgentSessionRecord(baseSession)
    session = applyAgentSessionEvent(session, event('usage.updated', {
      source: 'claude', contextUsed: 42000, contextMax: 200000, contextPercentage: 21,
      categories: [{name: 'Messages', tokens: 30000}],
      limits: [{kind: 'claude', scope: 'claude', usedPercent: 50, resetsAt: 1798000000, status: 'allowed'}],
    }))
    expect(session.usage).toMatchObject({
      contextUsed: 42000, contextMax: 200000, contextPercentage: 21,
      categories: [{name: 'Messages', tokens: 30000}],
    })
    session = applyAgentSessionEvent(session, event('usage.updated', {
      source: 'claude', last: {inputTokens: 120, outputTokens: 30},
      costUsd: 0.0123, modelUsage: {'claude-sonnet': {inputTokens: 120, costUsd: 0.0123}}, turns: 2, durationMs: 1500,
    }))
    expect(session.usage).toMatchObject({
      contextUsed: 42000, last: {inputTokens: 120, outputTokens: 30},
      costUsd: 0.0123, turns: 2, durationMs: 1500,
    })
    session = applyAgentSessionEvent(session, event('usage.updated', {
      source: 'codex', limits: [{kind: 'codex', scope: 'primary', usedPercent: 35}, {kind: 'codex', scope: 'secondary', usedPercent: 10}],
    }))
    expect(session.usage?.limits).toHaveLength(3)
    session = applyAgentSessionEvent(session, event('usage.updated', {
      source: 'codex', limits: [{kind: 'codex', scope: 'primary', usedPercent: 80}],
    }))
    expect(session.usage?.limits?.find((limit) => limit.kind === 'codex' && limit.scope === 'primary')?.usedPercent).toBe(80)
    expect(session.usage?.limits?.find((limit) => limit.kind === 'codex' && limit.scope === 'secondary')?.usedPercent).toBe(10)

    const unchanged = applyAgentSessionEvent(session, event('usage.updated', {source: 'claude', reset: true}))
    expect(unchanged.usage?.costUsd).toBeUndefined()
    expect(unchanged.usage?.contextUsed).toBeUndefined()
    expect(unchanged.usage?.last).toBeUndefined()
    expect(unchanged.usage?.limits).toHaveLength(3)
  })

  it('根据已用和上限推导缺失的上下文百分比', () => {
    let session = createAgentSessionRecord(baseSession)
    session = applyAgentSessionEvent(session, event('usage.updated', {source: 'codex', contextUsed: 1200, contextMax: 200000}))
    expect(session.usage?.contextPercentage).toBeCloseTo(0.6)
  })

  it('忽略无效用量负载', () => {
    const session = createAgentSessionRecord(baseSession)
    expect(applyAgentSessionEvent(session, event('usage.updated', null as unknown as Record<string, unknown>))).toBe(session)
  })
})

describe('agent notice reducer', () => {
  it('追加提示卡片并合并相邻同 key 提示', () => {
    let state = createAgentChatState()
    state = applyAgentEvent(state, event('notice', {kind: 'model-rerouted', level: 'warning', text: '模型切换', details: '原因', key: 'model:1'}))
    state = applyAgentEvent(state, event('notice', {kind: 'model-rerouted', level: 'warning', text: '模型已切换为 B', details: '原因2', key: 'model:1'}))
    expect(state.items).toHaveLength(1)
    expect(state.items[0]).toMatchObject({kind: 'notice', notice: {text: '模型已切换为 B', details: '原因2'}})
    state = applyAgentEvent(state, event('notice', {kind: 'rate-limit', level: 'error', text: '限额已用尽', key: 'rate:1'}))
    expect(state.items).toHaveLength(2)
    expect(state.items[1]).toMatchObject({kind: 'notice', notice: {level: 'error', text: '限额已用尽'}})
    state = applyAgentEvent(state, event('notice', {kind: 'config-warning', text: '  ', key: 'empty'}))
    expect(state.items).toHaveLength(2)
  })
})

describe('agent plan reducer', () => {
  it('plan.updated 全量替换并清空空快照', () => {
    let state = createAgentChatState()
    state = applyAgentEvent(state, event('plan.updated', {
      steps: [{id: 's1', text: '第一步', status: 'pending'}, {id: 's2', text: '第二步', status: 'in_progress'}],
      explanation: '说明',
    }))
    expect(state.plan?.steps).toHaveLength(2)
    expect(state.plan?.explanation).toBe('说明')
    state = applyAgentEvent(state, event('plan.updated', {
      steps: [{id: 's1', text: '第一步', status: 'completed'}],
    }))
    expect(state.plan?.steps).toEqual([{id: 's1', text: '第一步', status: 'completed'}])
    expect(state.plan?.explanation).toBeUndefined()
    state = applyAgentEvent(state, event('plan.updated', {steps: [], text: '  '}))
    expect(state.plan).toBeUndefined()
  })

  it('回放事件恢复最后一个计划快照', () => {
    const state = applyAgentReplay([], [
      event('plan.updated', {steps: [{id: 's1', text: '旧步骤', status: 'pending'}]}),
      event('plan.updated', {steps: [{id: 's1', text: '新步骤', status: 'completed'}], explanation: '最新'}),
    ])
    expect(state.plan).toEqual({steps: [{id: 's1', text: '新步骤', status: 'completed'}], explanation: '最新', text: undefined, draft: false})
  })

  it('忽略非法计划负载', () => {
    const state = createAgentChatState()
    expect(applyAgentEvent(state, event('plan.updated', null as unknown as Record<string, unknown>)).plan).toBeUndefined()
  })
})

describe('agent task reducer', () => {
  it('task.updated 替换任务快照并在重置时清理已结束任务', () => {
    let session = createAgentSessionRecord(baseSession)
    session = applyAgentSessionEvent(session, event('task.updated', {tasks: [
      {id: 't1', description: '构建', status: 'running', stoppable: true},
      {id: 't2', description: '已完成任务', status: 'completed'},
      {id: 't3', description: '失败任务', status: 'failed'},
      {id: 't4', description: '已停止任务', status: 'stopped'},
    ]}))
    expect(session.tasks?.map((task) => task.id)).toEqual(['t1', 't2', 't3', 't4'])
    session = applyAgentSessionEvent(session, event('task.updated', {tasks: [
      {id: 't1', description: '构建2', status: 'running', stoppable: true},
    ]}))
    expect(session.tasks?.map((task) => task.id)).toEqual(['t1'])
    session = applyAgentSessionEvent(session, event('task.updated', {tasks: [
      {id: 't1', description: '构建', status: 'running', stoppable: true},
      {id: 't2', status: 'completed'},
      {id: 't3', status: 'failed'},
      {id: 't4', status: 'stopped'},
    ]}))
    session = applyAgentSessionEvent(session, event('usage.updated', {reset: true}))
    expect(session.tasks?.map((task) => task.id)).toEqual(['t1'])
  })

  it('replayAgentTasks 回放最后一个任务快照', () => {
    const tasks = replayAgentTasks([
      event('task.updated', {tasks: [{id: 't1', description: '旧', status: 'running', stoppable: true}]}),
      event('task.updated', {tasks: [{id: 't1', description: '新', status: 'completed'}]}),
    ])
    expect(tasks).toEqual([expect.objectContaining({id: 't1', description: '新', status: 'completed'})])
    expect(replayAgentTasks([
      event('task.updated', {tasks: [{id: 't1', status: 'running'}, {id: 't2', status: 'completed'}]}),
      event('usage.updated', {reset: true}),
    ])).toEqual([expect.objectContaining({id: 't1', status: 'running'})])
  })
})

describe('agent task notification dedupe', () => {
  const textNotification = '<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>\n<summary>构建完成</summary>\n</task-notification>'
  it('结构化通知先到，文本通知不再重复展示', () => {
    let state = applyAgentEvent(createAgentChatState(), event('notice', {
      kind: 'task-notification', level: 'info', text: '构建完成', taskId: 't1', status: 'completed', key: 'task-notification:t1:completed',
    }))
    expect(state.items).toHaveLength(1)
    const next = applyAgentEvent(state, event('user.message', {messageId: 'u1', text: textNotification}))
    expect(next.items).toHaveLength(1)
  })

  it('文本通知先到，结构化通知不再重复展示', () => {
    let state = applyAgentEvent(createAgentChatState(), event('user.message', {messageId: 'u1', text: textNotification}))
    expect(state.items).toHaveLength(1)
    const next = applyAgentEvent(state, event('notice', {
      kind: 'task-notification', level: 'info', text: '构建完成', taskId: 't1', status: 'completed', key: 'task-notification:t1:completed',
    }))
    expect(next.items).toHaveLength(1)
  })

  it('不同任务或状态的通知不合并', () => {
    let state = applyAgentEvent(createAgentChatState(), event('notice', {
      kind: 'task-notification', level: 'info', text: '构建完成', taskId: 't1', status: 'completed', key: 'task-notification:t1:completed',
    }))
    state = applyAgentEvent(state, event('user.message', {messageId: 'u1', text: '<task-notification>\n<task-id>t2</task-id>\n<status>completed</status>\n</task-notification>'}))
    expect(state.items).toHaveLength(2)
    state = applyAgentEvent(state, event('user.message', {messageId: 'u2', text: '<task-notification>\n<task-id>t1</task-id>\n<status>failed</status>\n</task-notification>'}))
    expect(state.items).toHaveLength(3)
  })

  it('结构化任务通知更新对应父工具状态', () => {
    let state = applyAgentEvent(createAgentChatState(), event('tool.started', {itemId: 'agent-1', name: 'Agent', title: '探索代码'}))
    state = applyAgentEvent(state, event('notice', {
      kind: 'task-notification', level: 'error', text: '失败', taskId: 't1', status: 'failed', toolUseId: 'agent-1', key: 'task-notification:t1:failed',
    }))
    expect(state.items[0].status).toBe('error')
  })
})

describe('agent subagent routing', () => {
  it('按 parentToolUseId 把子代理消息路由到父工具条目', () => {
    let state = applyAgentEvent(createAgentChatState(), event('tool.started', {itemId: 'agent-1', name: 'Agent', title: '探索代码'}))
    state = applyAgentEvent(state, event('message.delta', {itemId: 'sub-1', text: '子代理', parentToolUseId: 'agent-1'}))
    state = applyAgentEvent(state, event('message.completed', {itemId: 'sub-1', text: '子代理回复', parentToolUseId: 'agent-1'}))
    state = applyAgentEvent(state, event('reasoning.completed', {itemId: 'sub-2', text: '子代理思考', parentToolUseId: 'agent-1'}))
    state = applyAgentEvent(state, event('tool.started', {itemId: 'sub-tool', name: 'Bash', title: 'ls', parentToolUseId: 'agent-1'}))
    state = applyAgentEvent(state, event('tool.completed', {itemId: 'sub-tool', status: 'completed', output: 'ok', parentToolUseId: 'agent-1'}))
    expect(state.items).toHaveLength(1)
    const parent = state.items[0]
    expect(parent.subagentItems?.map((item) => item.id)).toEqual(['sub-1', 'sub-2', 'sub-tool'])
    expect(parent.subagentItems?.find((item) => item.id === 'sub-1')?.text).toBe('子代理回复')
    expect(parent.subagentItems?.find((item) => item.id === 'sub-tool')?.output).toBe('ok')
  })

  it('缺少父工具时创建虚拟子代理容器', () => {
    let state = applyAgentEvent(createAgentChatState(), event('message.completed', {itemId: 'fork-sub', text: '技能输出', parentToolUseId: 'forked-command-skill-a'}))
    expect(state.items).toHaveLength(1)
    expect(state.items[0]).toMatchObject({id: 'forked-command-skill-a', kind: 'tool', name: 'subagent', title: '子代理技能'})
    expect(state.items[0].subagentItems?.[0].text).toBe('技能输出')
    state = applyAgentEvent(state, event('notice', {
      kind: 'task-notification', level: 'info', text: '完成', taskId: 't1', status: 'completed', toolUseId: 'forked-command-skill-a', key: 'task-notification:t1:completed',
    }))
    expect(state.items[0].status).toBe('success')
  })

  it('限制每个父工具的子代理过程数量', () => {
    let state = applyAgentEvent(createAgentChatState(), event('tool.started', {itemId: 'agent-1', name: 'Agent', title: '探索'}))
    for (let index = 0; index < 205; index += 1) {
      state = applyAgentEvent(state, event('message.completed', {itemId: `sub-${index}`, text: `片段 ${index}`, parentToolUseId: 'agent-1'}))
    }
    const nested = state.items[0].subagentItems ?? []
    expect(nested).toHaveLength(201)
    expect(nested[0].text).toContain('已省略较早的记录')
    expect(nested[nested.length - 1].text).toBe('片段 204')
  })
})

describe('agent tool duration and status', () => {
  it('tool.updated 合并耗时且 interrupted 状态映射为 stopped', () => {
    let state = applyAgentEvent(createAgentChatState(), event('tool.started', {itemId: 't1', name: 'subagent', title: '创建子代理'}))
    state = applyAgentEvent(state, event('tool.updated', {itemId: 't1', durationMs: 1500}))
    expect(state.items[0].durationMs).toBe(1500)
    state = applyAgentEvent(state, event('tool.completed', {itemId: 't1', status: 'interrupted'}))
    expect(state.items[0].status).toBe('stopped')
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
    expect(agentPermissionModeLabel('')).toBe('跳过权限')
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

  it('模式切换失败后由 session.state 恢复原模式', () => {
    const optimistic = {...createAgentSessionRecord(baseSession), mode: 'acceptEdits' as const}
    const restored = applyAgentSessionEvent(optimistic, event('session.state', {state: 'idle', mode: 'approval'}))
    expect(restored.mode).toBe('approval')
  })
})

describe('agent approval details and permission denied notice', () => {
  it('approval.requested 保留详情与 allowSession 标记', () => {
    const state = applyAgentEvent(createAgentChatState(), event('approval.requested', {
      requestId: 'req-1', kind: 'plan', title: '计划审批', options: ['plan-approve-auto', 'plan-approve-manual', 'plan-continue'],
      allowSession: false, plan: '# 计划\n- 步骤', blockedPath: '/work/a.go', decisionReason: '需要审批',
      agentId: 'agent-1', toolUseId: 'tool-1', cwd: '/work',
      commandActions: [{type: 'unknown', command: 'ls'}],
      approvalKind: 'command', grantRoot: '/work', permissions: {network: {enabled: true}},
      execPolicyAmendment: ['ls'], networkPolicyAmendments: [{action: 'allow', host: 'example.com'}],
    }))
    expect(state.items[0].request).toMatchObject({
      requestId: 'req-1', kind: 'plan', allowSession: false, plan: '# 计划\n- 步骤',
      blockedPath: '/work/a.go', decisionReason: '需要审批', agentId: 'agent-1', toolUseId: 'tool-1',
      cwd: '/work', approvalKind: 'command', grantRoot: '/work', execPolicyAmendment: ['ls'],
    })
    expect(state.items[0].request?.commandActions).toEqual([{type: 'unknown', command: 'ls'}])
    expect(state.items[0].request?.permissions).toEqual({network: {enabled: true}})
    expect(state.items[0].request?.networkPolicyAmendments).toEqual([{action: 'allow', host: 'example.com'}])
  })

  it('permission_denied 提示作为普通提示卡片记录且不影响错误状态', () => {
    const state = applyAgentEvent(createAgentChatState(), event('notice', {
      kind: 'permission-denied', level: 'warning', text: '权限被拒绝：Bash',
      details: '原因：deny 规则\n决定来源：rule', key: 'permission-denied:tool-1:rule', toolUseId: 'tool-1',
    }))
    expect(state.items).toHaveLength(1)
    expect(state.items[0]).toMatchObject({
      kind: 'notice',
      notice: {kind: 'permission-denied', text: '权限被拒绝：Bash', details: '原因：deny 规则\n决定来源：rule', toolUseId: 'tool-1'},
    })
    expect(state.lastError).toBeUndefined()
    expect(state.items.some((item) => item.kind === 'error')).toBe(false)
  })

  it('permission_denied 缺失详情时仍记录兜底提示', () => {
    const state = applyAgentEvent(createAgentChatState(), event('notice', {
      kind: 'permission-denied', level: 'warning', text: '权限被拒绝',
    }))
    expect(state.items[0]).toMatchObject({kind: 'notice', notice: {kind: 'permission-denied', text: '权限被拒绝', details: undefined}})
  })
})

describe('agent mcp goal and elicitation reducers', () => {
  it('mcp.updated 更新服务列表并忽略非法条目', () => {
    const session = applyAgentSessionEvent(createAgentSessionRecord(baseSession), event('mcp.updated', {
      servers: [
        {name: 'fs', status: 'connected', authStatus: 'oAuth', toolCount: 2, url: 'https://fs.example'},
        {name: '', status: 'connected'},
        {name: 'bad', status: 'failed', error: '连接失败'},
        'invalid',
      ],
    }))
    expect(session.mcpServers).toEqual([
      {name: 'fs', status: 'connected', authStatus: 'oAuth', toolCount: 2, error: undefined, url: 'https://fs.example'},
      {name: 'bad', status: 'failed', authStatus: undefined, toolCount: undefined, error: '连接失败', url: undefined},
    ])
  })

  it('goal.updated 设置和清除会话目标', () => {
    let session = applyAgentSessionEvent(createAgentSessionRecord({...baseSession, agent: 'codex'}), event('goal.updated', {
      goal: {threadId: 't1', objective: '完成重构', status: 'active', tokensUsed: 120, tokenBudget: 5000, timeUsedSeconds: 65},
    }))
    expect(session.goal).toMatchObject({objective: '完成重构', status: 'active', tokensUsed: 120, tokenBudget: 5000, timeUsedSeconds: 65})
    session = applyAgentSessionEvent(session, event('goal.updated', {}))
    expect(session.goal).toBeUndefined()
  })

  it('replayAgentSessionState 恢复最后一条 MCP 与目标事件', () => {
    const replayed = replayAgentSessionState([
      event('mcp.updated', {servers: [{name: 'old', status: 'connected'}]}),
      event('mcp.updated', {servers: [{name: 'new', status: 'failed', error: 'x'}]}),
      event('goal.updated', {goal: {objective: '目标', status: 'paused'}}),
      event('goal.updated', {}),
      event('goal.updated', {goal: {objective: '最新目标', status: 'active'}}),
    ])
    expect(replayed.mcpServers).toEqual([{name: 'new', status: 'failed', authStatus: undefined, toolCount: undefined, error: 'x', url: undefined}])
    expect(replayed.goal).toMatchObject({objective: '最新目标', status: 'active'})
  })

  it('elicitation.requested 规范化表单与 URL 授权并维护待处理状态', () => {
    let state = applyAgentEvent(createAgentChatState(), event('elicitation.requested', {
      requestId: 'el-1', serverName: 'demo', message: '请填写', mode: 'form',
      schema: {fields: [
        {name: 'name', title: '名称', type: 'string', required: true},
        {name: 'env', type: 'enum', options: [{value: 'dev', label: '开发'}, {value: 'prod', label: '生产'}]},
        {name: 'bad', type: 'unknown'},
      ]},
    }))
    expect(state.pendingApprovals).toEqual(['el-1'])
    expect(state.items[0].kind).toBe('elicitation')
    expect(state.items[0].elicitation).toMatchObject({
      requestId: 'el-1', mode: 'form', serverName: 'demo',
      schema: {fields: [
        expect.objectContaining({name: 'name', title: '名称', type: 'string', required: true}),
        expect.objectContaining({name: 'env', type: 'enum', required: false, options: [{value: 'dev', label: '开发'}, {value: 'prod', label: '生产'}]}),
      ]},
    })

    state = applyAgentEvent(state, event('elicitation.requested', {
      requestId: 'el-2', mode: 'url', message: '浏览器授权', url: 'https://example.com/auth', elicitationId: 'auth-1',
    }))
    expect(state.items[1].elicitation).toMatchObject({mode: 'url', url: 'https://example.com/auth', elicitationId: 'auth-1'})
    expect(state.pendingApprovals).toEqual(['el-1', 'el-2'])

    const ignored = applyAgentEvent(state, event('elicitation.requested', {requestId: '', mode: 'form'}))
    expect(ignored).toBe(state)
    const unsupported = applyAgentEvent(state, event('elicitation.requested', {
      requestId: 'el-3', mode: 'openai/form', message: '不支持', schema: {fields: []},
    }))
    expect(unsupported.items[2].elicitation).toMatchObject({mode: 'unsupported'})

    const resolved = applyAgentEvent(state, event('elicitation.resolved', {requestId: 'el-1', action: 'accept'}))
    expect(resolved.pendingApprovals).toEqual(['el-2'])
    expect(resolved.items[0]).toMatchObject({decision: 'accept', submitted: true})
    expect(resolveAgentElicitation(resolved, 'el-2', 'decline').pendingApprovals).toEqual([])
  })

  it('会话状态在授权请求时进入等待回答并在处理后恢复', () => {
    let session = createAgentSessionRecord(baseSession)
    session = applyAgentSessionEvent(session, event('elicitation.requested', {}))
    expect(session.status).toBe('question')
    session = applyAgentSessionEvent(session, event('elicitation.resolved', {requestId: 'el-1', action: 'cancel'}))
    expect(session.status).toBe('idle')
  })
})
