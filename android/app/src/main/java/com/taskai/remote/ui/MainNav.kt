package com.taskai.remote.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.taskai.remote.state.TaskAIViewModel
import kotlinx.coroutines.delay

@Composable
fun MainNav(viewModel: TaskAIViewModel) {
    val navController = rememberNavController()
    val initialDataLoaded by viewModel.initialDataLoaded.collectAsStateWithLifecycle()
    val localUi by viewModel.localUi.collectAsStateWithLifecycle()
    val privilegeRequests by viewModel.privilegeRequests.collectAsStateWithLifecycle()
    val currentBackStackEntry by navController.currentBackStackEntryAsState()
    var restoreHandled by remember { mutableStateOf(false) }

    // 收到管理员授权请求时自动打开对应的 Agent 聊天页面，让用户在触发命令的会话中完成授权。
    val activePrivilegeRequest = privilegeRequests.firstOrNull()
    LaunchedEffect(activePrivilegeRequest?.requestId, currentBackStackEntry?.destination?.route, currentBackStackEntry?.arguments?.getString("sessionId")) {
        val sessionId = activePrivilegeRequest?.sessionId.orEmpty()
        if (sessionId.isBlank()) return@LaunchedEffect
        val currentSessionId = currentBackStackEntry?.arguments?.getString("sessionId").orEmpty()
        if (currentSessionId != sessionId) {
            navController.navigate("agent/$sessionId") {
                launchSingleTop = true
            }
        }
    }

    // 启动数据加载完成后恢复上次停留的任务详情、终端或聊天页面。
    LaunchedEffect(initialDataLoaded) {
        if (!initialDataLoaded || restoreHandled) return@LaunchedEffect
        val target = viewModel.localUi.value.lastPage
        if (target == null || target.kind.isBlank()) {
            restoreHandled = true
            return@LaunchedEffect
        }
        if (!target.listAware) {
            // 旧版本没有记录“回到列表页”，无法判断上次离开时是否已在列表，保守回到列表。
            restoreHandled = true
            viewModel.rememberLastListPage()
            return@LaunchedEffect
        }
        when (target.kind) {
            "list" -> {
                restoreHandled = true
            }
            "task" -> {
                restoreHandled = true
                if (viewModel.tasks.value.any { it.id == target.taskId }) {
                    navController.navigate("task/${target.taskId}")
                } else {
                    viewModel.rememberLastListPage()
                }
            }
            "terminal" -> {
                restoreHandled = true
                if (viewModel.terminals.value.any { it.taskId == target.taskId && it.id == target.terminalId }) {
                    navController.navigate("terminal/${target.taskId}/${target.terminalId}")
                } else {
                    viewModel.rememberLastListPage()
                }
            }
            "agent" -> {
                val hasSavedAgent = viewModel.localUi.value.openAgents.any { open ->
                    open.taskId == target.taskId && open.agent == target.agent &&
                        (target.sessionRef.isBlank() || open.sessionRef == target.sessionRef)
                }
                val attempts = if (hasSavedAgent) 20 else 1
                var navigated = false
                for (attempt in 0 until attempts) {
                    val match = viewModel.agentSessions.value.firstOrNull { session ->
                        session.taskId == target.taskId && session.info.agent == target.agent &&
                            (
                                (target.sessionRef.isNotBlank() && session.info.sessionRef == target.sessionRef) ||
                                    (target.sessionRef.isBlank() && session.id == target.agentSessionId)
                                )
                    }
                    if (match != null) {
                        navController.navigate("agent/${match.id}")
                        navigated = true
                        break
                    }
                    if (attempt < attempts - 1) delay(150)
                }
                if (!navigated) {
                    restoreHandled = true
                    viewModel.rememberLastListPage()
                } else {
                    restoreHandled = true
                }
            }
            else -> {
                restoreHandled = true
                viewModel.rememberLastListPage()
            }
        }
    }

    // 从其他页面返回任务列表时记录“停留在列表页”，下次启动不再自动跳回详情页。
    DisposableEffect(navController) {
        var previousRoute: String? = null
        val listener = NavController.OnDestinationChangedListener { _, destination, _ ->
            val route = destination.route
            if (route == "tasks" && previousRoute != null && previousRoute != "tasks") {
                viewModel.rememberLastListPage()
            }
            previousRoute = route
        }
        navController.addOnDestinationChangedListener(listener)
        onDispose { navController.removeOnDestinationChangedListener(listener) }
    }

    NavHost(navController = navController, startDestination = "tasks") {
        composable("tasks") {
            TaskListScreen(
                viewModel = viewModel,
                onOpenTask = { taskId -> navController.navigate("task/$taskId") },
                onOpenTerminal = { taskId, terminalId -> navController.navigate("terminal/$taskId/$terminalId") },
                onOpenAgent = { sessionId -> navController.navigate("agent/$sessionId") },
                onNewTask = { navController.navigate("taskEdit/new") },
                onEditTask = { taskId -> navController.navigate("taskEdit/$taskId") },
                onOpenSettings = { navController.navigate("settings") },
                onOpenExtraInfo = { navController.navigate("extraInfo") },
                onOpenGitLab = { navController.navigate("gitlab") },
            )
        }
        composable(
            route = "task/{taskId}",
            arguments = listOf(navArgument("taskId") { type = NavType.StringType }),
        ) { entry ->
            val taskId = entry.arguments?.getString("taskId").orEmpty()
            TaskDetailScreen(
                viewModel = viewModel,
                taskId = taskId,
                onBack = { navController.popBackStack() },
                onEdit = { navController.navigate("taskEdit/$taskId") },
                onOpenTerminal = { id, terminalId -> navController.navigate("terminal/$id/$terminalId") },
                onOpenAgent = { sessionId -> navController.navigate("agent/$sessionId") },
            )
        }
        composable(
            route = "taskEdit/{taskId}",
            arguments = listOf(navArgument("taskId") { type = NavType.StringType }),
        ) { entry ->
            val raw = entry.arguments?.getString("taskId").orEmpty()
            TaskEditScreen(
                viewModel = viewModel,
                taskId = raw.takeUnless { it == "new" || it.isBlank() },
                onBack = { navController.popBackStack() },
            )
        }
        composable(
            route = "terminal/{taskId}/{terminalId}",
            arguments = listOf(
                navArgument("taskId") { type = NavType.StringType },
                navArgument("terminalId") { type = NavType.StringType },
            ),
        ) { entry ->
            val taskId = entry.arguments?.getString("taskId").orEmpty()
            val terminalId = entry.arguments?.getString("terminalId").orEmpty()
            TerminalScreen(
                viewModel = viewModel,
                taskId = taskId,
                terminalId = terminalId,
                onBack = { navController.popBackStack() },
            )
        }
        composable(
            route = "agent/{sessionId}",
            arguments = listOf(navArgument("sessionId") { type = NavType.StringType }),
        ) { entry ->
            val sessionId = entry.arguments?.getString("sessionId").orEmpty()
            AgentChatScreen(
                viewModel = viewModel,
                sessionId = sessionId,
                onBack = { navController.popBackStack() },
                onOpenAgent = { nextId ->
                    navController.navigate("agent/$nextId") {
                        popUpTo("tasks")
                        launchSingleTop = true
                    }
                },
            )
        }
        composable("settings") {
            SettingsScreen(viewModel) { navController.popBackStack() }
        }
        composable("extraInfo") {
            ExtraInfoScreen(
                viewModel = viewModel,
                onBack = { navController.popBackStack() },
                onOpenGitLab = { navController.navigate("gitlab") },
            )
        }
        composable("gitlab") {
            GitLabScreen(viewModel) { navController.popBackStack() }
        }
    }
}
