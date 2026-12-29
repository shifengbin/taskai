# Tasks

## 1. 后端时间线事件归属

- [x] 1.1 调整 `internal/agent/codex.go` 的 `handleCodexTurnCompleted`，先发送 `EventError` 再发送 `EventTurnCompleted`，补充测试验证失败回合的错误卡片归属当前回合且不产生新的运行中轮次；运行 `go test -race ./internal/agent` 通过
- [x] 1.2 修改 `internal/agent/timeline.go` 的 `appendCardEntry` 在无活动轮次时的归属：有已有轮次时追加到最后一个轮次，没有轮次时创建 `completed` 状态轮次并补发 `timeline.turn` 事件，补充空闲压缩、通知和回合外错误不产生 `running` 空轮次的测试；运行 `go test -race ./internal/agent` 通过

## 2. 桌面端精简样式修复

- [x] 2.1 修改 `frontend/src/components/AgentChatView.tsx` 和 `frontend/src/App.tsx`：展开总步骤总是重新请求第一页并给请求加序号防旧响应覆盖，`timeline.summary` 步数变化时刷新已展开的步骤列表，加载更多步骤时把更早的页前置；补充组件/状态测试，运行 `cd frontend && npm test -- src/components/AgentChatView.test.tsx src/agent-timeline.test.ts` 通过
- [x] 2.2 修改 `renderCompactTurn` 与 `frontend/src/compact-chat.css`：完成后把总步骤与文件更改汇总合并在同一行，展开其中一个时收起另一个并同步详情订阅，箭头按按钮自身展开状态旋转，无头像行调整展开面板缩进；更新组件测试断言，运行 `cd frontend && npm test -- src/components/AgentChatView.test.tsx` 通过
- [x] 2.3 修改 `renderCompactTurn`：只有正在执行（含等待首个输出的活动行）渲染 36px 代理头像，已完成轮次汇总行不渲染头像；补充完成轮次无头像、运行中带头像的测试，运行 `cd frontend && npm test -- src/components/AgentChatView.test.tsx` 通过
- [x] 2.4 恢复文件增删行数颜色：汇总行和文件列表的 `+x`/`-x` 使用 `agent-compact-steps-add` / `agent-compact-steps-del`（成功色/危险色），移除文件列表原来的蓝色；补充测试断言类名，运行 `cd frontend && npm test -- src/components/AgentChatView.test.tsx` 通过
- [x] 2.5 修改 MCP 弹层与 `AgentMCPPanel`：弹层限制最大高度并内部滚动，面板和服务卡片加 `min-w-0`，刷新错误和服务错误文本可打断无空格长串；补充长错误文本渲染测试，运行 `cd frontend && npm test -- src/components/AgentChatView.test.tsx` 通过

## 3. 安卓端同步

- [x] 3.1 修改 `TaskAIViewModel.kt` 与 `AgentTimelineState.kt`：展开总步骤总是请求第一页，已展开轮次步数变化时刷新，加载更多步骤时把更早的页前置；补充 JVM 测试，运行 `./scripts/build-android.sh :app:testDebugUnitTest` 通过
- [x] 3.2 修改 `AgentChatScreen.kt` 与 `CompactChat.kt`：已完成轮次把总步骤和文件更改合并成互斥展开的一行，只有正在执行的活动行显示 36px 头像，已完成行去掉头像和缩进，无步骤无文件更改的完成轮次不显示总步骤行；补充 JVM/UI 测试，运行 `./scripts/build-android.sh :app:testDebugUnitTest` 通过
- [x] 3.3 恢复安卓端文件更改 `+x`/`-x` 的成功色/危险色，确认并兜底 MCP 弹层错误文本换行与滚动（服务名行加省略兜底）；补充测试，运行 `./scripts/build-android.sh :app:testDebugUnitTest` 通过

## 4. 集成验证

- [x] 4.1 运行 `go test -race ./...` 并修复全部失败
- [x] 4.2 运行 `cd frontend && npm test && npm run build` 并确认通过
- [x] 4.3 运行 `./scripts/build-android.sh :app:testDebugUnitTest` 并确认安卓构建和测试通过
- [x] 4.4 在桌面端实际验证：MCP 长错误不超出弹层；运行中展开步骤后完成仍显示完整步骤；完成后两项汇总同一行且只展开一项；完成轮次无头像、活动行有头像；文件增删颜色正确；Codex 失败回合或空闲压缩后不出现“思考中…”空轮次
- [x] 4.5 运行 `openspec validate fix-timeline-compact-ui-issues --strict` 并确认无错误

## Workflow follow-up

- 审核通过后归档本 change，并按顺序同步相关增量规格到 `openspec/specs/`。
- 安卓端可在模拟器补充验证精简样式汇总行、头像、颜色与 Codex 失败回合场景。
