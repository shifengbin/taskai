export interface PrivilegeRequestEvent {
  requestId: string
  command: string
  message?: string
  error?: string
  taskId?: string
  sessionId?: string
  agent?: string
}

export interface PrivilegeResolvedEvent {
  requestId: string
  cancelled?: boolean
  error?: string
  taskId?: string
  sessionId?: string
  agent?: string
}
