package com.taskai.remote.model

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull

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
    val agent: String = "claude",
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

@Serializable
data class AgentEvent(
    val taskId: String = "",
    val sessionId: String = "",
    val agent: String = "claude",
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

@Serializable
data class AgentSessionSnapshot(
    val info: AgentSessionInfo = AgentSessionInfo(),
    val events: List<AgentEvent> = emptyList(),
    val seq: Long = 0,
    val truncated: Boolean = false,
)

@Serializable
data class AgentHistorySummary(
    val agent: String = "claude",
    val sessionRef: String = "",
    val cwd: String = "",
    val title: String = "",
    val updatedAt: String = "",
    val alias: String? = null,
)

@Serializable
data class AgentHistoryItem(
    val id: String = "",
    val kind: String = "assistant",
    val text: String? = null,
    val name: String? = null,
    val title: String? = null,
    val status: String? = null,
    val input: JsonElement? = null,
    val output: String? = null,
    val error: String? = null,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val filePath: String? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val diff: String? = null,
)

@Serializable
data class AgentHistoryPage(
    val items: List<AgentHistoryItem> = emptyList(),
    val nextCursor: String = "",
    val hasMore: Boolean = false,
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
data class AgentChatItem(
    val id: String = "",
    val kind: String = "assistant",
    val text: String? = null,
    val streaming: Boolean = false,
    val name: String? = null,
    val title: String? = null,
    val status: String? = null,
    val input: JsonElement? = null,
    val output: String? = null,
    val error: String? = null,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val filePath: String? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val diff: String? = null,
    val request: AgentApproval? = null,
    val questions: List<AgentQuestion> = emptyList(),
    val privilege: PrivilegeRequestData? = null,
    val decision: String? = null,
    val submitted: Boolean = false,
    val attachments: List<AgentAttachment> = emptyList(),
    val nativeRef: String? = null,
)

@Serializable
data class AgentRequestError(
    val message: String = "",
    val attempt: Int? = null,
    val maxRetries: Int? = null,
    val retrying: Boolean = false,
)

@Serializable
data class AgentChatState(
    val items: List<AgentChatItem> = emptyList(),
    val pendingApprovals: List<String> = emptyList(),
    val requestError: AgentRequestError? = null,
    val lastError: String? = null,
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

@Serializable
data class AgentMessageData(
    val itemId: String = "",
    val text: String = "",
)

@Serializable
data class AgentToolData(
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
)

@Serializable
data class AgentTurnData(
    val turnId: String? = null,
    val status: String? = null,
    val error: String? = null,
    val queued: Boolean = false,
)

@Serializable
data class AgentApprovalData(
    val requestId: String = "",
    val kind: String = "",
    val title: String = "",
    val description: String? = null,
    val toolName: String? = null,
    val input: JsonElement? = null,
    val options: List<String> = emptyList(),
)

@Serializable
data class AgentQuestionData(
    val requestId: String = "",
    val questions: List<AgentQuestion> = emptyList(),
)

@Serializable
data class AgentUserMessageAttachment(
    val id: String = "",
    val name: String = "",
    val kind: String? = null,
    val size: Long = 0,
    val previewDataUrl: String? = null,
)

@Serializable
data class AgentUserMessageData(
    val messageId: String = "",
    val text: String? = null,
    val attachments: List<AgentUserMessageAttachment> = emptyList(),
    val nativeRef: String? = null,
)

@Serializable
data class AgentResolutionData(
    val requestId: String = "",
    val decision: String? = null,
)

@Serializable
data class AgentErrorData(
    val message: String = "",
    val code: String? = null,
)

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
