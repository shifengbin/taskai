# Tasks

## 1. Claude 文件检查点与回退

- [x] 1.1 在 `internal/agent/manager.go` 为 Claude 子进程默认注入 `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true`（保留已有值）；验证 Go 测试断言默认注入与不覆盖已有值
- [x] 1.2 在 `internal/agent/claude.go` 实现 `RewindFiles(userMessageID)`：发送 `rewind_files` 控制请求、跟踪请求、60 秒超时、解析 `canRewind`/`error`/`filesChanged`/`insertions`/`deletions`/`skippedLinks` 和错误文案映射；验证 Go 测试覆盖成功、`canRewind=false`、各类错误、超时和非 Claude 会话
- [x] 1.3 在 `internal/agent/manager.go` 实现消息 ID 到检查点 UUID 的解析（实时定位、历史 UUID 回退、无法定位报错）；验证 Go 测试覆盖实时消息、历史消息、无效 ID 和只读会话
- [x] 1.4 在 `internal/desktopapi` 增加 `RewindAgentChatFiles(taskID, sessionID, messageID)` 并在 `frontend/src/api.ts` 接入；验证前端测试覆盖确认框勾选还原时先调用还原再截断
- [x] 1.5 更新编辑/删除确认对话框，增加“同时还原文件改动”选项、禁用/隐藏条件、还原失败中止和成功摘要提示；验证 `AgentChatView.test.tsx` 覆盖勾选成功、不勾选、失败中止和不支持会话
- [x] 1.6 用真实 Claude CLI 验证 `rewind_files` 请求字段和响应形态，必要时调整解析并补充测试

## 2. MCP 状态与授权

- [x] 2.1 在 `internal/agent/types.go` 增加 `mcp.updated` 和 `elicitation.requested` 事件及数据结构；验证 `go test ./internal/agent` 覆盖序列化
- [x] 2.2 Claude 端解析 `system/init` 与 `initialize` 响应的 `mcp_servers`，实现 `mcp_status` 刷新；验证 Go 测试覆盖初始化状态、刷新响应、字段缺失和解析失败
- [x] 2.3 Codex 端实现 `mcpServerStatus/list` 查询、`mcpServer/startupStatus/updated` 局部更新和 `config/mcpServer/reload` 刷新；验证 Go 测试覆盖完整状态、增量更新、刷新失败保留旧数据
- [x] 2.4 Codex `mcpServer/elicitation/request` 转为 `elicitation.requested` 并实现 `RespondAgentChatElicitation(requestID, action, content)` 响应 `accept`/`decline`/`cancel`；关闭会话时未处理请求按 `cancel` 回复；验证 Go 测试覆盖表单、URL、未知模式、非法动作、重复响应和关闭清理
- [x] 2.5 前端实现 MCP 状态入口与面板（状态、认证、工具数、错误、刷新）和时间线授权卡片（表单渲染与校验、URL 打开链接、接受/拒绝/取消、提交状态、多请求排队）；验证 `AgentChatView.test.tsx` 覆盖展示、刷新、表单校验、URL 授权和会话切换

## 3. Codex 审查、会话管理与目标

- [x] 3.1 后端实现 `review/start`（校验并映射四种目标）、`thread/name/set`、`thread/archive`、`thread/delete`、`thread/goal/set|get|clear` 以及审查模式/目标/技能变更通知的归一化；验证 Go 测试覆盖各目标、非法目标、失败响应、目标通知和坏行计数
- [x] 3.2 在 `internal/desktopapi` 暴露审查、重命名、归档、删除、目标设置和刷新技能的方法并接入前端 API；验证前端测试覆盖调用与错误处理
- [x] 3.3 前端增加 `/review` 对话框、审查开始/结束标记、会话目标显示和 `/rename`、`/archive`、`/delete`、`/goal` 命令入口及确认对话框；验证 `AgentChatView.test.tsx` 覆盖目标选择、标记展示、目标更新和删除确认
- [x] 3.4 处理 `skills/changed` 重新读取技能列表并更新命令面板；验证 Go 与前端测试覆盖列表刷新

## 4. Claude 压缩说明

- [x] 4.1 修改 `internal/agent/manager.go` 的 `Compact` 支持可选说明：Claude 发送 `/compact <说明>`，Codex 提示忽略说明并执行普通压缩；验证 Go 测试覆盖两级代理带说明与不带说明
- [x] 4.2 更新命令面板的 `/compact` 入口与前端提示；验证前端测试覆盖 Claude 带说明发送、Codex 说明提示

## 5. 远程与 Android

- [x] 5.1 在 `internal/desktopapi/remote_ownership.go` 增加文件还原、MCP 授权响应、审查、重命名、归档、删除、目标与压缩说明的远程接口和归属校验；验证 Go 测试覆盖成功、归属拒绝、非法参数和不支持操作
- [x] 5.2 运行 `wails generate module` 并检查 `frontend/wailsjs/` 只有预期方法变更
- [x] 5.3 在 Android `Models.kt`、`Reducers.kt`、`RemoteApi.kt`、`AgentChatScreen.kt`、`CompactChat.kt` 实现还原选项、MCP 面板与授权卡片、审查/重命名/归档/删除/目标/压缩入口；验证 `./gradlew :app:testDebugUnitTest` 覆盖还原、授权响应、审查与目标、失败提示
- [x] 5.4 更新远程接口文档（如 `docs/remote-access.md` 需要）并确认 `openspec validate` 通过

## 6. 集成验证

- [x] 6.1 运行 `go test -race ./...`，确认后端测试全部通过
- [x] 6.2 运行 `cd frontend && npm test && npm run build`，确认前端测试与构建通过
- [x] 6.3 运行 `scripts/build-linux.sh` 和 Android 构建脚本，确认两端构建成功
- [x] 6.4 用真实 Claude 会话验证文件还原与压缩说明；用真实 Codex 会话验证 MCP 状态/授权、代码审查、重命名、归档/删除和目标

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更并同步规格。
- 确认 `agent-chat-message-editing`、`agent-chat-sessions`、`agent-chat-window`、`remote-client-protocol` 和 `android-client` 规格已包含新增要求。
