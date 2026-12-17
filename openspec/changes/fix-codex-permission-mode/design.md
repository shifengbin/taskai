# Design

## Context

动机见 `proposal.md`，行为要求见 `specs/`。

当前 Codex 集成位于 `internal/agent/codex.go`：
- `startCodex` 新建线程时在 `thread/start` 中传入 `approvalPolicy` 和 `sandbox`，恢复线程时只发送 `{"threadId": ...}`。
- `sendCodex` 的 `turn/start` 只发送 `threadId` 和 `input`。
- `sendCodexPermissionMode` 和 `manager.go` 的 `SetModel` 调用 `thread/settings/update`。

用本机 Codex 0.178.0 生成的 app-server JSON Schema 确认：
- `thread/resume` 支持 `approvalPolicy`、`sandbox`、`model` 等覆盖参数。
- `thread/start` 支持 `approvalPolicy`、`sandbox`。
- `turn/start` 支持 `approvalPolicy`、`sandboxPolicy`、`model`，说明是“覆盖当前回合及后续回合”。
- 客户端请求中没有 `thread/settings/update` 方法，只有服务端通知 `thread/settings/updated`。

## Goals / Non-Goals

**Goals:**

- 恢复的 Codex 会话和会话中切换权限/模型后，实际执行策略与 TaskAI 界面显示一致。
- 保持当前回合不被打断，切换在下一回合生效。
- 只改 Codex 适配和测试，不改 Claude 行为和设置结构。

**Non-Goals:**

- 不修改 Claude 的权限模式实现。
- 不改变审批卡片的展示和交互。
- 不新增用户可见的设置项。

## Decisions

### 1. 恢复线程传入权限覆盖

`thread/resume` 请求在原有 `threadId` 基础上增加：
- `approvalPolicy`: `codexApprovalPolicy(session.Mode)`
- `sandbox`: `codexSandboxMode(session.Mode)`

不传 `model`：恢复入口 `Manager.Resume` 目前没有模型参数，模型由线程响应返回；切换模型的覆盖放在 `turn/start` 中处理。

### 2. 每回合请求传入权限和模型覆盖

`sendCodex` 构造 `turn/start` 参数时，在锁内读取当前 `session.Mode` 和 `session.model`，增加：
- `approvalPolicy`: `codexApprovalPolicy(session.Mode)`
- `sandboxPolicy`: `codexSandboxPolicy(session.Mode)`
- `model`: 非空时加入 `session.model`

这样即使恢复线程的覆盖参数被某版本忽略，或会话中刚切换了权限/模型，下一回合也会使用当前会话的最新设置；同时和现有“Codex 权限模式切换从下一个回合开始生效”的界面提示一致。

### 3. 移除不存在的 thread/settings/update 调用

- `Session.SetMode`：Claude 继续调用 `sendClaudePermissionMode`；Codex 不再发送 RPC，直接更新 `session.Mode` 并发出 `session.state` 事件。会话已退出或关闭时仍返回 `ErrSessionExited`。
- `Session.SetModel`：Claude 继续调用 `sendClaudeControl("set_model", ...)`；Codex 直接更新 `session.model` 并发出 `commands.updated` 事件，下一回合通过 `turn/start` 的 `model` 生效。
- 删除不再使用的 `sendCodexPermissionMode`。

### 4. 测试策略

使用假 Codex app-server 脚本（与现有 `manager_unix_test.go`、`fork_test.go` 相同方式）：
- 启动/恢复 Codex 会话时断言 `thread/resume` 请求包含正确的 `approvalPolicy` 和 `sandbox`。
- 发送消息时断言 `turn/start` 请求包含 `approvalPolicy`、`sandboxPolicy` 和模型。
- 调用 `SetMode` 切换权限后发送下一回合，断言新请求的权限参数变化且当前没有额外失败。
- 调用 `SetModel` 切换模型后发送下一回合，断言 `turn/start` 的 `model` 变为新模型。
- 清理现有测试中可能依赖 `thread/settings/update` 的预期（如果存在）。

## Risks / Trade-offs

- [旧版本 Codex app-server 可能不认识 `turn/start` 新增字段] → TaskAI 已使用同代协议的 `thread/settings/update` 错误假设，本次按当前安装版本 0.178.0 的 schema 修正；字段均为协议定义的可选字段。
- [Codex 切换权限/模型后当前回合并未变化] → 与界面已有提示“从下一个回合开始生效”一致，不强制中断正在执行的回合。
- [恢复线程参数冗余但有效] → `thread/resume` 和 `turn/start` 两处都传权限参数，保证恢复场景与运行中切换场景都可靠。

## Migration Plan

无数据迁移。已有会话恢复时使用当前会话的权限模式发送 `thread/resume` 覆盖参数；无需修改设置文件。

## Open Questions

无。
