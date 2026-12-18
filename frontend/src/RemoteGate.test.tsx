import {act, cleanup, render, screen, waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

const apiMock = vi.hoisted(() => ({
  isRemoteClient: vi.fn(() => true),
  remoteConnectionState: vi.fn(() => 'connected'),
  onRemoteConnectionState: vi.fn(),
  setRemoteAuthFailureListener: vi.fn(),
  loginRemote: vi.fn(),
}))
const transportMock = vi.hoisted(() => ({
  remoteAuthStatus: vi.fn(),
  connectRemoteEvents: vi.fn(),
  disconnectRemoteEvents: vi.fn(),
  isRemoteMode: vi.fn(() => true),
}))

vi.mock('./api', () => ({api: apiMock}))
vi.mock('./transport', () => transportMock)

import {RemoteGate} from './RemoteGate'

describe('RemoteGate', () => {
  let authFailure: (() => void) | undefined
  let connectionListener: ((state: string) => void) | undefined

  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.isRemoteClient.mockReturnValue(true)
    apiMock.remoteConnectionState.mockReturnValue('connected')
    apiMock.onRemoteConnectionState.mockImplementation((listener: (state: string) => void) => {
      connectionListener = listener
      listener('connected')
      return () => {}
    })
    apiMock.setRemoteAuthFailureListener.mockImplementation((listener?: () => void) => {
      authFailure = listener
    })
    apiMock.loginRemote.mockResolvedValue(undefined)
    transportMock.remoteAuthStatus.mockResolvedValue(false)
  })

  afterEach(cleanup)

  it('未登录时显示登录页，登录成功后渲染应用', async () => {
    const user = userEvent.setup()
    render(<RemoteGate><div>应用内容</div></RemoteGate>)
    expect(await screen.findByRole('heading', {name: '登录 TaskAI'})).toBeInTheDocument()
    await user.type(screen.getByLabelText('管理员密码'), 'secret-pass')
    await user.type(screen.getByLabelText('TOTP 验证码'), '123456')
    await user.click(screen.getByRole('button', {name: '登录'}))
    await waitFor(() => expect(apiMock.loginRemote).toHaveBeenCalledWith('secret-pass', '123456'))
    expect(apiMock.loginRemote).toBeDefined()
    await waitFor(() => expect(screen.getByText('应用内容')).toBeInTheDocument())
    expect(transportMock.connectRemoteEvents).toHaveBeenCalled()
  })

  it('登录失败显示错误，会话失效回到登录页并展示断线提示', async () => {
    const user = userEvent.setup()
    apiMock.loginRemote.mockRejectedValueOnce(new Error('账号或验证码错误'))
    render(<RemoteGate><div>应用内容</div></RemoteGate>)
    await screen.findByRole('heading', {name: '登录 TaskAI'})
    await user.type(screen.getByLabelText('管理员密码'), 'secret-pass')
    await user.type(screen.getByLabelText('TOTP 验证码'), '000000')
    await user.click(screen.getByRole('button', {name: '登录'}))
    expect(await screen.findByRole('alert')).toHaveTextContent('账号或验证码错误')

    transportMock.remoteAuthStatus.mockResolvedValueOnce(true)
    apiMock.loginRemote.mockResolvedValueOnce(undefined)
    await user.type(screen.getByLabelText('管理员密码'), 'secret-pass')
    await user.type(screen.getByLabelText('TOTP 验证码'), '123456')
    await user.click(screen.getByRole('button', {name: '登录'}))
    await screen.findByText('应用内容')
    act(() => {
      connectionListener?.('disconnected')
    })
    expect(await screen.findByTestId('remote-disconnected-banner')).toHaveTextContent('已断开，重连中')
    act(() => {
      authFailure?.()
    })
    expect(await screen.findByRole('heading', {name: '登录 TaskAI'})).toBeInTheDocument()
    expect(transportMock.disconnectRemoteEvents).toHaveBeenCalled()
  })
})
