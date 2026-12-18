import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {TaskTree} from './TaskTree'
import type {TaskRecord} from '../types'

const task: TaskRecord = {
  id: 'task-1',
  title: '共享任务',
  description: '',
  status: 'running',
  color: '#2563eb',
  createdAt: '2026-12-18T00:00:00Z',
}

describe('TaskTree foreign sessions', () => {
  afterEach(cleanup)

  it('展示其他客户端的终端与 Agent 会话并在点击时请求转移', () => {
    const onSelectForeignSession = vi.fn()
    render(
      <TaskTree
        tasks={[task]}
        terminals={[]}
        foreignSessions={[
          {kind: 'terminal', taskId: 'task-1', sessionId: 't1', name: 'zsh', ownerId: 'device-1', ownerLabel: 'Android 手机', owned: false, state: 'active'},
          {kind: 'agent', taskId: 'task-1', sessionId: 'a1', name: '分析项目', ownerId: 'device-2', ownerLabel: '另一台手机', owned: false, state: 'waiting-approval'},
        ]}
        activeStatus="running"
        onChangeStatus={vi.fn()}
        onSelectTask={vi.fn()}
        onSelectTerminal={vi.fn()}
        onCreateTerminal={vi.fn()}
        onEditTask={vi.fn()}
        onOpenTaskFolder={vi.fn()}
        onStartTask={vi.fn()}
        onFinishTask={vi.fn()}
        onSelectForeignSession={onSelectForeignSession}
      />,
    )

    const terminalRow = screen.getByTestId('task-foreign-session-t1')
    expect(terminalRow).toHaveTextContent('zsh')
    expect(terminalRow).toHaveTextContent('归属 Android 手机')
    expect(terminalRow).toHaveTextContent('运行中')
    fireEvent.click(terminalRow)
    expect(onSelectForeignSession).toHaveBeenCalledWith(expect.objectContaining({kind: 'terminal', sessionId: 't1', ownerId: 'device-1'}))

    const agentRow = screen.getByTestId('task-foreign-session-a1')
    expect(agentRow).toHaveTextContent('等待审批')
    fireEvent.click(agentRow)
    expect(onSelectForeignSession).toHaveBeenCalledWith(expect.objectContaining({kind: 'agent', sessionId: 'a1'}))
  })
})
