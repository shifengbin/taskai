import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {api} from './api'
import {resetRemoteTransportForTests} from './transport'

describe('api in remote mode', () => {
  beforeEach(() => {
    resetRemoteTransportForTests()
    Object.assign(window, {__TASKAI_REMOTE__: true})
  })

  afterEach(() => {
    resetRemoteTransportForTests()
    delete (window as unknown as {__TASKAI_REMOTE__?: boolean}).__TASKAI_REMOTE__
    vi.unstubAllGlobals()
  })

  it('uses remote RPC for task creation and returns server result', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({result: {id: 'task-remote', title: '远程任务'}}),
    } as Response)
    vi.stubGlobal('fetch', fetchMock)
    const created = await api.createTask('远程任务', '', '#4f46e5')
    expect(created).toMatchObject({id: 'task-remote'})
    expect(fetchMock).toHaveBeenCalledWith('/api/remote/v1/rpc/CreateTask', expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({args: ['远程任务', '', '#4f46e5']}),
    }))
  })

  it('uses relative background URL and rejects desktop-only actions in remote mode', async () => {
    await expect(api.getAgentChatBackgroundBaseURL()).resolves.toBe('')
    await expect(api.openTaskFolder('task-1')).rejects.toThrow('只能在 PC 上操作')
    await expect(api.selectAgentChatBackground()).rejects.toThrow('只能在 PC 上操作')
    await expect(api.startUpdateDownload()).rejects.toThrow('只能在 PC 上操作')
    await expect(api.prepareQuit()).rejects.toThrow('只能在 PC 上操作')
  })
})
