# 代理聊天实施记录

日期：2026-12-04

## 本机 CLI

- Claude Code：`2.1.336`
- Codex CLI：`0.174.0`，`codex app-server` 可用，支持 `turn/steer`

## 协议冒烟

- Claude：使用 `-p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool=stdio --allow-dangerously-skip-permissions --permission-mode bypassPermissions --session-id <uuid>` 启动成功，发送一条用户消息后收到 `system/init`、`stream_event`、`assistant` 和 `result`。
- Claude 回合中消息：在回合执行中再写入一条普通 `user` 消息即可；带 `priority: "next"` 和 `origin: {"kind":"human"}` 时，CLI 在下一个工具结果后读取，回合已结束时作为下一回合处理。`result` 里的 `queued_turn_count` 表示仍在排队的用户消息数。
- Codex：`codex app-server` 完成 `initialize`/`initialized` 握手，`thread/start` 返回线程 ID，`skills/list` 返回 83 个已启用 skill；`turn/start` 发送一条消息后收到 `item/agentMessage/delta`、`item/completed` 和 `turn/completed`。回合执行中可用 `turn/steer`（携带 `threadId`、`expectedTurnId` 和 `input`）插入消息。
- PDF：Claude 自定义模型收到 document 内容块后会挂起，因此只有 Anthropic 模型（`claude-` 前缀）尝试 document 块，其他模型使用 PDF 路径。

## 已落地内容

- 后端 `internal/agent`：会话管理、Claude stream-json 适配、Codex app-server 适配、统一事件、权限模式、审批、附件和清理。
- 应用层：Wails 绑定、生命周期组合关闭器、应用退出清理。
- 前端：聊天窗口、Markdown、工具卡片、命令面板、附件、审批卡片、任务树会话行。
- 输入消息队列：执行中可继续输入并排队，输入框上方显示队列；可编辑文字或删除；每次工具调用完成后自动把队首消息附加到当前回合，没有工具调用或还有剩余消息时在回合结束发送；停止或报错后继续发送；队列项也可手动“立即发送”，Claude 写入当前输入流，Codex 使用 `turn/steer` 插入当前回合。
- 停止回合：用户点击停止后，Claude CLI 返回的 `error_during_execution` 按正常停止处理，不显示错误卡片。
- 输入框和备注：输入框随多行内容自动增高，最多显示 10 行；对话备注面板改为把格式化后的备注填入输入框，不再直接发送。
- 会话恢复：退出前打开的聊天会话和上次选中的会话保存在 localStorage，启动时自动恢复消息、会话行并继续对话；任务不存在、已完成或恢复失败的会话跳过。
- 设置：代理聊天默认权限模式，旧自动菜单项迁移。

## 自动化验证

- `go test -race ./...`：757 个测试通过。
- `cd frontend && npm test`：453 个测试通过。
- `cd frontend && npm run build`：构建通过。
- `scripts/build-linux.sh`：Linux 应用构建成功。

## 待人工验证

- 在真实桌面窗口中逐项验证聊天、停止、审批、附件和任务结束清理；对应任务清单 9.4、9.5。
- 在真实会话中验证排队、编辑、删除、立即附加、停止后继续和报错后继续；对应任务清单 10.10 和 11.4。

## 权限模式与审批扩展（2026-12-25）

- 本机 CLI 验证版本：Claude Code `2.1.358`、Codex CLI `0.179.0`。
- Claude 会话模式按代理提供跳过权限、需要审批、自动接受编辑、仅规划、不询问直接拒绝、自动；模式切换等待 CLI 控制响应确认，失败或超时回滚原模式并发出提示。
- Claude 审批只在 CLI 提供建议规则时显示“本次会话始终允许”，响应返回 `destination: session` 的 `updatedPermissions`，不再按工具名整体放行。
- Claude 仅规划模式下，`ExitPlanMode` 经 `can_use_tool` 到达，输入包含 `plan` 与 `planFilePath`；审批卡片展示计划正文并支持批准自动接受编辑、批准逐项审批、继续规划。
- Claude `permission_denied` 系统消息转为提示卡片，包含工具名、原因和决定来源。
- Codex 提供只读分析模式，初始化和审批解析补齐命令目录、命令动作、授权根目录、权限申请、execpolicy/网络建议与受管人工命令；`initialize` 声明 `requiredHumanApproval: true`。
- 真实 Claude 会话验证通过：模式切换、计划审批、Bash 审批放行、`dontAsk` 产生权限拒绝提示。真实 Codex 会话验证通过：命令审批详情与 `allow-execpolicy` 决策；网络策略建议和受管人工命令在本地未触发，由单元测试覆盖协议映射。
- 安卓端同步支持按代理模式列表、计划审批卡片、Codex 扩展审批与切换失败恢复。

## 文件还原、MCP 与 Codex 会话控制（2026-12-27）

- Claude 会话默认注入 `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true`；消息编辑/删除确认框提供“同时还原文件改动”，先调用 `rewind_files` 还原文件，成功后再截断或重发，失败则中止并显示错误。
- 统一 MCP 服务状态：Claude 从 `system/init`、`initialize` 响应和 `mcp_status` 刷新；Codex 从 `mcpServerStatus/list`、`mcpServer/startupStatus/updated` 和配置重载刷新。聊天窗口头部按需显示 MCP 面板并支持刷新。
- Codex `mcpServer/elicitation/request` 转为交互式授权卡片，支持表单校验、URL 打开链接、接受/拒绝/取消；桌面、远程与安卓端均可响应。
- Codex 新增 `/review`（四种审查目标）、`/rename`、`/archive`、`/delete`（二次确认）、`/goal`（查看/设置/清除）以及 `skills/changed` 自动刷新技能；Claude `/compact` 支持附加说明，Codex 带说明时提示忽略。
- 真实 Claude 会话验证通过：创建文件后按检查点还原会删除文件，`/compact 保留接口设计` 触发手动压缩。真实 Codex 会话验证通过：MCP 服务状态与工具授权/表单授权、代码审查及开始/结束标记、重命名、目标设置/清除、归档和删除。
- 安卓端同步支持文件还原选项、MCP 状态面板与授权卡片、审查对话框、会话命令和目标显示。
- 自动化验证：`go test -race ./...` 1149 个测试通过；前端 836 个测试通过且构建成功；Linux 与 Android 构建成功。

## 代理消息本地文件链接（2026-12-27）

- Go 端新增任务文件解析、分类与越界校验：支持绝对路径、`file://` 和相对路径，按任务工作目录校验规范路径与符号链接，拒绝目录、越界和超限图片/HTML；桌面通过 `/agent-task-files/<taskId>/<relative-path>` 提供图片、HTML 及同目录/根路径资源，另存为自动避免覆盖同名文件。
- 远程端新增 `ResolveAgentFileLink` RPC 和 `GET /api/v1/agent-files/<taskId>/<relative-path>` 登录后受控读取，普通文件流式返回并带下载文件名；未登录、越界、目录、缺失和超限返回明确错误。
- PC 前端 Markdown 支持本地图片内嵌显示、按需加载与放大，本地 HTML 隔离 sandbox iframe 预览与全屏查看，其他文件通过另存为下载；危险协议继续拦截，外部链接保持原行为，流式输出期间先按普通链接显示，解析结果与图片/预览按需加载并缓存。
- 安卓端扩展 Markdown 解析图片语法与尖括号目标，通过远程接口解析本地文件；图片按路径缓存并于可见时加载，点击复用图片预览弹层；HTML 在内嵌限高 WebView 中隔离预览并支持全屏，请求拦截补 Cookie、映射根路径资源并阻断 TaskAI 接口；其他文件流式下载到手机“下载”目录并自动去重重名。
- 真实验证：使用隔离配置启动桌面程序与 Linux WebKit 窗口，真实 Claude 会话输出 `![验证截图](shot.png)`、`[预览页面](demo.html)`、`[下载报告](report.pdf)`、外链和缺失图片链接；PC 端本地图片内嵌显示并点击放大，HTML 预览加载根路径样式和相对脚本、按钮交互正常、脚本访问 TaskAI 接口被隔离，支持放大全屏，下载通过另存为保存并提示实际路径，缺失文件回退原链接并提示文件不存在。实测 Linux WebKit 对沙箱 iframe 的样式/脚本根路径资源不发送 Referer，桌面资源路由补充按最近打开的预览目录映射根路径资源的兜底（仍校验工作目录和预览目录边界）并增加测试。
- 安卓端在 Android 9（API 28）模拟器验证：登录远程服务并打开同一真实会话（由 PC 转移所有权），本地图片内嵌显示、点击复用图片预览弹层，HTML 预览加载根路径样式和相对脚本、按钮计数交互正常、脚本请求 TaskAI 接口返回 403 且页面内展示阻断结果，支持放大全屏，下载到 `/sdcard/Download/report.pdf` 内容一致，重复下载生成 `report (1).pdf` 并提示保存结果，缺失图片显示原链接文字。
- 自动化验证：`go test -race ./...` 1167 个测试通过；前端 842 个测试通过且构建成功；Linux 与 Android 构建成功；Android JVM 118 个测试通过。

## 本地预览根路径资源与安卓会话接回修复（2026-12-28）

- 本地 HTML 位于子目录时，页面里以 `/` 开头的静态资源需要按站点根目录解析。桌面端和远程端改为从预览 HTML 所在目录向上逐级查找任务工作目录内存在的目标文件；安卓端根路径资源请求会把预览 HTML 路径和原始根路径交给 PC 端解析，继续阻断其他 TaskAI 接口、目录外路径和外部来源。
- 安卓端刷新会话目录时检查本端已打开会话的所有权：目录显示归属其它设备时清理本地会话记录、聊天状态、快照序号、历史游标和已加载标记；恢复连接时不再给已失去所有权的会话灌入空快照。会话接回时强制清理旧缓存并重新拉取快照与历史，快照或历史读取失败不再把空状态标记为已完成，下次打开会话会重试。
- 自动化验证：补充桌面/远程子目录根路径静态资源测试、安卓 WebView 根路径映射测试和所有权清理测试。
