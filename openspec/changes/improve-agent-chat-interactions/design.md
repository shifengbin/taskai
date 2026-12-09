# Design

## Context

代理聊天窗口的前端在 `frontend/src/components/AgentChatView.tsx`，应用编排和状态在 `frontend/src/App.tsx`；后端会话管理在 `internal/agent`，设置持久化在 `internal/settings` 和 `internal/storage`。相关现状：

- 历史分页状态由前端 `agentHistoryPages` 按会话保存，后端 `historyPage` 严格校验游标。
- Tailwind 的 `snap` 颜色直接使用 `var(--snap-*)`，Tailwind 3.4 无法给这种颜色生成带透明度的规则。
- 模型切换只修改当前会话进程/线程的模型，启动新会话时没有传模型。
- Ask 问题卡片在 `QuestionCard` 中横向排列选项，选项详情放在原生 `title` 提示里。
- 备注按钮的位置来自选区矩形，和鼠标位置无关。
- Codex 权限模式提示在 `AgentChatView.tsx` 中有两个完全相同的条件块。

## Goals / Non-Goals

**Goals:**

- 清空对话后不再出现无效的历史分页入口。
- 命令面板的选中状态可见，并支持键盘切换时自动滚动。
- 按代理类型记住模型，新建会话使用上次选择，恢复会话不受影响。
- Ask 问题卡片改为左选项、右详情的竖向布局，详情始终可见。
- 备注按钮跟随鼠标位置，同时保留键盘选中的回退位置。
- 删除重复的 Codex 权限提示。

**Non-Goals:**

- 不修改历史记录格式、游标规则和后端分页接口。
- 不改变模型切换协议、审批协议和会话启动命令解析。
- 不为设置界面新增模型选择入口，模型偏好只通过聊天窗口的 `/model` 更新。
- 不修复鼠标在时间线外松开时无法捕获选区的问题。

## Decisions

### 1. 清空时只删除前端分页状态

`clearAgentChat` 删除 `agentHistoryPages[session.id]`，其他状态保持现状。清空后按钮消失，后端继续严格校验游标。

- 备选：后端把越界游标当成空页返回。否决，因为会掩盖调用方状态过期的问题，也会让其他真实异常不再可见。
- 已知取舍：用户点“加载更早消息”后立刻执行 `/clear` 时，已经在途的请求仍可能在返回后把旧消息插回界面。本次按最小改动处理，不引入请求代次；后续需要时再补。
- Claude `/clear` 会切换新的会话 ID，前端已经通过 `session.ready` 更新 `sessionRef`，本变更不需要新增事件处理。

### 2. cobalt 颜色增加透明度支持

在 `style.css` 增加 `--snap-cobalt-rgb`（亮色 `11 165 190`，暗色 `45 226 230`），Tailwind 配置把 cobalt 改为 `rgb(var(--snap-cobalt-rgb) / <alpha-value>)`。`--snap-cobalt` 保留给直接使用 CSS 变量的地方。

- 备选：只给命令面板加专用背景令牌。否决，因为模型弹窗、快捷输入等相同写法仍然不生效，问题会重复出现。
- 备选：所有 snap 颜色一起改。否决，本次没有需求，视觉变化面更大。
- 兼容性：使用 RGB 变量加 Tailwind 透明度，不依赖 `color-mix`，对 Wails 使用的 WebView 更稳。

命令面板的自动滚动使用 `data-palette-index` 标记选项，在 `paletteIndex` 或面板打开状态变化时对选中项调用 `scrollIntoView({block: 'nearest'})`；测试环境没有该 API 时先判断再调用。

### 3. 模型偏好存在应用设置，新建会话时在启动参数中应用

- **数据形状**：`settings.Settings` 增加 `AgentModels map[string]string`，键只允许 `claude`、`codex`，值做去空格和长度限制。旧设置文件没有该字段时按空 map 处理。
- **为什么不用两个字段**：一个 map 同时覆盖两种代理，读取和保存逻辑只需要一处；后续增加代理类型时不用再改结构。
- **为什么不用 localStorage**：权限模式的全局默认已经在设置里，模型偏好属于同类用户设置；后端在启动会话时可以直接读取，前端启动接口不需要新增参数。
- **保存路径**：新增仓储方法只更新 `AgentModels` 的对应键，避免用整份设置快照覆盖其他字段。`SaveSettings` 同时保留当前模型偏好，防止用户在设置弹窗里用旧快照覆盖聊天中刚选的模型。
- **应用路径**：`App.StartAgentChat` 读取当前设置，把对应代理的模型传给 `Manager.Start`；`Manager.Resume` 不接收模型，恢复会话保持原模型。
- **Claude**：启动参数在模型非空且不等于 `default` 时追加 `--model <值>`；`default` 表示使用 CLI 默认模型，不追加参数。
- **Codex**：完成 `initialize` / `initialized` 后，先调用 `model/list` 校验保存的模型；列表为空、请求失败或模型不在列表中时不传模型，继续用默认模型创建线程。这样保存的模型失效时不会让会话一直启动失败。
- **保存失败**：`SetModel` 已经让当前会话生效，保存偏好失败只影响下次新建会话，不向前端返回错误，避免界面把已经生效的模型回滚。
- **已知风险**：Claude 的 `set_model` 控制请求目前不等待 CLI 确认，如果把一个不可用的模型写入偏好，后续 Claude 会话会在首个回合报错；用户可以立即用 `/model` 改回。
- 备选：启动完成后通过 `set_model` / `thread/settings/update` 再应用偏好。否决，因为首个回合可能在异步应用完成前就开始，模型不确定。

### 4. Ask 问题卡片使用固定两列的竖向行

每个选项渲染为整行按钮，使用两列网格：左侧选项、右侧详情，两列都允许换行；详情始终渲染，删除原生 `title` 提示；没有详情时右侧为空。选择、单选/多选和提交逻辑保持现状。

- 备选：窄窗口时上下堆叠。否决，用户明确要求始终两列。
- 选中背景沿用 `bg-snap-cobalt/10`，会随 cobalt 透明度支持一起生效。

### 5. 备注按钮使用鼠标松开位置

`onMouseUp` 记录 `clientX` / `clientY`，传给 `captureSelection` 作为锚点；`onKeyUp` 不传锚点，继续使用选区矩形。按钮位置在锚点右下方偏移 8 像素，并按窗口宽高做上下左右限制。

- 备选：继续使用选区矩形。否决，按钮可能离鼠标很远，不方便点击。
- 保留现有 `fixed` 定位和 `onPointerDown` 阻止冒泡，避免点击按钮时丢失选区。

### 6. 删除重复的 Codex 权限提示

两个条件块完全一致，删除其中一个，保留原有文案和样式；补测试断言同一时间只出现一条提示。

## Risks / Trade-offs

- [模型偏好是全局的，不同网关菜单项可能共用不兼容的模型名] → Codex 启动前校验并回退默认模型；Claude 首个回合报错后可用 `/model` 改回。
- [Claude `set_model` 没有确认响应，可能保存不可用的模型] → 当前只影响后续 Claude 会话的首个回合，用户可立即改回；后续可在 `SetModel` 中等待控制响应。
- [设置弹窗保存旧快照覆盖模型偏好] → `SaveSettings` 保留当前 `AgentModels`，模型偏好走单独仓储方法。
- [清空前发出的历史加载请求可能把旧消息插回] → 本次按最小改动不处理；后续可增加会话代次判断。
- [Codex 启动前多一次 `model/list` 请求] → 本地 RPC，开销可接受；校验失败时直接跳过模型，不阻塞会话。
- [`scrollIntoView` 在 jsdom 中不存在] → 调用前判断函数是否存在，测试用类名和 `aria-selected` 验证选中状态。
- [备注按钮靠近鼠标可能遮住选中的文字] → 使用 8 像素偏移和窗口边界限制；本次不引入更多避让规则。

## Migration Plan

- 设置文件新增可选字段，旧文件不需要迁移；缺少字段按未设置处理。
- 修改导出的设置类型后运行 `wails generate module`，检查 `frontend/wailsjs/` 的生成差异。
- 不涉及数据库、SQL 和索引；回滚时旧版本会忽略新增的设置字段。
