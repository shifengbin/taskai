import {useEffect, useState} from 'react'
import {ArrowUp, FolderOpen} from 'lucide-react'

import {api} from '../api'
import type {ServerDirectoryListing} from '../remote-types'
import {cancelDirectoryPickerRequest, subscribeDirectoryPickerRequest, type DirectoryPickerRequest} from '../remote-directory-picker'
import {Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, IconButton} from './ui'

/** 远程客户端的服务器目录选择弹窗：只列出目录，不提供路径输入。 */
export function ServerDirectoryPickerDialog() {
  const [request, setRequest] = useState<DirectoryPickerRequest>()
  const [listing, setListing] = useState<ServerDirectoryListing>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => subscribeDirectoryPickerRequest(setRequest), [])

  useEffect(() => {
    if (!request) {
      setListing(undefined)
      setError('')
      return
    }
    let active = true
    setLoading(true)
    setError('')
    api.listServerDirectories('')
      .then((next) => {
        if (active) {
          setListing(next)
        }
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : String(loadError))
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [request])

  const openDirectory = async (path: string) => {
    setLoading(true)
    setError('')
    try {
      setListing(await api.listServerDirectories(path))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={Boolean(request)} onOpenChange={(open) => { if (!open) cancelDirectoryPickerRequest() }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>选择服务器目录</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex items-center gap-2 rounded-snap border border-snap-outline bg-snap-surface px-3 py-2">
            {listing?.parent && (
              <IconButton aria-label="返回上级目录" title="返回上级目录" disabled={loading} onClick={() => void openDirectory(listing.parent ?? '')}>
                <ArrowUp className="h-4 w-4"/>
              </IconButton>
            )}
            <code data-testid="server-directory-path" className="min-w-0 flex-1 break-all text-xs text-snap-ink">{listing?.path ?? '正在读取…'}</code>
          </div>
          {error && <p role="alert" className="rounded-snap border border-snap-error/40 bg-snap-error/10 px-3 py-2 text-sm text-snap-error">{error}</p>}
          <div className="grid max-h-72 gap-1.5 overflow-y-auto">
            {loading && <span role="status" className="text-sm text-snap-muted">正在读取目录…</span>}
            {!loading && listing && listing.directories.length === 0 && <span className="text-sm text-snap-muted">当前目录没有子目录</span>}
            {!loading && listing?.directories.map((directory) => (
              <button
                key={directory.path}
                type="button"
                onClick={() => void openDirectory(directory.path)}
                className="flex items-center gap-2 rounded-snap border border-snap-outline bg-snap-card px-3 py-2 text-left text-sm text-snap-ink hover:border-snap-cobalt"
              >
                <FolderOpen className="h-4 w-4 shrink-0 text-snap-cobalt"/>
                <span className="min-w-0 truncate">{directory.name}</span>
              </button>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => cancelDirectoryPickerRequest()}>取消</Button>
          <Button variant="primary" disabled={!listing || loading} onClick={() => request?.resolve(listing?.path ?? '')}>选择当前目录</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
