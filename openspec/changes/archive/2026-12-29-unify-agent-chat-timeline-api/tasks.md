# Tasks

## 1. 后端时间线模型与投影

- [x] 1.1 在 `internal/agent` 定义统一时间线类型（轮次、助手回复与结论、总步骤摘要、文件更改、步骤、详情页、游标和错误码），并补充 JSON 序列化测试；运行 `go test ./internal/agent` 验证通过
- [x] 1.2 扩展历史解析结果，保留轮次边界、日志时间戳和步骤轻量信息，按用户消息切分轮次并区分中间回复与结论；用 Claude/Codex 多段记录样例测试，运行 `go test ./internal/agent` 验证通过
- [x] 1.3 实现实时会话轻量时间线状态和摘要更新（思考算一步、工具调用算一步、整轮耗时、最新步骤、文件更改同路径累加与去重、失败数、轮次状态），覆盖流式增量、子代理步骤和回合完成；运行 `go test ./internal/agent` 验证通过
- [x] 1.4 实现历史与实时轮次的合并去重、按轮次分页、稳定标识和历史游标，覆盖恢复会话、Codex 多 rollout 合并、消息截断或清空后游标失效；运行 `go test ./internal/agent` 验证通过
- [x] 1.5 实现步骤详情缓存、详情截断与继续加载、失效详情错误，并确保回放事件被淘汰后摘要仍完整；新增并发请求与竞态测试，运行 `go test -race ./internal/agent` 验证通过
- [x] 1.6 实现精简与详细视图投影：精简视图只返回消息正文、交互条目、总步骤和文件更改摘要，详细视图返回后端分组后的条目；通过序列化断言测试确认精简响应不包含思考正文、工具完整输出、diff 和图片

## 2. 后端能力描述与代理差异收敛

- [x] 2.1 定义后端代理能力描述和 Claude/Codex 注册表（稳定标识、显示名、颜色、检测命令、自动菜单元数据、权限模式、支持操作和启动入口），提供目录查询服务并补充序列化测试；运行 `go test ./internal/agent` 验证通过
- [x] 2.2 将刷新用量、文件还原、Fork、压缩、旁问、会话目标、代码审查、MCP 与技能刷新、消息编辑删除、后台任务停止等判断改为读取能力字段，并对未声明操作返回明确不支持错误；补充能力声明与未声明场景测试并通过 `go test ./internal/agent ./internal/desktopapi`
- [x] 2.3 将代理专属命令面板项、自动菜单项元数据、限额显示文案和错误提示（包括 Codex 上游网关提示）改为后端归一化输出，删除按代理名称匹配的实现；用新代理测试夹具验证客户端无需修改即可拿到通用条目
- [x] 2.4 调整 `internal/settings` 的代理命令检测、自动菜单补充和自建菜单校验，从代理目录读取命令名、代理选项和自动项定义，保留既有持久化、幂等和旧项迁移行为；运行 `go test ./internal/settings` 验证通过

## 3. 后端接口暴露与远程协议切换

- [x] 3.1 在 `internal/desktopapi` 暴露代理目录、时间线、轮次步骤、步骤详情、文件更改和展开订阅方法，并推送时间线事件与展开详细增量；补充会话归属、只读会话和错误映射测试并通过 `go test ./internal/desktopapi`
- [x] 3.2 在远程 RPC 白名单和 WebSocket 事件中接入同一套时间线与能力接口，替换旧原始 Agent 事件、旧快照和历史分页协议，保留所有权校验与错误规则；更新远程服务测试并通过 `go test ./internal/desktopapi ./internal/remote`
- [x] 3.3 调整消息编辑、删除和截断接口返回新时间线页并重置游标，清空会话后刷新时间线并触发重新加载；运行 `go test ./internal/agent ./internal/desktopapi` 验证通过
- [x] 3.4 重新生成 Wails 前端绑定（`wails generate module`），检查 `git diff -- frontend/wailsjs/` 只包含预期的时间线、详情和能力接口变化
- [x] 3.5 更新 `docs/remote-access.md` 等远程协议说明，删除旧 Agent 原始事件和快照描述，补充时间线、详情订阅和重连恢复规则；文档内容与实现一致即完成

## 4. 桌面端时间线与能力驱动改造

- [x] 4.1 在 `frontend/src/agent-chat.ts`、`api.ts` 和类型定义中接入时间线页、轮次步骤、步骤详情、文件更改、展开订阅和代理目录接口，删除事件归约与历史快照合并的旧逻辑；更新相关单元测试并通过 `cd frontend && npm test`
- [x] 4.2 在 `AgentChatView.tsx` 按后端轮次渲染精简与详细视图（精简样式依次显示用户气泡、中间回复、结论、总步骤汇总行和文件更改汇总行），实现展开按需加载、失败重试、收起取消订阅和实时增量更新，保留现有视觉与测试标识；组件测试通过
- [x] 4.3 调整 `App.tsx` 中会话启动、恢复、接管、重连、历史分页、清空、编辑删除和截断流程使用时间线与序号恢复，保留乐观用户消息按消息标识去重；相关测试通过
- [x] 4.4 将桌面端的代理显示名与颜色、权限模式、可用操作、任务菜单自动项识别和错误提示改为代理目录/能力字段驱动，删除 `agent === 'claude'`、`'codex'` 硬编码以及固定自动菜单 ID 和命令名判断；补充未知代理与未声明能力测试
- [x] 4.5 清理 `agent-thinking-tools.ts` 中迁移到后端的步骤分组和统计逻辑，更新受影响测试并运行 `cd frontend && npm test && npm run build` 验证全部通过

## 5. 安卓端时间线与能力驱动改造

- [x] 5.1 更新 `Models.kt` 和 `RemoteApi.kt` 为统一时间线、详情、订阅和代理能力 DTO 与远程接口，删除旧原始事件归约类型；新增 JVM 测试覆盖请求参数、错误映射和时间线解析
- [x] 5.2 改造 `TaskAIViewModel.kt` 保存时间线页、轮次展开集合、详情订阅和重连恢复，删除 `Reducers.kt` 中的事件归约与历史合并逻辑；测试覆盖快照替换、序号去重、展开订阅和断线重连
- [x] 5.3 改造 `AgentChatScreen.kt` 和 `CompactChat.kt` 按后端轮次条目渲染，展示总步骤和文件更改汇总，展开时按需加载详情，移除 `groupCompactAgentActivity`、工具摘要和行数统计等本地逻辑；Compose/JVM 测试覆盖两种样式、展开和错误重试
- [x] 5.4 将 `TaskDetailScreen.kt`、`TaskListScreen.kt` 和 `SettingsEditors.kt` 的代理启动入口、显示名与颜色、权限模式、可用操作和错误提示改为代理能力目录驱动，移除 Claude/Codex 写死分支；运行安卓 JVM 测试验证通过

## 6. 集成验证

- [x] 6.1 运行 `go test -race ./...` 并修复全部失败
- [x] 6.2 运行 `cd frontend && npm test && npm run build` 并确认构建通过
- [x] 6.3 运行 `scripts/build-android.sh` 完成安卓构建，并在模拟器验证 Claude/Codex 会话的精简与详细样式、展开实时增量、历史分页、消息编辑删除、重连接管和能力驱动入口
- [x] 6.4 执行代码搜索确认旧原始 Agent 事件推送、客户端事件归约与步骤分组代码、以及按代理名称写死的分支已清理，并记录验证结果

## 验证记录（2026-12-29）

- 自动化验证：`go test -race ./...` 通过（25 个包，1186 个测试）；`cd frontend && npm test` 通过（39 个测试文件，788 个测试），`npm run build` 通过；`./scripts/build-android.sh :app:testDebugUnitTest` 构建成功并生成 `android/app/build/outputs/apk/debug/app-debug.apk`。
- 6.4 代码搜索：`frontend/src` 与 `android/app/src/main` 非测试代码中不存在 `agent === 'claude'/'codex'` 等按代理名称分支、`groupThinkingWithTools`/`groupCompactAgentActivity` 等步骤分组统计代码，也不存在 `message.delta`、`tool.started` 等旧原始协议事件消费；`internal/desktopapi/app.go` 以 `agent.NewManager(nil)` 关闭旧原始事件发布，`Timeline.Apply` 只输出 `timeline.*` 与 `session.*` 等会话状态事件（统一通道仍为 `task-agent:event`，负载已替换为时间线和会话状态事件）。前端删除了 `agent-chat.ts` 的 Claude/Codex 权限模式、命令、限额和能力兜底以及 `applyAgentSessionEvent` 中旧的 turn/审批事件归约分支，删除了 `task-menu.ts` 的固定自动菜单 ID 与命令名兜底，`TaskTree.tsx` 不再按 `session.agent === 'codex'` 选颜色；测试默认注入与后端一致的代理能力目录，未知代理返回稳定标识且能力按不支持处理。
- 6.3 模拟器验证：在隔离数据目录启动当前代码构建的 Linux 后端（远程访问 18767）、本地 TLS 反向代理与 Android 9（API 28）模拟器，登录后转移 `e2e-script` 的 Claude 与 Codex 会话所有权进入聊天。
  - Claude 会话：11 轮真实会话中首页返回 10 轮并显示“加载更早历史”，加载后出现首轮的用户消息、两条助手回复、“共 4 步 · 8 秒”总步骤行和“1 个文件 · +1 -0”文件更改行；展开总步骤显示 4 个步骤，展开工具步骤加载输入/输出详情，展开文件更改显示完整路径 `hello.txt`；切换到详细样式后重新加载时间线，显示后端分组的“思考与工具”卡片，展开后显示完整思考正文与工具输入输出；发送消息后显示“正在执行”、后台任务面板与实时完成的回合，展开卡片可获取步骤详情；用户消息显示复制/编辑重发/删除操作，编辑与删除均弹出截断数量确认框和“同时还原文件改动”选项；权限模式下拉展示 6 个目录模式及说明；“更多”菜单展示重命名别名、历史会话、旁问、Fork、压缩上下文等声明能力；任务操作菜单展示 `claude`/`codex` 自动入口。
  - Codex 会话：转移所有权后可打开详细时间线，权限模式下拉仅展示 `跳过权限/需要审批/只读分析` 3 个目录模式，“更多”菜单包含“刷新技能列表”，上游模型网关返回 HTTP 500 时以统一错误卡片和“重试上一条消息”展示；由于测试环境 Codex 上游网关高负载（`sub2: Upstream gateway error`），未能在模拟器看到成功的 Codex 文本回合，该部分由 Go 时间线测试与 Android JVM 测试覆盖。
  - 重连与接管：两个会话均通过“转移会话所有权”确认框从其他设备接管；强制停止并重新打开 App 后仍保持登录并恢复到同一会话，时间线重新加载且详细样式等本机状态保留。
  - 验证期间发现并修复：实时会话中同一用户消息在原生历史与实时轮次中因标识不同（Claude 为客户端消息 ID 与原生 UUID，Codex 为不同 turn ID）重复出现；在 `mergeTimelineTurns` 中增加 `NativeRef` 对齐与用户内容/时间回退匹配并补充测试，修复后 11 条消息对应 11 个轮次。
  - 临时后端、TLS 代理与模拟器进程及隔离数据目录已停止清理，未改动用户正在运行的 TaskAI 实例。
