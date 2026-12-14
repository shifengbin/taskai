# Design

## Context

`AgentChatView` 目前在 `historyHasMore` 为真时渲染顶部按钮，点击后由 `loadOlderHistory()` 记录 `scrollHeight` 和 `scrollTop`，再调用 `App.loadOlderAgentHistory()` 按游标加载。加载完成后 `useLayoutEffect` 按新增高度修正 `scrollTop`。`handleScroll` 已经用于判断是否在底部。相关背景见 `proposal.md`。

## Goals / Non-Goals

**Goals:**

- 删除顶部按钮，向上滚动到顶部附近时自动加载。
- 覆盖内容不足一屏、用户已经在顶部的情况。
- 加载中只显示不可点击的提示，并且不重复请求。
- 保持现有分页接口、游标和滚动位置修正逻辑。

**Non-Goals:**

- 不修改 Go 后端分页接口或游标协议。
- 不预加载全部历史，也不改变每页大小。
- 不新增“没有更多历史”的常驻提示。

## Decisions

### 滚动阈值加方向判断

在 `handleScroll` 中记录上一次 `scrollTop`。当 `historyHasMore` 为真、`historyLoading` 为假、`scrollTop` 距离顶部不超过 80 像素，并且本次 `scrollTop` 小于上一次时触发加载。程序自己产生的滚动（插入旧消息后的位置修正、回到底部）只会让 `scrollTop` 变大，不会被误判为向上滚动。80 像素是经验值，后续可以按实际体验调整。

### 增加顶部滚轮上滑触发

内容不足一屏时滚动条无法产生位置变化，只靠 `scroll` 事件无法触发。给时间线增加 `onWheel`：当 `deltaY < 0` 且当前距离顶部不超过阈值时触发加载。这样用户在顶部继续上滑也能拿到更早历史。

### 用本地标记和父层 loading 双重防重

触发前检查本地“已请求”标记，触发时置位；父层 `historyLoading` 复位后清除。父层 `App.loadOlderAgentHistory` 本身也会检查 `loading`，两层保护避免快速滚动发出多个并发请求。选择本地标记而不是全局状态，是因为它只影响当前聊天视图，不改变分页数据的唯一来源。

### 加载中显示不可点击的提示

原来按钮同时承担“加载入口”和“加载中提示”。删除按钮后，在时间线顶部渲染一行纯文本“正在加载更早消息…”，只在 `historyLoading` 为真时出现。它没有点击行为，也不显示为按钮。

### 游标停滞时停止自动加载

在 `App.loadOlderAgentHistory` 中，如果返回的 `items` 为空、`nextCursor` 与当前游标相同且 `hasMore` 仍为真，则把该会话的 `hasMore` 置为假。这样异常数据不会让用户每次上翻都重复请求同一页。正常分页有游标前进或新消息，不受影响。

### `/clear` 沿用现有分页状态清理

`/clear` 现有逻辑已经删除该会话的分页状态，`historyHasMore` 随之为空，自动加载自然停止。本次不新增清空逻辑，只更新规格和测试。

## Risks / Trade-offs

- [程序滚动误触发] → 方向判断只在 `scrollTop` 变小时触发，程序滚动只会变大。
- [快速滚动重复请求] → 本地标记加父层 loading 双重保护。
- [内容不足一屏时用户不知道可以加载] → 顶部滚轮上滑仍可触发，且加载中有提示；不做常驻提示，避免占用空间。
- [游标停滞保护会隐藏剩余历史] → 只在“没有新消息且游标不变”的异常情况触发；正常分页不会走到该分支。
- [测试依赖 jsdom 的滚动尺寸] → 测试中显式设置 `scrollHeight`、`clientHeight` 和 `scrollTop`，并触发 `scroll` 或 `wheel` 事件。
