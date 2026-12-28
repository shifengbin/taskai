import {describe, expect, it} from 'vitest'
import type {AgentChatItem} from './agent-chat'
import {groupCompactAgentActivity, groupThinkingWithTools, toolExecutionSummary} from './agent-thinking-tools'

function tool(id: string, overrides: Partial<AgentChatItem> = {}): AgentChatItem {
  return {id, kind: 'tool', name: 'Bash', title: `命令 ${id}`, status: 'success', ...overrides}
}

function fileTool(id: string, overrides: Partial<AgentChatItem> = {}): AgentChatItem {
  return tool(id, {
    name: 'file-change', title: `${id}.ts`, filePath: `${id}.ts`, additions: 1, deletions: 1,
    diff: `--- a/${id}.ts\n+++ b/${id}.ts\n@@ -1 +1 @@\n-old\n+new`,
    ...overrides,
  })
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
  it('把文件修改工具作为分组边界，思考后面直接跟文件修改', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '先看一下文件'},
      fileTool('f1'),
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['thinking-tools', 'item'])
    const thinking = entries[0]
    expect(thinking.kind === 'thinking-tools' && thinking.tools).toEqual([])
    const file = entries[1]
    expect(file.kind === 'item' && file.item.id).toBe('f1')
  })

  it('思考后的普通工具保留在思考组，文件修改单独输出', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '先看一下文件'},
      tool('t1'),
      fileTool('f1'),
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['thinking-tools', 'item'])
    const thinking = entries[0]
    expect(thinking.kind === 'thinking-tools' && thinking.tools.map((item) => item.id)).toEqual(['t1'])
    const file = entries[1]
    expect(file.kind === 'item' && file.item.id).toBe('f1')
  })

  it('连续的文件修改分别输出为独立条目', () => {
    const entries = groupThinkingWithTools([fileTool('f1'), fileTool('f2')])
    expect(entries.map((entry) => entry.kind)).toEqual(['item', 'item'])
    expect(entries.map((entry) => entry.kind === 'item' && entry.item.id)).toEqual(['f1', 'f2'])
  })

  it('文件修改之后的普通工具继续按顺序分组', () => {
    const entries = groupThinkingWithTools([fileTool('f1'), tool('t1'), tool('t2')])
    expect(entries.map((entry) => entry.kind)).toEqual(['item', 'tool-group'])
    const group = entries[1]
    expect(group.kind === 'tool-group' && group.tools.map((item) => item.id)).toEqual(['t1', 't2'])
  })

  it('没有 diff 的文件修改工具仍按普通工具处理', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '先看一下文件'},
      fileTool('f1', {diff: undefined}),
      tool('t1'),
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['thinking-tools'])
    const thinking = entries[0]
    expect(thinking.kind === 'thinking-tools' && thinking.tools.map((item) => item.id)).toEqual(['f1', 't1'])
  })
})

describe('groupCompactAgentActivity', () => {
  it('把连续的思考、工具和文件变更聚合为一个步骤块', () => {
    const entries = groupCompactAgentActivity([
      {id: 'r1', kind: 'reasoning', text: '先检查目录'},
      tool('t1'),
      fileTool('f1'),
      tool('t2'),
      {id: 'a1', kind: 'assistant', text: '完成'},
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['compact-activity', 'item'])
    const activity = entries[0]
    expect(activity.kind === 'compact-activity' && activity.steps.map((item) => item.id)).toEqual(['r1', 't1', 'f1', 't2'])
  })

  it('跳过空思考，非活动条目会断开聚合', () => {
    const entries = groupCompactAgentActivity([
      {id: 'r1', kind: 'reasoning', text: '  '},
      tool('t1'),
      {id: 'e1', kind: 'error', text: '失败'},
      tool('t2'),
      {id: 'q1', kind: 'question', questions: []},
      {id: 'r2', kind: 'reasoning', text: '继续'},
    ])
    expect(entries.map((entry) => entry.kind)).toEqual(['compact-activity', 'item', 'compact-activity', 'item', 'compact-activity'])
    const first = entries[0]
    expect(first.kind === 'compact-activity' && first.steps.map((item) => item.id)).toEqual(['t1'])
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

describe('groupThinkingWithTools 连续思考合并', () => {
  it('把连续思考条目合并为一个思考区域并保留后续工具', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '摘要'},
      {id: 'r2', kind: 'reasoning', text: '正文'},
      tool('t1'),
    ])
    expect(entries).toHaveLength(1)
    const group = entries[0]
    expect(group.kind === 'thinking-tools' && group.key).toBe('thinking-r1')
    expect(group.kind === 'thinking-tools' && group.thinking.text).toBe('摘要\n\n正文')
    expect(group.kind === 'thinking-tools' && group.tools.map((item) => item.id)).toEqual(['t1'])
  })

  it('第一条思考为空时使用合并后的文本和非空 ID', () => {
    const entries = groupThinkingWithTools([
      {id: 'r1', kind: 'reasoning', text: '  '},
      {id: 'r2', kind: 'reasoning', text: '正文'},
    ])
    expect(entries).toHaveLength(1)
    expect(entries[0].kind === 'thinking-tools' && entries[0].thinking.text).toBe('正文')
  })
})
