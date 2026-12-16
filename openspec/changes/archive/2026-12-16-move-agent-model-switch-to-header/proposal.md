# Proposal

## Why

模型切换目前只能先输入 `/model` 命令，再从弹窗里选择，入口不直观。会话标题栏已经显示当前模型，直接在标题栏提供下拉菜单更符合用户的操作习惯。

## What Changes

- 在会话标题栏右侧新增模型下拉菜单，显示当前模型，打开时默认选中当前使用的模型。
- 删除命令面板中的 `model` 命令和旧的“切换模型”弹窗。
- 手动输入 `/model` 不再被应用拦截，会作为普通消息发送给代理。
- 保留后端模型切换接口和“按代理类型记住最近模型”的现有行为。
- 标题栏第二行不再重复显示模型名，模型统一由下拉按钮展示。
- Codex 上游模型网关报错提示从“用 /model 切换”改为“在会话标题栏切换模型”。
- 模型切换时机保持现状：只有会话空闲时可切换。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-chat-sessions`: 模型切换入口改为会话标题栏下拉菜单，`/model` 不再是应用级命令。

## Impact

- `frontend/src/components/AgentChatView.tsx`：标题栏模型下拉、删除模型弹窗和命令面板入口、删除 `/model` 分支。
- `frontend/src/agent-chat.ts`：更新 Codex 上游网关错误提示文案。
- `frontend/src/components/AgentChatView.test.tsx`、`frontend/src/agent-chat.test.ts`：更新模型切换入口和提示文案测试。
- `openspec/specs/agent-chat-sessions/spec.md`：同步行为规格。
- 后端 Go 代码、Wails 绑定和数据库均不修改。
