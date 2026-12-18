import type {SessionCatalogEntry} from '../remote-types'
import {Alert, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle} from './ui'

interface SessionTransferDialogProps {
  candidate?: SessionCatalogEntry
  transferring: boolean
  error?: string
  onCancel(): void
  onConfirm(): void
}

/** 所有权转移确认对话框：使用应用内主题弹窗而非浏览器原生确认框。 */
export function SessionTransferDialog({candidate, transferring, error, onCancel, onConfirm}: SessionTransferDialogProps) {
  return (
    <Dialog open={Boolean(candidate)} onOpenChange={(open) => { if (!open && !transferring) onCancel() }}>
      <DialogContent showClose={false} className="max-w-md">
        <DialogHeader>
          <DialogTitle>转移会话所有权</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2 text-sm text-snap-ink">
          <p>
            {candidate?.kind === 'terminal' ? '终端' : '代理会话'}“{candidate?.name || candidate?.sessionId}”当前归属于 {candidate?.ownerLabel}，是否转换到当前设备？
          </p>
          <p className="text-xs text-snap-muted">确认后会话继续运行，原设备将失去操作权限。</p>
        </div>
        {error && <Alert severity="error">{error}</Alert>}
        <DialogFooter>
          <Button variant="secondary" disabled={transferring} onClick={onCancel}>取消</Button>
          <Button variant="primary" disabled={transferring} onClick={onConfirm}>{transferring ? '正在转移…' : '确认转移'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
