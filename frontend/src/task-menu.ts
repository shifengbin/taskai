import type {AgentKind, TaskMenuItem} from './types'
import {getAgentCatalogCache} from './agent-capabilities'

/** 判断菜单项是否是启动时检测自动添加的代理聊天项；只读取后端能力描述。 */
export function isDetectedAgentTaskMenuItemID(id: string): boolean {
  return Boolean(getAgentCatalogCache()?.agents.some((agent) => agent.autoMenuId === id))
}

/** 从启动命令识别代理类型：按后端能力描述的命令名匹配，兼容路径最后一段。 */
export function agentKindForCommand(command?: string): AgentKind | undefined {
  const value = command?.trim().toLowerCase() ?? ''
  if (!value) {
    return undefined
  }
  const segments = value.split(/[\\/]/)
  const basename = segments[segments.length - 1].replace(/\.(exe|cmd|bat)$/, '')
  const catalog = getAgentCatalogCache()
  if (!catalog || catalog.agents.length === 0) {
    return undefined
  }
  const matched = catalog.agents.find((agent) => (agent.commandNames?.length ? agent.commandNames : [agent.id]).some((name) => name.toLowerCase() === basename))
  return matched?.id
}

/** 把菜单项从 fromIndex 移动到 toIndex；索引无效时返回原数组。 */
export function moveTaskMenuItemTo(items: TaskMenuItem[], fromIndex: number, toIndex: number): TaskMenuItem[] {
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) || fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) {
    return items
  }
  const next = [...items]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return next
}
