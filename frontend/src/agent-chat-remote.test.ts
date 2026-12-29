import {describe, expect, it} from 'vitest'

import {createEmptyTimelineChatState, applyAgentTimelineEvent, resolveTimelineApproval, resolveTimelineQuestion, type AgentTimelinePage} from './agent-timeline'
import {createAgentChatStateFromTimeline} from './agent-timeline'

describe('agent timeline remote events', () => {
  it('applies user message and message deltas idempotently by sequence', () => {
    let state = createEmptyTimelineChatState('compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.turn', seq: 1,
      data: {turnId: 'user-1', status: 'running', startedAt: 1000, entry: {id: 'user-1', kind: 'user', text: '来自手机'}},
    }, 'compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.turn', seq: 1,
      data: {turnId: 'user-1', status: 'running', entry: {id: 'user-1', kind: 'user', text: '重复'}},
    }, 'compact')
    expect(state.items).toHaveLength(1)
    expect(state.items[0]).toMatchObject({id: 'user-1', kind: 'user', text: '来自手机'})

    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.message.delta', seq: 2,
      data: {turnId: 'user-1', messageId: 'm1', text: '回复'},
    }, 'compact')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.message.delta', seq: 2,
      data: {turnId: 'user-1', messageId: 'm1', text: '重复'},
    }, 'compact')
    expect(state.items.find((item) => item.id === 'm1')?.text).toBe('回复')
  })

  it('resolves approval and question entries and updates pending approvals', () => {
    const page: AgentTimelinePage = {
      view: 'compact', seq: 3, turns: [{
        id: 'turn-1', status: 'running', entries: [
          {id: 'a1', kind: 'approval', approval: {requestId: 'a1', kind: 'tool', title: 'Bash', options: ['allow-once']}},
          {id: 'q1', kind: 'question', questions: [{id: 'q', question: '选择？'}]},
        ],
      }],
    }
    let state = createAgentChatStateFromTimeline(page, 'compact')
    expect(state.pendingApprovals).toEqual(['a1', 'q1'])
    state = resolveTimelineApproval(state, 'a1', 'allow-once')
    expect(state.pendingApprovals).toEqual(['q1'])
    expect(state.items.find((item) => item.id === 'a1')).toMatchObject({decision: 'allow-once'})
    state = resolveTimelineQuestion(state, 'q1')
    expect(state.pendingApprovals).toEqual([])
    expect(state.items.find((item) => item.id === 'q1')).toMatchObject({submitted: true})
  })

  it('replaces detailed entries on timeline.entries and keeps step details', () => {
    let state = createEmptyTimelineChatState('detailed')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.entries', seq: 1,
      data: {turnId: 'turn-1', entries: [{id: 'tool-1', kind: 'tool', title: 'ls', status: 'success'}]},
    }, 'detailed')
    state = applyAgentTimelineEvent(state, {
      taskId: 'task-1', sessionId: 'session-1', agent: 'claude', type: 'timeline.detail', seq: 2,
      data: {turnId: 'turn-1', stepId: 'tool-1', kind: 'tool', tool: {itemId: 'tool-1', output: 'file.txt'}},
    }, 'detailed')
    expect(state.turns?.[0].entries?.[0].id).toBe('tool-1')
    expect(state.stepDetails?.['tool-1'].output).toBe('file.txt')
    expect(state.items[0].output).toBe('file.txt')
  })
})
