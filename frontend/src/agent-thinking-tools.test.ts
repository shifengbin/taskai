import {describe, expect, it} from 'vitest'
import type {AgentChatItem} from './agent-chat'
import {groupThinkingWithTools, toolExecutionSummary} from './agent-thinking-tools'

function tool(id: string, overrides: Partial<AgentChatItem> = {}): AgentChatItem {
  return {id, kind: 'tool', name: 'Bash', title: `命令 ${id}`, status: 'success', ...overrides}
}

describe('groupThinkingWithTools', () => {
  it('把思考和后续连续工具合并成一个条目', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '先检查目录'},
      tool('t1'), tool('t2'),
      {id: 'a1', kind: 'assistant', text: '完成'},
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['thinking-tools', 'item'])
    const group = entries[0]
    expect(group.kind === 'thinking-tools' && group.key).toBe('thinking-r1')
    expect(group.kind === 'thinking-tools' && group.tools.map((item) => item.id)).toEqual(['t1', 't2'])
  })

  it('思考后面没有工具时仍使用思考条目，工具列表为空', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '思考'},
      {id: 'a1', kind: 'assistant', text: '回答'},
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['thinking-tools', 'item'])
    const group = entries[0]
    expect(group.kind === 'thinking-tools' && group.tools).toEqual([])
  })

  it('空思考不生成卡片，后续多个工具合并为工具组', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '  '},
      tool('t1'), tool('t2'),
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['tool-group'])
    const group = entries[0]
    expect(group.kind === 'tool-group' && group.key).toBe('tool-group-t1')
    expect(group.kind === 'tool-group' && group.tools.map((item) => item.id)).toEqual(['t1', 't2'])
  })

  it('空思考后只有一个工具时保持普通条目', () => {
    const entries = groupThinkingWithTools([{id: 'r1', kind: 'reasoning', text: ''}, tool('t1')])
    expect(entries.map((entry) => entry.kind)).toEqual(['item'])
  })

  it('空思考且没有工具时不生成条目', () => {
    expect(groupThinkingWithTools([{id: 'r1', kind: 'reasoning', text: ''}])).toEqual([])
  })

  it('没有思考的连续工具合并为工具组，单个工具保持独立', () => {
    expect(groupThinkingWithTools([tool('t1'), tool('t2')]).map((entry) => entry.kind)).toEqual(['tool-group'])
    expect(groupThinkingWithTools([tool('t1')]).map((entry) => entry.kind)).toEqual(['item'])
  })

  it('消息会断开无思考的工具组', () => {
    const entries = groupThinkingWithTools([
      tool('t1'), tool('t2'),
      {id: 'a1', kind: 'assistant', text: '中间回答'},
      tool('t3'), tool('t4'),
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['tool-group', 'item', 'tool-group'])
  })

  it('消息会断开思考和工具，后续思考重新分组', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '第一次思考'},
      tool('t1'),
      {id: 'a1', kind: 'assistant', text: '中间回答'},
      {id: 'r2', kind: 'reasoning', text: '第二次思考'},
      tool('t2'), tool('t3'),
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['thinking-tools', 'item', 'thinking-tools'])
    const second = entries[2]
    expect(second.kind === 'thinking-tools' && second.key).toBe('thinking-r2')
  })

  it('空列表返回空数组', () => {
    expect(groupThinkingWithTools([])).toEqual([])
  })
})

describe('toolExecutionSummary', () => {
  it('优先显示 description', () => {
    expect(toolExecutionSummary(tool('t1', {input: {description: '查看项目目录'}, title: 'ls -la'}))).toBe('查看项目目录')
  })

  it('没有 description 时显示调用命令的前 30 个字符', () => {
    const title = 'npm run a-very-long-command-name-that-exceeds-thirty-characters'
    const summary = toolExecutionSummary(tool('t1', {title}))
    expect(summary).toBe(`${title.slice(0, 30)}…`)
  })

  it('没有 title 时使用 input.command', () => {
    expect(toolExecutionSummary(tool('t1', {title: undefined, input: {command: 'cat package.json'}}))).toBe('cat package.json')
  })
})
