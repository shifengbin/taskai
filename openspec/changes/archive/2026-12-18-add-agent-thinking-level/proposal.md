# Proposal

## Why

用户目前只能在聊天会话头部切换模型，无法调整模型的思考等级（reasoning effort）。Claude 和 Codex 的模型列表都已经返回支持的思考等级信息，CLI 也提供了运行时调整方式，但 TaskAI 丢弃了这些信息，用户只能沿用模型或 CLI 的默认等级，不能按任务需要权衡速度与思考深度。

## What Changes

- 后端收集并向界面暴露模型支持的思考等级：Claude 从初始化返回的模型信息读取 `supportsEffort`、`supportedEffortLevels`，Codex 从 `model/list` 读取 `supportedReasoningEfforts` 及说明，保留代理返回的顺序。
- 会话增加当前思考等级状态（空值表示「默认」），并通过会话信息、就绪事件和更新事件同步给前端。
- 会话标题栏的模型面板改为可交互弹出面板：上方是模型列表，下方是思考等级离散滑块；滑块档位为「默认」加当前模型支持的等级，等级名称直接使用代理返回的英文原值。
- 调整思考等级时，明确等级隐含开启思考：Claude 发送 `apply_flag_settings`（设置或清除 `effortLevel` 并覆盖 `CLAUDE_CODE_EFFORT_LEVEL`）和 `set_max_thinking_tokens`（设置正数预算开启思考或传 `null` 恢复默认）；Codex 更新会话状态并在下一回合 `turn/start` 中携带 `effort`。选择「默认」时清除会话覆盖并跟随 CLI/用户自身配置。
- 切换模型时按新模型重建滑块档位：原等级仍被支持则保留，否则回到「默认」，同时清除该代理保存的等级。
- 按代理类型记住一个思考等级（与模型偏好一致）：调整生效后保存，选「默认」或自动回退时清除；新建会话使用保存的模型和等级，保存的等级不被当前模型支持时回到「默认」。
- 恢复旧会话保持会话原有的思考等级：Codex 读取 `thread/resume` 返回的 `reasoningEffort`；Claude 读取本机会话记录最后一条助手消息的 `effort` 并在恢复启动时通过控制请求应用并开启思考；读不到或值不在当前模型支持列表时按「默认」处理。
- 补充 Go 和前端测试，校验模型等级元数据解析、切换请求参数、偏好保存、滑块交互、回退和恢复行为。
- 不在本次范围：思考等级中文名称映射、修改模型自身能力、改变模型列表来源、调整思考过程在消息时间线中的展示样式。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 模型信息增加支持的思考等级；新增会话思考等级的切换、按代理记忆、模型切换回退和恢复保持要求；更新会话标题栏模型面板的交互要求。

## Impact

- 后端：
  - `internal/agent/types.go`（模型等级信息和会话思考等级字段）
  - `internal/agent/claude.go`（解析模型等级元数据、`--effort` 启动参数、`apply_flag_settings` 控制请求、读取会话记录等级）
  - `internal/agent/codex.go`（解析模型等级选项和说明、`turn/start` 的 `effort`、恢复响应中的 `reasoningEffort`）
  - `internal/agent/manager.go`（启动传入等级、`SetEffort`、切模型回退、Fork 复制等级）
  - `internal/desktopapi/app.go`（新建会话传入等级偏好、新增 `SetAgentEffort`、保存/清除偏好）
  - `internal/settings/settings.go`、`internal/storage/`（按代理保存思考等级偏好及校验）
- 前端：`AgentChatView.tsx`、`App.tsx`、`api.ts`、`agent-chat.ts`（模型面板、思考等级滑块、事件同步和失败回滚），以及重新生成的 Wails 绑定。
- 测试：`internal/agent/`、`internal/desktopapi/`、`internal/settings/`、`internal/storage/` 及前端相关测试文件。
- 规格：`openspec/specs/agent-chat-sessions/spec.md`（通过本变更的增量规格更新）。
- 无数据库表结构或查询变更。
