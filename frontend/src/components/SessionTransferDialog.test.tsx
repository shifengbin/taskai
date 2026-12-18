import {cleanup, render, screen} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {SessionTransferDialog} from './SessionTransferDialog'
import type {SessionCatalogEntry} from '../remote-types'

const candidate: SessionCatalogEntry = {
  kind: 'terminal',
  taskId: 'task-1',
  sessionId: 'terminal-1',
  name: 'zsh',
  ownerId: 'device-1',
  ownerLabel: 'Android 手机',
  owned: false,
  state: 'active',
}

describe('SessionTransferDialog', () => {
  afterEach(cleanup)

  it('展示归属信息并支持取消和确认', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(<SessionTransferDialog candidate={candidate} transferring={false} onCancel={onCancel} onConfirm={onConfirm}/>)

    expect(await screen.findByText(/终端“zsh”当前归属于 Android 手机/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '取消'}))
    expect(onCancel).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', {name: '确认转移'}))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('转移中禁用按钮并展示并发冲突错误', async () => {
    render(<SessionTransferDialog candidate={candidate} transferring error="会话所有权已变更，请刷新列表" onCancel={vi.fn()} onConfirm={vi.fn()}/>)
    expect(await screen.findByRole('alert')).toHaveTextContent('会话所有权已变更')
    expect(screen.getByRole('button', {name: '正在转移…'})).toBeDisabled()
    expect(screen.getByRole('button', {name: '取消'})).toBeDisabled()
  })
})
