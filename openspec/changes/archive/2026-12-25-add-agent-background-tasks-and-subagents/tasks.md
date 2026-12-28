# Tasks

## 1. 统一任务状态与事件

- [x] 1.1 在 `internal/agent/types.go` 定义 `TaskEntry`、`task.updated` 事件、子代理消息的 `parentToolUseId` 字段和任务通知 `notice` 数据；验证 `go test ./internal/agent` 编译通过并覆盖 JSON 序列化
- [x] 1.2 在 `frontend/src/agent-chat.ts` 增加会话 `tasks` 状态，实现 `task.updated` 替换、回放、`conversation_reset` 清理已完成任务和通知卡片去重；验证 `agent-chat.test.ts` 覆盖全文快照、去重和清空

## 2. Claude 后台任务与子代理

- [x] 2.1 在 `internal/agent/claude.go` 的启动参数加入 `--forward-subagent-text`；验证 Go 测试断言启动参数包含该参数
- [x] 2.2 处理 `system/task_started`、`task_progress`、`task_updated`、`task_notification`、`background_tasks_changed` 和顶层 `tool_progress`，维护任务列表并推送快照/通知；验证 Go 测试覆盖完整生命周期、进度更新、状态映射（含 `killed`）、未知任务和异常负载
- [x] 2.3 在 `handleClaudeStreamEvent`、`handleClaudeAssistant`、`handleClaudeToolResult` 中按 `parent_tool_use_id` 路由子代理消息/思考/工具事件，主消息保持零影响；验证 Go 测试覆盖主消息、子代理文本、子代理工具、`forked-command-` 前缀和空父 ID
- [x] 2.4 在 `internal/agent/manager.go` 实现停止任务（`stop_task` 控制请求、请求 ID 跟踪、超时与错误回退、`stopping` 状态）；验证 Go 测试覆盖成功、失败响应、超时、不支持错误和任务不存在
- [x] 2.5 用真实 Claude CLI 验证 `--forward-subagent-text` 的消息格式和 `stop_task` 请求字段，不一致时调整适配层并补充测试

## 3. Codex 子代理与交互输入

- [x] 3.1 在 `internal/agent/codex.go` 归一化 `collabAgentToolCall` 为子代理工具卡片，映射状态、目标线程和 `agentsStates` 输出；验证 Go 测试覆盖各 tool 类型、状态映射和缺失字段
- [x] 3.2 归一化 `subAgentActivity` 为任务条目并处理 `item/commandExecution/terminalInteraction` 追加命令输入；验证 Go 测试覆盖任务状态映射、交互输入和异常负载
- [x] 3.3 确认 Codex 任务 `stoppable=false`，后端拒绝停止 Codex 任务并返回可读错误；验证 Go 测试覆盖该错误

## 4. 前端任务面板与子代理嵌套

- [x] 4.1 新增 `AgentTaskPanel` 组件并接入 `AgentChatView`（位于计划面板上方），支持折叠、运行/完成数量、任务详情、耗时/进度、停止按钮和详细/精简样式；验证 `AgentChatView.test.tsx` 覆盖展示、折叠、状态更新、停止中、无任务隐藏和会话切换
- [x] 4.2 在工具卡片中渲染 `subagentItems` 嵌套区域，处理父工具缺失时的虚拟容器和 200 条上限；验证前端测试覆盖文本、思考、工具嵌套、默认折叠、错误展开和超限提示
- [x] 4.3 实现结构化通知与文本通知去重；验证前端测试覆盖两种到达顺序和不同任务不误合并
- [x] 4.4 更新 `updateTool` 合并 `durationMs` 并展示运行中工具耗时；验证前端测试覆盖运行中耗时更新

## 5. 停止接口与远程/安卓

- [x] 5.1 在 `internal/desktopapi/app.go` 暴露 `StopAgentChatBackgroundTask`，在 `remote_ownership.go` 增加远程接口和归属校验；验证 Go 测试覆盖本机调用、远程成功、非所有者拒绝和 Codex 任务拒绝
- [x] 5.2 运行 `wails generate module` 并更新 `frontend/src/api.ts` 调用新的停止接口；验证 `git diff -- frontend/wailsjs/` 只包含预期方法
- [x] 5.3 在 Android `Models.kt`、`Reducers.kt`、`RemoteApi.kt`、`AgentChatScreen.kt`、`CompactChat.kt` 增加任务状态、任务面板和停止操作；验证 `./gradlew :app:testDebugUnitTest` 覆盖任务更新、去重和停止接口调用
- [x] 5.4 补充远程接口文档（如 `docs/remote-access.md` 需要）和 `openspec` 规格增量校验；确认 `openspec validate` 通过

## 6. 集成验证

- [x] 6.1 运行 `go test -race ./...`，确认后端测试全部通过
- [x] 6.2 运行 `cd frontend && npm test && npm run build`，确认前端测试与构建通过
- [x] 6.3 运行 `scripts/build-linux.sh` 和 Android 构建脚本，确认两端构建成功
- [x] 6.4 用真实 Claude 会话验证后台任务、子代理嵌套展示、通知去重和停止任务；用真实 Codex 会话验证子代理工具卡片和任务面板

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更并同步规格。
- 确认 `openspec/specs/agent-chat-sessions/spec.md`、`openspec/specs/agent-chat-window/spec.md` 和 `openspec/specs/android-client/spec.md` 已包含新增要求。
