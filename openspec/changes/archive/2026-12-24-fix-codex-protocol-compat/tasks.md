# Tasks

## 1. 修复 Codex fileChange 解析

- [x] 1.1 新增 `codexFileChange` 结构（仅包含 `path` 和 `diff`），替换 `codexItem.Changes` 和 `fileChangeSummary` 的匿名结构，验证 `go test ./internal/agent` 编译通过
- [x] 1.2 更新现有文件变更摘要测试并新增 Codex item 解析回归测试，覆盖 `changes[].kind` 为对象、字符串和缺失三种情况，验证 `item/started` / `item/completed` 推送工具事件且坏行计数不增加，运行 `go test ./internal/agent -run 'TestCodex'` 通过

## 2. 修复 Codex error 通知

- [x] 2.1 修改 `handleCodexNotification` 的 `error` 分支，解析 `params.error.message` 和 `willRetry` 并发送 `EventRequestError`；错误说明为空时跳过或使用兜底文案，负载解析失败时跳过且不调用 `noteBadLine`
- [x] 2.2 新增 Codex error 通知测试，覆盖 `willRetry` 为 true、false、空消息和非法负载，验证事件内容与坏行计数，运行 `go test ./internal/agent -run 'TestCodexError'` 通过

## 3. 处理文件修改过程更新

- [x] 3.1 在 `handleCodexNotification` 增加 `item/fileChange/patchUpdated` 分支，复用 `codexFileChange` 和 `fileChangeSummary` 发送 `EventToolUpdated`；从 `item/fileChange/outputDelta` 分支中移除已弃用的 fileChange 方法，仅保留命令输出增量
- [x] 3.2 新增 Go 测试覆盖单文件、多文件、空 `changes` 和非法负载的 `patchUpdated` 通知，验证工具更新事件字段与坏行计数，运行 `go test ./internal/agent -run 'TestCodexFileChange'` 通过
- [x] 3.3 调整前端 `updateTool`：收到带 diff 的更新时按更新内容刷新路径、增删行数和 diff，行数为 0 时正确显示 0，并在卡片不存在时用更新字段创建卡片；补充前端测试覆盖归零、回退创建和多文件更新，运行 `cd frontend && npm test` 通过

## 4. 集成验证

- [x] 4.1 运行完整后端验证 `go test -race ./...`，确认无回归
- [x] 4.2 运行 `cd frontend && npm test && npm run build`，确认前端测试和构建通过
- [x] 4.3 使用 `scripts/build-linux.sh`（或当前平台对应脚本）完成一次编译，确认构建产物生成成功

## Workflow follow-up

- 满足项目评审要求后归档本次 OpenSpec 变更。
- 归档后检查 `openspec/specs/agent-chat-sessions/spec.md` 已包含新增的 Codex 协议兼容要求。
