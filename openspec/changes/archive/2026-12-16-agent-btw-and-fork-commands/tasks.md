# Tasks

## 1. 后端代理协议

- [x] 1.1 在 `internal/agent/claude.go` 实现 `side_question` 控制请求：支持空闲和执行中发送，携带 `question` 与旁问历史，按 `request_id` 关联 `control_response`；忽略 `control_request_progress`，将超时、取消、报错和 busy 转为本次旁问错误，不影响主会话状态；验证单元测试覆盖成功返回、执行中返回、携带历史、错误/取消、迟到响应隔离。
- [x] 1.2 在 `internal/agent/manager.go` 和 `internal/agent/claude.go` 实现 Claude fork 会话创建：新会话继承源会话权限模式、模型和启动命令，使用 `--resume <源ID> --fork-session --session-id <新ID>` 启动并抑制恢复回放；检测无消息会话、失败时清理已创建资源；验证 fake claude 脚本测试覆盖参数、继承值、空会话失败和失败清理。
- [x] 1.3 在 `internal/agent/codex.go` 实现 Codex fork 会话创建：在源会话 app-server 调用 `thread/fork` 获取新线程，使用恢复流程创建新 TaskAI 会话并继承权限模式、模型和启动命令；验证 fake app-server 测试覆盖 `thread/fork` 参数、新线程接管、失败清理，并确认返回结构。
- [x] 1.4 在 `internal/agent/manager.go` 增加旁问和 fork 的会话级接口：校验代理类型（旁问仅 Claude）、会话未关闭、目标会话存在、并发请求边界和空会话检测；验证 `go test -race ./internal/agent` 相关用例通过。

- [x] 1.5 在 `internal/agent/codex.go` 实现 Codex `/btw` 侧边旁聊：通过 `thread/fork` 创建临时只读旁聊线程、注入边界说明、复用线程支持多轮追问并过滤旁聊事件；验证 fake app-server 测试覆盖参数、答案返回、多轮复用、事件隔离和空会话提示。

## 2. 跨层绑定与事件

- [x] 2.1 在 `internal/desktopapi/app.go` 增加旁问和 fork 绑定方法，并补充跨层测试验证创建出的 fork 会话信息、旁问结果和错误返回；验证 `go test ./internal/desktopapi` 通过。
- [x] 2.2 运行 `wails generate module` 更新前端绑定类型，并检查 `frontend/wailsjs/go/` 只包含新增接口和类型变更；验证 `git diff -- frontend/wailsjs/` 符合预期。

## 3. 前端命令与旁问面板

- [x] 3.1 在 `frontend/src/components/AgentChatView.tsx` 的命令面板中加入 `/btw`（仅 Claude）和 `/fork`（全部代理），支持执行中使用且不进入普通消息或队列；Codex 输入 `/btw` 提示暂不支持；验证 `AgentChatView.test.tsx` 覆盖面板展示、执行中命令和执行中不排队。
- [x] 3.2 在 `frontend/src/App.tsx` 实现按会话保存在内存中的旁问历史、后端旁问调用、等待状态和关闭会话清理；在 `AgentChatView.tsx` 增加聊天区旁的旁问面板，显示问答历史、答案复制、错误提示、空历史和 `/btw` 无问题时的用法提示；验证前端测试覆盖面板显示、复制、切换会话隔离、重启不持久化和并发等待提示。

- [x] 3.3 在旁问面板增加“在后台确认”操作：创建带工具权限的 fork 会话并发送包含问题和已有答案的确认指令；验证 `AgentChatView.test.tsx` 和 `App.test.tsx` 覆盖点击操作、后台 fork 调用和指令内容。

## 4. 前端 Fork 交互

- [x] 4.1 在 `frontend/src/App.tsx` 实现 `/fork` 交互：调用后端 fork 接口，复制当前已加载时间线到新会话，当前会话保持选中，新会话进入任务树并可独立接收事件；带指令时通过现有发送流程自动发送并后台执行；无指令时保持空闲；验证 `App.test.tsx` 覆盖这些流程和错误处理。
- [x] 4.2 实现 fork 新会话标题规则：带指令按指令触发自动标题生成；不带指令继承当前显示标题并追加“副本”，当前标题为“新会话”时保持“新会话”；验证相关测试覆盖当前标题、已有标题和当前标题为“新会话”三种情况。

## 5. 规格同步与集成验证

- [x] 5.1 运行 `openspec validate agent-btw-and-fork-commands --strict` 并同步 `openspec/specs/agent-chat-sessions/spec.md`、`openspec/specs/agent-chat-window/spec.md` 中对应行为描述，确保代码和规格一致。
- [x] 5.2 运行 `go test -race ./...`，验证后端完整测试通过。
- [x] 5.3 运行 `cd frontend && npm test && npm run build`，验证前端完整测试和构建通过。
- [x] 5.4 运行 `scripts/build-linux.sh` 完成本地编译，验证桌面应用可以正常构建。

## Workflow follow-up

- 所有任务完成并验证后，按项目流程归档该 change。
