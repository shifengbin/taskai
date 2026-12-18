import {useCallback, useEffect, useState} from 'react'
import {QrCode, RefreshCw, Trash2} from 'lucide-react'

import {api} from '../api'
import type {RemoteAccessState, RemoteAuditEntry, RemoteTOTPBinding} from '../remote-types'
import type {SettingsRecord} from '../types'
import {Alert, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Field, IconButton, Input} from './ui'

interface RemoteAccessSettingsProps {
  enabled: boolean
  port: number
  publicOrigin: string
  onChange(patch: Partial<SettingsRecord>): void
}

const auditEventLabels: Record<string, string> = {
  'login.success': '登录成功',
  'login.failed': '登录失败',
  'logout': '退出登录',
  'device.revoked': '注销设备',
  'devices.revoked_all': '注销全部设备',
  'password.changed': '修改密码',
  'totp.bound': '绑定 TOTP',
  'totp.rebound': '重新绑定 TOTP',
  'totp.deleted': '删除 TOTP',
}

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

/** 错误信息统一转换为可展示文本。 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** PC 本地“远程访问”设置页：配置开关、密码、TOTP、设备与审计。 */
export function RemoteAccessSettings({enabled, port, publicOrigin, onChange}: RemoteAccessSettingsProps) {
  const [state, setState] = useState<RemoteAccessState>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [binding, setBinding] = useState<RemoteTOTPBinding>()
  const [totpCode, setTotpCode] = useState('')
  const [totpSaving, setTotpSaving] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [totpDeleting, setTotpDeleting] = useState(false)
  const [testing, setTesting] = useState(false)
  const wildcardOrigin = publicOrigin.includes('*')

  const loadState = useCallback(async () => {
    try {
      setState(await api.getRemoteAccessState())
    } catch (loadError) {
      setError(errorText(loadError))
    }
  }, [])

  useEffect(() => {
    void loadState()
  }, [loadState])

  const setPassword = async () => {
    setError('')
    setMessage('')
    setPasswordSaving(true)
    try {
      await api.setRemoteAccessPassword(newPassword)
      setNewPassword('')
      setMessage('登录密码已保存')
      await loadState()
    } catch (saveError) {
      setError(errorText(saveError))
    } finally {
      setPasswordSaving(false)
    }
  }

  const beginTOTPBinding = async () => {
    setError('')
    setMessage('')
    try {
      setBinding(await api.beginRemoteAccessTOTPBinding())
      setTotpCode('')
    } catch (bindError) {
      setError(errorText(bindError))
    }
  }

  const confirmTOTPBinding = async () => {
    setError('')
    setMessage('')
    setTotpSaving(true)
    try {
      await api.confirmRemoteAccessTOTPBinding(totpCode)
      setBinding(undefined)
      setTotpCode('')
      setMessage('TOTP 绑定已生效，已有远程会话已失效')
      await loadState()
    } catch (confirmError) {
      setError(errorText(confirmError))
    } finally {
      setTotpSaving(false)
    }
  }

  const deleteTOTPBinding = async () => {
    setDeleteError('')
    setError('')
    setMessage('')
    setTotpDeleting(true)
    try {
      await api.deleteRemoteAccessTOTPBinding()
      setDeleteDialogOpen(false)
      setBinding(undefined)
      setTotpCode('')
      setMessage('TOTP 绑定已删除，远程访问已关闭')
      await loadState()
    } catch (deleteFailure) {
      setDeleteError(errorText(deleteFailure))
    } finally {
      setTotpDeleting(false)
    }
  }

  const revokeDevice = async (deviceID: string) => {
    setError('')
    setMessage('')
    try {
      await api.revokeRemoteAccessDevice(deviceID)
      setMessage('设备已注销')
      await loadState()
    } catch (revokeError) {
      setError(errorText(revokeError))
    }
  }

  const revokeAllDevices = async () => {
    setError('')
    setMessage('')
    try {
      await api.revokeAllRemoteAccessDevices()
      setMessage('全部远程设备已注销')
      await loadState()
    } catch (revokeError) {
      setError(errorText(revokeError))
    }
  }

  const testOrigin = async () => {
    setError('')
    setMessage('')
    setTesting(true)
    try {
      await api.testRemoteAccessOrigin(publicOrigin)
      setMessage('对外访问地址可以连接')
    } catch (testError) {
      setError(errorText(testError))
    } finally {
      setTesting(false)
    }
  }

  const audit: RemoteAuditEntry[] = state?.audit ? [...state.audit].reverse().slice(0, 20) : []

  return (
    <div className="grid gap-4">
      <Alert severity="info">
        远程服务只监听 127.0.0.1，需要通过反向代理或隧道提供 HTTPS 访问；保存下方设置后生效。
      </Alert>
      {message && <Alert severity="success">{message}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}

      <label className="flex items-center gap-2 text-sm text-snap-ink">
        <input
          type="checkbox"
          aria-label="启用远程访问"
          checked={enabled}
          onChange={(event) => onChange({remoteAccessEnabled: event.target.checked})}
        />
        <span>启用远程访问</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="本地监听端口" hint="固定只监听 127.0.0.1，对外由反向代理转发。">
          <Input
            aria-label="远程访问端口"
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(event) => onChange({remoteAccessPort: Number(event.target.value)})}
          />
        </Field>
        <Field label="对外访问地址" hint="支持 * 通配完整域名标签，例如 https://*.cpolar.*；最左侧 * 可匹配多级子域名，其他 * 匹配单个标签。">
          <Input
            aria-label="对外访问地址"
            value={publicOrigin}
            placeholder="https://taskai.example.com 或 https://*.cpolar.*"
            onChange={(event) => onChange({remoteAccessPublicOrigin: event.target.value})}
          />
        </Field>
      </div>
      {api.isRemoteClient() === false && (
        <div className="grid gap-1.5">
          <div>
            <Button variant="secondary" size="sm" disabled={testing || wildcardOrigin} onClick={() => void testOrigin()}>
              <RefreshCw className="h-4 w-4"/>{testing ? '正在测试…' : '测试连接'}
            </Button>
          </div>
          {wildcardOrigin && <p className="text-xs text-snap-muted">通配符地址无法直接测试连接，请使用实际公网域名访问验证。</p>}
        </div>
      )}

      <section className="grid gap-2 rounded-snap border-2 border-snap-outline p-3">
        <h3 className="font-display text-sm font-bold text-snap-ink">登录密码</h3>
        <p className="text-xs text-snap-muted">{state?.passwordConfigured ? '已设置密码；PC 本机修改不需要输入当前密码，修改后全部远程会话失效。' : '尚未设置登录密码。'}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="新密码" hint="至少 8 位。">
            <Input aria-label="新密码" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)}/>
          </Field>
        </div>
        <div>
          <Button variant="primary" size="sm" disabled={passwordSaving || newPassword.length === 0} onClick={() => void setPassword()}>
            {state?.passwordConfigured ? '修改密码' : '设置密码'}
          </Button>
        </div>
      </section>

      <section className="grid gap-2 rounded-snap border-2 border-snap-outline p-3">
        <h3 className="font-display text-sm font-bold text-snap-ink">TOTP 绑定</h3>
        <p className="text-xs text-snap-muted">{state?.totpBound ? '已绑定 TOTP；重新绑定后旧验证器失效。' : '尚未绑定 TOTP，绑定后才能开启远程访问。'}</p>
        {!binding && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void beginTOTPBinding()}>
              <QrCode className="h-4 w-4"/>{state?.totpBound ? '重新绑定 TOTP' : '生成 TOTP 二维码'}
            </Button>
            {state?.totpBound && (
              <Button variant="danger" size="sm" onClick={() => { setDeleteError(''); setDeleteDialogOpen(true) }}>
                <Trash2 className="h-4 w-4"/>删除 TOTP 绑定
              </Button>
            )}
          </div>
        )}
        {binding && (
          <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
            <img src={binding.qrDataUrl} alt="TOTP 二维码" className="h-40 w-40 rounded-snap border-2 border-snap-outline bg-white p-1"/>
            <div className="grid content-start gap-2">
              <div className="text-xs text-snap-muted">手动密钥：<code data-testid="remote-totp-secret" className="break-all text-snap-ink">{binding.secret}</code></div>
              <Field label="6 位验证码">
                <Input
                  aria-label="TOTP 确认验证码"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </Field>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" disabled={totpSaving || totpCode.length !== 6} onClick={() => void confirmTOTPBinding()}>
                  确认绑定
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setBinding(undefined)}>取消</Button>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="grid gap-2 rounded-snap border-2 border-snap-outline p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-snap-ink">已登录设备</h3>
          {state && state.devices.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => void revokeAllDevices()}>注销全部设备</Button>
          )}
        </div>
        {!state || state.devices.length === 0 ? (
          <p className="text-xs text-snap-muted">暂无已登录设备</p>
        ) : (
          <div className="grid gap-2">
            {state.devices.map((device) => (
              <div key={device.id} className="flex items-center gap-2 rounded-snap border border-snap-outline bg-snap-surface px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-snap-ink">{device.name}</div>
                  <div className="truncate text-xs text-snap-muted">
                    最近活动：{formatTime(device.lastActiveAt)}{device.lastIp ? ` · 来源 IP：${device.lastIp}` : ''}
                  </div>
                </div>
                <IconButton aria-label={`注销设备 ${device.name}`} title="注销设备" size="sm" className="text-snap-error hover:text-snap-error" onClick={() => void revokeDevice(device.id)}>
                  <Trash2 className="h-4 w-4"/>
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-2 rounded-snap border-2 border-snap-outline p-3">
        <h3 className="font-display text-sm font-bold text-snap-ink">最近登录记录</h3>
        {audit.length === 0 ? (
          <p className="text-xs text-snap-muted">暂无记录</p>
        ) : (
          <div className="grid gap-1.5">
            {audit.map((entry, index) => (
              <div key={`${entry.time}-${index}`} className="grid gap-0.5 border-b border-snap-outline/40 pb-1.5 text-xs last:border-b-0">
                <span className="font-bold text-snap-ink">{auditEventLabels[entry.event] ?? entry.event} · {entry.result}</span>
                <span className="text-snap-muted">{formatTime(entry.time)}{entry.device ? ` · ${entry.device}` : ''}{entry.ip ? ` · ${entry.ip}` : ''}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <Dialog open={deleteDialogOpen} onOpenChange={(open) => { if (!totpDeleting) { setDeleteDialogOpen(open); if (!open) setDeleteError('') } }}>
        <DialogContent showClose={false} className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除 TOTP 绑定</DialogTitle>
          </DialogHeader>
          <div className="grid gap-2 text-sm text-snap-ink">
            <p>删除后所有远程设备会立即退出登录，远程访问也会自动关闭；需要重新绑定 TOTP 后才能再次开启。</p>
          </div>
          {deleteError && <Alert severity="error">{deleteError}</Alert>}
          <DialogFooter>
            <Button variant="secondary" disabled={totpDeleting} onClick={() => setDeleteDialogOpen(false)}>取消</Button>
            <Button variant="danger" disabled={totpDeleting} onClick={() => void deleteTOTPBinding()}>{totpDeleting ? '正在删除…' : '确认删除'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
