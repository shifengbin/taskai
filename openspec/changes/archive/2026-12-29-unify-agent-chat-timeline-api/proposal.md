# Proposal

## Why

代理会话的后端目前只统一到原始事件和历史条目层，桌面端和安卓端各自再做事件归约、历史与实时数据合并、步骤分组和摘要统计；精简样式仍然全量传输思考和工具明细。这导致两套客户端逻辑重复、带宽和渲染压力大，新增 Agent 时还要同时修改两套前端。需要由后端统一生成按对话轮次组织的会话时间线，按精简和详细视图返回，详情按需获取，并提供 Agent 能力描述。

## What Changes

- 新增后端统一会话时间线：合并原生历史、实时事件和重连快照，按对话轮次组织；客户端不再自行归约、合并、分组和统计。
- 精简样式按轮次展示：用户消息、中间回复（不折叠）、结论，之后显示总步骤行（`共 x 步 · x 秒`）和文件更改行（`N 个文件 · +xx -xx`）。两个汇总行各自展开：总步骤展开为步骤列表和单步完整详情，文件更改展开为文件路径加新增/删除行数（同一文件多次修改累加，文件数去重）。
- 详细样式保持现有外观和交互，但同样走统一时间线接口；思考正文、工具完整输出、diff、图片等大内容在展开对应步骤时才获取。
- 实时更新按需推送：未展开时只推送步数、最新步骤、耗时、文件更改合计等轻量变化；只对正在展开的轮次或步骤推送详细增量，收起后停止推送，重连后重新拉取并恢复订阅。
- 历史记录按轮次分页返回，支持精简和详细视图，完整内容都能通过展开按需访问；历史耗时从原生日志时间戳计算，缺少时间戳时省略。
- 新增 Agent 能力描述：后端返回可用 Agent、显示名和颜色、权限模式、支持的操作和启动入口；桌面端和安卓端按能力渲染，移除写死的 Claude/Codex 判断。
- **BREAKING** 远程代理会话事件协议替换为统一时间线、详情和能力接口，不保留旧原始事件协议，不兼容旧版安卓客户端。
- 完善接口错误处理：明确区分会话不存在、已结束、无权限、详情失效、游标无效、详情截断和事件序号不连续等情况，并给出客户端恢复动作。

## Capabilities

### New Capabilities

- `agent-chat-timeline`: 定义统一会话时间线的轮次模型、精简和详细视图、步骤与文件更改汇总、按需详情、实时订阅推送、历史合并分页和错误处理。
- `agent-capabilities`: 定义后端提供的代理能力描述、能力驱动的客户端展示与操作，以及新增代理只需后端适配的约束。

### Modified Capabilities

- `agent-chat-window`: 精简样式的步骤与文件更改改为按轮次汇总展示，展开按需获取详情；详细样式保持外观但详情按需加载；相关交互和头像要求随汇总行调整。
- `agent-chat-sessions`: 代理协议事件归一化保留在后端内部，客户端改为通过统一时间线接口接收视图事件和摘要，不再直接消费原始事件。
- `agent-chat-display-style`: 会话界面样式决定请求的时间线视图（compact/detailed），样式本身仍只保存在各客户端本机。
- `agent-session-history`: 历史按轮次分页并支持精简和详细视图，完整内容通过展开按需访问，不再一次性返回全部大内容。
- `remote-client-protocol`: 远程代理会话改用统一时间线和能力接口，支持展开订阅和断线恢复，不兼容旧版事件协议。
- `android-client`: 安卓端使用统一时间线和能力描述渲染聊天与操作，移除 Claude/Codex 写死的入口和操作判断。
- `detected-agent-task-menus`: 代理检测和自建菜单项的代理类型、显示信息来自后端能力描述，客户端不再按命令名或固定 ID 判断代理。

## Impact

- 后端 Go：`internal/agent`（统一时间线、适配器、能力描述）、`internal/desktopapi`（Wails 接口和事件）、`internal/remote` 与 `remote_rpc.go`（远程白名单与 WebSocket 事件）、`internal/settings`（代理能力和菜单元数据）。
- 桌面前端：`frontend/src/App.tsx`、`agent-chat.ts`、`agent-thinking-tools.ts`、`AgentChatView.tsx`、`api.ts`、`task-menu.ts`、生成的 `wailsjs` 绑定。
- 安卓端：`RemoteApi.kt`、`TaskAIViewModel.kt`、`Reducers.kt`、`Models.kt`、`AgentChatScreen.kt`、`CompactChat.kt`、`TaskDetailScreen.kt`、`TaskListScreen.kt`、`SettingsEditors.kt`。
- 无数据库和 SQL 索引变更；沿用本地设置文件、原生会话记录和内存缓存。
- 远程协议为破坏性变更，旧版安卓客户端不再兼容。
