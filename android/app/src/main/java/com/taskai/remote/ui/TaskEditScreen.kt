package com.taskai.remote.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.taskai.remote.model.AppJson
import com.taskai.remote.model.ExtraInfo
import com.taskai.remote.model.ExtraInfoParameter
import com.taskai.remote.model.ExtraInfoTemplate
import com.taskai.remote.model.LifecycleCommandChain
import com.taskai.remote.model.LifecyclePreset
import com.taskai.remote.model.ServerDirectoryEntry
import com.taskai.remote.model.ServerDirectoryListing
import com.taskai.remote.model.SettingsRecord
import com.taskai.remote.model.TaskRecord
import com.taskai.remote.model.TaskExtraInfo
import com.taskai.remote.model.TaskTemplate
import com.taskai.remote.model.TaskTemplateField
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import java.util.UUID

/** 编辑已有任务时沿用其模板选择，未选择模板的新任务才回退到默认模板。 */
fun resolveTaskTemplateId(existing: TaskRecord?, settings: SettingsRecord?, taskTemplates: List<TaskTemplate>): String {
    if (existing != null) return existing.taskTemplateId.orEmpty()
    return settings?.activeTaskTemplateId?.takeIf { it.isNotBlank() }
        ?: taskTemplates.firstOrNull()?.id.orEmpty()
}

private val TASK_COLOR_OPTIONS = listOf(
    "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6",
    "#3b82f6", "#6366f1", "#a855f7", "#ec4899",
)

private val LIFECYCLE_HOOKS = listOf(
    "beforeStart" to "开始前",
    "postStart" to "开始后",
    "beforeEnd" to "结束前",
    "postEnd" to "结束后",
    "updateTask" to "更新任务后",
)

private const val CUSTOM_LIFECYCLE_PRESET_ID = "__custom__"

private fun lifecycleChainsEqual(left: Map<String, String>, right: Map<String, String>): Boolean =
    LIFECYCLE_HOOKS.all { (hook, _) -> left[hook].orEmpty() == right[hook].orEmpty() }

private fun matchingLifecyclePresetId(presets: List<LifecyclePreset>, chains: Map<String, String>): String? =
    presets.firstOrNull { lifecycleChainsEqual(it.chains, chains) }?.id

@Composable
fun TaskEditScreen(
    viewModel: TaskAIViewModel,
    taskId: String?,
    onBack: () -> Unit,
) {
    val tasks by viewModel.tasks.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val templates by viewModel.extraInfoTemplates.collectAsStateWithLifecycle()
    val infos by viewModel.extraInfos.collectAsStateWithLifecycle()
    val chains by viewModel.lifecycleChains.collectAsStateWithLifecycle()
    val presets by viewModel.lifecyclePresets.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val existing = taskId?.let { id -> tasks.firstOrNull { it.id == id } }

    val taskTemplates = settings?.taskTemplates.orEmpty()
    val defaultTemplateId = resolveTaskTemplateId(existing, settings, taskTemplates)

    var title by remember(taskId) { mutableStateOf(existing?.title.orEmpty()) }
    var description by remember(taskId) { mutableStateOf(existing?.description.orEmpty()) }
    var color by remember(taskId) { mutableStateOf(existing?.color?.takeIf { it.isNotBlank() } ?: TASK_COLOR_OPTIONS.random()) }
    var templateId by remember(taskId) { mutableStateOf(defaultTemplateId) }
    var templateFields by remember(taskId) {
        mutableStateOf(
            mergeTemplateFields(
                existing?.templateFields.orEmpty(),
                taskTemplates.firstOrNull { it.id == defaultTemplateId },
            ),
        )
    }
    val defaultPresetId = settings?.defaultLifecyclePresetId.orEmpty()
    val defaultPreset = presets.firstOrNull { it.id == defaultPresetId }
    val initialLifecycleChains = existing?.lifecycleChains ?: defaultPreset?.chains.orEmpty()
    val initialPresetId = if (existing != null) {
        matchingLifecyclePresetId(presets, initialLifecycleChains)
            ?: if (initialLifecycleChains.isNotEmpty()) CUSTOM_LIFECYCLE_PRESET_ID else ""
    } else {
        defaultPreset?.id.orEmpty()
    }
    var extraInfo by remember(taskId) { mutableStateOf(existing?.extraInfo.orEmpty()) }
    var lifecycleChains by remember(taskId) { mutableStateOf(initialLifecycleChains) }
    var presetId by remember(taskId) { mutableStateOf(initialPresetId) }
    var presetTouched by remember(taskId) { mutableStateOf(false) }

    LaunchedEffect(presets, settings) {
        if (presetTouched) return@LaunchedEffect
        if (existing == null) {
            val preset = presets.firstOrNull { it.id == settings?.defaultLifecyclePresetId }
            if (preset != null && lifecycleChains.isEmpty()) {
                lifecycleChains = preset.chains
                presetId = preset.id
            }
        } else if (presetId.isEmpty()) {
            val matched = matchingLifecyclePresetId(presets, lifecycleChains)
            if (matched != null) presetId = matched
            else if (lifecycleChains.isNotEmpty()) presetId = CUSTOM_LIFECYCLE_PRESET_ID
        }
    }
    var saving by remember { mutableStateOf(false) }
    var pickerFieldKey by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf("") }

    val currentTemplate = taskTemplates.firstOrNull { it.id == templateId }
    val chainEditable = existing == null || existing.status == "pending"

    fun selectTemplate(id: String) {
        templateId = id
        val next = taskTemplates.firstOrNull { it.id == id }
        val merged = mutableMapOf<String, JsonElement>()
        next?.fields?.forEach { field ->
            merged[field.key] = templateFields[field.key] ?: field.defaultValue ?: defaultJsonForField(field)
        }
        templateFields = merged
    }

    fun setFieldValue(key: String, value: JsonElement) {
        templateFields = templateFields + (key to value)
    }

    AppScreen(
        title = if (existing == null) "新建任务" else "编辑任务",
        onBack = onBack,
        actions = {
            TextButton(
                onClick = {
                    if (saving) return@TextButton
                    val trimmedTitle = title.trim()
                    if (trimmedTitle.isEmpty()) {
                        message = "任务标题不能为空"
                        return@TextButton
                    }
                    if (!isValidTaskColor(color)) {
                        message = "任务颜色格式应为 #RRGGBB"
                        return@TextButton
                    }
                    color = color.trim().lowercase()
                    val missing = currentTemplate?.fields?.firstOrNull { field ->
                        field.required && isTemplateValueEmpty(field, templateFields[field.key] ?: field.defaultValue)
                    }
                    if (missing != null) {
                        message = "请填写模板字段：${missing.displayName}"
                        return@TextButton
                    }
                    saving = true
                    message = ""
                    scope.launch {
                        val result = if (existing == null) {
                            viewModel.createTask(trimmedTitle, description, color, extraInfo, templateFields, lifecycleChains)
                        } else {
                            viewModel.updateTask(existing.id, trimmedTitle, description, color, extraInfo, templateFields, lifecycleChains)
                        }
                        saving = false
                        if (result != null) onBack()
                    }
                },
                enabled = !saving,
            ) { Text(if (saving) "保存中…" else "保存") }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (message.isNotBlank()) ErrorBanner(message)

            SectionCard(title = "基本信息") {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("标题") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text("任务描述") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                Text("任务颜色", style = MaterialTheme.typography.labelLarge)
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    TASK_COLOR_OPTIONS.forEach { option ->
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .background(parseHexColor(option), CircleShape)
                                .clickable { color = option },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (option.equals(color.trim(), ignoreCase = true)) {
                                Text("✓", color = androidx.compose.ui.graphics.Color.White, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                OutlinedTextField(
                    value = color,
                    onValueChange = { color = it },
                    label = { Text("自定义颜色（#RRGGBB）") },
                    singleLine = true,
                    isError = color.isNotBlank() && !isValidTaskColor(color),
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            SectionCard(title = "任务模板") {
                var templateMenu by remember { mutableStateOf(false) }
                Box {
                    OutlinedButton(onClick = { templateMenu = true }, modifier = Modifier.fillMaxWidth()) {
                        Text(currentTemplate?.name ?: "不选择模板")
                    }
                    DropdownMenu(expanded = templateMenu, onDismissRequest = { templateMenu = false }) {
                        DropdownMenuItem(text = { Text("不选择模板") }, onClick = {
                            templateMenu = false
                            selectTemplate("")
                        })
                        taskTemplates.forEach { template ->
                            DropdownMenuItem(text = { Text(template.name) }, onClick = {
                                templateMenu = false
                                selectTemplate(template.id)
                            })
                        }
                    }
                }
                currentTemplate?.fields?.forEach { field ->
                    TemplateFieldEditor(
                        field = field,
                        value = templateFields[field.key] ?: field.defaultValue,
                        locked = existing != null && field.updatable == false,
                        onValueChange = { setFieldValue(field.key, it) },
                        onPickDirectory = { pickerFieldKey = field.key },
                    )
                }
            }

            SectionCard(title = "附加信息") {
                ExtraInfoSelector(
                    templates = templates,
                    infos = infos,
                    extraInfo = extraInfo,
                    onChange = { extraInfo = it },
                )
            }

            SectionCard(title = "生命周期命令链") {
                if (!chainEditable) {
                    Text("执行中和已完成任务不可修改生命周期链", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (chainEditable && presets.isNotEmpty()) {
                    var presetMenu by remember { mutableStateOf(false) }
                    Box(modifier = Modifier.fillMaxWidth()) {
                        OutlinedButton(onClick = { presetMenu = true }, modifier = Modifier.fillMaxWidth()) {
                            val selectedPresetName = when {
                                presetId == CUSTOM_LIFECYCLE_PRESET_ID -> "自定义"
                                else -> presets.firstOrNull { it.id == presetId }?.name ?: "不使用预设"
                            }
                            Text(selectedPresetName)
                        }
                        DropdownMenu(expanded = presetMenu, onDismissRequest = { presetMenu = false }) {
                            DropdownMenuItem(text = { Text("不使用预设") }, onClick = {
                                presetMenu = false
                                presetTouched = true
                                presetId = ""
                                lifecycleChains = emptyMap()
                            })
                            presets.forEach { preset ->
                                DropdownMenuItem(text = {
                                    Text(preset.name + if (preset.id == defaultPresetId) "（默认）" else "")
                                }, onClick = {
                                    presetMenu = false
                                    presetTouched = true
                                    presetId = preset.id
                                    lifecycleChains = preset.chains
                                })
                            }
                            if (presetId == CUSTOM_LIFECYCLE_PRESET_ID) {
                                DropdownMenuItem(text = { Text("自定义") }, enabled = false, onClick = {})
                            }
                        }
                    }
                }
                LIFECYCLE_HOOKS.forEach { (hook, label) ->
                    val applicable = chains.filter { it.applicableHooks.contains(hook) }
                    var hookMenu by remember(hook) { mutableStateOf(false) }
                    val selectedChainId = lifecycleChains[hook].orEmpty()
                    val selectedChain = chains.firstOrNull { it.id == selectedChainId }
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(label, modifier = Modifier.padding(end = 8.dp))
                        Box(modifier = Modifier.weight(1f)) {
                            OutlinedButton(
                                onClick = { if (chainEditable) hookMenu = true },
                                enabled = chainEditable,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(selectedChain?.name ?: "未选择") }
                            DropdownMenu(expanded = hookMenu, onDismissRequest = { hookMenu = false }) {
                                DropdownMenuItem(text = { Text("未选择") }, onClick = {
                                    hookMenu = false
                                    presetTouched = true
                                    lifecycleChains = lifecycleChains - hook
                                    presetId = CUSTOM_LIFECYCLE_PRESET_ID
                                })
                                applicable.forEach { chain ->
                                    DropdownMenuItem(text = { Text(chain.name) }, onClick = {
                                        hookMenu = false
                                        presetTouched = true
                                        lifecycleChains = lifecycleChains + (hook to chain.id)
                                        presetId = CUSTOM_LIFECYCLE_PRESET_ID
                                    })
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
        }
    }

    pickerFieldKey?.let { fieldKey ->
        val field = currentTemplate?.fields?.firstOrNull { it.key == fieldKey }
        DirectoryPickerDialog(
            viewModel = viewModel,
            multiple = field?.multiple == true || field?.inputType == "directories",
            onDismiss = { pickerFieldKey = null },
            onSelect = { path ->
                val existingPaths = directoryPaths(templateFields[fieldKey])
                val next = if (field?.multiple == true && existingPaths.isNotEmpty()) {
                    (existingPaths + path).distinct()
                } else {
                    listOf(path)
                }
                setFieldValue(fieldKey, JsonArray(next.map { JsonPrimitive(it) }))
                pickerFieldKey = null
            },
        )
    }
}

@Composable
private fun TemplateFieldEditor(
    field: TaskTemplateField,
    value: JsonElement?,
    locked: Boolean,
    onValueChange: (JsonElement) -> Unit,
    onPickDirectory: () -> Unit,
) {
    val lockedHint = if (locked) "（创建后不可更新）" else ""
    Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
        val label = field.displayName.ifBlank { field.key } + if (field.required) " *" else ""
        when (field.inputType) {
            "bool" -> Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = (value as? JsonPrimitive)?.booleanOrNull ?: false,
                    onCheckedChange = { checked -> onValueChange(JsonPrimitive(checked)) },
                    enabled = !locked,
                )
                Text(label + lockedHint)
            }
            "directories" -> {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(label, style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
                    if (locked) {
                        Text("创建后不可更新", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                val paths = directoryPaths(value)
                paths.forEach { path ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(path, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                        if (!locked) {
                            TextButton(onClick = {
                                val remaining = paths.filterNot { it == path }
                                onValueChange(JsonArray(remaining.map { JsonPrimitive(it) }))
                            }) { Text("移除") }
                        }
                    }
                }
                if (!locked) {
                    OutlinedButton(onClick = onPickDirectory, modifier = Modifier.fillMaxWidth()) {
                        Text("选择服务器目录")
                    }
                }
            }
            else -> {
                val text = (value as? JsonPrimitive)?.content.orEmpty()
                OutlinedTextField(
                    value = text,
                    onValueChange = { onValueChange(JsonPrimitive(it)) },
                    label = { Text(label) },
                    supportingText = if (locked) { { Text("创建后不可更新") } } else null,
                    enabled = !locked,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun ExtraInfoSelector(
    templates: List<ExtraInfoTemplate>,
    infos: List<ExtraInfo>,
    extraInfo: List<TaskExtraInfo>,
    onChange: (List<TaskExtraInfo>) -> Unit,
) {
    val catalogues = templates.map { it.catalogue }.filter { it.isNotBlank() }.distinct()
    var catalogue by remember(templates) { mutableStateOf(catalogues.firstOrNull().orEmpty()) }
    var catalogueMenu by remember { mutableStateOf(false) }
    var search by remember { mutableStateOf("") }
    val templatesById = templates.associateBy { it.id }
    val infoIds = infos.map { it.id }.toSet()
    val deletedSnapshots = extraInfo.filter { it.informationId.isNullOrBlank() || it.informationId !in infoIds }
    val selectedByInfoId = extraInfo.filter { !it.informationId.isNullOrBlank() }.associateBy { it.informationId!! }

    Text("已选择 ${extraInfo.size} 项", color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (catalogues.isNotEmpty()) {
        Box(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            OutlinedButton(onClick = { catalogueMenu = true }, modifier = Modifier.fillMaxWidth()) {
                Text("分类：${catalogue.ifBlank { "全部" }}")
            }
            DropdownMenu(expanded = catalogueMenu, onDismissRequest = { catalogueMenu = false }) {
                catalogues.forEach { item ->
                    DropdownMenuItem(text = { Text(item) }, onClick = {
                        catalogueMenu = false
                        catalogue = item
                    })
                }
            }
        }
        OutlinedTextField(
            value = search,
            onValueChange = { search = it },
            label = { Text("搜索信息") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp),
        )
        val query = search.trim()
        val visibleInfos = infos.filter { info ->
            info.catalogue == catalogue && (query.isEmpty() || infoName(info, templatesById[info.templateId]).contains(query, ignoreCase = true))
        }
        if (visibleInfos.isEmpty()) {
            Text("该分类未找到可选信息。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        LazyColumn(
            modifier = Modifier.fillMaxWidth().heightIn(max = 300.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            items(visibleInfos, key = { it.id }) { info ->
                val template = templatesById[info.templateId]
                val selected = selectedByInfoId[info.id]
                val name = infoName(info, template)
                Column(modifier = Modifier.fillMaxWidth()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = selected != null,
                            onCheckedChange = { checked ->
                                if (checked && template != null) {
                                    onChange(extraInfo + createTaskExtraInfo(info, template))
                                } else if (!checked) {
                                    onChange(extraInfo.filterNot { it.informationId == info.id })
                                }
                            },
                        )
                        Text(name, modifier = Modifier.weight(1f))
                    }
                    if (selected != null) {
                        ExtraInfoParametersEditor(
                            item = selected,
                            onParameterChange = { index, value ->
                                onChange(extraInfo.map { item ->
                                    if (item.informationId == selected.informationId) {
                                        item.copy(parameters = item.parameters.mapIndexed { i, parameter ->
                                            if (i == index) parameter.copy(value = value) else parameter
                                        })
                                    } else item
                                })
                            },
                        )
                    }
                }
            }
        }
    } else {
        Text("暂无可选额外信息，可在“信息管理”中添加。", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    deletedSnapshots.forEach { item ->
        Surface(
            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            shape = MaterialTheme.shapes.small,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column(modifier = Modifier.padding(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("${item.displayName ?: "已保存信息"}（已删除）", fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                    TextButton(onClick = { onChange(extraInfo.filterNot { it.id == item.id }) }) { Text("移除") }
                }
                ExtraInfoParametersEditor(
                    item = item,
                    onParameterChange = { index, value ->
                        onChange(extraInfo.map { current ->
                            if (current.id == item.id) {
                                current.copy(parameters = current.parameters.mapIndexed { i, parameter ->
                                    if (i == index) parameter.copy(value = value) else parameter
                                })
                            } else current
                        })
                    },
                )
            }
        }
    }
}

@Composable
private fun ExtraInfoParametersEditor(
    item: TaskExtraInfo,
    onParameterChange: (Int, String) -> Unit,
) {
    item.parameters.forEachIndexed { index, parameter ->
        val label = parameter.displayName.ifBlank { parameter.key } + if (parameter.required) " *" else ""
        if (parameter.inputType == "checkbox") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = parameter.value == "true",
                    onCheckedChange = { checked -> onParameterChange(index, if (checked) "true" else "false") },
                )
                Text(label)
            }
        } else {
            OutlinedTextField(
                value = parameter.value,
                onValueChange = { onParameterChange(index, it) },
                label = { Text(label) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
            )
        }
    }
}

@Composable
private fun DirectoryPickerDialog(
    viewModel: TaskAIViewModel,
    multiple: Boolean,
    onDismiss: () -> Unit,
    onSelect: (String) -> Unit,
) {
    var listing by remember { mutableStateOf<ServerDirectoryListing?>(null) }
    var error by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun load(path: String) {
        loading = true
        error = ""
        scope.launch {
            val result = viewModel.listServerDirectories(path)
            loading = false
            if (result == null) error = "无法读取服务器目录" else listing = result
        }
    }

    LaunchedEffect(Unit) { load("") }

    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("选择服务器目录", fontWeight = FontWeight.Bold) },
        text = {
            Column(modifier = Modifier.fillMaxWidth()) {
                val current = listing
                Text(current?.path ?: "正在读取…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (error.isNotBlank()) ErrorBanner(error)
                if (loading) {
                    Text("正在加载…", color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else if (current != null) {
                    if (!current.parent.isNullOrBlank()) {
                        TextButton(onClick = { load(current.parent!!) }, modifier = Modifier.fillMaxWidth()) { Text("返回上级目录") }
                    }
                    Column(modifier = Modifier.height(260.dp).verticalScroll(rememberScrollState())) {
                        if (current.directories.isEmpty()) {
                            Text("没有子目录", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        current.directories.forEach { entry ->
                            DirectoryRow(current.path, entry, onSelect) {
                                load(entry.path)
                            }
                        }
                    }
                    Button(onClick = { current.path.takeIf { it.isNotBlank() }?.let(onSelect) }, modifier = Modifier.fillMaxWidth(), enabled = current.path.isNotBlank()) {
                        Text("选择当前目录")
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("关闭") }
        },
    )
}

@Composable
private fun DirectoryRow(
    currentPath: String,
    entry: ServerDirectoryEntry,
    onSelect: (String) -> Unit,
    onEnter: () -> Unit,
) {
    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = onEnter, modifier = Modifier.weight(1f)) { Text("📁 ${entry.name}") }
        OutlinedButton(onClick = { onSelect(entry.path) }) { Text("选择") }
    }
}

private fun mergeTemplateFields(
    existing: Map<String, JsonElement>,
    template: TaskTemplate?,
): Map<String, JsonElement> {
    val result = existing.toMutableMap()
    template?.fields?.forEach { field ->
        if (!result.containsKey(field.key)) {
            result[field.key] = field.defaultValue ?: defaultJsonForField(field)
        }
    }
    return result
}

private fun defaultJsonForField(field: TaskTemplateField): JsonElement = when (field.inputType) {
    "bool" -> JsonPrimitive(false)
    "directories" -> JsonArray(emptyList())
    else -> JsonPrimitive("")
}

private fun isTemplateValueEmpty(field: TaskTemplateField, value: JsonElement?): Boolean = when (field.inputType) {
    "bool" -> false
    "directories" -> directoryPaths(value).isEmpty()
    else -> (value as? JsonPrimitive)?.content.isNullOrBlank()
}

private fun directoryPaths(value: JsonElement?): List<String> {
    if (value == null) return emptyList()
    return when (value) {
        is JsonArray -> value.mapNotNull { (it as? JsonPrimitive)?.content?.takeIf { text -> text.isNotBlank() } }
        is JsonPrimitive -> value.content.takeIf { it.isNotBlank() }?.let { listOf(it) } ?: emptyList()
        else -> emptyList()
    }
}

private fun isValidTaskColor(value: String): Boolean = Regex("^#[0-9a-fA-F]{6}$").matches(value.trim())

private fun infoName(info: ExtraInfo, template: ExtraInfoTemplate?): String {
    val name = info.fields.firstOrNull { it.key == "name" }?.value?.takeIf { it.isNotBlank() }
    if (name != null) return name
    if (template?.displayName?.isNotBlank() == true) return template.displayName!!
    return info.catalogue.ifBlank { info.id }
}

private fun createTaskExtraInfo(info: ExtraInfo, template: ExtraInfoTemplate): TaskExtraInfo {
    val nameValue = info.fields.firstOrNull { it.key == "name" }?.value?.takeIf { it.isNotBlank() }
        ?: template.displayName?.takeIf { it.isNotBlank() }
        ?: info.catalogue
    val templateParameters = template.parameters.map { definition ->
        val inputType = if (definition.inputType == "checkbox") "checkbox" else "text"
        ExtraInfoParameter(
            key = definition.key,
            displayName = definition.displayName,
            required = if (inputType == "checkbox") false else definition.required,
            inputType = inputType,
            value = if (inputType == "checkbox") "false" else "",
        )
    }
    val customParameters = info.parameters.map { parameter ->
        val inputType = if (parameter.inputType == "checkbox") "checkbox" else "text"
        ExtraInfoParameter(
            key = parameter.key,
            displayName = parameter.displayName,
            required = if (inputType == "checkbox") false else parameter.required,
            inputType = inputType,
            value = if (inputType == "checkbox") {
                if (parameter.value == "true") "true" else "false"
            } else parameter.value,
        )
    }
    return TaskExtraInfo(
        id = UUID.randomUUID().toString(),
        informationId = info.id,
        templateId = info.templateId,
        catalogue = info.catalogue,
        displayName = nameValue,
        fields = info.fields.map { it.copy(defaultValue = null) },
        parameters = templateParameters + customParameters,
    )
}
