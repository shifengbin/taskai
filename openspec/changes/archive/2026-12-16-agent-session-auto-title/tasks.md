# Tasks

## 1. 后端会话标题协议与数据模型

- [x] 1.1 在 `internal/agent/types.go` 增加统一的会话标题更新事件和事件数据，并给 `SessionInfo` 增加可选的标题字段；验证 `go test ./internal/agent ./internal/desktopapi` 编译通过。
- [x] 1.2 在 `internal/agent/claude.go` 实现 Claude 标题读取和生成：启动/恢复时读取 `custom-title` 或 `ai-title`，发送首条用户消息后无标题时发送 `generate_session_title` 控制请求并关联响应；验证单元测试覆盖已有标题复用、请求成功推送事件、返回空/报错/超时后续回合重试、成功后不再请求、会话关闭后忽略迟到结果。
- [x] 1.3 在 `internal/agent/codex.go` 读取 `thread/start`、`thread/resume` 返回的线程名并处理 `thread/name/updated` 通知；在 `internal/agent/history_codex.go` 读取 `session_index.jsonl` 的 `thread_name`；验证测试覆盖线程名、会话标题更新和 Codex 历史列表标题优先级。
- [x] 1.4 在 `internal/agent/codex.go` 实现 Codex 自动标题生成：发送首条用户消息后在线程无标题时创建 `ephemeral` 临时线程，用结构化输出 `{title}` 和标题提示词让 Codex 生成标题，解析后调用 `thread/name/set` 写回原线程并清理临时线程；验证测试覆盖成功写回、通知按线程过滤不混入主会话、失败清理与后续回合重试、成功后不再生成。
- [x] 1.5 在 `internal/desktopapi/` 确认会话信息标题和 `session.title` 事件通过现有代理事件通道传到前端，并补充跨层测试；验证 `go test ./internal/desktopapi` 通过。

## 2. 前端标题展示与持久化

- [x] 2.1 在 `frontend/src/agent-chat.ts` 处理标题更新事件：只更新会话的自动标题，不改变状态、未读标记和消息时间线，也不覆盖手动标题；验证 `frontend/src/agent-chat.test.ts` 新增事件用例通过。
- [x] 2.2 在 `frontend/src/App.tsx` 调整标题优先级和恢复逻辑：启动、恢复和历史列表使用后端返回的原生标题覆盖旧占位标题，显示按手动标题、自动标题、中性占位的顺序；清空手动标题后回退到已有自动标题；手动重命名不触发任何 CLI 改名请求；验证 `frontend/src/App.test.tsx` 覆盖这些场景。
- [x] 2.3 调整本地元数据保存与旧数据兼容：自动标题到达后保存到会话历史记录；旧版本保存的第一条消息标题只作占位，不能覆盖原生标题或自动标题；验证 `frontend/src/agent-session-state.test.ts` 和 `frontend/src/agent-history.test.ts` 通过。
- [x] 2.4 调整 `frontend/src/components/TaskTree.tsx` 和 `frontend/src/components/AgentChatView.tsx` 的会话标题展示，按手动标题、自动标题、中性占位显示；验证对应组件测试通过。

## 3. 历史会话列表与规格同步

- [x] 3.1 更新本机会话历史列表展示：Claude 使用已有原生标题，Codex 使用 `session_index.jsonl` 中的线程名，仍以 TaskAI 手动标题优先、第一条消息兜底；验证前后端相关测试覆盖 Codex 线程名展示和手动标题优先。
- [x] 3.2 运行 `openspec validate agent-session-auto-title --strict` 并同步 `openspec/specs/agent-chat-sessions/spec.md`、`openspec/specs/agent-chat-window/spec.md` 中对应行为描述，确保代码与规格一致。

## 4. 集成验证

- [x] 4.1 运行 `go test -race ./...`，验证后端全部测试通过。
- [x] 4.2 运行 `cd frontend && npm test && npm run build`，验证前端测试和构建通过。
- [x] 4.3 使用 `scripts/build-linux.sh` 完成一次本地编译，验证桌面应用可正常构建。

## Workflow follow-up

- 所有任务完成并验证后，按项目流程归档该 change。
