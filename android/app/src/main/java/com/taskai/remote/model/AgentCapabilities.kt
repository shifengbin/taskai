package com.taskai.remote.model

/**
 * 代理能力目录缓存：服务端 GetAgentCatalog 返回后写入，供界面按能力渲染。
 * 未加载或未知代理时所有能力默认为 false，不按代理名称猜测。
 */
@Volatile
private var cachedAgentCatalog: AgentCatalog? = null

/** 更新全局代理能力目录缓存。 */
fun setAgentCatalogCache(catalog: AgentCatalog?) {
    cachedAgentCatalog = catalog
}

/** 返回当前缓存的代理能力目录。 */
fun getAgentCatalogCache(): AgentCatalog? = cachedAgentCatalog

/** 按稳定标识查找代理描述；未知代理返回 null。 */
fun agentDescriptor(agent: String?): AgentDescriptor? {
    val id = agent?.trim()?.lowercase().orEmpty()
    if (id.isEmpty()) return null
    return cachedAgentCatalog?.agents?.firstOrNull { it.id.trim().lowercase() == id }
}

/** 代理显示名称；能力目录未声明时显示稳定标识，不默认成其它代理。 */
fun agentDisplayName(agent: String?): String {
    val descriptor = agentDescriptor(agent)
    val displayName = descriptor?.displayName?.trim().orEmpty()
    if (displayName.isNotEmpty()) return displayName
    val id = agent?.trim().orEmpty()
    return id.ifEmpty { "未知代理" }
}

/** 代理展示颜色 token，未声明时返回空串。 */
fun agentColorToken(agent: String?): String = agentDescriptor(agent)?.color?.trim().orEmpty()

/** 返回代理能力标记；未声明的代理返回全部关闭的默认值。 */
fun agentCapabilities(agent: String?): AgentCapabilityFlags =
    agentDescriptor(agent)?.capabilities ?: AgentCapabilityFlags()

/** 判断代理是否声明了某项能力。 */
fun agentSupports(agent: String?, predicate: (AgentCapabilityFlags) -> Boolean): Boolean {
    val descriptor = agentDescriptor(agent) ?: return false
    return predicate(descriptor.capabilities)
}

/** 返回代理支持的权限模式选项；未声明时为空。 */
fun agentPermissionModeOptions(agent: String?): List<AgentPermissionModeOption> =
    agentDescriptor(agent)?.permissionModes.orEmpty()

/** 返回权限模式展示文案；未知模式回退为原始值。 */
fun agentPermissionModeLabel(agent: String?, mode: String): String =
    agentPermissionModeOptions(agent).firstOrNull { it.value == mode }?.label?.takeIf { it.isNotBlank() }
        ?: mode

/** 规范化权限模式；仅接受能力目录声明的取值，否则回退到声明的默认项。 */
fun normalizeAgentPermissionMode(agent: String?, mode: String?): String {
    val options = agentPermissionModeOptions(agent)
    if (options.isEmpty()) return mode.orEmpty()
    if (mode != null && options.any { it.value == mode }) return mode
    return options.firstOrNull { it.default }?.value ?: options.first().value
}

/** 返回代理命令面板中的应用级命令。 */
fun agentAppCommands(agent: String?): List<AgentCommand> = agentDescriptor(agent)?.appCommands.orEmpty()

/** 返回聊天窗口负责处理的命令名集合。 */
fun agentHandledCommands(agent: String?): Set<String> =
    agentDescriptor(agent)?.handledCommands.orEmpty().map { it.trim() }.filter { it.isNotEmpty() }.toSet()

/** 判断命令是否由聊天窗口处理；目录未声明时返回 false。 */
fun agentHandlesAppCommand(agent: String?, name: String): Boolean = name in agentHandledCommands(agent)

/** 返回后端归一化的限额类型文案。 */
fun agentLimitKindLabel(agent: String?, kind: String?): String? {
    val key = kind?.trim().orEmpty()
    if (key.isEmpty()) return null
    return agentDescriptor(agent)?.limitKindLabels?.get(key)
}

/** 从启动命令的可执行文件名识别代理类型；仅匹配能力目录声明的命令名。 */
fun agentKindForCommand(command: String?): String? {
    val value = command?.trim()?.lowercase().orEmpty()
    if (value.isEmpty()) return null
    val basename = value.split('/', '\\').last().replace(Regex("\\.(exe|cmd|bat)$"), "")
    if (basename.isEmpty()) return null
    return cachedAgentCatalog?.agents?.firstOrNull { descriptor ->
        val names = descriptor.commandNames.ifEmpty { listOf(descriptor.id) }
        names.any { it.trim().lowercase() == basename }
    }?.id
}

/** 判断菜单项是否是启动时自动检测生成的代理聊天项；直接读取目录中的 autoMenuId。 */
fun isDetectedAgentMenuItemId(id: String): Boolean {
    if (id.isBlank()) return false
    return cachedAgentCatalog?.agents?.any { it.autoMenuId.isNotBlank() && it.autoMenuId == id } == true
}

/** 返回按自动菜单顺序排列的代理描述列表。 */
fun agentDescriptors(): List<AgentDescriptor> =
    cachedAgentCatalog?.agents.orEmpty().sortedBy { it.autoMenuOrder }
