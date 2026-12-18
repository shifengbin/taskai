import {describe, expect, it} from 'vitest'

import {applyAgentEvent, applyAgentReplay, createAgentChatState, type AgentEvent, type AgentChatItem} from './agent-chat'

function event(type: string, data: Record<string, unknown> = {}, seq?: number): AgentEvent {
  return {taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type, data, seq}
}

describe('agent remote replay and ownership events', () => {
  it('applies user.message idempotently and resolves approvals/questions', () => {
    let state = createAgentChatState()
    state = applyAgentEvent(state, event('user.message', {messageId: 'user-1', text: '来自手机', attachments: [{id: 'att-1', name: 'a.png', kind: 'image', size: 10}]}))
    expect(state.items[0]).toMatchObject({id: 'user-1', kind: 'user', text: '来自手机'})
    expect(state.items[0].attachments?.[0]).toMatchObject({id: 'att-1', name: 'a.png', copied: true})
    state = applyAgentEvent(state, event('user.message', {messageId: 'user-1', text: '更新后的文字'}))
    expect(state.items).toHaveLength(1)
    expect(state.items[0].text).toBe('更新后的文字')

    state = applyAgentEvent(state, event('approval.requested', {requestId: 'a1', kind: 'tool', title: 'Bash', options: ['allow-once']}))
    expect(state.pendingApprovals).toEqual(['a1'])
    state = applyAgentEvent(state, event('approval.resolved', {requestId: 'a1', decision: 'allow-once'}))
    expect(state.pendingApprovals).toEqual([])
    expect(state.items.find((item) => item.id === 'a1')).toMatchObject({decision: 'allow-once'})

    state = applyAgentEvent(state, event('question.requested', {requestId: 'q1', questions: [{id: 'q', question: '选择？'}]}))
    state = applyAgentEvent(state, event('question.answered', {requestId: 'q1'}))
    expect(state.pendingApprovals).toEqual([])
    expect(state.items.find((item) => item.id === 'q1')).toMatchObject({submitted: true})
  })

  it('merges history with replay without duplicating existing messages or reasoning', () => {
    const history: AgentChatItem[] = [
      {id: 'h-user-1', kind: 'user', text: '历史问题'},
      {id: 'h-reasoning-1', kind: 'reasoning', text: '历史思考'},
      {id: 'm1:0', kind: 'assistant', text: '历史回答'},
      {id: 'tool-1', kind: 'tool', name: 'shell', title: 'ls', status: 'success', output: 'done'},
    ]
    const events: AgentEvent[] = [
      event('user.message', {messageId: 'user-1', text: '历史问题'}, 1),
      event('reasoning.delta', {itemId: 'm1:0', text: '历史'}, 2),
      event('reasoning.completed', {itemId: 'uuid-1:0', text: '历史思考'}, 3),
      event('message.delta', {itemId: 'm1:0', text: '历史'}, 4),
      event('message.completed', {itemId: 'uuid-1:0', text: '历史回答'}, 5),
      event('tool.started', {itemId: 'tool-1', name: 'shell', title: 'ls', status: 'running'}, 6),
      event('tool.completed', {itemId: 'tool-1', name: 'shell', title: 'ls', status: 'success', output: 'done'}, 7),
      event('message.delta', {itemId: 'm2', text: '当前'}, 8),
      event('message.completed', {itemId: 'm2', text: '当前回复'}, 9),
      event('user.message', {messageId: 'user-2', text: '新问题'}, 10),
    ]
    const state = applyAgentReplay(history, events)
    expect(state.items.map((item) => [item.kind, item.text ?? item.output])).toEqual([
      ['user', '历史问题'],
      ['reasoning', '历史思考'],
      ['assistant', '历史回答'],
      ['tool', 'done'],
      ['assistant', '当前回复'],
      ['user', '新问题'],
    ])
  })

  it('tracks session status changes for remote resolution events', () => {
    const requested = applyAgentEvent(createAgentChatState(), event('question.requested', {requestId: 'q1', questions: []}))
    expect(requested.pendingApprovals).toEqual(['q1'])
  })
})
