# Design

## Context

动机见 `proposal.md`，行为要求见 `specs/`。

参考实现是 openbot 的：
- `packages/ui/src/features/conversation/SelectionActions.tsx`：选区识别、工具条定位、预设/自定义指令、引用和发送状态。
- `packages/contracts/src/selection-instruction.ts`：指令与引用文本序列化格式。
- `packages/ui/src/features/conversation/ComposerEditor.tsx` 与 `ComposerReplyPreview.tsx`：引用插入输入框和引用预览。

TaskAI 当前在 `AgentChatView.tsx` 中：
- 精简模式顶部“更多”菜单包含“对话备注”和“复制会话 ID”。
- `captureSelection` 在鼠标/键盘选中后显示“添加备注”小图标，打开备注弹窗并写入会话备注。
- 输入区由 `AgentComposer` 管理普通 textarea 草稿，支持附件和排队。

## Goals / Non-Goals

**Goals:**

- 只在精简模式去掉备注和复制会话 ID 入口，详细模式保持原样。
- 复刻 openbot 选区悬浮条的核心逻辑、按钮和交互，并保持精简模式的 openbot 视觉风格。
- 指令发送和引用发送复用现有 `onSend` / `onQueue` 发送链路，不新增后端接口。

**Non-Goals:**

- 不实现 openbot 的回复某条消息消息结构（replyToMessageId）、文件预览选区、表情回应和消息级复制/回复/删除。
- 不移植 `Ctrl/Cmd+Shift+.` 引用快捷键。
- 不改变详细模式的备注功能或数据结构。

## Decisions

### 1. 精简模式移除入口，详细模式保持不变

- `AgentChatView` 头部：精简模式不渲染“更多”菜单（因此对话备注和复制会话 ID 都不存在）；详细模式保持现有备注按钮、复制会话 ID 按钮和备注弹层。
- 选区备注：时间线的 `onMouseUp` / `onKeyUp` 只在详细模式触发 `captureSelection`；精简模式不再显示“添加备注”按钮、备注弹窗和备注列表入口。备注数据仍保留在会话状态中，切回详细模式可见。
- 不为精简模式删除 notes 状态或 props，避免影响详细模式和已有数据。

### 2. 选区识别限定在单条消息正文

- 给精简模式的用户气泡和代理气泡（Markdown 正文外层）添加 `data-selection-message-id={item.id}`，作为可选区块边界。
- 选区校验移植 openbot 的 `messageTextSelection` 思路：
  - 只接受单个 Range 且非折叠选区；
  - Range 起点和终点必须落在同一个 `data-selection-message-id` 区块内；
  - 选区内不能穿过按钮、输入框、文本域、下拉框、可编辑区域或 `role="button"` 等交互控件；
  - 去掉不换行空格并修剪空白后为空则不显示。
- 选区文字整体保存为快照，后续工具条操作都使用这份快照，不依赖操作时仍然存在的浏览器选区。

### 3. 悬浮操作条组件与定位

- 新增独立组件（如 `AgentSelectionActions.tsx`），通过 React `createPortal` 渲染到 `document.body`，避免被聊天滚动容器裁剪。
- 在精简模式挂载：
  - 监听窗口 `pointerup`、`keyup`、`pointerdown`、`keydown`、`selectionchange`；
  - 计算选区 `getClientRects()` 和工具条尺寸，优先放在选区下方，下方空间不足且上方放得下时放到上方，水平方向夹在窗口边距内（移植 openbot `selectionActionsPosition` 规则，边距 12px、间距 8px）；
  - 监听窗口滚动（capture）和 resize，并在工具条尺寸变化时重新定位；
  - 工具条按钮使用 `onPointerDown={event => event.preventDefault()}`，保持文字选区；输入自定义描述时焦点进入输入框，使用快照和覆盖高亮保持视觉上的选区提示（优先 `CSS.highlights`，不支持时用固定定位的高亮矩形覆盖层）；
  - 点击工具条外空白处、按 Esc、切换会话、选区失效或会话不可用时关闭；同一时间只允许一个工具栏显示。
- 会话不可用条件：`session.readOnly`、`session.state === 'exited'` 或 `session.state === 'starting'` 时不显示可发送操作的工具条。

### 4. 指令文本与发送格式

- 新建前端工具文件（如 `agent-selection-actions.ts`）保存 openbot 原始英文指令和序列化函数：
  - 讲解：`Explain this selected text.`
  - 改进：`Improve this selected text.`
  - 缩短：`Shorten this selected text.`
  - 语气：`Change the tone of this selected text.`
  - 语法：`Fix the grammar in this selected text.`
- 序列化规则与 openbot 一致：指令原文 + `\n\n` + 选中文字每行加 `> ` 前缀（空行输出为 `>`）。
- 发送时复用 `AgentChatView` 的发送回调：
  - 会话空闲：调用 `onSend([{type: 'text', text: body}], body, [])`；
  - 会话执行中：调用 `onQueue([{type: 'text', text: body}], body, [])`；
  - 发送前关闭悬浮条。`onSend` / `onQueue` 在 TaskAI 中是同步触发、失败由 `App.tsx` 现有 toast 提示，所以不复刻 openbot 的“发送中/失败重试”状态。
- 任务规格要求发送后立即关闭，失败时沿用现有错误提示。

### 5. 引用卡片与发送合并

- 精简模式在 `AgentChatViewImpl` 中新增单条引用状态 `quotedSelection`，传给 `AgentComposer` 渲染输入框上方的引用卡片。
- 悬浮条点击“引用”：
  - 关闭悬浮条；
  - 设置 `quotedSelection` 为新选中的文字（直接替换旧引用）；
  - 聚焦输入框（给 `AgentComposerHandle` 增加 `focus()`）。
- 引用卡片样式参考 openbot `composer-reply-preview`：小号圆角卡片、显示“引用”标签和截断的引用文字、右侧关闭按钮。
- 发送合并规则（在 `AgentComposer` 的 `sendMessage` 中处理）：
  - 引用文字每行加 `> ` 前缀形成引用块；
  - 输入框有文字时：`引用块 + "\n\n" + 输入文字`；
  - 输入框为空但有引用时：只发送引用块，发送按钮必须可用（调整现有“文本和附件都为空不能发送”的判断，把引用视为有效内容）；
  - 清空引用卡片后发送不再带引用。
- 引用卡片在会话切换、会话退出或输入区不可用时清空，避免把引用带到其他会话。
- 精简模式的用户消息气泡复用现有 `Markdown` 组件渲染 Markdown，使 `> 引用` 显示为引用块而不是原始字符；通过 `white-space: pre-wrap` 保留用户普通多行文本的换行。详细模式保持原样。

### 6. 移除精简模式“更多”菜单

- 精简模式头部不渲染“更多”下拉菜单及其菜单项；详细模式不变。
- 避免留下无用的 `MoreHorizontal` 导入和测试断言。

## Risks / Trade-offs

- [WebKit 不支持 `CSS.highlights` 或 Range 在 WebKit 的坐标与 Chromium 有差异] → 用固定定位高亮覆盖层作为回退；定位逻辑只用标准 `Range.getClientRects()`，并在滚动/缩放时重算。
- [点击自定义输入框导致文字选区丢失] → 工具条保存选区快照，按钮和输入框的 pointerdown 阻止默认行为，并用快照 + 高亮层保持视觉选中状态。
- [jsdom 中 Range.getClientRects 为空，难以测试定位] → 测试里 mock Range/getClientRects 和窗口尺寸，分别覆盖上下翻转、边缘夹取和滚动重定位。
- [引用卡片可能把上一会话的引用带到新会话] → 会话切换时清空引用状态，并测试切换会话后不携带引用。
- [精简模式去掉备注入口后，已存在的备注数据看起来“消失”] → 数据不删除，切回详细模式仍可查看；在规格和测试中明确。
- [新增的 `agent-chat-window` 增量修改了前一个未归档变更 `add-agent-chat-compact-style` 新增的“精简样式的顶部栏和消息展示”需求] → 归档时先归档 `add-agent-chat-compact-style`，再归档本变更。

## Migration Plan

无后端和数据结构迁移。已有备注数据保留；精简模式只是不提供入口。归档顺序：先归档 `add-agent-chat-compact-style`，再归档本变更。

## Open Questions

无。指令格式、引用行为、快捷键、发送失败反馈和引用数量策略均已在讨论中确认。
