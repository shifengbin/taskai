# Proposal

## Why

聊天时间线顶部的“加载更早消息”按钮需要用户额外点击，打断连续上翻阅读。用户希望在向上滚动到顶部附近时自动加载更早历史。

## What Changes

- 删除时间线顶部的“加载更早消息”按钮。
- 用户向上滚动到距离顶部约定范围内时，自动请求上一页历史。
- 用户已经停在最顶部时继续用滚轮向上滑，也能触发加载，覆盖内容不足一屏的情况。
- 加载过程中在顶部显示一行不可点击的“正在加载更早消息…”，不提供按钮。
- 保留插入旧消息后修正滚动位置的现有行为，阅读位置不跳动。
- 加载失败沿用现有错误提示，游标不前进，用户再次上翻可以重试。
- `/clear` 后分页状态清空，不再自动加载旧历史。
- 增加防重复请求保护；如果后端返回仍有更多、但没有新消息且游标不前进，系统停止继续自动加载，避免重复请求。
- 分页接口和游标协议保持不变。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-chat-window`: 历史分页入口从按钮改为向上滚动自动加载，并调整 `/clear` 后的分页行为。

## Impact

- `frontend/src/components/AgentChatView.tsx`：删除按钮、滚动和滚轮触发逻辑、加载提示、防重复请求。
- `frontend/src/components/AgentChatView.test.tsx`、`frontend/src/App.test.tsx`：更新历史分页相关测试。
- `openspec/specs/agent-chat-window/spec.md`：同步行为规格。
- `frontend/src/App.tsx`：分页加载函数增加“没有新消息且游标不前进时停止”的保护，其他逻辑不变。
- Go 后端的分页接口和游标协议保持现状。
