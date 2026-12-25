import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'

import type {AgentChatItem} from '../agent-chat'
import {PrivilegeCard} from './PrivilegeCard'

const baseItem: AgentChatItem = {
  id: 'privilege-req-1',
  kind: 'privilege',
  privilege: {
    requestId: 'req-1',
    command: 'apt install curl',
    message: '请输入系统登录密码以授权执行命令',
    agent: 'claude',
  },
}

describe('PrivilegeCard', () => {
  afterEach(cleanup)

  it('renders inline and submits the password clearing the local input', async () => {
    const onRespond = vi.fn().mockResolvedValue(undefined)
    render(<PrivilegeCard item={baseItem} onRespond={onRespond} agentLabel="Claude" sessionLabel="修复登录" taskTitle="登录任务"/>)

    expect(screen.getByText('需要管理员授权')).toBeInTheDocument()
    expect(screen.getByTestId('privilege-context')).toHaveTextContent('Agent：Claude')
    expect(screen.getByTestId('privilege-context')).toHaveTextContent('任务：登录任务')
    expect(screen.getByTestId('privilege-command')).toHaveTextContent('apt install curl')
    const input = screen.getByLabelText('系统登录密码') as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.change(input, {target: {value: 'secret-password'}})
    fireEvent.click(screen.getByRole('button', {name: '授权'}))

    await waitFor(() => expect(onRespond).toHaveBeenCalledWith('req-1', 'secret-password', false))
    expect(input.value).toBe('')
  })

  it('cancels the request without submitting a password', async () => {
    const onRespond = vi.fn().mockResolvedValue(undefined)
    render(<PrivilegeCard item={baseItem} onRespond={onRespond}/>)

    const input = screen.getByLabelText('系统登录密码') as HTMLInputElement
    fireEvent.change(input, {target: {value: 'secret-password'}})
    fireEvent.click(screen.getByRole('button', {name: '取消'}))

    await waitFor(() => expect(onRespond).toHaveBeenCalledWith('req-1', '', true))
    expect(input.value).toBe('')
  })

  it('shows retry and submission errors without keeping the password in the item', async () => {
    const onRespond = vi.fn().mockRejectedValue(new Error('授权请求不存在或已结束'))
    render(<PrivilegeCard item={{...baseItem, privilege: {...baseItem.privilege!, error: '密码错误，请重试'}}} onRespond={onRespond}/>)

    expect(screen.getByText('密码错误，请重试')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('系统登录密码'), {target: {value: 'wrong-password'}})
    fireEvent.click(screen.getByRole('button', {name: '授权'}))

    expect(await screen.findByText('授权请求不存在或已结束')).toBeInTheDocument()
    expect((screen.getByLabelText('系统登录密码') as HTMLInputElement).value).toBe('')
  })

  it('clears the password when the request changes', () => {
    const onRespond = vi.fn().mockResolvedValue(undefined)
    const {rerender} = render(<PrivilegeCard item={baseItem} onRespond={onRespond}/>)
    fireEvent.change(screen.getByLabelText('系统登录密码'), {target: {value: 'first-password'}})
    rerender(<PrivilegeCard item={{...baseItem, id: 'privilege-req-2', privilege: {...baseItem.privilege!, requestId: 'req-2', command: 'whoami', error: undefined}}} onRespond={onRespond}/>)
    expect((screen.getByLabelText('系统登录密码') as HTMLInputElement).value).toBe('')
  })
})
