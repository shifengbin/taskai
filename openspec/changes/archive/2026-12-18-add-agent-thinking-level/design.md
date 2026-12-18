# Design

## Context

动机见 `proposal.md`，行为要求见 `specs/agent-chat-sessions/spec.md`。

当前实现的相关位置：

- `internal/agent/types.go` 的 `ModelInfo` 只有 `value / displayName / description / resolvedModel`；`SessionInfo`、`SessionReadyData`、`CommandsEventData` 没有思考等级字段。
- `internal/agent/claude.go` 的 `claudeArguments()` 只处理 `--model`；`handleClaudeControlResponse()` 解析模型列表时丢弃了 `supportsEffort` 和 `supportedEffortLevels`；`Session.SetModel()` 只发送 `set_model` 控制请求；`readClaudeSessionTitle()` 使用 `claudeHistoryLine` 扫描本机会话记录。
- `internal/agent/codex.go` 的 `fetchCodexModels()` 丢弃了 `supportedReasoningEfforts`；`sendCodex()` 的 `turn/start` 只带 `approvalPolicy`、`sandboxPolicy` 和 `model`；`startCodex()` 恢复线程后只读取模型，不读取 `reasoningEffort`。
- `internal/settings/settings.go` 只有按代理保存的 `AgentModels`；`internal/storage/agent_models.go` 和 `repository.go` 对模型偏好有单独保存与快照保护逻辑。
- 前端 `AgentChatView.tsx` 的模型入口是 `DropdownMenu` 单选项；`agent-chat.ts` 的事件归一化只处理 `model / models`。

本机验证过的代理能力：

- Claude CLI 2.1.351：`--help` 支持 `--effort <level>`（low/medium/high/xhigh/max）；初始化返回的模型项包含 `supportsEffort`、`supportedEffortLevels`、`supportsThinkingOff` 等字段；stream-json 控制请求支持 `apply_flag_settings`（`settings.effortLevel`、`settings.env`）和 `set_max_thinking_tokens`（正数开启思考，`null` 恢复会话默认）；本机实测 `CLAUDE_CODE_EFFORT_LEVEL` 环境变量优先于 `--effort` 和 `effortLevel`，需要同时通过 `settings.env` 覆盖；本机会话记录中助手消息带顶层 `effort` 字段。
- Codex CLI 0.178.0：`model/list` 的模型项包含 `supportedReasoningEfforts`（每项含 `reasoningEffort` 和 `description`）和 `defaultReasoningEffort`，顺序即强弱顺序；`turn/start` 支持 `effort`（覆盖当前回合及后续回合）；`thread/start`、`thread/resume`、`thread/fork` 的响应和 `Thread` 包含 `reasoningEffort`。

## Goals / Non-Goals

**Goals:**

- 模型信息和会话状态能完整表达思考等级，前后端使用统一结构，不按代理在前端分叉逻辑。
- 思考等级调整在两种代理上都可靠生效，失败可恢复，且不会发送模型不支持的等级。
- 新建、切换模型、恢复旧会话的行为与已确认的规则一致，设置保存沿用现有模式。

**Non-Goals:**

- 不改变模型列表的获取来源和刷新时机。
- 不引入第三方滑块依赖或新的 UI 组件库。
- 不改变 `set_model` 的现有行为（除了切换模型后校验并回退思考等级）。
- 不把思考等级写入聊天消息、任务数据或 localStorage 的会话元数据。
- 不处理模型默认等级的展示（统一由「默认」档位表示）。

## Decisions

### 1. 统一的模型等级元数据结构

在 `agent` 包新增：

```go
type EffortLevel struct {
    Value       string `json:"value"`
    Description string `json:"description,omitempty"`
}

type ModelInfo struct {
    // 现有字段...
    SupportsEffort bool          `json:"supportsEffort,omitempty"`
    EffortLevels   []EffortLevel `json:"effortLevels,omitempty"`
}
```

- Claude：`supportsEffort` 为 false 时 `EffortLevels` 为空；否则按 `supportedEffortLevels` 原顺序生成 `EffortLevel{Value: ...}`，Claude 不提供单档说明。
- Codex：按 `supportedReasoningEfforts` 原顺序生成 `EffortLevel{Value: reasoningEffort, Description: description}`；`supportsEffort` 为 `len(EffortLevels) > 0`。
- 字段缺失、解析失败或列表为空时按不支持处理，不影响模型列表本身。
- 不把 `defaultReasoningEffort` 放进滑块：滑块第一档固定为「默认」（空值），避免把“未指定”误显示成明确等级。

前端 `AgentModel` 同步增加 `supportsEffort?: boolean` 和 `effortLevels?: {value: string; description?: string}[]`。

### 2. 会话状态使用可清空的 `effort` 字段

- `Session` 增加 `effort string`，空字符串即为「默认」，非空为明确等级。
- `SessionInfo`、`SessionReadyData`、`CommandsEventData` 增加 `Effort string \`json:"effort"\``，**不加 `omitempty`**：清空到「默认」时必须显式传空字符串，前端才能通过 `data.effort ?? session.effort` 正确覆盖旧值。
- 前端 `AgentSessionInfo` 增加 `effort?: string`，事件归一化在 `session.ready` 和 `commands.updated` 中同步该字段。

### 3. 思考等级滑块和面板实现

- 模型入口从 `DropdownMenu` 改为 `Popover` 面板（复用 `components/ui/popover.tsx`），触发按钮位置、样式和 `aria-label="切换模型"` 保持不变。理由：`DropdownMenu` 的焦点管理和方向键导航会与滑块拖动、方向键调节冲突。
- 面板上方为模型列表（保留单选语义和选中标记，长列表内部滚动），下方用分隔线隔开思考等级区域；模型不支持、列表为空时不渲染思考等级区域。
- 滑块使用原生 `<input type="range" min={0} max={levels.length} step={1}>`（与现有终端设置滑块一致，不新增依赖）。下标 0 为「默认」，下标 1..n 对应 `effortLevels`。上方显示当前名称（「默认」或代理返回的英文等级原值），下方显示所选等级的描述（如果有）。
- 拖动时只更新组件本地预览状态；在 `pointerup / touchend / keyup / blur` 时若值与当前会话不同，调用一次 `onSetEffort`。禁用条件与模型选择一致：只读、启动中、已退出、执行中、没有模型列表或没有可用等级。
- 模型列表点击仍调用 `onSetModel`；前端根据目标模型的 `effortLevels` 预判当前等级是否仍被支持，不支持时同步把本地显示的思考等级回退为「默认」。

### 4. 会话内调整思考等级

- `Manager.SetEffort(taskID, sessionID, effort string)` 和 `Session.SetEffort(effort string)`：
  - 先去除两端空白；空值表示「默认」。
  - 会话已退出或关闭时返回 `ErrSessionExited`。
  - 非空值必须存在于当前模型（按 `session.model` 匹配 `value` 或 `resolvedModel`）的 `EffortLevels` 中，否则返回错误，不向 CLI 发送。
  - Claude：明确等级 MUST 视为同时开启思考，发送两个控制请求：
    1. `apply_flag_settings` 写入 `settings.effortLevel = effort`，并用 `settings.env.CLAUDE_CODE_EFFORT_LEVEL = effort` 覆盖更高优先级的环境变量；
    2. `set_max_thinking_tokens` 写入正数预算（`claudeThinkingEnableBudget = 32000`；adaptive 模型忽略具体数值，固定预算模型作为上限），强制开启思考。
    选择「默认」时发送 `settings.effortLevel = null`、`settings.env = null` 和 `max_thinking_tokens = null`，清除会话覆盖，恢复 CLI/用户默认的 effort 与思考状态（包括用户配置的关闭思考）。两个请求共用同一个待处理调整对象并按请求 ID 跟踪；收到任一 `control_response` 为错误时，若当前值仍是新值则恢复旧值并补发恢复请求，同时推送 `commands.updated` 和错误事件。
  - Codex：直接更新 `session.effort`，推送 `commands.updated` 事件，下一回合 `sendCodex` 在 `turn/start` 参数中按需加入 `"effort": effort`（空值不传）。
  - 成功后更新 `session.effort` 并推送 `commands.updated`（Claude 写入成功即乐观更新，异步错误按上一条回滚）。
- 桌面 API 新增 `SetAgentEffort(taskID, sessionID, effort string) error`：调用 `agents.SetEffort`，成功后读取会话信息并保存按代理等级的偏好（空值清除）；保存偏好失败只忽略，不回滚会话已经生效的调整。前端 `api.setAgentEffort` 乐观更新，接口返回错误时回滚并提示。

### 5. 切换模型时回退不支持的等级

- `Session.SetModel(model)` 在更新模型后，按新模型的 `EffortLevels` 校验当前 `session.effort`：
  - 仍被支持：保持不变。
  - 不支持或新模型没有等级信息：把 `session.effort` 清空为「默认」；Claude 额外发送 `apply_flag_settings`（`effortLevel: null`、`env: null`）和 `set_max_thinking_tokens`（`null`）清除 effort 与思考覆盖。
  - 进行中的 `set_model` 失败时保持原模型和原等级。
- 推送的 `commands.updated` 同时携带新的 `model` 和 `effort`。
- `desktopapi.SetAgentModel` 在保存模型偏好后，读取最新会话信息；如果会话等级变为空，清除该代理保存的思考等级偏好，保证新建会话与当前状态一致。
- 前端 `setAgentModel` 同时记录原 `model` 和原 `effort` 用于接口失败回滚；收到后端事件后以后端状态为准。

### 6. 按代理保存思考等级偏好

- `settings.Settings` 增加 `AgentEfforts map[string]string \`json:"agentEfforts,omitempty"\``，只保留 `claude` / `codex`，去除两端空白，丢弃空值和超长值（沿用现有 `NormalizeAgentModels` 的长度上限规则），实现 `NormalizeAgentEfforts`。
- `storage` 新增 `SaveAgentEffortPreference(agentKind, effort string) error`，与 `SaveAgentModelPreference` 一样只更新对应代理一个键，空值删除键；`repository.go` 的读取归一化和 `SaveSettings` 快照保护都要同步处理 `AgentEfforts`，防止整份设置快照覆盖聊天窗口的等级选择。
- `desktopapi.StartAgentChat` 新建会话时传入 `current.AgentModels[agentKind]` 和 `current.AgentEfforts[agentKind]`；`ResumeAgentChat` 不传等级偏好。`Manager.Start` 增加 `effort` 参数；`Manager.Fork` 复制源会话的 `model` 和 `effort`。

### 7. 新建会话应用思考等级

- Claude：新会话启动前把保存的偏好写入会话状态；`startClaude` 发送 `initialize` 后，若 `session.effort` 非空，则在就绪前发送应用等级、覆盖 `CLAUDE_CODE_EFFORT_LEVEL` 和开启思考的控制请求，使首个回合前生效。不通过 `--effort` 启动参数传递，避免用户切回「默认」后启动参数仍残留覆盖。初始化返回模型列表后，如果该等级不在当前模型支持列表里，则清空会话等级并发送清除 effort、环境和思考覆盖的请求。
- Codex：新建会话需要校验保存的等级。`startCodex` 在保存了模型或等级时同步调用 `fetchCodexModels()`；模型校验后，等 `thread/start` 返回当前模型，再按该模型的 `EffortLevels` 校验保存的等级，不支持或获取列表失败则清空为「默认」。校验通过的等级写入会话状态，由首个 `turn/start` 携带；`thread/start` 响应里的 `reasoningEffort` 不覆盖新会话请求的等级状态（保持「未指定即默认」的语义）。
- 保存的等级不被支持时不得阻止会话创建，沿用现有模型回退的错误处理方式。

### 8. 恢复旧会话保留思考等级

- Codex：`startCodex` 解析 `thread/resume` 响应的 `reasoningEffort`（以及 `Thread.reasoningEffort`）写入会话状态，并向前端推送；值为空或 null 时保持「默认」。获取到模型列表后若该值不在当前模型支持列表里，清空为「默认」。
- Claude：新增 `readClaudeSessionEffort(directory, sessionRef)`，复用现有 `findClaudeHistorySource` 和 `scanHistoryLines`，扩展 `claudeHistoryLine` 读取顶层 `effort` 字段，跳过 `isMeta` / `isSidechain`，取最后一条非空助手消息的等级。恢复启动时在启动流程前写入会话状态，随后通过启动控制请求应用该等级并开启思考；读不到或解析失败时保持空值，不报错、不阻止恢复。
- 恢复路径不使用 `AgentEfforts` 偏好；恢复成功后模型列表刷新时再按当前模型校验等级，不支持则回到「默认」。
- `Manager.Resume` 签名不增加等级参数，保持“恢复不用偏好覆盖”的边界。

### 9. 测试策略

- Go：
  - Claude：初始化模型元数据解析、`apply_flag_settings`（等级与环境覆盖）和 `set_max_thinking_tokens` 开启/清除、两者错误回滚、新建与恢复会话启动控制、默认会话不发送控制、本机记录读取等级。
  - Codex：`model/list` 等级与说明解析、`turn/start` 带/不带 `effort`、恢复响应 `reasoningEffort`、模型/等级不支持时回退。
  - Manager / DesktopAPI / settings / storage：跨代理偏好隔离、保存与清除、快照保护、切模型回退等级并清除偏好、新建会话传入偏好、恢复不使用偏好。
- 前端：
  - `AgentChatView`：面板打开、档位来自模型元数据且顺序一致、默认选中「默认」、拖动只预览、松手只调用一次、失败回滚、禁用条件、模型不支持时不显示滑块。
  - `agent-chat.test.ts`：`session.ready` / `commands.updated` 对 `effort` 空值和非空值的同步。
  - `App`：`setAgentModel` 和 `setAgentEffort` 的成功更新与失败回滚。

## Risks / Trade-offs

- [旧版 Claude CLI 不支持 `apply_flag_settings`、`settings.env` 或 `set_max_thinking_tokens`] → 控制请求返回错误时恢复原等级并提示；当前本机 CLI 2.1.351 已实测支持。
- [Claude 启动控制请求早于首条消息到达] → 控制请求在 `initialize` 之后、会话标记就绪之前按顺序写入 stdin；CLI 控制循环会在读取首条消息前按顺序应用覆盖。
- [Claude 本机通过 `CLAUDE_CODE_EFFORT_LEVEL` 或设置关闭思考/固定 effort] → 明确等级时同时覆盖 `settings.env.CLAUDE_CODE_EFFORT_LEVEL` 并发送正的 `max_thinking_tokens`；切回「默认」时清空两者，恢复用户自身配置。
- [Codex 的 `supportedReasoningEfforts` 命名不统一（如 `ultra`、`persistent`）] → 不做静态枚举和中文映射，完全按代理返回的英文值原样显示和发送。
- [Claude 记录中助手消息的 `effort` 字段可能来自旧版本或为空] → 取最后一条非空值，读不到按「默认」处理，不影响恢复。
- [Claude 异步控制响应可能乱序] → 回滚时只在当前等级仍等于该请求的新值时才恢复旧值，避免覆盖用户之后的选择；会话关闭时清理待处理记录。
- [Popover 面板与现有测试断言 `menuitemradio` 交互] → 保持单选语义和选中标记，并同步更新现有前端测试。

## Migration Plan

无数据迁移。已有设置缺少 `agentEfforts` 时视为没有保存等级，新建会话使用「默认」；已有会话没有等级记录时恢复为「默认」；模型元数据缺失时隐藏滑块，不影响现有模型切换流程。

## Open Questions

无。
