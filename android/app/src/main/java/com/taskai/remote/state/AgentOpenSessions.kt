package com.taskai.remote.state

import com.taskai.remote.model.SessionCatalogEntry

/** 判断两条本地打开会话记录是否指向同一个代理会话。 */
fun sameOpenAgent(a: OpenAgentState, b: OpenAgentState): Boolean {
    if (a.taskId != b.taskId || a.agent != b.agent) return false
    if (a.sessionId.isNotBlank() && a.sessionId == b.sessionId) return true
    return !a.sessionRef.isNullOrBlank() && a.sessionRef == b.sessionRef
}

/** 判断本地记录是否匹配给定的任务、代理、运行时会话 ID 或原生会话 ID。 */
fun matchesOpenAgent(
    open: OpenAgentState,
    taskId: String,
    sessionId: String?,
    sessionRef: String?,
    agent: String? = null,
): Boolean {
    if (open.taskId != taskId) return false
    if (!agent.isNullOrBlank() && open.agent.isNotBlank() && open.agent != agent) return false
    if (!sessionId.isNullOrBlank() && open.sessionId == sessionId) return true
    return !sessionRef.isNullOrBlank() && open.sessionRef == sessionRef
}

/** 判断上次停留的聊天页记录是否匹配给定会话。 */
fun matchesOpenAgentPage(
    page: LastPageState?,
    taskId: String,
    sessionId: String?,
    sessionRef: String?,
    agent: String? = null,
): Boolean {
    if (page == null || page.kind != "agent" || page.taskId != taskId) return false
    if (!agent.isNullOrBlank() && page.agent.isNotBlank() && page.agent != agent) return false
    if (!sessionId.isNullOrBlank() && page.agentSessionId == sessionId) return true
    return !sessionRef.isNullOrBlank() && page.sessionRef == sessionRef
}

/** 去重本地打开会话记录并过滤已完成任务，重复时保留最后一条。 */
fun normalizeOpenAgents(
    openAgents: List<OpenAgentState>,
    completedTaskIds: Set<String>,
): List<OpenAgentState> {
    val kept = mutableListOf<OpenAgentState>()
    for (open in openAgents.asReversed()) {
        if (open.taskId in completedTaskIds) continue
        if (kept.any { sameOpenAgent(it, open) }) continue
        kept.add(open)
    }
    return kept.asReversed()
}

/** 找出本地已打开但会话目录显示归属其它设备的代理会话 ID。 */
fun lostOwnershipAgentSessionIds(localSessionIds: Set<String>, catalog: List<SessionCatalogEntry>): Set<String> {
    val ownership = catalog
        .filter { it.kind == "agent" }
        .associate { it.sessionId to it.owned }
    return localSessionIds.filter { id -> ownership[id] == false }.toSet()
}
