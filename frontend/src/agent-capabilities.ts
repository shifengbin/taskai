import type {
  AgentCapabilityFlags,
  AgentCatalog,
  AgentDescriptor,
  AgentPermissionModeDescriptor,
} from './agent-timeline'
import type {AgentCommand} from './agent-chat'

// 代理能力目录缓存：客户端启动加载后供各界面按能力渲染，未加载或未知代理一律按不支持处理。
let cachedAgentCatalog: AgentCatalog | undefined

export function setAgentCatalogCache(catalog: AgentCatalog | undefined): void {
  cachedAgentCatalog = catalog
}

export function getAgentCatalogCache(): AgentCatalog | undefined {
  return cachedAgentCatalog
}

export function agentDescriptorFor(agent: string | undefined): AgentDescriptor | undefined {
  if (!agent || !cachedAgentCatalog) {
    return undefined
  }
  return cachedAgentCatalog.agents.find((item) => item.id === agent)
}

export function agentCapabilityFlags(agent: string | undefined): AgentCapabilityFlags | undefined {
  return agentDescriptorFor(agent)?.capabilities
}

export function agentSupportsFeature(agent: string | undefined, feature: keyof AgentCapabilityFlags): boolean {
  const capabilities = agentCapabilityFlags(agent)
  return capabilities?.[feature] === true
}

export function agentDisplayNameFor(agent: string | undefined, fallback: string): string {
  return agentDescriptorFor(agent)?.displayName || fallback
}

export function agentColorToken(agent: string | undefined, fallback: string): string {
  return agentDescriptorFor(agent)?.color || fallback
}

export function agentPermissionModesFor(agent: string | undefined): AgentPermissionModeDescriptor[] | undefined {
  const modes = agentDescriptorFor(agent)?.permissionModes
  return modes && modes.length > 0 ? modes : undefined
}

/** 返回能力目录中所有代理声明的权限模式；用于未指定代理时的展示回退。 */
export function allAgentPermissionModes(): AgentPermissionModeDescriptor[] {
  return cachedAgentCatalog?.agents.flatMap((agent) => agent.permissionModes ?? []) ?? []
}

export function agentAppCommandsFor(agent: string | undefined): AgentCommand[] | undefined {
  return agentDescriptorFor(agent)?.appCommands
}

export function agentHandledCommandsFor(agent: string | undefined): string[] | undefined {
  return agentDescriptorFor(agent)?.handledCommands
}

export function agentLimitKindLabel(agent: string | undefined, kind: string | undefined, fallback: string): string {
  const labels = agentDescriptorFor(agent)?.limitKindLabels
  if (kind && labels?.[kind]) {
    return labels[kind]
  }
  return fallback
}
