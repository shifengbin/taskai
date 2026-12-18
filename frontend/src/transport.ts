export const REMOTE_API_PREFIX = '/api/remote/v1'
export const REMOTE_EVENT_PATH = `${REMOTE_API_PREFIX}/events`

export type RemoteConnectionState = 'connecting' | 'connected' | 'disconnected'
type RemoteEventListener = (data: any) => void
type ConnectionListener = (state: RemoteConnectionState) => void

const eventListeners = new Map<string, Set<RemoteEventListener>>()
const connectionListeners = new Set<ConnectionListener>()
let authFailureListener: (() => void) | undefined
let socket: WebSocket | undefined
let eventsStarted = false
let reconnectAttempt = 0
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let connectionState: RemoteConnectionState = 'disconnected'

/** 判断当前页面是否由桌面远程访问服务托管。 */
export function isRemoteMode(): boolean {
  return typeof window !== 'undefined' && (window as unknown as {__TASKAI_REMOTE__?: boolean}).__TASKAI_REMOTE__ === true
}

/** 注册会话失效（401）时的回调，用于切回登录页。 */
export function setRemoteAuthFailureListener(listener?: () => void): void {
  authFailureListener = listener
}

/** 订阅远程连接状态变化，用于展示断线提示。 */
export function subscribeRemoteConnection(listener: ConnectionListener): () => void {
  connectionListeners.add(listener)
  listener(connectionState)
  return () => {
    connectionListeners.delete(listener)
  }
}

/** 读取当前远程连接状态。 */
export function getRemoteConnectionState(): RemoteConnectionState {
  return connectionState
}

function setConnectionState(next: RemoteConnectionState): void {
  if (connectionState === next) {
    return
  }
  connectionState = next
  for (const listener of connectionListeners) {
    listener(next)
  }
}

function dispatchRemoteEvent(event: string, data: unknown): void {
  const listeners = eventListeners.get(event)
  if (!listeners) {
    return
  }
  for (const listener of listeners) {
    try {
      listener(data)
    } catch {
      // 单个监听器异常不应影响其它事件订阅者。
    }
  }
}

/** 订阅远程 WebSocket 事件，自动建立并保持事件连接。 */
export function subscribeRemoteEvent(event: string, listener: RemoteEventListener): () => void {
  let listeners = eventListeners.get(event)
  if (!listeners) {
    listeners = new Set()
    eventListeners.set(event, listeners)
  }
  listeners.add(listener)
  connectRemoteEvents()
  return () => {
    const current = eventListeners.get(event)
    if (!current) {
      return
    }
    current.delete(listener)
    if (current.size === 0) {
      eventListeners.delete(event)
    }
  }
}

/** 开始或恢复远程 WebSocket 连接。 */
export function connectRemoteEvents(): void {
  if (!isRemoteMode()) {
    return
  }
  eventsStarted = true
  ensureRemoteSocket()
}

/** 主动断开远程事件连接，用于退出登录或测试清理。 */
export function disconnectRemoteEvents(): void {
  eventsStarted = false
  if (reconnectTimer !== undefined) {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }
  const current = socket
  socket = undefined
  if (current) {
    current.onopen = null
    current.onmessage = null
    current.onclose = null
    current.onerror = null
    try {
      current.close()
    } catch {
      // 忽略关闭异常。
    }
  }
  setConnectionState('disconnected')
}

// ensureRemoteSocket 建立 WebSocket 并处理重连与事件分发。
function ensureRemoteSocket(): void {
  if (!eventsStarted || typeof window === 'undefined' || typeof WebSocket === 'undefined') {
    return
  }
  if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) {
    return
  }
  if (reconnectTimer !== undefined) {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }
  setConnectionState('connecting')
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const nextSocket = new WebSocket(`${protocol}//${window.location.host}${REMOTE_EVENT_PATH}`)
  socket = nextSocket
  nextSocket.onopen = () => {
    if (socket !== nextSocket) {
      return
    }
    reconnectAttempt = 0
    setConnectionState('connected')
    dispatchRemoteEvent('taskai:reconnected', undefined)
  }
  nextSocket.onmessage = (message) => {
    if (socket !== nextSocket) {
      return
    }
    try {
      const frame = JSON.parse(String(message.data)) as {event?: string; data?: unknown}
      if (typeof frame.event === 'string') {
        dispatchRemoteEvent(frame.event, frame.data)
      }
    } catch {
      // 忽略无法解析的事件帧。
    }
  }
  nextSocket.onerror = () => {
    try {
      nextSocket.close()
    } catch {
      // 忽略关闭异常。
    }
  }
  nextSocket.onclose = () => {
    if (socket !== nextSocket) {
      return
    }
    socket = undefined
    setConnectionState('disconnected')
    void handleSocketClosed()
  }
}

// handleSocketClosed 在断线后确认会话状态并按退避计划重连。
async function handleSocketClosed(): Promise<void> {
  if (!eventsStarted) {
    return
  }
  try {
    const authenticated = await remoteAuthStatus()
    if (!authenticated) {
      eventsStarted = false
      authFailureListener?.()
      return
    }
  } catch {
    // 网络不可用时继续按退避计划重试。
  }
  if (!eventsStarted) {
    return
  }
  const delay = Math.min(30000, 1000 * 2 ** reconnectAttempt)
  reconnectAttempt += 1
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined
    ensureRemoteSocket()
  }, delay)
}

// remoteJSON 发送同源 JSON 请求并解析统一响应格式。
async function remoteJSON(path: string, init: RequestInit): Promise<{status: number; payload: any}> {
  const response = await fetch(`${REMOTE_API_PREFIX}${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  let payload: any
  try {
    payload = await response.json()
  } catch {
    payload = undefined
  }
  return {status: response.status, payload}
}

/** 调用远程白名单 RPC 方法并返回结果，错误转换为与 Wails 一致的 Error 消息。 */
export async function remoteInvoke(method: string, args: unknown[]): Promise<unknown> {
  const {status, payload} = await remoteJSON(`/rpc/${encodeURIComponent(method)}`, {
    method: 'POST',
    body: JSON.stringify({args}),
  })
  const message = typeof payload?.error?.message === 'string' ? payload.error.message : ''
  if (status === 401) {
    authFailureListener?.()
    throw new Error(message || '请先登录')
  }
  if (status < 200 || status >= 300 || payload?.error) {
    throw new Error(message || `请求失败 (${status})`)
  }
  return payload?.result
}

/** 使用密码和 TOTP 登录远程服务。 */
export async function remoteLogin(password: string, totp: string, deviceName?: string): Promise<void> {
  const {status, payload} = await remoteJSON('/auth/login', {
    method: 'POST',
    body: JSON.stringify({password, totp, deviceName}),
  })
  if (status < 200 || status >= 300 || payload?.error) {
    throw new Error(payload?.error?.message || '登录失败')
  }
}

/** 查询当前会话是否仍然有效。 */
export async function remoteAuthStatus(): Promise<boolean> {
  const response = await fetch(`${REMOTE_API_PREFIX}/auth/me`, {credentials: 'same-origin'})
  if (response.status === 401) {
    return false
  }
  if (!response.ok) {
    throw new Error(`检查登录状态失败 (${response.status})`)
  }
  return true
}

/** 注销当前设备的远程登录会话。 */
export async function remoteLogout(): Promise<void> {
  const {status, payload} = await remoteJSON('/auth/logout', {method: 'POST', body: '{}'})
  if (status === 401) {
    return
  }
  if (status < 200 || status >= 300 || payload?.error) {
    throw new Error(payload?.error?.message || '退出登录失败')
  }
}

/** 测试用：重置事件连接与监听器状态。 */
export function resetRemoteTransportForTests(): void {
  disconnectRemoteEvents()
  eventListeners.clear()
  connectionListeners.clear()
  authFailureListener = undefined
  reconnectAttempt = 0
  connectionState = 'disconnected'
}
