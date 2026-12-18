import {cleanup, render, screen, waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

const apiMock = vi.hoisted(() => ({listServerDirectories: vi.fn()}))

vi.mock('../api', () => ({api: apiMock}))

import {ServerDirectoryPickerDialog} from './ServerDirectoryPicker'
import {resetRemoteTransportForTests} from '../transport'
import {cancelDirectoryPickerRequest, serverDirectoryPicker} from '../remote-directory-picker'

describe('ServerDirectoryPickerDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetRemoteTransportForTests()
    Object.assign(window, {__TASKAI_REMOTE__: true})
    apiMock.listServerDirectories.mockImplementation(async (path: string) => {
      if (!path || path === '/srv') {
        return {
          path: '/srv',
          directories: [{name: 'alpha', path: '/srv/alpha'}, {name: 'beta', path: '/srv/beta'}],
        }
      }
      if (path === '/srv/alpha') {
        return {path: '/srv/alpha', parent: '/srv', directories: [{name: 'nested', path: '/srv/alpha/nested'}]}
      }
      return {path, directories: []}
    })
  })

  afterEach(() => {
    cancelDirectoryPickerRequest()
    cleanup()
    resetRemoteTransportForTests()
    delete (window as unknown as {__TASKAI_REMOTE__?: boolean}).__TASKAI_REMOTE__
  })

  it('只列出服务器目录、支持进入子目录与返回上级，并能选择当前目录', async () => {
    const user = userEvent.setup()
    render(<ServerDirectoryPickerDialog/>)
    const selection = serverDirectoryPicker()
    expect(await screen.findByText('alpha')).toBeInTheDocument()
    expect(screen.getByTestId('server-directory-path')).toHaveTextContent('/srv')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(screen.getByText('alpha'))
    expect(await screen.findByText('nested')).toBeInTheDocument()
    expect(screen.getByTestId('server-directory-path')).toHaveTextContent('/srv/alpha')
    await user.click(screen.getByRole('button', {name: '返回上级目录'}))
    expect(await screen.findByText('beta')).toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '选择当前目录'}))
    await expect(selection).resolves.toBe('/srv')
  })

  it('取消选择返回空路径，加载失败时显示错误', async () => {
    const user = userEvent.setup()
    apiMock.listServerDirectories.mockRejectedValueOnce(new Error('目录不存在或无法访问'))
    render(<ServerDirectoryPickerDialog/>)
    const selection = serverDirectoryPicker()
    expect(await screen.findByRole('alert')).toHaveTextContent('目录不存在或无法访问')
    await user.click(screen.getByRole('button', {name: '取消'}))
    await expect(selection).resolves.toBe('')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})
