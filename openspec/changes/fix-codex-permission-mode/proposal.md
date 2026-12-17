# Proposal

## Why

用户在 TaskAI 设置或会话中选择“跳过权限”，但恢复 Codex 会话后执行工具仍弹出审批；会话中切换 Codex 权限模式也没有真正生效。排查 Codex 0.178.0 app-server 协议发现：`thread/resume` 支持权限覆盖但 TaskAI 没有传，`thread/settings/update` 不是当前协议的客户端方法。同时 Codex 切换模型也调用了这个不存在的方法，同样会失败。

## What Changes

- 恢复 Codex 线程（`thread/resume`）时传入当前会话的 `approvalPolicy` 和 `sandbox`，避免恢复的线程沿用旧的审批策略。
- 每次发送 Codex 回合（`turn/start`）时传入当前会话的 `approvalPolicy`、`sandboxPolicy` 和当前模型，覆盖当前回合及后续回合。
- 会话中切换 Codex 权限模式不再调用不存在的 `thread/settings/update`，改为更新会话模式并在下一个回合生效；界面继续提示“从下一个回合生效”。
- 会话中切换 Codex 模型同样不再调用不存在的 `thread/settings/update`，改为保存模型并在下一个回合的 `turn/start` 中生效。
- 补充 Go 测试，校验恢复线程和发送回合请求携带正确的权限与模型参数，以及切换模式/模型后下一回合参数变化。
- 不在本次范围：Claude 权限行为、审批卡片展示样式、Codex 默认权限模式设置。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-window`: 明确 Codex 会话恢复后遵循当前权限模式、会话中切换权限模式/模型在下一回合生效，以及跳过权限模式下不弹出审批的行为要求。

## Impact

- 后端：
  - `internal/agent/codex.go`（`thread/resume`、`turn/start` 参数，移除 Codex `thread/settings/update` 调用和不再使用的 `sendCodexPermissionMode`）
  - `internal/agent/manager.go`（Codex `SetMode` / `SetModel` 改为本地生效）
- 测试：`internal/agent/manager_unix_test.go`、`internal/agent/fork_test.go` 及相关假 Codex app-server 脚本。
- 规格：`agent-chat-window` 增量规格。
- 无前端类型、Wails 绑定、数据库和设置结构变更。
