import {defaultUrlTransform} from 'react-markdown'

const dangerousProtocol = /^\s*(javascript|data|vbscript):/i
const externalProtocol = /^\s*(https?:|mailto:)/i
const anyProtocol = /^\s*[a-z][a-z0-9+.-]*:/i
const windowsAbsolutePath = /^\/?[a-z]:[\\/]/i

/** 去掉 Markdown 链接目标的尖括号包装。 */
export function stripAngleTarget(target: string): string {
  const trimmed = target.trim()
  if (trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function decodePathTarget(value: string): string {
  if (!value.includes('%')) {
    return value
  }
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** 判断 Markdown 链接目标是否应按任务本地文件处理。 */
export function isLocalAgentFileTarget(target: string): boolean {
  const value = stripAngleTarget(target)
  if (!value || dangerousProtocol.test(value) || dangerousProtocol.test(decodePathTarget(value))) {
    return false
  }
  if (externalProtocol.test(value) || value.startsWith('//') || value.startsWith('#')) {
    return false
  }
  const decoded = decodePathTarget(value)
  if (externalProtocol.test(decoded)) {
    return false
  }
  if (/^file:/i.test(value) || /^file:/i.test(decoded) || windowsAbsolutePath.test(decoded)) {
    return true
  }
  if (anyProtocol.test(value) || anyProtocol.test(decoded)) {
    return false
  }
  return true
}

/** 把 ReactMarkdown 规范化过的本地目标还原成用户书写的路径文本。 */
export function normalizeLocalAgentFileTarget(target: string): string {
  return decodePathTarget(stripAngleTarget(target))
}

/** Markdown 地址转换：允许外部安全协议和本地路径，继续拦截危险协议。 */
export function agentFileMarkdownUrlTransform(value: string): string {
  const trimmed = value.trim()
  if (!trimmed || dangerousProtocol.test(trimmed) || dangerousProtocol.test(decodePathTarget(trimmed))) {
    return ''
  }
  if (externalProtocol.test(trimmed) || trimmed.startsWith('//') || trimmed.startsWith('#')) {
    return defaultUrlTransform(trimmed)
  }
  if (isLocalAgentFileTarget(trimmed)) {
    return trimmed
  }
  return ''
}
