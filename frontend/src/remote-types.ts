import type {AgentEvent, AgentSessionInfo} from './agent-chat'

export interface RemoteDeviceView {
  id: string
  name: string
  createdAt: string
  lastActiveAt: string
  expiresAt: string
  lastIp?: string
}

export interface RemoteAuditEntry {
  time: string
  event: string
  ip?: string
  device?: string
  result: string
}

export interface RemoteAccessState {
  enabled: boolean
  port: number
  publicOrigin: string
  passwordConfigured: boolean
  totpBound: boolean
  devices: RemoteDeviceView[]
  audit: RemoteAuditEntry[]
}

export interface RemoteTOTPBinding {
  secret: string
  uri: string
  qrDataUrl: string
}

export interface SessionCatalogEntry {
  kind: 'terminal' | 'agent'
  taskId: string
  sessionId: string
  name?: string
  agent?: string
  ownerId: string
  ownerLabel: string
  owned: boolean
  state: string
  sessionRef?: string
  command?: string
  columns?: number
  rows?: number
}

export interface TerminalSnapshotInfo {
  id: string
  taskId: string
  state: string
  command?: string
  columns?: number
  rows?: number
}

export interface TerminalSnapshot {
  info: TerminalSnapshotInfo
  output: string
  seq: number
  truncated?: boolean
}

export interface AgentSessionSnapshot {
  info: AgentSessionInfo
  events: AgentEvent[]
  seq: number
  truncated?: boolean
}

export interface ServerDirectoryEntry {
  name: string
  path: string
}

export interface ServerDirectoryListing {
  path: string
  parent?: string
  directories: ServerDirectoryEntry[]
}
