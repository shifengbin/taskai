import {useEffect, useState} from 'react'

import type {AgentChatItem} from '../agent-chat'

interface PrivilegeCardProps {
  item: AgentChatItem
  agentLabel?: string
  sessionLabel?: string
  taskTitle?: string
  onRespond: (requestId: string, password: string, cancelled: boolean) => Promise<void>
}

/** 聊天流中的管理员授权卡片：密码只保存在卡片局部状态，提交或取消后立即清空。 */
export function PrivilegeCard({item, agentLabel, sessionLabel, taskTitle, onRespond}: PrivilegeCardProps) {
  const request = item.privilege
  const requestId = request?.requestId ?? ''
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setPassword('')
    setSubmitting(false)
    setError('')
  }, [requestId])

  if (!request) {
    return null
  }

  const respond = async (cancelled: boolean) => {
    if (submitting) {
      return
    }
    const value = cancelled ? '' : password
    setPassword('')
    setSubmitting(true)
    setError('')
    try {
      await onRespond(request.requestId, value, cancelled)
    } catch (respondError) {
      setError(respondError instanceof Error ? respondError.message : String(respondError))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-snap border-2 border-snap-amber/50 bg-snap-amber/5 p-3 text-sm" data-testid={`agent-privilege-${item.id}`}>
      <div className="font-display text-sm font-bold">需要管理员授权</div>
      {(agentLabel || sessionLabel || taskTitle) && (
        <div data-testid="privilege-context" className="mt-1 text-xs text-snap-muted">
          {agentLabel && <span>Agent：{agentLabel}</span>}
          {taskTitle && <span>{agentLabel ? ' · ' : ''}任务：{taskTitle}</span>}
          {sessionLabel && <span>{agentLabel || taskTitle ? ' · ' : ''}会话：{sessionLabel}</span>}
        </div>
      )}
      <div className="mt-1 whitespace-pre-wrap break-words text-xs text-snap-muted">
        {request.message || '请输入系统登录密码以授权执行命令'}
      </div>
      <div className="mt-2 grid gap-1">
        <span className="text-xs font-bold text-snap-muted">将要执行的命令</span>
        <pre data-testid="privilege-command" className="max-h-32 max-w-full overflow-auto rounded bg-snap-surface-2 p-2 font-mono text-xs whitespace-pre-wrap break-all">{request.command}</pre>
      </div>
      <label className="mt-2 grid gap-1 text-xs font-bold text-snap-ink">
        系统登录密码
        <input
          aria-label="系统登录密码"
          type="password"
          autoComplete="off"
          disabled={submitting}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="rounded border-2 border-snap-outline bg-snap-surface px-2 py-1 text-sm font-normal text-snap-ink outline-none focus:border-snap-cobalt disabled:opacity-50"
        />
      </label>
      {request.error && <div role="alert" className="mt-2 rounded border border-snap-error/40 bg-snap-error/10 px-2 py-1 text-xs text-snap-error">{request.error}</div>}
      {error && <div role="alert" className="mt-2 rounded border border-snap-error/40 bg-snap-error/10 px-2 py-1 text-xs text-snap-error">{error}</div>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={submitting || password.length === 0}
          className="rounded-snap border-2 border-snap-cobalt bg-snap-cobalt px-2 py-1 text-xs font-bold text-white disabled:opacity-40"
          onClick={() => { void respond(false) }}
        >
          {submitting ? '正在提交…' : '授权'}
        </button>
        <button
          type="button"
          disabled={submitting}
          className="rounded-snap border-2 border-snap-outline px-2 py-1 text-xs font-bold text-snap-ink disabled:opacity-40"
          onClick={() => { void respond(true) }}
        >
          取消
        </button>
      </div>
    </div>
  )
}
