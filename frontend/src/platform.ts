import {BrowserOpenURL, ClipboardGetText, ClipboardSetText, OnFileDrop, OnFileDropOff} from '../wailsjs/runtime/runtime'
import {SelectDirectory} from '../wailsjs/go/main/App'
import {isRemoteMode} from './transport'

export type FileDropListener = (x: number, y: number, paths: string[]) => void

interface AndroidClipboardBridge {
  copyText(text: string): boolean
  pasteText(): string
}

interface AndroidAdminPasswordBridge {
  getSavedAdminPassword(): string
  saveAdminPassword(password: string): boolean
  clearAdminPassword(): boolean
}

function androidClipboardBridge(): AndroidClipboardBridge | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }
  return (window as unknown as {TaskAIAndroid?: AndroidClipboardBridge}).TaskAIAndroid
}

function androidAdminPasswordBridge(): AndroidAdminPasswordBridge | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }
  const bridge = (window as unknown as {TaskAIAndroid?: Partial<AndroidAdminPasswordBridge>}).TaskAIAndroid
  if (
    typeof bridge?.getSavedAdminPassword !== 'function' ||
    typeof bridge.saveAdminPassword !== 'function' ||
    typeof bridge.clearAdminPassword !== 'function'
  ) {
    return undefined
  }
  return bridge as AndroidAdminPasswordBridge
}

/** 是否运行在支持记住密码的安卓 App 内。 */
export function hasRememberedAdminPasswordBridge(): boolean {
  return androidAdminPasswordBridge() !== undefined
}

/** 读取安卓原生加密保存的 TaskAI 管理员密码，失败返回空字符串。 */
export function readRememberedAdminPassword(): string {
  const bridge = androidAdminPasswordBridge()
  if (!bridge) {
    return ''
  }
  try {
    return String(bridge.getSavedAdminPassword() ?? '')
  } catch {
    return ''
  }
}

/** 把 TaskAI 管理员密码交给安卓原生加密保存。 */
export function saveRememberedAdminPassword(password: string): boolean {
  const bridge = androidAdminPasswordBridge()
  if (!bridge) {
    return false
  }
  try {
    return Boolean(bridge.saveAdminPassword(password))
  } catch {
    return false
  }
}

/** 清除安卓原生保存的 TaskAI 管理员密码。 */
export function clearRememberedAdminPassword(): boolean {
  const bridge = androidAdminPasswordBridge()
  if (!bridge) {
    return false
  }
  try {
    return Boolean(bridge.clearAdminPassword())
  } catch {
    return false
  }
}

/** 复制文本到剪贴板，按本地与远程环境选择实现。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (isRemoteMode()) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text)
        return true
      } catch {
        // 继续尝试安卓原生剪贴板接口。
      }
    }
    const bridge = androidClipboardBridge()
    if (bridge) {
      try {
        return Boolean(bridge.copyText(text))
      } catch {
        return false
      }
    }
    return false
  }
  return ClipboardSetText(text)
}

/** 从剪贴板读取文本。 */
export async function readTextFromClipboard(): Promise<string> {
  if (isRemoteMode()) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        return await navigator.clipboard.readText()
      } catch {
        // 继续尝试安卓原生剪贴板接口。
      }
    }
    const bridge = androidClipboardBridge()
    if (bridge) {
      try {
        return String(bridge.pasteText() ?? '')
      } catch {
        return ''
      }
    }
    return ''
  }
  return ClipboardGetText()
}

/** 用系统浏览器打开外部链接。 */
export function openExternalURL(url: string): void {
  if (isRemoteMode()) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }
  BrowserOpenURL(url)
}

/** 订阅桌面文件拖放；远程/移动端不支持拖入服务器路径，直接返回空清理函数。 */
export function subscribeFilePathDrop(listener: FileDropListener, useDropTarget = true): () => void {
  if (isRemoteMode()) {
    return () => {}
  }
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

/** 打开系统目录选择对话框；远程模式由服务器目录浏览器处理。 */
export async function selectNativeDirectory(): Promise<string> {
  if (isRemoteMode()) {
    throw new Error('远程客户端请使用服务器目录列表选择目录')
  }
  const selected = await SelectDirectory()
  return typeof selected === 'string' ? selected : ''
}

/** 在远程/移动端打开本地文件选择器，用户取消时返回空数组。 */
export function pickLocalFiles(multiple = true): Promise<File[]> {
  if (typeof document === 'undefined') {
    return Promise.resolve([])
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = multiple
    input.style.display = 'none'
    document.body.appendChild(input)
    let finished = false
    const finish = (files: File[]) => {
      if (finished) {
        return
      }
      finished = true
      input.remove()
      resolve(files)
    }
    input.addEventListener('change', () => {
      finish(Array.from(input.files ?? []))
    })
    input.addEventListener('cancel', () => finish([]))
    input.click()
  })
}

/** 读取本地文件为 base64 数据，不含 data URL 前缀。 */
export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}

let appBackHandler: (() => boolean) | undefined

/** 设置应用内返回键处理器（用于手机端从内容页返回任务列表等）。 */
export function setAppBackHandler(handler?: () => boolean): void {
  appBackHandler = handler
}

/** 注册给安卓外壳调用的返回键处理器：先关闭打开的应用内弹窗/菜单，再交给应用导航处理。 */
export function installAndroidBackBridge(): () => void {
  if (!isRemoteMode() || typeof window === 'undefined') {
    return () => {}
  }
  const handler = () => {
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"][data-state="open"], [role="menu"], [data-radix-popper-content-wrapper]')) {
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))
      return true
    }
    return appBackHandler?.() === true
  }
  ;(window as unknown as {__taskaiHandleBack?: () => boolean}).__taskaiHandleBack = handler
  return () => {
    const target = window as unknown as {__taskaiHandleBack?: () => boolean}
    if (target.__taskaiHandleBack === handler) {
      delete target.__taskaiHandleBack
    }
  }
}
