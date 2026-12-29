import {describe, expect, it} from 'vitest'

import type {AgentChatItem} from './agent-chat'
import {toolExecutionSummary} from './agent-thinking-tools'

function tool(id: string, overrides: Partial<AgentChatItem> = {}): AgentChatItem {
  return {id, kind: 'tool', name: 'Bash', status: 'success', ...overrides}
}

describe('toolExecutionSummary', () => {
  it('优先使用后端返回的步骤摘要', () => {
    expect(toolExecutionSummary(tool('t1', {summary: '后端摘要', title: 'ls -la', input: {description: '旧描述'}}))).toBe('后端摘要')
  })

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
