import {nativeDirectoryPicker, type DirectoryPicker} from './directory-picker'
import {isRemoteMode} from './transport'

export interface DirectoryPickerRequest {
  resolve(path: string): void
  reject(error: unknown): void
}

type RequestListener = (request: DirectoryPickerRequest | undefined) => void

let activeRequest: DirectoryPickerRequest | undefined
const listeners = new Set<RequestListener>()

function notify(): void {
  for (const listener of listeners) {
    listener(activeRequest)
  }
}

/** 订阅服务器目录选择弹窗请求。 */
export function subscribeDirectoryPickerRequest(listener: RequestListener): () => void {
  listeners.add(listener)
  listener(activeRequest)
  return () => {
    listeners.delete(listener)
  }
}

/** 远程客户端默认目录选择器：通过服务器目录列表选择，不支持手输路径。 */
export const serverDirectoryPicker: DirectoryPicker = () => {
  if (!isRemoteMode()) {
    return nativeDirectoryPicker()
  }
  return new Promise<string>((resolve, reject) => {
    activeRequest = {
      resolve: (path) => {
        activeRequest = undefined
        notify()
        resolve(path)
      },
      reject: (error) => {
        activeRequest = undefined
        notify()
        reject(error)
      },
    }
    notify()
  })
}

/** 取消当前服务器目录选择。 */
export function cancelDirectoryPickerRequest(): void {
  activeRequest?.resolve('')
}

/** 读取当前打开的目录选择请求。 */
export function currentDirectoryPickerRequest(): DirectoryPickerRequest | undefined {
  return activeRequest
}
