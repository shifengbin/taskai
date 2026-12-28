# Tasks

## 1. 统一计划状态与事件

- [x] 1.1 在 `internal/agent/types.go` 定义 `PlanState`、`PlanStep` 和 `plan.updated` 事件；验证 `go test ./internal/agent` 编译通过并覆盖 JSON 序列化
- [x] 1.2 在 `frontend/src/agent-chat.ts` 增加会话聊天状态 `plan`，实现 `plan.updated` 全量替换、回放和清空；验证 `frontend/src/agent-chat.test.ts` 覆盖替换、清空、回放和空状态

## 2. Claude 任务工具与待办

- [x] 2.1 在 `internal/agent/manager.go` 为 Claude 子进程默认注入 `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`（保留已有值）；验证 Go 测试断言默认注入与不覆盖已有环境变量
- [x] 2.2 在 `internal/agent/claude.go` 识别 `TaskCreate`、`TaskUpdate`、`TaskList`、`TaskGet`、`TodoWrite`，实现任务状态机、工具卡片抑制和 `conversation_reset` 清空；验证 Go 测试覆盖创建并回填 ID、状态更新、删除、TodoWrite 全量替换、未知 ID 处理、结果缺失回退、重复 tool_use 去重和异常负载跳过
- [x] 2.3 补充前端或后端测试确认任务工具不再生成普通工具卡，且计划状态只在变化时推送；验证 `go test ./internal/agent -run TestClaudeTodo` 与相关前端测试通过

## 3. Codex 计划

- [x] 3.1 在 `internal/agent/codex.go` 处理 `turn/plan/updated`，映射步骤、状态和说明并推送计划状态；验证 Go 测试覆盖完整步骤、空计划、未知状态和异常负载
- [x] 3.2 处理 `plan` item 的 `item/started`、`item/plan/delta`、`item/completed`，移除原“计划”工具卡分支并过滤侧聊线程；验证 Go 测试覆盖流式草稿、完成替换、多线程隔离和异常字段

## 4. 前端计划面板

- [x] 4.1 新增 `AgentPlanPanel` 组件并接入 `AgentChatView`，位于时间线与执行状态/输入框之间，支持折叠、步骤状态图标、完成数量、说明/正文展开、详细与精简样式；验证 `AgentChatView.test.tsx` 覆盖展示、折叠、状态更新、无计划隐藏和会话切换隔离
- [x] 4.2 本地清空对话时清空计划状态；验证前端测试覆盖 `/clear` 后面板消失

## 5. 历史恢复与绑定

- [x] 5.1 在 `internal/agent/history.go` 的 `HistoryPage` 增加 `Plan` 字段并在最新一页返回；验证 `go test ./internal/agent -run TestHistory` 覆盖分页字段只在最新页出现
- [x] 5.2 在 `history_claude.go` 复用任务状态机从记录推导最终计划并跳过任务工具历史条目；验证 Go 测试覆盖创建、更新、删除、TodoWrite、无结果和异常记录
- [x] 5.3 在 `history_codex.go` 尽力解析记录中的计划项；验证 Go 测试覆盖存在计划、无计划、格式异常三种情况
- [x] 5.4 运行 `wails generate module` 更新前端绑定并在 `frontend/src/api.ts`、`AgentChatView` 接入历史计划字段（仅最新页应用）；验证 `git diff -- frontend/wailsjs/` 只包含预期字段变更，前端测试覆盖历史恢复计划与加载更早分页不清空
- [x] 5.5 更新受影响的 OpenSpec 规格与相关说明，确认 `openspec validate` 通过

## 6. 集成验证

- [x] 6.1 运行 `go test -race ./...`，确认后端测试全部通过
- [x] 6.2 运行 `cd frontend && npm test && npm run build`，确认前端测试与构建通过
- [x] 6.3 运行 `scripts/build-linux.sh` 完成一次编译，确认构建产物生成成功
- [x] 6.4 用真实 Claude 会话验证任务工具启用和面板进度更新，用真实 Codex 会话验证计划步骤/正文展示与历史恢复

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更并同步规格。
- 确认 `openspec/specs/agent-chat-sessions/spec.md`、`openspec/specs/agent-chat-window/spec.md` 和 `openspec/specs/agent-session-history/spec.md` 已包含新增要求。
