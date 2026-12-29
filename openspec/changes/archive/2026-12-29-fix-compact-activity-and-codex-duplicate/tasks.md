# Tasks

## 1. 后端轮次标识稳定

- [x] 1.1 修改 `internal/agent/timeline.go` 的 `applyUserMessage`，在已有运行中临时轮次（启动通知或 `turn/started` 创建）时不再改名，沿用原轮次 ID 追加用户条目；无活动轮次时仍使用用户消息 ID 创建轮次。补充 Go 测试覆盖“启动通知先到再发送消息”“`turn/started` 先到再发送消息”“历史与实时合并”三种时序，验证 `go test -race ./internal/agent` 全部通过

## 2. 桌面端精简样式与时间线去重

- [x] 2.1 在 `frontend/src/components/AgentChatView.tsx` 调整精简样式轮次摘要：已结束轮次显示 `共 N 步 · 耗时`，运行中轮次按 `stepsSummary.latestStep` 显示思考预览（`reasoning` 使用截断 title）、`正在执行：<工具摘要>`、失败提示、`正在分析刚才的工具结果…` 或 `思考中…`，仅运行中应用流光动画；更新相关组件测试并验证通过
- [x] 2.2 修复桌面端精简样式展开布局：修改 `frontend/src/compact-chat.css` 使步骤详情纵向显示在步骤标题正下方、占满可用宽度，移除详情 `pl-5` 与运行中/已结束面板不一致的额外缩进；更新布局/测试标识相关组件测试，验证 `cd frontend && npx vitest run src/components/AgentChatView.test.tsx src/components/AgentTimelineView.test.tsx` 通过
- [x] 2.3 在 `frontend/src/agent-timeline.ts` 的 `timeline.turn` 应用逻辑中按用户条目 ID 合并乐观轮次与实时轮次：目标轮次不存在时复用包含同一用户条目的轮次并采用服务端 turnId，目标轮次存在时移除重复用户条目、合并其余条目并清理空轮次；补充单元测试覆盖 Codex 启动通知/回合开始事件与乐观消息去重，验证 `cd frontend && npm test && npm run build` 通过

## 3. 安卓端精简样式与时间线去重

- [x] 3.1 调整 `android/app/src/main/java/com/taskai/remote/ui/CompactChat.kt` 的精简样式轮次汇总行：已结束轮次显示 `共 N 步 · 耗时`，运行中按最新步骤显示思考预览、`正在执行：<工具摘要>`、失败提示、`正在分析刚才的工具结果…` 或 `思考中…` 并应用流光与单行省略；展开面板与步骤详情直接显示在标题正下方并占满宽度（移除 `CompactStepDetailPanel` 额外 `18.dp` 缩进）。补充可测试的活动文案/布局辅助函数及 JVM 测试，验证 `./scripts/build-android.sh :app:testDebugUnitTest` 通过
- [x] 3.2 调整 `android/app/src/main/java/com/taskai/remote/state/AgentTimelineState.kt` 的 `timeline.turn` 处理逻辑，按用户条目 ID 合并乐观轮次/实时轮次并清理空临时轮次，与桌面端规则一致；补充 JVM 测试覆盖 Codex 启动通知与回合开始事件时序，验证 `:app:testDebugUnitTest` 通过

## 4. 集成验证

- [x] 4.1 运行 `go test -race ./...`、`cd frontend && npm test && npm run build`、`./scripts/build-android.sh :app:testDebugUnitTest`，修复全部失败并记录结果
- [x] 4.2 使用当前构建在模拟器验证精简/详细样式（运行中活动行、思考预览、流光、已完成步数、展开详情位于标题下方）以及 Codex 发送消息不重复、历史/实时合并正常；记录验证结果并清理临时进程与数据

## Workflow follow-up

- 归档时先归档 `unify-agent-chat-timeline-api`（同名的 `agent-chat-window` 规格有连续修改），再归档本变更。

## 验证记录（2026-12-29）

- 自动化验证：`go test -race ./...` 通过（25 个包，1187 个测试）；`cd frontend && npm test` 通过（39 个测试文件，790 个测试），`npm run build` 通过；`./scripts/build-android.sh :app:testDebugUnitTest` 构建与 JVM 测试通过。
- 后端：`applyUserMessage` 在已有启动通知/`turn/started` 临时轮次时保留原轮次 ID；新增 `TestTimelineUserMessageKeepsStableTurnID` 覆盖两种时序，历史/实时合并测试通过。
- 桌面端：运行中轮次显示思考预览/`正在执行：…`/失败提示/`正在分析刚才的工具结果…`/`思考中…` 并应用流光，已结束轮次显示 `共 N 步 · 耗时`；步骤详情改为纵向布局并移除 `pl-5`，面板与标题左对齐；`timeline.turn` 按用户条目 ID 合并乐观轮次并清理空轮次，组件与时间线测试通过。
- 安卓端：`CompactStepsSummaryRow` 运行中按最新步骤显示活动文案并支持单行省略与流光，移除 `CompactStepDetailPanel` 额外缩进；`AgentTimelineState` 按用户条目 ID 合并乐观/实时轮次，JVM 测试通过。
- 模拟器验证（Android 9 API 28，隔离后端与 TLS 代理）：精简样式已完成轮次显示 `共 2 步 · 5 秒`；运行中轮次显示 `正在执行：Wait 30 seconds` 且不显示“共 N 步”；展开总步骤显示在标题正下方，展开工具步骤详情左边缘与步骤标题对齐（无额外右缩进）；Codex 会话启动通知后发送 `hello from codex` 仅显示一条用户消息并收到一条回复，未出现重复用户消息或残留空轮次。临时后端、代理与模拟器进程及测试目录已清理。
