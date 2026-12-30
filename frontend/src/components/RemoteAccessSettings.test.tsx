import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

const apiMock = vi.hoisted(() => ({
  getRemoteAccessState: vi.fn(),
  setRemoteAccessPassword: vi.fn(),
  beginRemoteAccessTOTPBinding: vi.fn(),
  confirmRemoteAccessTOTPBinding: vi.fn(),
  deleteRemoteAccessTOTPBinding: vi.fn(),
  revokeRemoteAccessDevice: vi.fn(),
  revokeAllRemoteAccessDevices: vi.fn(),
  testRemoteAccessOrigin: vi.fn(),
}))

vi.mock('../api', () => ({api: apiMock}))

import {RemoteAccessSettings} from './RemoteAccessSettings'

const baseState = {
  enabled: false,
  port: 18766,
  publicOrigin: 'https://taskai.example.com',
  passwordConfigured: true,
  totpBound: true,
  devices: [{id: 'device-1', name: 'Android 手机', createdAt: '2026-12-18T00:00:00Z', lastActiveAt: '2026-12-18T01:00:00Z', expiresAt: '2027-01-17T00:00:00Z', lastIp: '203.0.113.10'}],
  audit: [{time: '2026-12-18T01:00:00Z', event: 'login.success', ip: '203.0.113.10', device: 'Android 手机', result: '成功'}],
}

describe('RemoteAccessSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.getRemoteAccessState.mockResolvedValue(baseState)
    apiMock.setRemoteAccessPassword.mockResolvedValue(undefined)
    apiMock.beginRemoteAccessTOTPBinding.mockResolvedValue({secret: 'ABC123', uri: 'otpauth://totp/TaskAI:admin?secret=ABC123', qrDataUrl: 'data:image/png;base64,abc'})
    apiMock.confirmRemoteAccessTOTPBinding.mockResolvedValue(undefined)
    apiMock.deleteRemoteAccessTOTPBinding.mockResolvedValue(undefined)
    apiMock.revokeRemoteAccessDevice.mockResolvedValue(undefined)
    apiMock.revokeAllRemoteAccessDevices.mockResolvedValue(undefined)
    apiMock.testRemoteAccessOrigin.mockResolvedValue(undefined)
  })

  afterEach(cleanup)

  it('加载并展示远程访问状态、设备和审计记录', async () => {
    render(<RemoteAccessSettings enabled={false} port={18766} publicOrigin={baseState.publicOrigin} onChange={vi.fn()}/>)
    expect(await screen.findByText('Android 手机')).toBeInTheDocument()
    expect(screen.getByText(/登录成功 · 成功/)).toBeInTheDocument()
    expect(screen.getByText(/来源 IP：203.0.113.10/)).toBeInTheDocument()
    expect(screen.getByLabelText('远程访问端口')).toHaveValue(18766)
    expect(screen.getByLabelText('对外访问地址')).toHaveValue(baseState.publicOrigin)
  })

  it('修改开关、端口与对外地址时回调设置草稿', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<RemoteAccessSettings enabled={false} port={18766} publicOrigin={baseState.publicOrigin} onChange={onChange}/>)
    await user.click(screen.getByLabelText('启用远程访问'))
    expect(onChange).toHaveBeenCalledWith({remoteAccessEnabled: true})
    const portInput = screen.getByLabelText('远程访问端口')
    fireEvent.change(portInput, {target: {value: '18888'}})
    expect(onChange).toHaveBeenLastCalledWith({remoteAccessPort: 18888})
  })

  it('修改密码不需要当前密码，绑定和删除 TOTP 调用后端并刷新状态', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<RemoteAccessSettings enabled port={18766} publicOrigin={baseState.publicOrigin} onChange={onChange}/>)
    await screen.findByText('Android 手机')
    expect(screen.queryByLabelText('当前密码')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('新密码'), 'new-password')
    await user.click(screen.getByRole('button', {name: '修改密码'}))
    await waitFor(() => expect(apiMock.setRemoteAccessPassword).toHaveBeenCalledWith('new-password'))

    await user.click(screen.getByRole('button', {name: '重新绑定 TOTP'}))
    const qr = await screen.findByAltText('TOTP 二维码')
    expect(qr).toHaveAttribute('src', 'data:image/png;base64,abc')
    expect(screen.getByTestId('remote-totp-secret')).toHaveTextContent('ABC123')
    await user.type(screen.getByLabelText('TOTP 确认验证码'), '123456')
    await user.click(screen.getByRole('button', {name: '确认绑定'}))
    await waitFor(() => expect(apiMock.confirmRemoteAccessTOTPBinding).toHaveBeenCalledWith('123456'))

    await user.click(screen.getByRole('button', {name: '删除 TOTP 绑定'}))
    expect(screen.getByText('删除 TOTP 绑定', {selector: 'h2'})).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '确认删除'}))
    await waitFor(() => expect(apiMock.deleteRemoteAccessTOTPBinding).toHaveBeenCalled())
    expect(onChange).toHaveBeenCalledWith({remoteAccessEnabled: false})
    expect(await screen.findByText('TOTP 绑定已删除，远程访问已关闭')).toBeInTheDocument()
  })

  it('对外访问地址支持通配符时禁用直接测试连接', async () => {
    render(<RemoteAccessSettings enabled={false} port={18766} publicOrigin="https://*.cpolar.*" onChange={vi.fn()}/>)
    await screen.findByText('Android 手机')
    expect(screen.getByRole('button', {name: '测试连接'})).toBeDisabled()
    expect(screen.getByText('通配符地址无法直接测试连接，请使用实际公网域名访问验证。')).toBeInTheDocument()
  })

  it('注销设备与测试连接调用对应接口并处理错误', async () => {
    const user = userEvent.setup()
    apiMock.revokeRemoteAccessDevice.mockRejectedValueOnce(new Error('设备不存在'))
    render(<RemoteAccessSettings enabled={false} port={18766} publicOrigin={baseState.publicOrigin} onChange={vi.fn()}/>)
    await screen.findByText('Android 手机')
    await user.click(screen.getByRole('button', {name: '注销设备 Android 手机'}))
    const alerts = await screen.findAllByRole('alert')
    expect(alerts.some((element) => element.textContent?.includes('设备不存在'))).toBe(true)
    await user.click(screen.getByRole('button', {name: '测试连接'}))
    await waitFor(() => expect(apiMock.testRemoteAccessOrigin).toHaveBeenCalledWith(baseState.publicOrigin))
  })
})
