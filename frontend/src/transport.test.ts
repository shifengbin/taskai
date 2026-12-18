import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {
  REMOTE_API_PREFIX,
  REMOTE_EVENT_PATH,
  getRemoteConnectionState,
  remoteAuthStatus,
  remoteInvoke,
  resetRemoteTransportForTests,
  setRemoteAuthFailureListener,
  subscribeRemoteConnection,
  subscribeRemoteEvent,
} from './transport'

class MockWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances: MockWebSocket[] = []

  url: string
  readyState = MockWebSocket.CONNECTING
  onopen?: () => void
  onmessage?: (event: {data: string}) => void
  onclose?: () => void
  onerror?: () => void

  constructor(url: string) {
    this.url = url
    MockWebSocket.instances.push(this)
  }

  open() {
    this.readyState = MockWebSocket.OPEN
    this.onopen?.()
  }

  message(payload: unknown) {
    this.onmessage?.({data: JSON.stringify(payload)})
  }

  close() {
    this.readyState = MockWebSocket.CLOSED
  }
}

function jsonResponse(status: number, payload: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => payload,
  } as Response
}

describe('remote transport', () => {
  beforeEach(() => {
    resetRemoteTransportForTests()
    MockWebSocket.instances = []
    vi.stubGlobal('WebSocket', MockWebSocket)
    Object.assign(window, {__TASKAI_REMOTE__: true})
  })

  afterEach(() => {
    resetRemoteTransportForTests()
    vi.unstubAllGlobals()
    delete (window as unknown as {__TASKAI_REMOTE__?: boolean}).__TASKAI_REMOTE__
  })

  it('calls allowlisted RPC with same-origin credentials and returns result', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, {result: {id: 'task-1'}}))
    vi.stubGlobal('fetch', fetchMock)

    const result = await remoteInvoke('CreateTask', ['标题', '描述', '#4f46e5'])

    expect(result).toEqual({id: 'task-1'})
    expect(fetchMock).toHaveBeenCalledWith(
      `${REMOTE_API_PREFIX}/rpc/CreateTask`,
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({args: ['标题', '描述', '#4f46e5']}),
      }),
    )
  })

  it('throws backend error message for business failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(400, {error: {code: 'business_error', message: '标题不能为空'}})))
    await expect(remoteInvoke('CreateTask', ['', '', ''])).rejects.toThrow('标题不能为空')
  })

  it('notifies auth failure listener and rejects on 401', async () => {
    const listener = vi.fn()
    setRemoteAuthFailureListener(listener)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, {error: {code: 'unauthorized', message: '请先登录'}})))
    await expect(remoteInvoke('ListTasks', [])).rejects.toThrow('请先登录')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('checks authentication status from /auth/me', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, {result: {device: {id: 'd1'}}}))
      .mockResolvedValueOnce(jsonResponse(401, {error: {code: 'unauthorized', message: '请先登录'}}))
    vi.stubGlobal('fetch', fetchMock)
    await expect(remoteAuthStatus()).resolves.toBe(true)
    await expect(remoteAuthStatus()).resolves.toBe(false)
    expect(fetchMock).toHaveBeenNthCalledWith(1, `${REMOTE_API_PREFIX}/auth/me`, {credentials: 'same-origin'})
  })

  it('dispatches WebSocket events to all listeners and tracks connection state', () => {
    const states: string[] = []
    subscribeRemoteConnection((state) => states.push(state))
    const listenerA = vi.fn()
    const listenerB = vi.fn()
    const offA = subscribeRemoteEvent('task-agent:event', listenerA)
    subscribeRemoteEvent('task-agent:event', listenerB)

    expect(MockWebSocket.instances).toHaveLength(1)
    const socket = MockWebSocket.instances[0]
    expect(socket.url).toContain(`ws://`)
    expect(socket.url.endsWith(REMOTE_EVENT_PATH)).toBe(true)
    socket.open()
    expect(getRemoteConnectionState()).toBe('connected')
    socket.message({event: 'task-agent:event', data: {type: 'message.delta'}})
    expect(listenerA).toHaveBeenCalledWith({type: 'message.delta'})
    expect(listenerB).toHaveBeenCalledWith({type: 'message.delta'})
    offA()
    socket.message({event: 'task-agent:event', data: {type: 'turn.completed'}})
    expect(listenerA).toHaveBeenCalledTimes(1)
    expect(listenerB).toHaveBeenCalledTimes(2)
    expect(states).toEqual(['disconnected', 'connecting', 'connected'])
  })

  it('reconnects with backoff after connection closes', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, {result: {device: {id: 'd1'}}}))
    vi.stubGlobal('fetch', fetchMock)
    subscribeRemoteEvent('task-catalog:event', vi.fn())
    const first = MockWebSocket.instances[0]
    first.open()
    first.onclose?.()
    expect(getRemoteConnectionState()).toBe('disconnected')
    await vi.advanceTimersByTimeAsync(1000)
    expect(MockWebSocket.instances).toHaveLength(2)
    vi.useRealTimers()
  })

  it('triggers auth failure instead of reconnecting when session expired', async () => {
    vi.useFakeTimers()
    const listener = vi.fn()
    setRemoteAuthFailureListener(listener)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, {error: {code: 'unauthorized', message: '请先登录'}})))
    subscribeRemoteEvent('task-catalog:event', vi.fn())
    const first = MockWebSocket.instances[0]
    first.open()
    first.onclose?.()
    await vi.advanceTimersByTimeAsync(10)
    expect(listener).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(MockWebSocket.instances).toHaveLength(1)
    vi.useRealTimers()
  })
})
