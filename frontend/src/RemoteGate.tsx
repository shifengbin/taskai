import {useEffect, useState, type FormEvent, type ReactNode} from 'react'

import {api} from './api'
import {connectRemoteEvents, disconnectRemoteEvents, remoteAuthStatus} from './transport'
import {
  clearRememberedAdminPassword,
  hasRememberedAdminPasswordBridge,
  installAndroidBackBridge,
  readRememberedAdminPassword,
  saveRememberedAdminPassword,
} from './platform'

type GateStatus = 'checking' | 'unauthenticated' | 'authenticated'

/** 远程客户端入口：负责登录页、会话失效回登录以及断线提示。 */
export function RemoteGate({children}: {children: ReactNode}) {
  const remote = api.isRemoteClient()
  const [status, setStatus] = useState<GateStatus>(remote ? 'checking' : 'authenticated')
  const [connection, setConnection] = useState(api.remoteConnectionState())
  const [password, setPassword] = useState('')
  const [totp, setTotp] = useState('')
  const [rememberPassword, setRememberPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const canRememberPassword = hasRememberedAdminPasswordBridge()

  useEffect(() => installAndroidBackBridge(), [])

  useEffect(() => {
    if (!remote || status !== 'unauthenticated' || !canRememberPassword) {
      return
    }
    const savedPassword = readRememberedAdminPassword()
    if (savedPassword) {
      setPassword(savedPassword)
      setRememberPassword(true)
    }
  }, [remote, status, canRememberPassword])

  useEffect(() => {
    if (!remote) {
      return
    }
    const unsubscribe = api.onRemoteConnectionState(setConnection)
    const handleAuthFailure = () => {
      disconnectRemoteEvents()
      setStatus('unauthenticated')
    }
    api.setRemoteAuthFailureListener(handleAuthFailure)
    let cancelled = false
    remoteAuthStatus()
      .then((authenticated) => {
        if (!cancelled) {
          setStatus(authenticated ? 'authenticated' : 'unauthenticated')
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus('unauthenticated')
        }
      })
    return () => {
      cancelled = true
      api.setRemoteAuthFailureListener(undefined)
      unsubscribe()
    }
  }, [remote])

  if (!remote) {
    return <>{children}</>
  }
  if (status === 'checking') {
    return <div role="status" className="flex h-screen items-center justify-center bg-snap-surface text-sm text-snap-muted">正在检查登录状态…</div>
  }
  if (status === 'unauthenticated') {
    const submit = async (event: FormEvent) => {
      event.preventDefault()
      setError('')
      setSubmitting(true)
      try {
        await api.loginRemote(password, totp)
        if (canRememberPassword) {
          if (rememberPassword) {
            saveRememberedAdminPassword(password)
          } else {
            clearRememberedAdminPassword()
          }
        }
        setPassword('')
        setTotp('')
        connectRemoteEvents()
        setStatus('authenticated')
      } catch (loginError) {
        setError(loginError instanceof Error ? loginError.message : String(loginError))
      } finally {
        setSubmitting(false)
      }
    }
    return (
      <main className="flex min-h-screen items-center justify-center bg-snap-surface px-4" data-color-scheme="light">
        <form onSubmit={(event) => void submit(event)} className="grid w-full max-w-sm gap-4 rounded-snap border-2 border-snap-outline bg-snap-card p-6 shadow-snap-lg">
          <div className="grid gap-1">
            <h1 className="font-display text-xl font-extrabold text-snap-ink">登录 TaskAI</h1>
            <p className="text-sm text-snap-muted">输入管理员密码和手机验证器中的 6 位验证码。</p>
          </div>
          <label className="grid gap-1.5 text-sm font-bold text-snap-ink">
            管理员密码
            <input
              aria-label="管理员密码"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="h-10 rounded-snap border-2 border-snap-outline bg-snap-surface px-3 text-sm font-normal text-snap-ink outline-none focus:border-snap-cobalt"
              required
            />
          </label>
          {canRememberPassword && (
            <label className="flex items-center gap-2 text-sm font-bold text-snap-ink">
              <input
                type="checkbox"
                aria-label="记住密码"
                checked={rememberPassword}
                onChange={(event) => setRememberPassword(event.target.checked)}
                className="h-4 w-4 accent-snap-cobalt"
              />
              记住密码
            </label>
          )}
          <label className="grid gap-1.5 text-sm font-bold text-snap-ink">
            TOTP 验证码
            <input
              aria-label="TOTP 验证码"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totp}
              onChange={(event) => setTotp(event.target.value.replace(/\D/g, '').slice(0, 6))}
              className="h-10 rounded-snap border-2 border-snap-outline bg-snap-surface px-3 text-center font-mono text-lg tracking-[0.4em] text-snap-ink outline-none focus:border-snap-cobalt"
              required
            />
          </label>
          {error && <p role="alert" className="rounded-snap border border-snap-error/40 bg-snap-error/10 px-3 py-2 text-sm text-snap-error">{error}</p>}
          <button
            type="submit"
            disabled={submitting || password.length === 0 || totp.length !== 6}
            className="h-10 rounded-snap bg-snap-cobalt px-4 text-sm font-bold text-white disabled:opacity-50"
          >
            {submitting ? '正在登录…' : '登录'}
          </button>
        </form>
      </main>
    )
  }
  return (
    <>
      {connection === 'disconnected' && (
        <div role="status" data-testid="remote-disconnected-banner" className="fixed inset-x-0 top-0 z-[100] bg-snap-error px-3 py-1.5 text-center text-xs font-bold text-white">
          已断开，重连中…
        </div>
      )}
      {children}
    </>
  )
}
