# Tasks

## 1. 统一用量数据结构与事件

- [x] 1.1 在 `internal/agent/types.go` 定义 `UsageData`、token 明细、限额窗口与 `usage.updated` 事件；验证 `go test ./internal/agent` 编译通过并覆盖事件 JSON 序列化
- [x] 1.2 在 `frontend/src/agent-chat.ts` 定义 `AgentUsage` 与会话级 `usage` 字段，实现 `usage.updated` 部分合并和 `conversation_reset` 重置；验证 `frontend/src/agent-chat.test.ts` 覆盖部分字段合并、费用重置、限额保留和回放合并

## 2. Claude 用量、上下文与限额

- [x] 2.1 在 `internal/agent/claude.go` 的 `result` 中映射本轮 `usage`、累计 `total_cost_usd`、`modelUsage`、`num_turns` 和 `duration_ms` 并推送用量事件；验证 Go 测试覆盖成功与失败结果、字段缺失和重复结果
- [x] 2.2 解析助手消息的 `context_usage`（已用、上限、百分比、分类）并推送上下文用量；验证 Go 测试覆盖完整字段、仅文本结果和异常结构
- [x] 2.3 处理 `rate_limit_event` 与 `model_refusal_fallback` / `model_refusal_no_fallback`，生成限额条目与提示事件；验证 Go 测试覆盖 `allowed`、`allowed_warning`、`rejected` 和回退两种消息
- [x] 2.4 在命令面板为 Claude 提供 `/context` 入口并支持用量面板刷新发送 `/context`，执行中禁用并提示；验证 `frontend/src/components/AgentChatView.test.tsx` 覆盖面板项、空闲发送、执行中不发送和刷新中状态

## 3. Codex 用量、限额与警告

- [x] 3.1 在 `internal/agent/codex.go` 处理 `thread/tokenUsage/updated`，映射 `last`、`total`、`modelContextWindow` 并推送用量事件；验证 Go 测试覆盖完整数据、缺少窗口、缺少 token 字段和异常负载
- [x] 3.2 处理 `account/rateLimits/updated` 并在会话就绪后非阻塞读取一次 `account/rateLimits/read`，按稀疏更新合并限额快照并生成拒绝提示；验证 Go 测试覆盖主/次窗口、空字段合并、读取失败不影响会话
- [x] 3.3 处理 `model/rerouted`、`model/verification`、`model/safetyBuffering/updated`、`warning`、`configWarning`、`deprecationNotice` 为提示事件；验证 Go 测试覆盖字段映射、空消息跳过和坏行计数不变

## 4. 前端用量面板与提示卡片

- [x] 4.1 在 `AgentChatView.tsx` 头部实现上下文/用量入口与弹出面板，展示上下文、分类明细、最近一轮、累计费用和限额，无数据时隐藏；验证 `AgentChatView.test.tsx` 覆盖百分比入口、详情字段、未知字段隐藏和会话切换
- [x] 4.2 在时间线渲染 `notice` 提示卡片，支持模型路由、限额、配置/弃用提示和相邻同 key 合并，不影响会话状态；验证前端测试覆盖各类提示和去重

## 5. 集成验证

- [x] 5.1 用真实 Claude 会话验证 `/context` 结果、`result` 用量与费用、限流事件格式和时间单位
- [x] 5.2 用真实 Codex 会话验证 `thread/tokenUsage/updated` 中 `last`/`total` 与上下文占用口径、限额读取和时间单位
- [x] 5.3 运行 `go test -race ./...`，确认后端测试全部通过
- [x] 5.4 运行 `cd frontend && npm test && npm run build`，确认前端测试与构建通过
- [x] 5.5 运行 `scripts/build-linux.sh` 完成一次编译，确认构建产物生成成功

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更并同步规格。
- 确认 `openspec/specs/agent-chat-sessions/spec.md` 与 `openspec/specs/agent-chat-window/spec.md` 已包含新增要求。
