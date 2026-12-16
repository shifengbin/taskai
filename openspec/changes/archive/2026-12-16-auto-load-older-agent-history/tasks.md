# Tasks

## 1. 自动加载入口

- [x] 1.1 在 `frontend/src/components/AgentChatView.tsx` 删除顶部“加载更早消息”按钮，改为在 `historyLoading` 时显示不可点击的“正在加载更早消息…”提示；用组件测试验证按钮不存在、提示只在加载时出现
- [x] 1.2 在 `handleScroll` 中增加距离顶部 80 像素和向上滚动判断，触发 `onLoadOlderHistory`；补测试验证接近顶部上翻会加载
- [x] 1.3 增加时间线滚轮上滑触发，覆盖内容不足一屏和已经在顶部的情况；补测试验证滚轮上滑会加载
- [x] 1.4 增加本地防重复请求标记，并在父层 `historyLoading` 复位后清除；补测试验证加载中继续滚动不会重复调用

## 2. 分页数据保护

- [x] 2.1 在 `frontend/src/App.tsx` 的 `loadOlderAgentHistory` 中增加保护：返回没有新消息且游标不变时将该会话的 `hasMore` 置为假；补测试验证不会重复请求同一游标
- [x] 2.2 保留插入旧消息后的滚动位置修正，并验证加载后用户当前阅读位置不跳动；更新现有滚动位置测试

## 3. 清空和兼容

- [x] 3.1 验证 `/clear` 后分页状态清空、不再自动加载旧历史、不使用旧游标；更新相关前端测试
- [x] 3.2 确认只读历史会话和会话切换时的自动加载状态正确复位；补测试或在现有测试中覆盖

## 4. 规格一致性

- [x] 4.1 确认 `openspec/changes/auto-load-older-agent-history/specs/agent-chat-window/spec.md` 与实现一致；运行 `openspec validate auto-load-older-agent-history` 验证

## 5. 整体验证

- [x] 5.1 运行 `cd frontend && npm test && npm run build`，确认前端测试和构建通过
- [x] 5.2 运行 `go test -race ./...`，确认后端未受影响
