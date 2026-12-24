import {describe, expect, it} from 'vitest'

import {
  agentStatusDotStatus,
  applyAgentEvent,
  applyAgentSessionEvent,
  applyAgentSessionEventToSessions,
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
