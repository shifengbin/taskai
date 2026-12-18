# Tasks

## 1. 模型等级元数据与会话字段

- [x] 1.1 扩展 `internal/agent/types.go`：新增 `EffortLevel`，在 `ModelInfo` 增加 `SupportsEffort` 和 `EffortLevels`，在 `SessionInfo`、`SessionReadyData`、`CommandsEventData` 增加不带 `omitempty` 的 `Effort` 字段；补充 JSON 序列化测试验证空值和非空值都能正确传递，运行 `go test ./internal/agent` 验证编译和测试通过
- [x] 1.2 在 `internal/agent/claude.go` 的模型列表解析中读取 `supportsEffort` 和 `supportedEffortLevels`，保持代理返回顺序，不支持或缺失时为空；补充模型元数据解析测试并运行 `go test ./internal/agent` 验证
- [x] 1.3 在 `internal/agent/codex.go` 的 `fetchCodexModels` 中解析 `supportedReasoningEfforts` 的值和说明并保持返回顺序；补充 Codex 模型等级解析测试并运行 `go test ./internal/agent` 验证

## 2. Claude 会话思考等级

- [x] 2.1 在 `internal/agent/claude.go` 实现新会话保存等级通过 `--effort` 传入、恢复会话读取本机会话记录最后一条非空助手消息的 `effort`（跳过 meta 和 sidechain），以及模型列表到达后等级不被当前模型支持时清回「默认」；补充启动参数和会话记录读取测试，运行 `go test ./internal/agent` 验证
- [x] 2.2 实现 `Session.SetEffort` 的 Claude 逻辑：校验当前模型支持列表、发送 `apply_flag_settings` 设置或清空 `effortLevel`、按请求 ID 跟踪待处理调整并在 `control_response` 报错时条件回滚原等级、推送更新事件和错误事件；补充假 Claude 控制协议测试，运行 `go test ./internal/agent` 验证
- [x] 2.3 修改 Claude `Session.SetModel`：切换模型后按新模型等级列表保留或清空当前等级，不支持时发送清除 `effortLevel` 的控制请求，更新事件同时携带 `model` 和 `effort`；补充支持保留、不支持回退和切换失败保持原值的测试，运行 `go test ./internal/agent` 验证

## 3. Codex 会话思考等级

- [x] 3.1 实现 Codex `Session.SetEffort` 本地更新和更新事件、`sendCodex` 在 `turn/start` 按需携带 `effort`、启动和恢复时解析并校验 `reasoningEffort`（不被当前模型支持时回到「默认」）；补充假 Codex app-server 测试验证 `turn/start` 参数、恢复读取和回退行为，运行 `go test ./internal/agent` 验证
- [x] 3.2 实现 Codex 切换模型后的等级回退，并在 `Manager.Fork` 中复制源会话的 `model` 和 `effort`；补充切换模型和 Fork 测试，运行 `go test ./internal/agent` 验证

## 4. 偏好设置与桌面 API

- [x] 4.1 在 `internal/settings/settings.go` 增加 `AgentEfforts` 字段和 `NormalizeAgentEfforts`，在 `internal/storage` 新增 `SaveAgentEffortPreference`，并在读取归一化和 `SaveSettings` 快照保护中同步处理 `AgentEfforts`；补充设置与存储测试，运行 `go test ./internal/settings ./internal/storage` 验证
- [x] 4.2 在 `internal/agent/manager.go` 为 `Start` 增加 `effort` 参数；在 `internal/desktopapi/app.go` 让 `StartAgentChat` 传入 `AgentEfforts[agentKind]`，新增 `SetAgentEffort` 并在成功后保存或清除等级偏好，在 `SetAgentModel` 导致等级回退时清除等级偏好；补充桌面 API 测试，运行 `go test ./internal/desktopapi` 验证
- [x] 4.3 运行 `wails generate module` 重新生成绑定，检查 `git diff -- frontend/wailsjs/` 包含新增类型、字段和 `SetAgentEffort` 方法且没有意外改动

## 5. 前端类型与状态同步

- [x] 5.1 更新 `frontend/src/agent-chat.ts` 的 `AgentModel`（`supportsEffort`、`effortLevels`）和 `AgentSessionInfo`（`effort`）类型，在 `session.ready` 和 `commands.updated` 中同步 `effort` 的空值和非空值；补充 `agent-chat.test.ts`，运行 `cd frontend && npm test -- agent-chat.test.ts` 验证
- [x] 5.2 在 `frontend/src/api.ts` 暴露 `setAgentEffort`，在 `frontend/src/App.tsx` 实现 `setAgentEffort` 的乐观更新与失败回滚，以及 `setAgentModel` 在切换模型时的等级回退和模型、等级联合失败回滚；补充 `App.test.tsx`，运行 `cd frontend && npm test -- App.test.tsx` 验证

## 6. 前端模型面板与思考等级滑块

- [x] 6.1 将 `frontend/src/components/AgentChatView.tsx` 的模型入口改为 Popover 面板：上方模型单选列表，下方原生 range 思考等级滑块，档位为「默认」加当前模型 `effortLevels` 的英文原值并显示所选等级说明；实现拖动只预览、松手只提交一次、失败回滚、禁用条件，以及模型不支持或无等级时不显示滑块；补充 `AgentChatView.test.tsx`，运行 `cd frontend && npm test -- AgentChatView.test.tsx` 验证
- [x] 6.2 更新现有模型选择测试以匹配新面板交互（单选状态、长列表滚动、只读/退出/执行中禁用、`/model` 仍作为普通消息发送），运行 `cd frontend && npm test -- AgentChatView.test.tsx` 验证全部通过

## 7. 集成验证

- [x] 7.1 运行 `go test -race ./...`，确认后端全部测试通过
- [x] 7.2 运行 `cd frontend && npm test && npm run build`，确认前端测试和构建通过
- [x] 7.3 运行 `scripts/build-linux.sh` 完成一次编译，确认构建成功
- [x] 7.4 使用假 Claude 和 Codex 进程验证完整流程：面板显示模型支持的英文等级档位；调整等级后新建会话沿用；切换模型到不支持该等级的模型时回到「默认」；恢复旧会话保留原等级

## 8. 明确等级隐含开启思考

- [x] 8.1 修改 Claude `Session.SetEffort` 和模型回退逻辑：明确等级同时发送等级/环境覆盖与正的思考预算，默认等级清除等级、环境和思考覆盖；两个控制请求错误均可回滚并补发恢复请求；补充单元测试并运行 `go test ./internal/agent` 验证
- [x] 8.2 修改 Claude 新建、恢复和 Fork 启动流程：明确等级在首个回合前通过控制请求应用并开启思考，移除 `--effort` 启动参数；默认等级不发送任何 effort 或思考控制请求；补充测试并运行 `go test ./internal/agent` 验证
- [x] 8.3 运行 `go test -race ./...` 和 `scripts/build-linux.sh`，确认后端测试和构建通过

## Workflow follow-up

- 在项目评审要求满足后归档本变更（`openspec archive add-agent-thinking-level`）。
