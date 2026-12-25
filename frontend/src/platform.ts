import {BrowserOpenURL, ClipboardGetText, ClipboardSetText, OnFileDrop, OnFileDropOff} from '../wailsjs/runtime/runtime'
import {SelectDirectory} from '../wailsjs/go/main/App'

export type FileDropListener = (x: number, y: number, paths: string[]) => void

/** 复制文本到系统剪贴板。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  return ClipboardSetText(text)
}

/** 从系统剪贴板读取文本。 */
export async function readTextFromClipboard(): Promise<string> {
  return ClipboardGetText()
}

/** 用系统浏览器打开外部链接。 */
export function openExternalURL(url: string): void {
  BrowserOpenURL(url)
}

/** 订阅桌面文件拖放。 */
export function subscribeFilePathDrop(listener: FileDropListener, useDropTarget = true): () => void {
  try {
    OnFileDrop(listener, useDropTarget)
    return () => {
      try {
        OnFileDropOff()
      } catch {
        // 浏览器开发环境没有 Wails 拖放运行时。
      }
    }
  } catch {
    return () => {}
  }
}

/** 打开系统目录选择对话框。 */
export async function selectNativeDirectory(): Promise<string> {
  const selected = await SelectDirectory()
  return typeof selected === 'string' ? selected : ''
}
