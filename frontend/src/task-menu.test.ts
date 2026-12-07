import {describe, expect, it} from 'vitest'
import {agentKindForCommand, moveTaskMenuItemTo} from './task-menu'
import type {TaskMenuItem} from './types'

const menuItems: TaskMenuItem[] = ['a', 'b', 'c', 'd'].map((id) => ({
  id, kind: 'command', name: id, command: id, showTerminal: false,
}))

describe('moveTaskMenuItemTo', () => {
  it('向前、向后和首尾移动', () => {
    expect(moveTaskMenuItemTo(menuItems, 3, 1).map((item) => item.id)).toEqual(['a', 'd', 'b', 'c'])
    expect(moveTaskMenuItemTo(menuItems, 0, 2).map((item) => item.id)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveTaskMenuItemTo(menuItems, 3, 0).map((item) => item.id)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveTaskMenuItemTo(menuItems, 0, 3).map((item) => item.id)).toEqual(['b', 'c', 'd', 'a'])
  })

  it('无效索引返回原数组', () => {
    expect(moveTaskMenuItemTo(menuItems, -1, 1)).toBe(menuItems)
    expect(moveTaskMenuItemTo(menuItems, 0, 4)).toBe(menuItems)
    expect(moveTaskMenuItemTo(menuItems, 2, 2)).toBe(menuItems)
    expect(moveTaskMenuItemTo(menuItems, Number.NaN, 1)).toBe(menuItems)
  })
})

describe('agentKindForCommand', () => {
  it('识别命令名和路径最后一段', () => {
    expect(agentKindForCommand('claude')).toBe('claude')
    expect(agentKindForCommand(' Codex ')).toBe('codex')
    expect(agentKindForCommand('/opt/claude/bin/claude')).toBe('claude')
    expect(agentKindForCommand('C:\\Tools\\codex.cmd')).toBe('codex')
  })

  it('忽略其他命令和空值', () => {
    expect(agentKindForCommand('claude-wrapper')).toBeUndefined()
    expect(agentKindForCommand('/opt/bin/gemini')).toBeUndefined()
    expect(agentKindForCommand('')).toBeUndefined()
  })
})
