package com.taskai.remote.model

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

@OptIn(ExperimentalSerializationApi::class)
val AppJson: Json = Json {
    ignoreUnknownKeys = true
    isLenient = true
    explicitNulls = false
    encodeDefaults = true
    coerceInputValues = true
}

@Serializable
data class LifecycleExecution(
    val runId: String? = null,
    val revision: Int = 0,
    val hook: String = "beforeStart",
    val chainId: String = "",
    val currentCommandId: String? = null,
    val currentCommandName: String? = null,
    val currentIndex: Int = 0,
    val commandCount: Int = 0,
    val state: String = "running",
    val error: String? = null,
    val workspaceRoot: String? = null,
    val workspacePath: String? = null,
    val workspaceOwnership: String? = null,
    val workspaceToken: String? = null,
)

@Serializable
data class ExtraInfoField(
    val key: String = "",
    val displayName: String = "",
    val value: String? = null,
    val defaultValue: String? = null,
)

@Serializable
data class ExtraInfoParameterDefinition(
    val key: String = "",
    val displayName: String = "",
    val required: Boolean = false,
    val inputType: String = "text",
)

@Serializable
data class ExtraInfoParameter(
    val key: String = "",
    val displayName: String = "",
    val required: Boolean = false,
    val inputType: String = "text",
    val value: String = "",
)

@Serializable
data class ExtraInfoTemplate(
    val id: String = "",
    val catalogue: String = "",
    val fields: List<ExtraInfoField> = emptyList(),
    val parameters: List<ExtraInfoParameterDefinition> = emptyList(),
    val builtIn: Boolean = false,
    val displayName: String? = null,
    val key: String? = null,
    val keyDisplayName: String? = null,
    val value: String? = null,
)

@Serializable
data class ExtraInfo(
    val id: String = "",
    val templateId: String = "",
    val catalogue: String = "",
    val fields: List<ExtraInfoField> = emptyList(),
    val parameters: List<ExtraInfoParameter> = emptyList(),
)

@Serializable
data class TaskExtraInfo(
    val id: String = "",
    val informationId: String? = null,
    val templateId: String? = null,
    val catalogue: String = "",
    val displayName: String? = null,
    val fields: List<ExtraInfoField> = emptyList(),
    val parameters: List<ExtraInfoParameter> = emptyList(),
    val key: String? = null,
    val keyDisplayName: String? = null,
    val value: String? = null,
)

@Serializable
data class TaskTemplateField(
    val key: String = "",
    val displayName: String = "",
    val inputType: String = "string",
    val required: Boolean = false,
    val defaultValue: JsonElement? = null,
    val injectEnvironment: Boolean = false,
    val multiple: Boolean = false,
    val updatable: Boolean? = null,
)

@Serializable
data class TaskTemplate(
    val id: String = "",
    val name: String = "",
    val fields: List<TaskTemplateField> = emptyList(),
)

@Serializable
data class TaskRecord(
    val id: String = "",
    val title: String = "",
    val description: String = "",
    val color: String = "#4f46e5",
    val status: String = "pending",
    val shelved: Boolean = false,
    val createdAt: String = "",
    val completedAt: String? = null,
    val workspaceRoot: String? = null,
    val workspacePath: String? = null,
    val extraInfo: List<TaskExtraInfo> = emptyList(),
    val taskTemplateId: String? = null,
    val templateFields: Map<String, JsonElement> = emptyMap(),
    val lifecycleChains: Map<String, String> = emptyMap(),
    val lifecycleExecution: LifecycleExecution? = null,
    val realtimeStatus: String? = null,
)

@Serializable
data class ExtraInfoSnapshot(
    val templates: List<ExtraInfoTemplate> = emptyList(),
    val infos: List<ExtraInfo> = emptyList(),
    val catalogues: List<String> = emptyList(),
)

@Serializable
data class TerminalTheme(
    val background: String = "#070A16",
    val foreground: String = "#E8ECFF",
    val cursor: String = "#2DE2E6",
    val cursorAccent: String = "#070A16",
    val selectionBackground: String = "#2DE2E640",
    val selectionForeground: String = "#FFFFFF",
    val black: String = "#070A16",
    val red: String = "#FF5D73",
    val green: String = "#34F5C5",
    val yellow: String = "#F3C969",
    val blue: String = "#2DE2E6",
    val magenta: String = "#B06BFF",
    val cyan: String = "#2DE2E6",
    val white: String = "#8A93C2",
    val brightBlack: String = "#8A93C2",
    val brightRed: String = "#FF7A6E",
    val brightGreen: String = "#34F5C5",
    val brightYellow: String = "#F3C969",
    val brightBlue: String = "#2DE2E6",
    val brightMagenta: String = "#C08BFF",
    val brightCyan: String = "#6FF5F2",
    val brightWhite: String = "#E8ECFF",
)

@Serializable
data class TerminalNoteTemplate(
    val originalPrefix: String = "原文：",
    val notePrefix: String = "备注：",
    val listSuffix: String = "",
)

@Serializable
data class TerminalShortcutStep(
    val kind: String = "text",
    val text: String? = null,
    val key: String? = null,
    val modifiers: List<String>? = null,
)

@Serializable
data class TerminalShortcut(
    val id: String = "",
    val shortcut: String = "",
    val steps: List<TerminalShortcutStep> = emptyList(),
    val includePrograms: List<String>? = null,
)

@Serializable
data class TaskScript(
    val script: String = "",
    val arguments: List<String>? = null,
)

@Serializable
data class TaskMenuItem(
    val id: String = "",
    val kind: String = "",
    val name: String = "",
    val unshelveName: String? = null,
    val command: String? = null,
    val arguments: List<String>? = null,
    val showTerminal: Boolean = false,
    val agent: String? = null,
    val beforeScript: TaskScript? = null,
    val afterScript: TaskScript? = null,
    val showInApp: Boolean? = null,
)

@Serializable
data class LifecycleCommandReference(
    val commandId: String = "",
    val arguments: List<String> = emptyList(),
)

@Serializable
data class LifecycleCommand(
    val id: String = "",
    val kind: String = "custom",
    val name: String = "",
    val command: String? = null,
    val arguments: List<String> = emptyList(),
    val chainArgumentMode: String = "enabled",
    val documentation: String? = null,
    val applicableHooks: List<String> = emptyList(),
)

@Serializable
data class LifecycleCommandChain(
    val id: String = "",
    val name: String = "",
    val commands: List<LifecycleCommandReference> = emptyList(),
    val commandIds: List<String>? = null,
    val applicableHooks: List<String> = emptyList(),
)

@Serializable
data class LifecyclePreset(
    val id: String = "",
    val name: String = "",
    val chains: Map<String, String> = emptyMap(),
)

@Serializable
data class SettingsRecord(
    val workspaceRoot: String = "",
    val gitScanDepth: Int = 3,
    val taskTreeWidth: Int = 0,
    val colorScheme: String = "light",
    val terminalFontFamily: String = "",
    val terminalFontSize: Int = 0,
    val terminalTheme: TerminalTheme = TerminalTheme(),
    val terminalShortcuts: List<TerminalShortcut> = emptyList(),
    val terminalNoteTemplate: TerminalNoteTemplate = TerminalNoteTemplate(),
    val windowMaximized: Boolean = false,
    val shellPath: String = "",
    val taskMenuItems: List<TaskMenuItem> = emptyList(),
    val agentChatPermissionMode: String = "approval",
    val agentChatBackground: String = "",
    val agentChatDisplayStyle: String = "",
    val agentModels: Map<String, String>? = null,
    val agentEfforts: Map<String, String>? = null,
    val activeTaskStatus: String = "pending",
    val statusManagementMode: String = "title-change",
    val statusManagementHTTPPort: Int = 0,
    val httpServiceEnabled: Boolean = false,
    val remoteAccessEnabled: Boolean = true,
    val remoteAccessPort: Int = 18766,
    val remoteAccessPublicOrigin: String = "",
    val lifecycleCommands: List<LifecycleCommand> = emptyList(),
    val lifecycleChains: List<LifecycleCommandChain> = emptyList(),
    val lifecyclePresets: List<LifecyclePreset> = emptyList(),
    val defaultLifecyclePresetId: String = "",
    val lifecycleDefaultChains: Map<String, String>? = null,
    val taskTemplates: List<TaskTemplate> = emptyList(),
    val activeTaskTemplateId: String = "",
    val presetVersion: Int = 0,
)

/** 仅属于安卓本机的显示外观设置，不写入服务端设置。 */
@Serializable
data class LocalAppearance(
    val colorScheme: String = "light",
    val agentChatDisplayStyle: String = "",
    val terminalFontFamily: String = "",
    val terminalFontSize: Int = 0,
    val terminalTheme: TerminalTheme = TerminalTheme(),
)

@Serializable
data class QuickInput(
    val id: String = "",
    val name: String = "",
    val content: String = "",
)

@Serializable
data class TerminalInfo(
    val id: String = "",
    val taskId: String = "",
    val state: String = "active",
    val command: String? = null,
    val columns: Int? = null,
    val rows: Int? = null,
)

@Serializable
data class TerminalSnapshot(
    val info: TerminalInfo = TerminalInfo(),
    val output: String = "",
    val seq: Long = 0,
    val truncated: Boolean = false,
)

@Serializable
data class TerminalEvent(
    val taskId: String = "",
    val terminalId: String = "",
    val type: String = "",
    val data: String? = null,
    val exitCode: Int? = null,
    val exitReason: String? = null,
    val seq: Long? = null,
)

@Serializable
data class RealtimeStatusEvent(
    val version: Int = 0,
    val taskId: String = "",
    val taskStatus: String = "idle",
    val terminalId: String? = null,
    val terminalStatus: String? = null,
    val terminalRemoved: Boolean = false,
)

@Serializable
data class SessionCatalogEntry(
    val kind: String = "",
    val taskId: String = "",
    val sessionId: String = "",
    val name: String? = null,
    val agent: String? = null,
    val ownerId: String = "",
    val ownerLabel: String = "",
    val owned: Boolean = false,
    val state: String = "",
    val sessionRef: String? = null,
    val command: String? = null,
    val columns: Int? = null,
    val rows: Int? = null,
)

@Serializable
data class SessionTransferredEvent(
    val kind: String = "",
    val taskId: String = "",
    val sessionId: String = "",
    val previousOwner: String = "",
    val ownerId: String = "",
    val ownerLabel: String = "",
)

@Serializable
data class AgentEffortLevel(
    val value: String = "",
    val description: String? = null,
)

@Serializable
data class AgentModel(
    val value: String = "",
    val displayName: String = "",
    val description: String? = null,
    val resolvedModel: String? = null,
    val supportsEffort: Boolean = false,
    val effortLevels: List<AgentEffortLevel> = emptyList(),
)

@Serializable
data class AgentCommand(
    val name: String = "",
    val description: String? = null,
    val argumentHint: String? = null,
    val builtin: Boolean = false,
    val kind: String = "command",
)

@Serializable
data class AgentSkill(
    val name: String = "",
    val description: String? = null,
    val path: String? = null,
)

@Serializable
data class AgentSessionInfo(
    val id: String = "",
    val taskId: String = "",
    val agent: String = "",
    val command: String? = null,
    val state: String = "starting",
    val mode: String = "approval",
    val sessionRef: String? = null,
    val title: String? = null,
    val model: String? = null,
    val effort: String = "",
    val models: List<AgentModel>? = null,
    val commands: List<AgentCommand>? = null,
    val skills: List<AgentSkill>? = null,
)

/** 代理事件信封：事件名与数据由服务端统一时间线和会话事件通道提供。 */
@Serializable
data class AgentEvent(
    val taskId: String = "",
    val sessionId: String = "",
    val agent: String = "",
    val type: String = "",
    val data: JsonElement? = null,
    val seq: Long = 0,
)

/** 管理员授权提示数据，只包含命令和提示信息，不包含密码。 */
@Serializable
data class PrivilegeRequestData(
    val requestId: String = "",
    val command: String = "",
    val message: String = "",
    val error: String = "",
    val taskId: String = "",
    val sessionId: String = "",
    val agent: String = "",
)

/** 管理员授权提示结束事件，不包含密码。 */
@Serializable
data class PrivilegeResolvedData(
    val requestId: String = "",
    val cancelled: Boolean = false,
    val error: String = "",
    val taskId: String = "",
    val sessionId: String = "",
    val agent: String = "",
)

/** 历史会话目录摘要，仅用于选择历史会话恢复。 */
@Serializable
data class AgentHistorySummary(
    val agent: String = "",
    val sessionRef: String = "",
    val cwd: String = "",
    val title: String = "",
    val updatedAt: String = "",
    val alias: String? = null,
)

// ------------------------- 代理能力描述 -------------------------

@Serializable
data class AgentPermissionModeOption(
    val value: String = "",
    val label: String = "",
    val description: String = "",
    val default: Boolean = false,
)

@Serializable
data class AgentCapabilityFlags(
    val refreshUsage: Boolean = false,
    val rewindFiles: Boolean = false,
    val fork: Boolean = false,
    val compact: Boolean = false,
    val sideQuestion: Boolean = false,
    val goal: Boolean = false,
    val review: Boolean = false,
    val mcp: Boolean = false,
    val skills: Boolean = false,
    val messageEdit: Boolean = false,
    val messageDelete: Boolean = false,
    val backgroundTaskStop: Boolean = false,
    val sessionManage: Boolean = false,
    val modeNextTurn: Boolean = false,
    val clearInPlace: Boolean = false,
    val compactInstruction: Boolean = false,
)

@Serializable
data class AgentDescriptor(
    val id: String = "",
    val displayName: String = "",
    val color: String = "",
    val menuName: String = "",
    val commandNames: List<String> = emptyList(),
    val autoMenuId: String = "",
    val autoMenuOrder: Int = 0,
    val defaultArguments: List<String> = emptyList(),
    val permissionModes: List<AgentPermissionModeOption> = emptyList(),
    val capabilities: AgentCapabilityFlags = AgentCapabilityFlags(),
    val appCommands: List<AgentCommand> = emptyList(),
    val handledCommands: List<String> = emptyList(),
    val limitKindLabels: Map<String, String> = emptyMap(),
)

@Serializable
data class AgentCatalog(
    val agents: List<AgentDescriptor> = emptyList(),
)

// ------------------------- 统一时间线接口 -------------------------

@Serializable
data class AgentTimelineTarget(
    val taskId: String = "",
    val sessionId: String = "",
    val agent: String = "",
    val sessionRef: String = "",
)

@Serializable
data class AgentLatestStep(
    val stepId: String = "",
    val kind: String = "",
    val title: String = "",
    val status: String = "",
)

@Serializable
data class AgentStepsSummary(
    val stepCount: Int = 0,
    val durationMs: Long? = null,
    val status: String = "",
    val latestStep: AgentLatestStep? = null,
    val failedCount: Int = 0,
)

@Serializable
data class AgentFileChangesSummary(
    val fileCount: Int = 0,
    val additions: Int = 0,
    val deletions: Int = 0,
)

@Serializable
data class AgentFileChange(
    val path: String = "",
    val additions: Int = 0,
    val deletions: Int = 0,
)

@Serializable
data class AgentCompactionData(
    val state: String = "",
    val trigger: String? = null,
    val preTokens: Int? = null,
    val error: String? = null,
)

/** 时间线条目：精简视图只含消息与交互，详细视图由后端返回分组后的结构。 */
@Serializable
data class AgentTimelineEntry(
    val id: String = "",
    val kind: String = "",
    val text: String? = null,
    val preview: String? = null,
    val previewTruncated: Boolean = false,
    val streaming: Boolean = false,
    val final: Boolean = false,
    val name: String? = null,
    val title: String? = null,
    val summary: String? = null,
    val status: String? = null,
    val fileChange: Boolean = false,
    val filePath: String? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val parentToolUseId: String? = null,
    val children: List<AgentTimelineEntry> = emptyList(),
    val stepIds: List<String> = emptyList(),
    val attachments: List<AgentAttachment> = emptyList(),
    val nativeRef: String? = null,
    val resolved: Boolean = false,
    val decision: String? = null,
    val submitted: Boolean = false,
    val elicitationAction: String? = null,
    val approval: AgentApproval? = null,
    val questions: List<AgentQuestion> = emptyList(),
    val elicitation: AgentElicitationData? = null,
    val notice: AgentNoticeData? = null,
    val compaction: AgentCompactionData? = null,
    val privilege: PrivilegeRequestData? = null,
)

@Serializable
data class AgentTimelineTurn(
    val id: String = "",
    val status: String = "",
    val startedAt: Long = 0,
    val durationMs: Long? = null,
    val entries: List<AgentTimelineEntry> = emptyList(),
    val stepsSummary: AgentStepsSummary? = null,
    val fileChanges: AgentFileChangesSummary? = null,
)

@Serializable
data class AgentPlanStep(
    val id: String = "",
    val text: String = "",
    val status: String = "",
)

@Serializable
data class AgentPlanState(
    val steps: List<AgentPlanStep> = emptyList(),
    val explanation: String? = null,
    val text: String? = null,
    val draft: Boolean = false,
)

@Serializable
data class AgentTimelineSessionState(
    val title: String = "",
    val state: String = "",
    val mode: String = "",
    val sessionRef: String = "",
    val model: String = "",
    val models: List<AgentModel> = emptyList(),
    val commands: List<AgentCommand> = emptyList(),
    val skills: List<AgentSkill> = emptyList(),
    val effort: String = "",
    val readOnly: Boolean = false,
    val compacting: Boolean = false,
    val plan: AgentPlanState? = null,
    val tasks: List<AgentTaskEntry> = emptyList(),
    val mcpServers: List<AgentMCPServer> = emptyList(),
    val goal: AgentGoal? = null,
    val readOnlyError: String = "",
)

@Serializable
data class AgentTimelinePage(
    val view: String = "",
    val info: AgentSessionInfo? = null,
    val state: AgentTimelineSessionState = AgentTimelineSessionState(),
    val turns: List<AgentTimelineTurn> = emptyList(),
    val nextCursor: String = "",
    val hasMore: Boolean = false,
    val seq: Long = 0,
    val plan: AgentPlanState? = null,
)

@Serializable
data class AgentTimelineStep(
    val id: String = "",
    val turnId: String = "",
    val kind: String = "",
    val name: String? = null,
    val title: String? = null,
    val summary: String? = null,
    val status: String? = null,
    val preview: String? = null,
    val previewTruncated: Boolean = false,
    val streaming: Boolean = false,
    val fileChange: Boolean = false,
    val filePath: String? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val parentStepId: String? = null,
    val children: List<AgentTimelineStep> = emptyList(),
)

@Serializable
data class AgentStepListPage(
    val turnId: String = "",
    val steps: List<AgentTimelineStep> = emptyList(),
    val nextCursor: String = "",
    val hasMore: Boolean = false,
)

@Serializable
data class AgentToolImage(
    val mediaType: String? = null,
    val dataUrl: String = "",
    val name: String? = null,
)

@Serializable
data class AgentTimelineStepDetail(
    val stepId: String = "",
    val turnId: String = "",
    val kind: String = "",
    val name: String? = null,
    val title: String? = null,
    val summary: String? = null,
    val status: String? = null,
    val text: String? = null,
    val input: JsonElement? = null,
    val output: String? = null,
    val diff: String? = null,
    val error: String? = null,
    val images: List<AgentToolImage> = emptyList(),
    val imagesOmitted: Int = 0,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val filePath: String? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val children: List<AgentTimelineStepDetail> = emptyList(),
    val subEntries: List<AgentTimelineEntry> = emptyList(),
)

@Serializable
data class AgentDetailPage(
    val detail: AgentTimelineStepDetail = AgentTimelineStepDetail(),
    val nextCursor: String = "",
    val hasMore: Boolean = false,
    val truncated: Boolean = false,
    val seq: Long = 0,
)

@Serializable
data class AgentFileChangesPage(
    val turnId: String = "",
    val files: List<AgentFileChange> = emptyList(),
    val summary: AgentFileChangesSummary = AgentFileChangesSummary(),
    val seq: Long = 0,
)

@Serializable
data class AgentTimelineWatch(
    val turnIds: List<String> = emptyList(),
    val stepIds: List<String> = emptyList(),
    val fileChangeTurnIds: List<String> = emptyList(),
)

// ------------------------- 时间线事件数据 -------------------------

@Serializable
data class AgentToolEventData(
    val itemId: String = "",
    val name: String? = null,
    val title: String? = null,
    val status: String? = null,
    val input: JsonElement? = null,
    val output: String? = null,
    val outputDelta: String? = null,
    val diff: String? = null,
    val error: String? = null,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val filePath: String? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val images: List<AgentToolImage> = emptyList(),
    val imagesOmitted: Int = 0,
    val parentToolUseId: String? = null,
)

@Serializable
data class AgentTimelineTurnEventData(
    val turnId: String = "",
    val status: String? = null,
    val startedAt: Long = 0,
    val durationMs: Long? = null,
    val finalAssistantId: String? = null,
    val entry: AgentTimelineEntry? = null,
    val stepsSummary: AgentStepsSummary? = null,
    val fileChanges: AgentFileChangesSummary? = null,
)

@Serializable
data class AgentTimelineMessageEventData(
    val turnId: String = "",
    val messageId: String = "",
    val text: String = "",
    val streaming: Boolean = false,
    val final: Boolean = false,
)

@Serializable
data class AgentTimelineSummaryEventData(
    val turnId: String = "",
    val stepsSummary: AgentStepsSummary = AgentStepsSummary(),
    val fileChanges: AgentFileChangesSummary? = null,
    val status: String? = null,
)

@Serializable
data class AgentTimelineEntryEventData(
    val turnId: String = "",
    val entry: AgentTimelineEntry = AgentTimelineEntry(),
)

@Serializable
data class AgentTimelineEntriesEventData(
    val turnId: String = "",
    val entries: List<AgentTimelineEntry> = emptyList(),
)

@Serializable
data class AgentTimelineDetailEventData(
    val turnId: String = "",
    val stepId: String = "",
    val parentStepId: String? = null,
    val kind: String = "",
    val textDelta: String? = null,
    val tool: AgentToolEventData? = null,
    val subEntries: List<AgentTimelineEntry> = emptyList(),
    val done: Boolean = false,
)

@Serializable
data class AgentTimelineFileChangesEventData(
    val turnId: String = "",
    val files: List<AgentFileChange> = emptyList(),
    val summary: AgentFileChangesSummary = AgentFileChangesSummary(),
)

@Serializable
data class AgentAttachment(
    val id: String = "",
    val name: String = "",
    val path: String = "",
    val kind: String = "",
    val size: Long = 0,
    val previewDataUrl: String? = null,
    val copied: Boolean = false,
)

@Serializable
data class AgentInputPart(
    val type: String = "text",
    val text: String? = null,
    val name: String? = null,
    val path: String? = null,
    val attachmentId: String? = null,
    val messageId: String? = null,
)

@Serializable
data class AgentApproval(
    val requestId: String = "",
    val kind: String = "",
    val title: String = "",
    val description: String? = null,
    val toolName: String? = null,
    val input: JsonElement? = null,
    val options: List<String> = emptyList(),
    val allowSession: Boolean? = null,
    val cwd: String? = null,
    val commandActions: JsonElement? = null,
    val approvalKind: String? = null,
    val grantRoot: String? = null,
    val permissions: JsonElement? = null,
    val blockedPath: String? = null,
    val decisionReason: String? = null,
    val agentId: String? = null,
    val toolUseId: String? = null,
    val execPolicyAmendment: List<String>? = null,
    val networkPolicyAmendments: JsonElement? = null,
    val plan: String? = null,
)

@Serializable
data class AgentQuestion(
    val id: String = "",
    val header: String? = null,
    val question: String = "",
    val options: List<String>? = null,
    val optionDescriptions: List<String>? = null,
    val multiSelect: Boolean = false,
    val secret: Boolean = false,
)

@Serializable
data class AgentQuestionAnswer(
    val questionId: String = "",
    val answers: List<String> = emptyList(),
)

/** 旁问面板中的一条记录，只保存在应用内存中。 */
data class AgentSideQuestionEntry(
    val id: String,
    val question: String,
    val answer: String? = null,
    val error: String? = null,
    val pending: Boolean = false,
)

@Serializable
data class AgentSideQuestionTurn(
    val question: String = "",
    val response: String = "",
)

@Serializable
data class AgentRequestError(
    val message: String = "",
    val attempt: Int? = null,
    val maxRetries: Int? = null,
    val retrying: Boolean = false,
)

@Serializable
data class AgentTruncatePlan(
    val deleteCount: Int = 0,
    val adjustedForTurnBoundary: Boolean = false,
    val deleteFromMessageId: String? = null,
)

@Serializable
data class AgentSessionReadyData(
    val model: String? = null,
    val effort: String? = null,
    val sessionRef: String? = null,
    val mode: String? = null,
    val models: List<AgentModel>? = null,
    val commands: List<AgentCommand>? = null,
    val skills: List<AgentSkill>? = null,
)

@Serializable
data class AgentSessionStateData(
    val state: String? = null,
    val mode: String? = null,
)

@Serializable
data class AgentSessionTitleData(
    val title: String? = null,
)

/** 后台任务或子代理任务的统一状态。 */
@Serializable
data class AgentTaskEntry(
    val id: String = "",
    val kind: String? = null,
    val description: String? = null,
    val subagentType: String? = null,
    val status: String? = null,
    val isBackgrounded: Boolean = false,
    val parentId: String? = null,
    val toolUseId: String? = null,
    val stoppable: Boolean = false,
    val summary: String? = null,
    val error: String? = null,
    val lastToolName: String? = null,
    val tokens: Long? = null,
    val toolUses: Long? = null,
    val durationMs: Long? = null,
    val outputFile: String? = null,
)

@Serializable
data class AgentTaskData(
    val tasks: List<AgentTaskEntry> = emptyList(),
)

@Serializable
data class AgentUsageResetData(
    val reset: Boolean = false,
)

/** 非错误提示卡片数据，例如权限模式切换失败或权限被拒绝。 */
@Serializable
data class AgentNoticeData(
    val kind: String = "",
    val level: String = "warning",
    val text: String = "",
    val details: String? = null,
    val key: String? = null,
    val taskId: String? = null,
    val toolUseId: String? = null,
    val status: String? = null,
    val summary: String? = null,
    val outputFile: String? = null,
    val durationMs: Long? = null,
)

/** 审批卡片上的一个操作按钮。 */
data class AgentApprovalAction(
    val label: String,
    val value: String,
    val primary: Boolean = false,
    val danger: Boolean = false,
)

/** 按审批请求生成可用操作，缺省时兼容旧版四按钮请求。 */
fun agentApprovalActions(approval: AgentApproval): List<AgentApprovalAction> {
    val isPlan = approval.kind == "plan"
    var values = approval.options
    if (values.isEmpty()) {
        values = if (isPlan) listOf("plan-approve-auto", "plan-approve-manual", "plan-continue")
        else listOf("allow-once", "allow-session", "deny", "deny-interrupt")
    }
    if (!isPlan && approval.allowSession == false) {
        values = values.filterNot { it == "allow-session" }
    }
    val humanCommand = approval.approvalKind == "humanCommand"
    return values.mapNotNull { value ->
        when (value) {
            "allow-once" -> AgentApprovalAction(if (humanCommand) "允许" else "允许一次", value, primary = true)
            "allow-session" -> AgentApprovalAction("本次会话始终允许", value)
            "deny" -> AgentApprovalAction("拒绝并继续", value)
            "deny-interrupt" -> AgentApprovalAction("拒绝并中断", value, danger = true)
            "allow-execpolicy" -> AgentApprovalAction("以后允许同类命令", value)
            "allow-network" -> AgentApprovalAction("允许该主机", value)
            "plan-approve-auto" -> AgentApprovalAction("批准并自动接受编辑", value, primary = true)
            "plan-approve-manual" -> AgentApprovalAction("批准并逐项审批", value)
            "plan-continue" -> AgentApprovalAction("继续规划", value)
            else -> null
        }
    }
}

/** 返回审批决策的展示名称。 */
fun agentDecisionLabel(decision: String): String = when (decision) {
    "allow-once" -> "允许一次"
    "allow-session" -> "本次会话始终允许"
    "deny" -> "拒绝并继续"
    "deny-interrupt" -> "拒绝并中断"
    "allow-execpolicy" -> "以后允许同类命令"
    "allow-network" -> "允许该主机"
    "plan-approve-auto" -> "批准并自动接受编辑"
    "plan-approve-manual" -> "批准并逐项审批"
    "plan-continue" -> "继续规划"
    else -> decision
}

private fun formatJsonField(entry: JsonObject, key: String): String? =
    (entry[key] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }

/** 把 Codex 命令动作数组格式化为一行一条的摘要。 */
fun formatApprovalCommandActions(element: JsonElement?): String {
    if (element == null || element is JsonNull) return ""
    val array = element as? JsonArray ?: return element.toString()
    return array.map { entry ->
        when (entry) {
            is JsonPrimitive -> entry.contentOrNull.orEmpty()
            is JsonObject -> listOfNotNull(
                formatJsonField(entry, "name"),
                formatJsonField(entry, "command"),
                formatJsonField(entry, "path"),
                formatJsonField(entry, "query"),
            ).joinToString(" · ").ifBlank { formatJsonField(entry, "type") ?: entry.toString() }
            else -> entry.toString()
        }
    }.joinToString("\n")
}

private fun approvalKindLabel(kind: String): String = when (kind) {
    "humanCommand" -> "受管人工命令"
    "writeStdin" -> "终端输入"
    "command" -> "命令"
    else -> kind
}

/** 按可用字段生成审批详情，缺失字段自动省略。 */
fun agentApprovalDetails(approval: AgentApproval): List<Pair<String, String>> {
    val details = mutableListOf<Pair<String, String>>()
    approval.cwd?.takeIf { it.isNotBlank() }?.let { details += "工作目录" to it }
    approval.approvalKind?.takeIf { it.isNotBlank() }?.let { details += "审批类型" to approvalKindLabel(it) }
    val commandActions = formatApprovalCommandActions(approval.commandActions)
    if (commandActions.isNotBlank()) details += "命令动作" to commandActions
    approval.grantRoot?.takeIf { it.isNotBlank() }?.let { details += "授权根目录" to it }
    approval.permissions?.takeIf { it !is JsonNull && it.toString() != "{}" }?.let { details += "申请权限" to it.toString() }
    approval.blockedPath?.takeIf { it.isNotBlank() }?.let { details += "阻塞路径" to it }
    approval.decisionReason?.takeIf { it.isNotBlank() }?.let { details += "决定原因" to it }
    approval.agentId?.takeIf { it.isNotBlank() }?.let { details += "子代理" to it }
    approval.toolUseId?.takeIf { it.isNotBlank() }?.let { details += "工具调用" to it }
    approval.execPolicyAmendment?.takeIf { it.isNotEmpty() }?.let { details += "同类命令放行规则" to it.joinToString("\n") }
    approval.networkPolicyAmendments?.takeIf { it !is JsonNull && it.toString() != "[]" }?.let { details += "网络主机规则" to it.toString() }
    return details
}

@Serializable
data class AgentMCPServer(
    val name: String = "",
    val status: String = "",
    val authStatus: String? = null,
    val toolCount: Int? = null,
    val error: String? = null,
    val url: String? = null,
)

@Serializable
data class AgentMCPData(
    val servers: List<AgentMCPServer> = emptyList(),
)

@Serializable
data class AgentGoal(
    val threadId: String? = null,
    val objective: String = "",
    val status: String = "",
    val tokensUsed: Long? = null,
    val tokenBudget: Long? = null,
    val timeUsedSeconds: Long? = null,
    val updatedAt: Long? = null,
)

@Serializable
data class AgentGoalEventData(
    val goal: AgentGoal? = null,
)

@Serializable
data class AgentElicitationOption(
    val value: String = "",
    val label: String = "",
)

@Serializable
data class AgentElicitationField(
    val name: String = "",
    val title: String? = null,
    val description: String? = null,
    val type: String = "string",
    val required: Boolean = false,
    val options: List<AgentElicitationOption>? = null,
)

@Serializable
data class AgentElicitationSchema(
    val fields: List<AgentElicitationField> = emptyList(),
)

@Serializable
data class AgentElicitationData(
    val requestId: String = "",
    val serverName: String? = null,
    val message: String? = null,
    val mode: String = "unsupported",
    val schema: AgentElicitationSchema? = null,
    val url: String? = null,
    val elicitationId: String? = null,
)

@Serializable
data class AgentElicitationResolvedData(
    val requestId: String = "",
    val action: String = "",
)

@Serializable
data class AgentRewindFilesResult(
    val canRewind: Boolean = false,
    val filesChanged: List<String>? = null,
    val insertions: Int = 0,
    val deletions: Int = 0,
    val skippedLinks: Int = 0,
)

@Serializable
data class AgentFileLink(
    val kind: String = "file",
    val name: String = "",
    val path: String = "",
    val url: String = "",
    val size: Long = 0,
)

@Serializable
data class AgentReviewTarget(
    val type: String = "uncommittedChanges",
    val branch: String? = null,
    val sha: String? = null,
    val title: String? = null,
    val instructions: String? = null,
)

/** 返回 MCP 服务连接状态的中文名称。 */
fun mcpStatusLabel(status: String): String = when (status) {
    "connected" -> "已连接"
    "pending" -> "连接中"
    "failed" -> "连接失败"
    "needs-auth" -> "需要认证"
    "disabled" -> "已停用"
    "unknown", "" -> "未知"
    else -> status
}

/** 返回 MCP 认证状态的中文名称。 */
fun mcpAuthStatusLabel(status: String): String = when (status) {
    "oAuth" -> "OAuth"
    "bearerToken" -> "Bearer Token"
    "notLoggedIn" -> "未登录"
    "unsupported" -> "不支持认证"
    "unknown" -> "未知"
    else -> status
}

/** 返回 Codex 目标状态的中文名称。 */
fun goalStatusLabel(status: String): String = when (status) {
    "active" -> "进行中"
    "paused" -> "已暂停"
    "blocked" -> "受阻"
    "usageLimited" -> "用量受限"
    "budgetLimited" -> "预算受限"
    "complete" -> "已完成"
    else -> status.ifBlank { "未知" }
}

/** 校验表单授权字段并生成提交内容；返回内容或错误文案。 */
fun buildElicitationContent(
    fields: List<AgentElicitationField>,
    values: Map<String, Any?>,
): Pair<Map<String, Any>?, String?> {
    val content = linkedMapOf<String, Any>()
    for (field in fields) {
        val label = field.title?.trim().orEmpty().ifBlank { field.name }
        val raw = values[field.name]
        when (field.type) {
            "boolean" -> {
                val checked = raw == true
                if (field.required || raw != null) content[field.name] = checked
            }
            "multiSelect" -> {
                val selected = (raw as? List<*>)?.filterIsInstance<String>().orEmpty()
                if (selected.isEmpty()) {
                    if (field.required) return null to "请选择$label"
                    continue
                }
                val allowed = field.options.orEmpty().map { it.value }.toSet()
                if (allowed.isNotEmpty() && selected.any { it !in allowed }) return null to "${label}包含无效选项"
                content[field.name] = selected
            }
            "number", "integer" -> {
                val text = raw?.toString()?.trim().orEmpty()
                if (text.isEmpty()) {
                    if (field.required) return null to "请填写$label"
                    continue
                }
                val number = text.toDoubleOrNull()
                if (number == null || !number.isFinite()) return null to "${label}必须是数字"
                if (field.type == "integer" && number != Math.floor(number)) return null to "${label}必须是整数"
                content[field.name] = if (field.type == "integer") number.toLong() else number
            }
            "enum" -> {
                val text = raw?.toString()?.trim().orEmpty()
                if (text.isEmpty()) {
                    if (field.required) return null to "请选择$label"
                    continue
                }
                val allowed = field.options.orEmpty().map { it.value }.toSet()
                if (allowed.isNotEmpty() && text !in allowed) return null to "${label}包含无效选项"
                content[field.name] = text
            }
            else -> {
                val text = raw?.toString()?.trim().orEmpty()
                if (text.isEmpty()) {
                    if (field.required) return null to "请填写$label"
                    continue
                }
                content[field.name] = text
            }
        }
    }
    return content to null
}

/** 校验并生成代码审查目标；返回目标或可读错误。 */
fun buildReviewTarget(
    type: String,
    branch: String?,
    sha: String?,
    instructions: String?,
): Pair<AgentReviewTarget?, String?> = when (type) {
    "uncommittedChanges" -> Pair(AgentReviewTarget(type = type), null)
    "baseBranch" -> {
        val value = branch?.trim().orEmpty()
        if (value.isEmpty()) Pair(null, "请填写基准分支") else Pair(AgentReviewTarget(type = type, branch = value), null)
    }
    "commit" -> {
        val value = sha?.trim().orEmpty()
        if (value.isEmpty()) Pair(null, "请填写提交 SHA") else Pair(AgentReviewTarget(type = type, sha = value), null)
    }
    "custom" -> {
        val value = instructions?.trim().orEmpty()
        if (value.isEmpty()) Pair(null, "请填写自定义审查说明") else Pair(AgentReviewTarget(type = type, instructions = value), null)
    }
    else -> Pair(null, "不支持的审查目标")
}

@Serializable
data class AgentRequestErrorData(
    val message: String = "",
    val attempt: Int? = null,
    val maxRetries: Int? = null,
    val retrying: Boolean = false,
)

@Serializable
data class AgentExitedData(
    val exitCode: Int? = null,
    val reason: String? = null,
)

@Serializable
data class AgentCommandsUpdatedData(
    val commands: List<AgentCommand>? = null,
    val skills: List<AgentSkill>? = null,
    val models: List<AgentModel>? = null,
    val model: String? = null,
    val effort: String? = null,
)

@Serializable
data class GitLabConnectionDefaults(
    val address: String = "",
    val username: String = "",
    val token: String = "",
)

@Serializable
data class GitLabProject(
    val id: Long = 0,
    val name: String = "",
    val pathWithNamespace: String = "",
    val sshUrl: String = "",
    val httpUrl: String = "",
    val archived: Boolean = false,
    val visibility: String = "",
    val imported: Boolean = false,
)

@Serializable
data class GitLabProjectListResult(
    val projects: List<GitLabProject> = emptyList(),
    val usesPlainHttp: Boolean = false,
)

@Serializable
data class GitLabImportResult(
    val imported: Int = 0,
    val skipped: Int = 0,
    val infos: List<ExtraInfo> = emptyList(),
)

@Serializable
data class GitRepositoryRecord(
    val path: String = "",
    val branch: String? = null,
    val remote: String? = null,
    val notice: String? = null,
    val dirty: Boolean = false,
    val hasUpstream: Boolean = false,
    val remoteBranchExists: Boolean = false,
    val synchronized: Boolean = false,
    val action: String = "none",
)

@Serializable
data class ServerDirectoryEntry(
    val name: String = "",
    val path: String = "",
)

@Serializable
data class ServerDirectoryListing(
    val path: String = "",
    val parent: String? = null,
    val directories: List<ServerDirectoryEntry> = emptyList(),
)

@Serializable
data class TerminalFontCandidate(
    val family: String = "",
    val spacing: String = "mono",
)

@Serializable
data class DeviceView(
    val id: String = "",
    val name: String = "",
    val createdAt: String = "",
    val lastActiveAt: String = "",
    val expiresAt: String = "",
    val lastIp: String? = null,
)

@Serializable
data class LoginResult(
    val device: DeviceView = DeviceView(),
)

@Serializable
data class TaskMenuCommandResult(
    val terminal: TerminalInfo? = null,
)

fun JsonElement?.stringOrNull(): String? {
    if (this == null || this is JsonNull) return null
    return (this as? kotlinx.serialization.json.JsonPrimitive)?.content
}

fun JsonElement?.booleanOrNull(): Boolean? =
    (this as? kotlinx.serialization.json.JsonPrimitive)?.content?.toBooleanStrictOrNull()

fun JsonElement?.intOrNull(): Int? =
    (this as? kotlinx.serialization.json.JsonPrimitive)?.content?.toIntOrNull()
