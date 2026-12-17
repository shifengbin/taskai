# Tasks

## 1. Codex 恢复与回合请求参数

- [x] 1.1 在 `internal/agent/codex.go` 的 `thread/resume` 请求中加入当前会话的 `approvalPolicy` 和 `sandbox`（使用 `codexApprovalPolicy(session.Mode)` 与 `codexSandboxMode(session.Mode)`）；在 `internal/agent/manager_unix_test.go` 增加或扩展假 Codex 脚本用例，断言恢复请求携带正确参数，并运行 `go test ./internal/agent` 验证通过
- [x] 1.2 在 `internal/agent/codex.go` 的 `turn/start` 请求中加入当前 `session.Mode` 的 `approvalPolicy`、`sandboxPolicy` 和当前 `session.model`（模型非空时）；补充 Go 测试断言跳过权限和需要审批两种模式以及模型字段的请求参数，并运行 `go test ./internal/agent` 验证通过

## 2. Codex 会话内切换权限与模型

- [x] 2.1 修改 `Session.SetMode` 与 `Session.SetModel`：Codex 不再调用不存在的 `thread/settings/update`，改为更新会话模式/模型并发出对应事件，删除不再使用的 `sendCodexPermissionMode`；补充测试验证切换权限模式和切换模型后下一回合 `turn/start` 参数变化且调用不报错，运行 `go test ./internal/agent` 验证通过
- [x] 2.2 检查现有 Codex 相关测试（`internal/agent/manager_unix_test.go`、`internal/agent/fork_test.go`、`internal/agent/codex_side_test.go`）是否需要同步假服务脚本和参数断言，确保没有遗留对 `thread/settings/update` 的依赖

## 3. 集成验证

- [x] 3.1 运行 `go test -race ./...`，确认后端全部测试通过
- [x] 3.2 手动验证（或使用假 Codex app-server 集成脚本）：恢复跳过权限的 Codex 会话执行工具不弹审批；会话中切换到跳过权限/需要审批在下一回合生效；切换 Codex 模型在下一回合生效且无错误提示

## Workflow follow-up

- 在项目评审要求满足后归档本变更（openspec archive）。
