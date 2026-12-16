# Design

## Context

新建和编辑任务共用 `SnapDialogContent` 里的一个表单。当前结构是：

- `SnapDialogContent` 自带 `grid`、`max-height` 和 `overflow-y-auto`，整个对话框内容可滚动；
- 表单本身是 flex 纵向布局，但作为 grid 子项，它的 `flex: 1 1 auto` 不会把高度约束传给内容区；
- 表单内容区虽然有 `overflow-y: auto`，但没有可分配的高度，实际不会滚动。

在 Chromium 中实测一个包含 30 个模板字段的任务：对话框 `scrollHeight` 1889、`clientHeight` 828，表单内容区 `scrollHeight` 等于 `clientHeight`（1778）。也就是说滚动的是整个表单，标题和底部按钮会一起滚走。相关动机见 `proposal.md`。

## Goals / Non-Goals

**Goals:**

- 标题和底部取消、保存按钮固定，只有表单内容区滚动。
- 长表单滚动到末尾时不出现空白区域。
- 内容不足一屏时不出现滚动条。
- 滚动到内容边界不传递给背景任务列表或任务详情。

**Non-Goals:**

- 不改变其他设置、信息管理、模板管理等对话框的布局。
- 不改变任务表单字段、校验、保存和取消逻辑。
- 不引入新的滚动组件或第三方依赖。

## Decisions

### 任务编辑弹窗使用独立的 flex 纵向布局

只对新建/编辑任务弹窗覆盖 `SnapDialogContent` 的默认布局：

- 弹窗内容使用 `display: flex; flex-direction: column; overflow: hidden`，不再让外层成为滚动容器；
- 表单使用 `flex: 1 1 auto; min-height: 0`，真正参与高度分配；
- 表单内容区使用 `flex: 1 1 auto; min-height: 0; overflow-y: auto`，成为唯一滚动容器；
- 标题和底部操作栏保持 `flex: none`，不会被压缩或滚走。

选择只改任务弹窗，而不是修改 `DialogContent` 的全局默认样式，原因是其他对话框依赖当前的 grid/overflow 行为，全局改动容易引入回归。

### 内容区使用 `overscroll-behavior: contain`

表单内容区滚动到边界后，浏览器默认可能把剩余滚动传递给背景滚动容器。给内容区增加 `overscroll-behavior: contain`，把滚动限制在弹窗内容内部。它不影响正常滚动，也不需要在弹窗打开时锁定背景元素。

### 内容不足一屏时不产生滚动

flex 布局只在内容超过可用高度时才让内容区产生滚动条。内容较短时，内容区高度等于内容高度，不会出现可滚动的空白区域。

### 测试分两层

- 组件测试断言任务弹窗的外层不是滚动容器（`overflow: hidden`），标题和操作栏在滚动区之外，内容区有独立滚动样式；
- 浏览器验证用长模板字段实际滚动，检查标题/按钮位置不变、末尾没有空白、背景任务列表不滚动，以及短内容时没有滚动条。

## Risks / Trade-offs

- [Tailwind 类覆盖不生效] → 使用 `cn`/tailwind-merge 的既有机制，并在浏览器中实测确认 `display` 和 `overflow` 计算值。
- [窄窗口下标题或按钮被压缩] → 标题和操作栏显式 `flex: none`，内容区承担全部剩余空间。
- [其他对话框出现同样问题] → 本次只覆盖任务编辑弹窗；如果设置等对话框也有相同现象，再单独评估是否扩大范围。
- [jsdom 无法验证真实滚动] → 组件测试只断言结构和样式，几何行为用浏览器验证补充。
