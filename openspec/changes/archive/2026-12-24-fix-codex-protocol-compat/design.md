# Design

## Context

TaskAI 通过 `codex app-server` 的 JSON-RPC 通知接收 Codex 事件，`internal/agent/codex.go` 用统一的 `codexItem` 结构解析 `item/started` 和 `item/completed`。Codex 当前协议中：

- `fileChange` 项的 `changes[].kind` 是对象（如 `{"type":"update","move_path":null}`），但代码按字符串解析。
- `error` 通知把错误说明放在 `params.error.message` 下，并带 `willRetry`。
- 文件修改过程更新使用 `item/fileChange/patchUpdated`，旧的 `item/fileChange/outputDelta` 已弃用且服务器不再发送。

`manager.go` 的坏行统计负责保护协议解析：外层 JSON-RPC 行解析失败计入坏行，累计或连续超过阈值后关闭会话。`handleCodexLine` 在解析外层消息后先调用 `noteGoodLine`，因此当前 item 解析失败只累计总坏行数。

前端已有 `request.error` 横幅和 `tool.updated` 的文件变更更新通路，后端可复用现有事件类型，不需要新增 Wails 绑定。

## Goals / Non-Goals

**Goals:**

- 修复 Codex `fileChange` 通知因 `kind` 类型不一致导致的解析失败和会话退出。
- 把 Codex `error` 通知转换为现有的模型请求失败与重试状态，不刷屏、不丢最终错误。
- 在文件修改过程中持续刷新文件变更卡片，并移除对已弃用通知的依赖。
- 单条通知负载字段异常时跳过，不累计坏行，不终止会话。

**Non-Goals:**

- 不处理其它协议差异：`mcpToolCall.error`、`item/plan/delta`、`turn/plan/updated`、`item/reasoning/summaryPartAdded`、新 item 类型、未知 server request 的响应格式、`userMessage.content` 潜在冲突。
- 不重构所有 Codex item 的解析方式，不引入按类型拆分的多套解码器。
- 不修改前端 `request.error` 事件结构或新增 Wails 绑定。

## Decisions

### 1. `fileChange` 只解析 `path` 和 `diff`

新增命名的 `codexFileChange` 结构，只包含 `Path` 和 `Diff`，`codexItem.Changes`、`fileChangeSummary` 和 `patchUpdated` 共用。`kind` 不声明，Go 反序列化时会忽略未知字段，因此对象、字符串或缺失都不会导致失败。

备选方案：按协议定义 `PatchChangeKind` 结构解析对象和字符串。当前展示完全不需要 `kind`，引入结构只会增加代码量，未来需要区分新增、修改、删除时再补。

### 2. 复用 `EventRequestError` 展示 Codex 错误和重试

解析 `params.error.message` 和 `willRetry`，发送现有 `EventRequestError`，`Retrying` 取 `willRetry`。前端 `request.error` 横幅只保存一条状态，连续重试不会追加多条聊天记录，且在文本增量或回合结束时自动清除。回合最终失败仍由 `turn/completed` 的 `error.message` 发出聊天错误记录，两者不重复。

备选方案：每条错误通知都发 `EventError` 追加聊天记录。重试时会刷出多条错误消息，不采用。

### 3. `item/fileChange/patchUpdated` 复用工具更新事件

在 `handleCodexNotification` 增加 `item/fileChange/patchUpdated` 分支，解析 `changes` 后复用 `fileChangeSummary` 生成路径、增删行数和汇总 diff，发出 `EventToolUpdated`。前端 `updateTool` 已支持更新这些字段。

同时移除 `item/fileChange/outputDelta` 分支，只保留 `item/commandExecution/outputDelta`。前端在收到带 diff 的更新时按 diff 重新计算或显式使用新行数，避免 Go `omitempty` 导致 0 行字段缺失、界面沿用旧值；`updateTool` 回退创建卡片时补齐路径、diff 和行数字段。

备选方案：忽略 `patchUpdated`，只在 `item/started` 和 `item/completed` 更新卡片。改动更少，但修改过程中看不到最新 diff，不采用。

### 4. 单条负载解析失败不计入坏行

`handleCodexItem` 和新增的 `patchUpdated`、`error` 处理在负载字段解析失败时直接跳过，不调用 `noteBadLine`。外层 JSON-RPC 行本身无法解析时仍按现有规则累计坏行并在超限后终止会话，保持“未知事件跳过、坏行超限终止”的既有行为。

备选方案：继续把 item 负载解析失败计入坏行。字段形状变化会再次导致会话在长时间运行后退出，不符合对未知事件的容错约定，不采用。

## Risks / Trade-offs

- [共享 `codexItem` 结构仍可能被其它 item 变体的同名字段冲突影响，例如 `userMessage.content`] → 本次只修当前已知冲突；后续如再出现，按 item 类型拆分解析。
- [`EventToolData` 的 `omitempty` 会省略 0 行数] → 前端在带 diff 的更新中重新计算行数，并补充测试覆盖归零场景。
- [`patchUpdated` 多文件变更沿用单卡片汇总展示] → 与现有 `item/started`/`item/completed` 的文件变更卡片一致，不改变界面结构。
- [`error` 通知被静默跳过时缺少日志] → 与其它未知通知的跳过策略一致；最终失败仍由 `turn/completed` 的错误事件兜底。
