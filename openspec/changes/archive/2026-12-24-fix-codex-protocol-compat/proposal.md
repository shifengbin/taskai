# Proposal

## Why

TaskAI 当前的 Codex app-server 协议解析结构与 Codex 实际返回的字段不一致：`fileChange` 的 `changes[].kind` 在协议中是对象，但代码按字符串解析，导致文件修改通知被当作坏行累计，达到阈值后会话报错退出；同时 Codex 的 `error` 通知结构已变化，`item/fileChange/patchUpdated` 新通知也未处理，导致自动重试提示和文件修改过程的实时更新丢失。

## What Changes

- 调整 Codex `fileChange` 解析：只解析实际使用的 `path` 和 `diff`，忽略 `kind`，兼容对象、字符串或缺失的 `kind`，不再把这类有效 JSON-RPC 通知计入坏行。
- 处理 Codex `error` 通知：读取 `params.error.message` 和 `willRetry`，复用现有 `request.error` 横幅展示模型请求失败与自动重试状态；空消息按兜底文案处理或跳过，解析失败跳过。
- 处理 `item/fileChange/patchUpdated` 通知：解析 `changes`，复用现有的文件变更摘要逻辑生成路径、增删行数和 diff，通过工具更新事件实时刷新文件变更卡片；移除已弃用且服务器不再发送的 `item/fileChange/outputDelta` 分支。
- 前端 `updateTool` 在收到带 diff 的更新时正确刷新增删行数，避免更新后的行数为 0 时沿用旧值，并补齐卡片尚未创建时的回退字段。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 完善 Codex 协议事件归一化规则：`fileChange` 的 `kind` 兼容对象形式，`error` 通知转换为请求错误和重试状态，`item/fileChange/patchUpdated` 转换为工具更新事件；保持未知事件跳过和坏行超限终止等既有规则。

## Impact

- 后端：`internal/agent/codex.go` 及对应 Go 测试。
- 前端：`frontend/src/agent-chat.ts` 及对应前端测试。
- 不修改数据库、持久化数据格式、Wails 绑定或其它项目。
- 兼容性：同时兼容对象形式和字符串形式的 `kind`；异常或空更新通知跳过，不新增会话终止条件。
