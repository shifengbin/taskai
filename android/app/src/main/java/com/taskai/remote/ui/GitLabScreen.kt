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
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.taskai.remote.model.GitLabImportResult
import com.taskai.remote.model.GitLabProject
import com.taskai.remote.model.GitLabProjectListResult
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.launch

@Composable
fun GitLabScreen(viewModel: TaskAIViewModel, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var address by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var token by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var projectResult by remember { mutableStateOf<GitLabProjectListResult?>(null) }
    var importResult by remember { mutableStateOf<GitLabImportResult?>(null) }
    var mode by remember { mutableStateOf("ssh") }
    val selected = remember { mutableStateMapOf<Long, Boolean>() }
    var saving by remember { mutableStateOf(false) }
    var importing by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        val defaults = viewModel.getGitLabImportDefaults()
        if (defaults != null) {
            address = defaults.address
            username = defaults.username
            token = defaults.token
        }
    }

    AppScreen(title = "GitLab 导入", onBack = onBack) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            SectionCard(title = "GitLab 连接") {
                OutlinedTextField(
                    value = address,
                    onValueChange = { address = it },
                    label = { Text("GitLab 地址") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it },
                    label = { Text("用户名") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = token,
                    onValueChange = { token = it },
                    label = { Text("个人访问令牌") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                )
                ActionRow(modifier = Modifier.padding(top = 8.dp)) {
                    OutlinedButton(
                        onClick = {
                            saving = true
                            scope.launch {
                                val ok = viewModel.saveGitLabImportDefaults(address.trim(), username.trim(), token.trim())
                                saving = false
                                if (ok) error = "" else error = "保存连接配置失败"
                            }
                        },
                        enabled = !saving,
                        modifier = Modifier.weight(1f),
                    ) { Text("保存默认值") }
                    Button(
                        onClick = {
                            loading = true
                            error = ""
                            projectResult = null
                            importResult = null
                            scope.launch {
                                val result = viewModel.listGitLabProjects(address.trim(), username.trim(), token.trim())
                                loading = false
                                if (result == null) error = "读取项目失败" else projectResult = result
                            }
                        },
                        enabled = !loading && address.isNotBlank() && username.isNotBlank() && token.isNotBlank(),
                        modifier = Modifier.weight(1f),
                    ) { Text(if (loading) "读取中…" else "读取项目") }
                }
            }

            if (error.isNotBlank()) ErrorBanner(error)

            projectResult?.let { result ->
                if (result.usesPlainHttp) {
                    ErrorBanner("当前 GitLab 地址使用明文 HTTP，建议改用 HTTPS")
                }
                SectionCard(title = "项目列表（已选 ${selected.count { it.value }} 项）") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("克隆方式", modifier = Modifier.padding(end = 8.dp))
                        OutlinedButton(onClick = { mode = if (mode == "ssh") "https" else "ssh" }) {
                            Text(if (mode == "ssh") "SSH" else "HTTPS")
                        }
                    }
                    result.projects.forEach { project ->
                        ProjectRow(project, selected[project.id] == true) { checked ->
                            selected[project.id] = checked
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Button(
                        onClick = {
                            val chosen = result.projects.filter { selected[it.id] == true }
                            if (chosen.isEmpty()) return@Button
                            importing = true
                            scope.launch {
                                val imported = viewModel.importGitLabProjects(chosen, mode)
                                importing = false
                                if (imported != null) {
                                    importResult = imported
                                    selected.clear()
                                }
                            }
                        },
                        enabled = !importing && selected.any { it.value },
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(if (importing) "正在导入…" else "导入所选项目") }
                }
            }

            importResult?.let { result ->
                SectionCard(title = "导入结果") {
                    Text("已导入 ${result.imported} 个项目，跳过 ${result.skipped} 个")
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun ProjectRow(project: GitLabProject, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(
            checked = checked || project.imported,
            enabled = !project.imported,
            onCheckedChange = onChange,
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(project.pathWithNamespace.ifBlank { project.name })
            Text(
                listOf(
                    project.visibility.takeIf { it.isNotBlank() },
                    if (project.archived) "已归档" else null,
                    if (project.imported) "已导入" else null,
                ).filterNotNull().joinToString(" · "),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
