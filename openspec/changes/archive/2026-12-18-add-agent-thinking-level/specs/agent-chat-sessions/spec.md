# Spec Delta

## ADDED Requirements

### Requirement: 模型信息包含支持的思考等级
系统 MUST 从代理返回的模型列表中解析思考等级能力并向界面暴露：Claude 读取 `supportsEffort` 和 `supportedEffortLevels`，Codex 读取 `supportedReasoningEfforts`（含每档说明），并保留代理返回的档位顺序。等级名称 MUST 直接使用代理返回的英文原值，不做中文映射。模型不支持思考等级、列表为空或字段缺失时 MUST 按没有可用等级处理，MUST NOT 阻止会话启动或模型列表展示。

#### Scenario: Claude 模型等级信息
- **WHEN** Claude 初始化返回的模型信息包含 `supportsEffort` 和 `supportedEffortLevels`
- **THEN** 该模型项包含支持的等级列表，并保持代理返回的顺序

#### Scenario: Codex 模型等级选项
- **WHEN** Codex `model/list` 返回模型的 `supportedReasoningEfforts`
- **THEN** 该模型项包含每个等级的值和说明，并保持代理返回的顺序

#### Scenario: 字段缺失
- **WHEN** 模型信息缺少思考等级字段或解析失败
- **THEN** 模型仍正常显示，该模型按不支持思考等级处理

### Requirement: 会话暴露当前思考等级
系统 MUST 在会话信息、会话就绪事件和设置更新事件中暴露当前思考等级；空值表示「默认」，非空值为当前会话明确生效的等级。调整思考等级成功后 MUST 推送更新事件；调整失败时当前思考等级 MUST 保持原值。

#### Scenario: 默认状态
- **WHEN** 新建或恢复的会话没有明确思考等级
- **THEN** 会话思考等级为空，界面显示为「默认」

#### Scenario: 调整成功
- **WHEN** 用户把思考等级从「默认」调整为明确等级
- **THEN** 会话信息和更新事件返回新等级

#### Scenario: 调整失败
- **WHEN** 思考等级调整失败
- **THEN** 会话保持原等级并提示错误

### Requirement: Claude 会话调整思考等级
Claude 会话设置明确思考等级时，系统 MUST 通过 stream-json 控制协议发送 `apply_flag_settings`，在 `settings.effortLevel` 写入所选等级并用 `settings.env` 覆盖 `CLAUDE_CODE_EFFORT_LEVEL`，同时发送 `set_max_thinking_tokens` 正数预算以开启思考。选择「默认」时 MUST 清除 `effortLevel` 和 `env` 覆盖，并发送 `max_thinking_tokens: null` 恢复 CLI/用户默认思考状态。会话已退出或已关闭时 MUST 返回错误，MUST NOT 更新会话等级。

#### Scenario: 设置为明确等级
- **WHEN** 用户在 Claude 会话中选择 `high`
- **THEN** 系统发送 `apply_flag_settings`（`settings.effortLevel` 和 `settings.env.CLAUDE_CODE_EFFORT_LEVEL` 均为 `high`），并发送正的 `set_max_thinking_tokens` 预算开启思考

#### Scenario: 明确等级覆盖本机关闭思考配置
- **WHEN** 本机设置或环境默认关闭思考，用户在 Claude 会话中选择 `high`
- **THEN** 会话按 `high` 运行并开启思考，不受本机默认关闭配置影响

#### Scenario: 恢复默认
- **WHEN** 用户在 Claude 会话中选回「默认」
- **THEN** 系统发送 `effortLevel: null`、`env: null` 和 `max_thinking_tokens: null`，恢复 CLI/用户默认 effort 与思考状态

#### Scenario: 会话不可用
- **WHEN** Claude 会话已退出或关闭后用户调整思考等级
- **THEN** 返回错误且会话等级保持不变

### Requirement: Codex 会话调整思考等级
Codex 会话调整思考等级时，系统 MUST 更新当前会话状态，并在下一个回合 `turn/start` 请求中携带 `effort`；选择「默认」时 MUST NOT 携带明确的 `effort` 值。调整为明确等级后，后续回合的 `turn/start` MUST 持续携带该等级。

#### Scenario: 下一个回合生效
- **WHEN** 用户在 Codex 会话中选择 `xhigh` 并发送下一条消息
- **THEN** `turn/start` 请求携带 `effort: xhigh`

#### Scenario: 恢复默认
- **WHEN** 用户在 Codex 会话中选回「默认」并发送下一条消息
- **THEN** `turn/start` 请求不携带明确的 `effort` 值

#### Scenario: 后续回合持续生效
- **WHEN** 用户设置 `xhigh` 后连续发送两条消息
- **THEN** 两个回合的 `turn/start` 请求都携带 `effort: xhigh`

### Requirement: 明确等级隐含开启思考且默认跟随代理配置
用户选择明确思考等级时，系统 MUST 将其视为同时开启思考；用户选择「默认」时 MUST NOT 主动开启或关闭思考，并 MUST 清除会话级 effort 和思考覆盖，使代理自身环境、设置和默认配置生效。Codex 模型返回的 `none` 档位 MUST 视为显式关闭思考，不属于开启等级。

#### Scenario: Claude 默认不覆盖思考
- **WHEN** 用户在 Claude 会话中选择「默认」
- **THEN** 系统不发送开启或关闭思考的控制请求，由 CLI 和用户自身配置决定

#### Scenario: Codex 明确等级开启思考
- **WHEN** 用户为 Codex 会话选择 `high`
- **THEN** 后续 `turn/start` 携带 `effort: high`，覆盖代理默认配置并开启思考

#### Scenario: Codex 默认跟随配置
- **WHEN** 用户在 Codex 会话中选择「默认」
- **THEN** `turn/start` 不携带 `effort`，由线程和代理默认配置决定

#### Scenario: Codex 选择 none
- **WHEN** 模型返回的等级列表包含 `none`，用户选择 `none`
- **THEN** `turn/start` 携带 `effort: none`，按显式关闭思考处理

### Requirement: 思考等级按代理类型记住选择
聊天窗口调整思考等级成功后，系统 MUST 按代理类型（Claude 或 Codex）记住最近明确选择的思考等级。用户选择「默认」或因切换模型自动回退到「默认」时，系统 MUST 清除该代理保存的等级。不同代理的等级偏好 MUST 互不影响。保存偏好失败 MUST NOT 回滚当前会话已经生效的调整。

#### Scenario: 切换后新建会话
- **WHEN** 用户在一个 Claude 会话中选择 `high`，随后新建另一个 Claude 会话
- **THEN** 新会话使用保存的模型和 `high` 启动

#### Scenario: 不同代理互不影响
- **WHEN** 用户为 Claude 选择 `high`，为 Codex 选择 `low`
- **THEN** 新建 Claude 会话使用 `high`，新建 Codex 会话使用 `low`

#### Scenario: 选择默认清除
- **WHEN** 用户在某代理会话中选回「默认」
- **THEN** 系统清除该代理保存的等级，后续新建会话使用「默认」

#### Scenario: 保存偏好失败
- **WHEN** 思考等级调整在当前会话中已经生效，但保存偏好失败
- **THEN** 当前会话保持新等级，界面不回滚，后续新建会话按保存结果处理

### Requirement: 新建会话使用保存的思考等级
新建同类型会话时，系统 MUST 使用该代理保存的思考等级启动；没有保存过等级、或保存的等级不被当前模型支持时 MUST 使用「默认」，MUST NOT 因此阻止会话创建。Claude 明确等级 MUST 在首个回合前通过会话控制请求应用并开启思考，MUST NOT 通过 `--effort` 启动参数传入；Codex 明确等级 MUST 校验后随首个回合请求应用。

#### Scenario: 使用保存等级
- **WHEN** 用户保存了 Claude 的 `high` 后新建 Claude 会话
- **THEN** Claude 在首个回合前发送应用 `high` 和开启思考的控制请求，启动参数不包含 `--effort`

#### Scenario: 没有保存等级
- **WHEN** 用户从未选择过某个代理的思考等级
- **THEN** 新建会话使用「默认」，不向代理传入明确等级

#### Scenario: 保存等级不被模型支持
- **WHEN** 保存的思考等级不在当前模型支持列表中
- **THEN** 新建会话按「默认」启动且正常可用

### Requirement: 切换模型时回退不支持的思考等级
聊天会话切换模型时，系统 MUST 用新模型支持的等级列表校验当前思考等级：仍被支持 MUST 保留，不被支持 MUST 回到「默认」并清除该代理保存的等级。系统 MUST NOT 向 CLI 发送当前模型不支持的思考等级。

#### Scenario: 新模型支持当前等级
- **WHEN** 当前思考等级为 `high`，用户切换到同样支持 `high` 的模型
- **THEN** 滑块和会话等级保持 `high`

#### Scenario: 新模型不支持当前等级
- **WHEN** 当前思考等级为 `high`，用户切换到不支持 `high` 的模型
- **THEN** 会话等级回到「默认」，且不向 CLI 发送明确等级

#### Scenario: 切换后新建会话
- **WHEN** 切换模型导致思考等级回到「默认」，且用户没有后续调整
- **THEN** 新建同代理会话使用保存的新模型和「默认」

### Requirement: 恢复会话保持原有思考等级
应用重启恢复聊天会话或用户通过 `/resume` 打开历史会话时，系统 MUST 保持该会话原有的思考等级，MUST NOT 用按代理保存的等级偏好覆盖它。Codex 会话 MUST 从 `thread/resume` 返回读取 `reasoningEffort`；Claude 会话 MUST 从本机会话记录读取最后一条助手消息的 `effort`，恢复启动时通过会话控制请求应用该等级并开启思考。等级缺失、读取失败或不被当前模型支持时 MUST 按「默认」处理，不得阻止会话恢复。

#### Scenario: 恢复 Claude 会话
- **WHEN** 恢复的 Claude 会话记录中最后一条助手消息的等级为 `high`
- **THEN** 滑块显示 `high`，首个回合前发送应用 `high` 和开启思考的控制请求

#### Scenario: 恢复 Codex 会话
- **WHEN** `thread/resume` 返回 `reasoningEffort` 为 `xhigh`
- **THEN** 滑块显示 `xhigh`，后续回合适用 `xhigh`

#### Scenario: 读取不到等级
- **WHEN** 恢复的旧会话没有等级记录或读取失败
- **THEN** 会话按「默认」恢复，不显示错误且不阻止恢复

### Requirement: 思考等级异常值不发送给代理
系统 MUST 只展示模型返回的支持等级，MUST NOT 猜测或写死等级列表；代理拒绝思考等级调整时 MUST 恢复原等级并向用户显示错误；未知、无效或不兼容的等级值 MUST 按「默认」处理，不得发送给代理。

#### Scenario: 代理拒绝调整
- **WHEN** 代理控制请求或回合请求返回思考等级错误
- **THEN** 会话恢复原等级并向用户显示错误提示

#### Scenario: 未知等级值
- **WHEN** 恢复或保存的思考等级值不在当前模型支持列表中
- **THEN** 按「默认」处理，不向代理发送该值

#### Scenario: 没有可用等级
- **WHEN** 当前模型不支持思考等级或等级列表为空
- **THEN** 不显示思考等级滑块，会话按「默认」运行

### Requirement: 模型面板提供思考等级滑块
聊天窗口的模型入口 MUST 使用可交互面板，上方列出代理返回的可用模型并默认选中当前模型，下方提供思考等级离散滑块。滑块档位 MUST 为「默认」加当前模型支持的等级，按代理返回顺序排列，等级名称 MUST 使用英文原值；当前等级为空时 MUST 选中「默认」。拖动滑块 MUST 只更新界面预览，松手后 MUST 调用思考等级切换接口一次；调整失败 MUST 回到原档位并提示错误。模型不支持、等级列表为空或会话只读、启动中、已退出、执行中时 MUST NOT 允许调整思考等级。

#### Scenario: 打开面板
- **WHEN** 会话空闲且模型支持思考等级，用户打开模型入口
- **THEN** 面板上方显示模型列表且当前模型被选中，下方显示「默认」和模型支持的英文等级滑块

#### Scenario: 拖动滑块并松手
- **WHEN** 用户把滑块从「默认」拖到 `high` 后松手
- **THEN** 拖动过程中界面预览 `high`，松手后只调用一次思考等级切换接口并更新会话等级

#### Scenario: 调整失败回滚
- **WHEN** 思考等级切换接口返回错误
- **THEN** 滑块恢复到原档位并显示错误提示

#### Scenario: 会话不可调整
- **WHEN** 会话只读、正在执行、启动中或已退出
- **THEN** 模型和思考等级控件不可用

#### Scenario: 模型不支持思考等级
- **WHEN** 当前模型不支持思考等级或等级列表为空
- **THEN** 面板不显示思考等级滑块
