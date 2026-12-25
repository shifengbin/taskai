package com.taskai.remote.state

import android.content.SharedPreferences
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.LocalAppearance
import kotlinx.serialization.Serializable

@Serializable
data class OpenTerminalState(
    val taskId: String = "",
    val terminalId: String = "",
    val alias: String? = null,
)

@Serializable
data class OpenAgentState(
    val taskId: String = "",
    val sessionId: String = "",
    val agent: String = "claude",
    val sessionRef: String? = null,
    val alias: String? = null,
    val command: String? = null,
)

@Serializable
data class TerminalNoteEntry(
    val original: String = "",
    val note: String = "",
)

/** 上次停留的页面信息，用于下次启动恢复任务详情、终端或聊天页面。 */
@Serializable
data class LastPageState(
    val kind: String = "",
    val taskId: String = "",
    val terminalId: String = "",
    val agentSessionId: String = "",
    val agent: String = "",
    val sessionRef: String = "",
    /** 是否由会记录“回到列表页”的版本写入；旧记录无法判断是否已退回列表，不参与启动恢复。 */
    val listAware: Boolean = false,
)

@Serializable
data class LocalUiState(
    val terminalAliases: Map<String, String> = emptyMap(),
    val agentAliases: Map<String, String> = emptyMap(),
    val terminalNotes: Map<String, List<TerminalNoteEntry>> = emptyMap(),
    val noteClearAfterAction: Map<String, Boolean> = emptyMap(),
    val openTerminals: List<OpenTerminalState> = emptyList(),
    val openAgents: List<OpenAgentState> = emptyList(),
    val selectedTaskStatus: String = "pending",
    val agentDrafts: Map<String, String> = emptyMap(),
    val collapsedTaskIds: List<String> = emptyList(),
    val lastPage: LastPageState? = null,
    val localBackgroundImagePath: String? = null,
    val localBackgroundVideoPath: String? = null,
    val appearance: LocalAppearance = LocalAppearance(),
)

/** 只保存在本机的界面状态：别名、备注、打开的会话和选中的任务状态。 */
class LocalUiStore(private val prefs: SharedPreferences) {
    private var cached: LocalUiState? = null

    fun load(): LocalUiState {
        cached?.let { return it }
        val raw = prefs.getString(KEY_STATE, null)
        val state = if (raw.isNullOrBlank()) {
            LocalUiState()
        } else {
            try {
                AppJson.decodeFromString(LocalUiState.serializer(), raw)
            } catch (_: Exception) {
                LocalUiState()
            }
        }
        cached = state
        return state
    }

    /** 保存本地界面状态；immediate 为 true 时同步写盘，避免进程很快被结束时丢失打开会话变更。 */
    fun save(state: LocalUiState, immediate: Boolean = false) {
        cached = state
        val editor = prefs.edit().putString(KEY_STATE, AppJson.encodeToString(LocalUiState.serializer(), state))
        if (immediate) editor.commit() else editor.apply()
    }

    fun update(transform: (LocalUiState) -> LocalUiState): LocalUiState {
        val next = transform(load())
        save(next)
        return next
    }

    private companion object {
        const val KEY_STATE = "local.ui.state.v2"
    }
}
