package com.taskai.remote.state

import com.taskai.remote.model.AgentInputPart
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.SettingsRecord
import com.taskai.remote.model.TaskExtraInfo
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement

/** 构造任务创建/更新和设置保存的远程调用参数，便于统一校验与测试。 */
object TaskRpcPayloads {
    data class RpcCall(val method: String, val args: List<JsonElement>)

    fun createTask(
        title: String,
        description: String,
        color: String,
        extraInfo: List<TaskExtraInfo>,
        templateFields: Map<String, JsonElement>,
        lifecycleChains: Map<String, String>,
    ): RpcCall {
        val hasExtra = extraInfo.isNotEmpty()
        val hasTemplate = templateFields.isNotEmpty()
        val hasChains = lifecycleChains.isNotEmpty()
        val extraArg = encodeExtraInfos(extraInfo)
        val templateArg = encodeTemplateFields(templateFields)
        val chainArg = encodeStringMap(lifecycleChains)
        return when {
            hasTemplate && hasChains -> RpcCall(
                "CreateTaskWithExtraInfoTemplateFieldsAndLifecycleChains",
                listOf(JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg, templateArg, chainArg),
            )
            hasTemplate -> RpcCall(
                "CreateTaskWithExtraInfoAndTemplateFields",
                listOf(JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg, templateArg),
            )
            hasChains -> RpcCall(
                "CreateTaskWithExtraInfoAndLifecycleChains",
                listOf(JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg, chainArg),
            )
            hasExtra -> RpcCall(
                "CreateTaskWithExtraInfo",
                listOf(JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg),
            )
            else -> RpcCall(
                "CreateTask",
                listOf(JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color)),
            )
        }
    }

    fun updateTask(
        taskId: String,
        title: String,
        description: String,
        color: String,
        extraInfo: List<TaskExtraInfo>,
        templateFields: Map<String, JsonElement>,
        lifecycleChains: Map<String, String>,
    ): RpcCall {
        val hasExtra = extraInfo.isNotEmpty()
        val hasTemplate = templateFields.isNotEmpty()
        val hasChains = lifecycleChains.isNotEmpty()
        val extraArg = encodeExtraInfos(extraInfo)
        val templateArg = encodeTemplateFields(templateFields)
        val chainArg = encodeStringMap(lifecycleChains)
        return when {
            hasTemplate && hasChains -> RpcCall(
                "UpdateTaskWithExtraInfoTemplateFieldsAndLifecycleChains",
                listOf(JsonPrimitive(taskId), JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg, templateArg, chainArg),
            )
            hasTemplate -> RpcCall(
                "UpdateTaskWithExtraInfoAndTemplateFields",
                listOf(JsonPrimitive(taskId), JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg, templateArg),
            )
            hasChains -> RpcCall(
                "UpdateTaskWithExtraInfoAndLifecycleChains",
                listOf(JsonPrimitive(taskId), JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg, chainArg),
            )
            hasExtra -> RpcCall(
                "UpdateTaskWithExtraInfo",
                listOf(JsonPrimitive(taskId), JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color), extraArg),
            )
            else -> RpcCall(
                "UpdateTask",
                listOf(JsonPrimitive(taskId), JsonPrimitive(title), JsonPrimitive(description), JsonPrimitive(color)),
            )
        }
    }

    /** 保存设置时去掉由专用接口管理的生命周期配置，并保留服务端当前远程访问字段。 */
    fun settingsPayload(next: SettingsRecord, current: SettingsRecord?): JsonObject {
        val encoded = AppJson.encodeToJsonElement(SettingsRecord.serializer(), next) as JsonObject
        val map = encoded.toMutableMap()
        map.remove("lifecycleCommands")
        map.remove("lifecycleChains")
        map.remove("lifecyclePresets")
        map.remove("defaultLifecyclePresetId")
        if (current != null) {
            map["remoteAccessEnabled"] = JsonPrimitive(current.remoteAccessEnabled)
            map["remoteAccessPort"] = JsonPrimitive(current.remoteAccessPort)
            map["remoteAccessPublicOrigin"] = JsonPrimitive(current.remoteAccessPublicOrigin)
            // 安卓端聊天背景只属于本机，保存其他设置时保持服务端背景设置不变。
            map["agentChatBackground"] = JsonPrimitive(current.agentChatBackground)
        }
        return JsonObject(map)
    }

    /** 给首条输入片段附带本地消息 ID，用于服务端回放事件去重。 */
    fun withAgentMessageId(parts: List<AgentInputPart>, messageId: String): List<AgentInputPart> {
        if (parts.any { it.messageId != null }) return parts
        if (parts.isEmpty()) return listOf(AgentInputPart(type = "text", text = "", messageId = messageId))
        return parts.mapIndexed { index, part -> if (index == 0) part.copy(messageId = messageId) else part }
    }

    fun encodeExtraInfos(list: List<TaskExtraInfo>): JsonElement =
        AppJson.encodeToJsonElement(ListSerializer(TaskExtraInfo.serializer()), list)

    fun encodeTemplateFields(map: Map<String, JsonElement>): JsonElement =
        AppJson.encodeToJsonElement(MapSerializer(String.serializer(), JsonElement.serializer()), map)

    fun encodeStringMap(map: Map<String, String>): JsonElement =
        AppJson.encodeToJsonElement(MapSerializer(String.serializer(), String.serializer()), map)
}
