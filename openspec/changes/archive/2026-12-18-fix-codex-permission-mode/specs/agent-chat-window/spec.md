# Spec Delta

## ADDED Requirements

### Requirement: Codex 会话恢复后使用当前权限模式

恢复 Codex 线程时，系统 MUST 把当前会话的权限模式对应的审批策略和沙箱策略写入恢复请求，使恢复后的会话遵循当前权限模式，而不是沿用线程之前保存的策略。跳过权限模式下恢复的会话 MUST NOT 因工具执行弹出审批请求；需要审批模式下恢复的会话 MUST 保持正常审批。

#### Scenario: 跳过权限模式恢复 Codex 会话

- **WHEN** 当前会话权限模式为跳过权限，用户恢复一个 Codex 线程并发送消息执行工具
- **THEN** 恢复请求携带 `approvalPolicy: never` 和 `sandbox: danger-full-access`，后续回合不弹出审批请求

#### Scenario: 需要审批模式恢复 Codex 会话

- **WHEN** 当前会话权限模式为需要审批，用户恢复一个 Codex 线程并发送消息
- **THEN** 恢复请求携带 `approvalPolicy: on-request` 和 `sandbox: workspace-write`，工具需要权限时仍显示审批卡片

### Requirement: Codex 会话中切换权限模式和模型下一回合生效

会话中切换 Codex 权限模式或模型时，系统 MUST 把选择保存到当前会话，并在下一个回合发送请求时携带当前权限策略和模型覆盖；当前正在执行的回合 MUST NOT 被打断。跳过权限模式下的后续回合 MUST 使用 `approvalPolicy: never` 和 `sandboxPolicy: dangerFullAccess`，需要审批模式 MUST 使用 `approvalPolicy: on-request` 和 `sandboxPolicy: workspaceWrite`。

#### Scenario: 会话中切换到跳过权限

- **WHEN** 用户在 Codex 会话中把权限模式从需要审批切换为跳过权限
- **THEN** 当前回合并未被打断，下一回合请求携带 `approvalPolicy: never` 和 `sandboxPolicy: dangerFullAccess`，执行工具不再弹出审批

#### Scenario: 会话中切换到需要审批

- **WHEN** 用户在 Codex 会话中把权限模式切换为需要审批
- **THEN** 下一回合请求携带 `approvalPolicy: on-request` 和 `sandboxPolicy: workspaceWrite`，需要权限的工具显示审批卡片

#### Scenario: 会话中切换 Codex 模型

- **WHEN** 用户在 Codex 会话中切换模型
- **THEN** 当前会话记录新模型，下一回合请求携带新模型覆盖，不调用不存在的 `thread/settings/update` 接口
