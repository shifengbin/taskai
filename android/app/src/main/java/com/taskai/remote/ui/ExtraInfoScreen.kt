package com.taskai.remote.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.taskai.remote.model.ExtraInfo
import com.taskai.remote.model.ExtraInfoField
import com.taskai.remote.model.ExtraInfoParameter
import com.taskai.remote.model.ExtraInfoParameterDefinition
import com.taskai.remote.model.ExtraInfoTemplate
import com.taskai.remote.model.QuickInput
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.launch
import java.util.UUID

@Composable
fun ExtraInfoScreen(viewModel: TaskAIViewModel, onBack: () -> Unit, onOpenGitLab: () -> Unit) {
    val templates by viewModel.extraInfoTemplates.collectAsStateWithLifecycle()
    val infos by viewModel.extraInfos.collectAsStateWithLifecycle()
    val quickInputs by viewModel.quickInputs.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var tab by remember { mutableStateOf("extra-info") }
    var templateDialog by remember { mutableStateOf<ExtraInfoTemplate?>(null) }
    var infoDialog by remember { mutableStateOf<ExtraInfo?>(null) }
    var infoDialogNew by remember { mutableStateOf(false) }
    var quickInputDialog by remember { mutableStateOf<QuickInput?>(null) }
    var quickDeleteTarget by remember { mutableStateOf<QuickInput?>(null) }
    var infoSearch by remember { mutableStateOf("") }
    var quickSearch by remember { mutableStateOf("") }
    var lastCreatedTemplateId by remember { mutableStateOf("") }

    AppScreen(title = "信息管理", onBack = onBack) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (tab == "extra-info") {
                    Button(onClick = { tab = "extra-info" }, modifier = Modifier.weight(1f)) { Text("额外信息管理") }
                } else {
                    OutlinedButton(onClick = { tab = "extra-info" }, modifier = Modifier.weight(1f)) { Text("额外信息管理") }
                }
                if (tab == "quick-input") {
                    Button(onClick = { tab = "quick-input" }, modifier = Modifier.weight(1f)) { Text("快捷输入管理") }
                } else {
                    OutlinedButton(onClick = { tab = "quick-input" }, modifier = Modifier.weight(1f)) { Text("快捷输入管理") }
                }
            }

            if (tab == "extra-info") {
                val hasGitTemplate = templates.any { it.builtIn && it.catalogue == "git" }
                SectionCard(title = "操作") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (hasGitTemplate) {
                            OutlinedButton(
                                onClick = onOpenGitLab,
                                modifier = Modifier.weight(1f),
                            ) { Text("从 GitLab 导入") }
                        }
                        OutlinedButton(
                            onClick = {
                                templateDialog = ExtraInfoTemplate(
                                    fields = listOf(ExtraInfoField(key = "name", displayName = "名称", defaultValue = "")),
                                )
                            },
                            modifier = Modifier.weight(1f),
                        ) { Text("新增模板") }
                        Button(
                            onClick = {
                                if (templates.isEmpty()) {
                                    viewModel.showErrorText("请先创建额外信息模板")
                                    return@Button
                                }
                                val template = templates.firstOrNull { it.id == lastCreatedTemplateId } ?: templates.first()
                                infoDialog = createExtraInfoDraft(template, UUID.randomUUID().toString())
                                infoDialogNew = true
                            },
                            enabled = templates.isNotEmpty(),
                            modifier = Modifier.weight(1f),
                        ) { Text("新增信息") }
                    }
                }

                SectionCard(title = "分类模板") {
                    if (templates.isEmpty()) {
                        Text("暂无模板", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    templates.forEach { template ->
                        Column(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Row(modifier = Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        template.catalogue.ifBlank { "未分类" },
                                        fontWeight = FontWeight.Bold,
                                        style = MaterialTheme.typography.bodyMedium,
                                    )
                                    if (template.builtIn) {
                                        Text(
                                            " 内置 Git",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.primary,
                                        )
                                    }
                                }
                                Text(
                                    "${template.fields.size} 固定 · ${template.parameters.size} 参数",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (!template.displayName.isNullOrBlank()) {
                                Text(
                                    template.displayName,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Text(
                                template.fields.joinToString(" · ") { field ->
                                    field.displayName.ifBlank { field.key } + (field.defaultValue?.takeIf { it.isNotBlank() }?.let { "：$it" }.orEmpty())
                                }.ifBlank { "无固定字段" },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Row {
                                TextButton(onClick = { templateDialog = template }) { Text("编辑") }
                                TextButton(
                                    onClick = {
                                        scope.launch { viewModel.deleteExtraInfoTemplate(template.id) }
                                    },
                                    enabled = !template.builtIn,
                                ) { Text("删除") }
                            }
                        }
                    }
                }

                SectionCard(title = "信息") {
                    OutlinedTextField(
                        value = infoSearch,
                        onValueChange = { infoSearch = it },
                        label = { Text("搜索信息") },
                        placeholder = { Text("按名称模糊搜索") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (infos.isEmpty()) {
                        Text(
                            "暂无信息。选择一个模板后填写固定字段即可添加。",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    } else {
                        val query = infoSearch.trim().lowercase()
                        templates.forEach { template ->
                            val templateInfos = infos.filter { it.templateId == template.id }
                            if (templateInfos.isEmpty()) return@forEach
                            val filtered = templateInfos.filter { info ->
                                query.isEmpty() || extraInfoName(info).lowercase().contains(query)
                            }
                            Text(
                                (template.displayName?.takeIf { it.isNotBlank() } ?: template.catalogue) +
                                    "（${filtered.size}${if (query.isNotEmpty()) " / ${templateInfos.size}" else ""} 条）",
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(top = 10.dp),
                            )
                            Text(
                                template.catalogue,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (filtered.isEmpty()) {
                                Text(
                                    "未找到匹配的信息。",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(vertical = 4.dp),
                                )
                            }
                            filtered.forEach { info ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            extraInfoName(info).ifBlank { info.catalogue.ifBlank { info.id } },
                                            fontWeight = FontWeight.Medium,
                                            style = MaterialTheme.typography.bodyMedium,
                                        )
                                        if (info.catalogue == "git") {
                                            val repository = extraInfoFieldValue(info, "repository")
                                            if (repository.isNotBlank()) {
                                                Text(
                                                    repository,
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                        }
                                    }
                                    TextButton(onClick = {
                                        infoDialog = cloneExtraInfo(info)
                                        infoDialogNew = false
                                    }) { Text("编辑") }
                                    TextButton(onClick = {
                                        scope.launch { viewModel.deleteExtraInfo(info.id) }
                                    }) { Text("删除") }
                                }
                            }
                        }
                    }
                }
            } else {
                SectionCard(title = "快捷输入") {
                    OutlinedButton(
                        onClick = { quickInputDialog = QuickInput() },
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text("新增快捷输入") }
                    Spacer(Modifier.height(6.dp))
                    OutlinedTextField(
                        value = quickSearch,
                        onValueChange = { quickSearch = it },
                        label = { Text("搜索快捷输入") },
                        placeholder = { Text("按名称或内容搜索") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    val query = quickSearch.trim().lowercase()
                    val visibleQuickInputs = quickInputs.filter { input ->
                        query.isEmpty() ||
                            input.name.lowercase().contains(query) ||
                            input.content.lowercase().contains(query)
                    }
                    if (quickInputs.isEmpty()) {
                        Text(
                            "暂无快捷输入。",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    } else if (visibleQuickInputs.isEmpty()) {
                        Text(
                            "未找到匹配的快捷输入。",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                    visibleQuickInputs.forEach { input ->
                        val index = quickInputs.indexOfFirst { it.id == input.id }
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(input.name, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyMedium)
                                Text(
                                    quickInputPreview(input.content),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (query.isEmpty()) {
                                TextButton(
                                    onClick = {
                                        if (index > 0) {
                                            val ids = quickInputs.map { it.id }.toMutableList()
                                            val tmp = ids[index - 1]
                                            ids[index - 1] = ids[index]
                                            ids[index] = tmp
                                            scope.launch { viewModel.reorderQuickInputs(ids) }
                                        }
                                    },
                                    enabled = index > 0,
                                ) { Text("上移") }
                                TextButton(
                                    onClick = {
                                        if (index >= 0 && index < quickInputs.lastIndex) {
                                            val ids = quickInputs.map { it.id }.toMutableList()
                                            val tmp = ids[index + 1]
                                            ids[index + 1] = ids[index]
                                            ids[index] = tmp
                                            scope.launch { viewModel.reorderQuickInputs(ids) }
                                        }
                                    },
                                    enabled = index in 0 until quickInputs.lastIndex,
                                ) { Text("下移") }
                            }
                            TextButton(onClick = { quickInputDialog = input }) { Text("编辑") }
                            TextButton(onClick = { quickDeleteTarget = input }) { Text("删除") }
                        }
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }

    templateDialog?.let { template ->
        ExtraInfoTemplateDialog(
            template = template,
            catalogues = (templates.map { it.catalogue } + infos.map { it.catalogue }).filter { it.isNotBlank() }.distinct(),
            onDismiss = { templateDialog = null },
            onSave = { updated ->
                scope.launch {
                    val saved = viewModel.saveExtraInfoTemplate(updated)
                    if (saved != null) lastCreatedTemplateId = saved.id
                }
                templateDialog = null
            },
        )
    }

    infoDialog?.let { info ->
        ExtraInfoEditDialog(
            info = info,
            isNew = infoDialogNew,
            templates = templates,
            onDismiss = { infoDialog = null },
            onSave = { updated ->
                scope.launch {
                    val saved = viewModel.saveExtraInfo(updated)
                    if (saved != null) {
                        lastCreatedTemplateId = saved.templateId
                    }
                }
                infoDialog = null
            },
        )
    }

    quickInputDialog?.let { input ->
        QuickInputDialog(
            input = input,
            onDismiss = { quickInputDialog = null },
            onSave = { name, content ->
                scope.launch {
                    viewModel.saveQuickInput(input.copy(name = name, content = content))
                }
                quickInputDialog = null
            },
        )
    }

    quickDeleteTarget?.let { target ->
        ConfirmDialog(
            title = "删除快捷输入？",
            message = "确认后将删除“${target.name}”。此操作无法撤销。",
            confirmText = "删除快捷输入",
            destructive = true,
            onConfirm = {
                scope.launch { viewModel.deleteQuickInput(target.id) }
                quickDeleteTarget = null
            },
            onDismiss = { quickDeleteTarget = null },
        )
    }
}

@Composable
private fun ExtraInfoTemplateDialog(
    template: ExtraInfoTemplate,
    catalogues: List<String>,
    onDismiss: () -> Unit,
    onSave: (ExtraInfoTemplate) -> Unit,
) {
    val builtIn = template.builtIn
    var catalogue by remember(template) { mutableStateOf(template.catalogue) }
    var displayName by remember(template) { mutableStateOf(template.displayName.orEmpty()) }
    val fields = remember(template) { mutableStateListOf<ExtraInfoField>().apply { addAll(template.fields) } }
    val parameters = remember(template) { mutableStateListOf<ExtraInfoParameterDefinition>().apply { addAll(template.parameters) } }
    val canSave = catalogue.isNotBlank() &&
        fields.isNotEmpty() &&
        fields.all { it.key.isNotBlank() && it.displayName.isNotBlank() } &&
        parameters.all { it.key.isNotBlank() && it.displayName.isNotBlank() }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (template.id.isBlank()) "新增模板" else "编辑模板") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(440.dp).verticalScroll(rememberScrollState())) {
                if (builtIn) {
                    Text(
                        "Git 内置字段的键和显示名称不可修改；可调整默认值、分支必填状态，并添加新的字段或参数。",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(bottom = 6.dp),
                    )
                }
                OutlinedTextField(
                    value = catalogue,
                    onValueChange = { catalogue = it },
                    label = { Text("分类") },
                    enabled = !builtIn,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (!builtIn && catalogues.isNotEmpty()) {
                    Text(
                        "已有分类：${catalogues.joinToString("、")}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                OutlinedTextField(
                    value = displayName,
                    onValueChange = { displayName = it },
                    label = { Text("模板备注") },
                    enabled = !builtIn,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                Text("固定字段", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                fields.forEachIndexed { index, field ->
                    val protectedField = builtIn && (field.key == "name" || field.key == "repository")
                    Column(modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                        OutlinedTextField(
                            value = field.key,
                            onValueChange = { fields[index] = field.copy(key = it) },
                            label = { Text("固定键 ${index + 1}") },
                            enabled = !protectedField,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = field.displayName,
                            onValueChange = { fields[index] = field.copy(displayName = it) },
                            label = { Text("固定字段显示名称 ${index + 1}") },
                            enabled = !protectedField,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = field.defaultValue.orEmpty(),
                            onValueChange = { fields[index] = field.copy(defaultValue = it) },
                            label = { Text("默认值 ${index + 1}") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                            TextButton(
                                onClick = { fields.removeAt(index) },
                                enabled = !protectedField && fields.size > 1,
                            ) { Text("删除固定字段") }
                        }
                    }
                }
                OutlinedButton(
                    onClick = { fields.add(ExtraInfoField(key = "", displayName = "", defaultValue = "")) },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("新增固定字段") }

                Text("动态参数", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                parameters.forEachIndexed { index, parameter ->
                    val protectedParameter = builtIn && parameter.key == "branch"
                    val inputType = if (parameter.inputType == "checkbox") "checkbox" else "text"
                    Column(modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                        OutlinedTextField(
                            value = parameter.key,
                            onValueChange = { parameters[index] = parameter.copy(key = it) },
                            label = { Text("参数键 ${index + 1}") },
                            enabled = !protectedParameter,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = parameter.displayName,
                            onValueChange = { parameters[index] = parameter.copy(displayName = it) },
                            label = { Text("参数显示名称 ${index + 1}") },
                            enabled = !protectedParameter,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        SelectField(
                            label = "参数类型 ${index + 1}",
                            value = inputType,
                            options = listOf("text" to "文本", "checkbox" to "复选框"),
                            enabled = !protectedParameter,
                            onSelect = { selected ->
                                parameters[index] = parameter.copy(
                                    inputType = selected,
                                    required = if (selected == "checkbox") false else parameter.required,
                                )
                            },
                        )
                        if (inputType != "checkbox") {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(
                                    checked = parameter.required,
                                    onCheckedChange = { checked ->
                                        parameters[index] = parameter.copy(required = checked)
                                    },
                                )
                                Text("参数 ${index + 1} 必填")
                            }
                        }
                        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                            TextButton(
                                onClick = { parameters.removeAt(index) },
                                enabled = !protectedParameter,
                            ) { Text("删除参数") }
                        }
                    }
                }
                OutlinedButton(
                    onClick = {
                        parameters.add(
                            ExtraInfoParameterDefinition(
                                key = "",
                                displayName = "",
                                required = false,
                                inputType = "text",
                            ),
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("新增参数") }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSave(
                        template.copy(
                            id = template.id.ifBlank { UUID.randomUUID().toString() },
                            catalogue = catalogue.trim(),
                            displayName = displayName.trim().ifBlank { null },
                            fields = fields.map { field ->
                                field.copy(
                                    key = field.key.trim(),
                                    displayName = field.displayName.trim().ifBlank { field.key.trim() },
                                    defaultValue = field.defaultValue?.takeIf { it.isNotBlank() },
                                )
                            },
                            parameters = parameters.map { parameter ->
                                val inputType = if (parameter.inputType == "checkbox") "checkbox" else "text"
                                parameter.copy(
                                    key = parameter.key.trim(),
                                    displayName = parameter.displayName.trim().ifBlank { parameter.key.trim() },
                                    inputType = inputType,
                                    required = if (inputType == "checkbox") false else parameter.required,
                                )
                            },
                        ),
                    )
                },
                enabled = canSave,
            ) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
private fun ExtraInfoEditDialog(
    info: ExtraInfo,
    isNew: Boolean,
    templates: List<ExtraInfoTemplate>,
    onDismiss: () -> Unit,
    onSave: (ExtraInfo) -> Unit,
) {
    var current by remember(info) { mutableStateOf(info) }
    var error by remember(info) { mutableStateOf("") }
    val template = templates.firstOrNull { it.id == current.templateId }
    val templateInputOptions = templates.map { it.id to (it.displayName?.takeIf { name -> name.isNotBlank() } ?: it.catalogue) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (isNew) "新增信息" else "编辑信息") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().height(460.dp).verticalScroll(rememberScrollState())) {
                if (error.isNotBlank()) {
                    ErrorBanner(error, modifier = Modifier.padding(bottom = 6.dp))
                }
                if (isNew) {
                    SelectField(
                        label = "选择模板",
                        value = current.templateId,
                        options = templateInputOptions,
                        onSelect = { templateId ->
                            val selected = templates.firstOrNull { it.id == templateId } ?: return@SelectField
                            current = createExtraInfoDraft(selected, current.id)
                            error = ""
                        },
                    )
                } else {
                    Text(
                        "分类：${current.catalogue}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Text("固定字段", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
                current.fields.forEachIndexed { index, field ->
                    OutlinedTextField(
                        value = field.value.orEmpty(),
                        onValueChange = { value ->
                            current = current.copy(
                                fields = current.fields.mapIndexed { i, item ->
                                    if (i == index) item.copy(value = value) else item
                                },
                            )
                            error = ""
                        },
                        label = { Text(field.displayName.ifBlank { field.key } + if (field.key == "name") " *" else "") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                if (template != null) {
                    Text(
                        "动态参数",
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                    if (template.parameters.isNotEmpty()) {
                        Text("模板参数", fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodySmall)
                        template.parameters.forEach { parameter ->
                            val inputType = if (parameter.inputType == "checkbox") "checkbox" else "text"
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 2.dp),
                            ) {
                                Text("参数键：${parameter.key.ifBlank { "未设置" }}", style = MaterialTheme.typography.labelSmall)
                                Text("显示名称：${parameter.displayName.ifBlank { "未设置" }}", style = MaterialTheme.typography.labelSmall)
                                Text("默认值：${if (inputType == "checkbox") "false" else "空"}", style = MaterialTheme.typography.labelSmall)
                                if (inputType != "checkbox") {
                                    Text(
                                        if (parameter.required) "必填" else "非必填",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("信息参数", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        TextButton(onClick = {
                            current = current.copy(
                                parameters = current.parameters + ExtraInfoParameter(
                                    key = "",
                                    displayName = "",
                                    required = false,
                                    inputType = "text",
                                    value = "",
                                ),
                            )
                            error = ""
                        }) { Text("新增动态参数") }
                    }
                    Text(
                        "这些参数会和模板参数一起带入任务，可在任务中填写值。",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    current.parameters.forEachIndexed { index, parameter ->
                        val inputType = if (parameter.inputType == "checkbox") "checkbox" else "text"
                        Column(modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                            OutlinedTextField(
                                value = parameter.key,
                                onValueChange = { value ->
                                    current = current.copy(
                                        parameters = current.parameters.mapIndexed { i, item ->
                                            if (i == index) item.copy(key = value) else item
                                        },
                                    )
                                    error = ""
                                },
                                label = { Text("参数键 ${index + 1}") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = parameter.displayName,
                                onValueChange = { value ->
                                    current = current.copy(
                                        parameters = current.parameters.mapIndexed { i, item ->
                                            if (i == index) item.copy(displayName = value) else item
                                        },
                                    )
                                    error = ""
                                },
                                label = { Text("参数显示名称 ${index + 1}") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            SelectField(
                                label = "参数类型 ${index + 1}",
                                value = inputType,
                                options = listOf("text" to "文本", "checkbox" to "复选框"),
                                onSelect = { selected ->
                                    current = current.copy(
                                        parameters = current.parameters.mapIndexed { i, item ->
                                            if (i != index) item else item.copy(
                                                inputType = selected,
                                                required = if (selected == "checkbox") false else item.required,
                                                value = if (selected == "checkbox") {
                                                    if (item.value == "true") "true" else "false"
                                                } else item.value,
                                            )
                                        },
                                    )
                                },
                            )
                            if (inputType == "checkbox") {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = parameter.value == "true",
                                        onCheckedChange = { checked ->
                                            current = current.copy(
                                                parameters = current.parameters.mapIndexed { i, item ->
                                                    if (i == index) item.copy(value = if (checked) "true" else "false") else item
                                                },
                                            )
                                        },
                                    )
                                    Text("默认值 ${index + 1}")
                                }
                            } else {
                                OutlinedTextField(
                                    value = parameter.value,
                                    onValueChange = { value ->
                                        current = current.copy(
                                            parameters = current.parameters.mapIndexed { i, item ->
                                                if (i == index) item.copy(value = value) else item
                                            },
                                        )
                                    },
                                    label = { Text("默认值 ${index + 1}") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = parameter.required,
                                        onCheckedChange = { checked ->
                                            current = current.copy(
                                                parameters = current.parameters.mapIndexed { i, item ->
                                                    if (i == index) item.copy(required = checked) else item
                                                },
                                            )
                                        },
                                    )
                                    Text("参数 ${index + 1} 必填")
                                }
                            }
                            Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                                TextButton(onClick = {
                                    current = current.copy(
                                        parameters = current.parameters.filterIndexed { i, _ -> i != index },
                                    )
                                }) { Text("删除动态参数") }
                            }
                        }
                    }
                } else {
                    Text("请选择模板", color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val nameField = current.fields.firstOrNull { it.key == "name" }
                    if (nameField != null && nameField.value.isNullOrBlank()) {
                        error = "信息名称不能为空"
                        return@Button
                    }
                    if (current.fields.all { it.value.isNullOrBlank() }) {
                        error = "请填写固定字段内容"
                        return@Button
                    }
                    if (current.parameters.any { it.key.isBlank() || it.displayName.isBlank() }) {
                        error = "请填写完整的动态参数键和显示名称"
                        return@Button
                    }
                    onSave(
                        current.copy(
                            templateId = template?.id ?: current.templateId,
                            catalogue = template?.catalogue?.ifBlank { current.catalogue } ?: current.catalogue,
                            fields = current.fields.map { it.copy(defaultValue = null) },
                            parameters = current.parameters.map { parameter ->
                                val inputType = if (parameter.inputType == "checkbox") "checkbox" else "text"
                                parameter.copy(
                                    key = parameter.key.trim(),
                                    displayName = parameter.displayName.trim().ifBlank { parameter.key.trim() },
                                    inputType = inputType,
                                    required = if (inputType == "checkbox") false else parameter.required,
                                    value = if (inputType == "checkbox") {
                                        if (parameter.value == "true") "true" else "false"
                                    } else parameter.value,
                                )
                            },
                        ),
                    )
                },
                enabled = current.templateId.isNotBlank() && current.fields.isNotEmpty(),
            ) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
private fun QuickInputDialog(
    input: QuickInput,
    onDismiss: () -> Unit,
    onSave: (String, String) -> Unit,
) {
    var name by remember(input) { mutableStateOf(input.name) }
    var content by remember(input) { mutableStateOf(input.content) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (input.id.isBlank()) "新增快捷输入" else "编辑快捷输入") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "内容会按原样插入终端，不会由 TaskAI 自动执行。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("名称") },
                    supportingText = { Text("${name.length} / 100 个字符") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = content,
                    onValueChange = { content = it },
                    label = { Text("内容") },
                    supportingText = { Text("已用 ${content.length} 个字符") },
                    minLines = 6,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(name.trim().take(100), content) },
                enabled = name.isNotBlank() && content.isNotBlank(),
            ) { Text("保存快捷输入") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

private fun createExtraInfoDraft(template: ExtraInfoTemplate, id: String = ""): ExtraInfo = ExtraInfo(
    id = id,
    templateId = template.id,
    catalogue = template.catalogue,
    fields = template.fields.map { field ->
        ExtraInfoField(
            key = field.key,
            displayName = field.displayName,
            value = field.defaultValue.orEmpty(),
        )
    },
    parameters = emptyList(),
)

private fun cloneExtraInfo(info: ExtraInfo): ExtraInfo = info.copy(
    fields = info.fields.map { it.copy() },
    parameters = info.parameters.map { it.copy() },
)

private fun extraInfoName(info: ExtraInfo): String =
    extraInfoFieldValue(info, "name").ifBlank {
        info.fields.firstOrNull { it.key != "repository" }?.value.orEmpty()
    }

private fun extraInfoFieldValue(info: ExtraInfo, key: String): String =
    info.fields.firstOrNull { it.key == key }?.value.orEmpty()

private fun quickInputPreview(content: String): String {
    val compact = content.replace(Regex("\\r?\\n"), " ↵ ").replace("\t", " ⇥ ")
    return if (compact.length > 120) compact.take(120) + "…" else compact
}
