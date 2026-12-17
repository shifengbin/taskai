# Tasks

## 1. 打开会话保存恢复去掉 20 个上限

- [x] 1.1 删除 `frontend/src/agent-session-state.ts` 中 `maxOpenSessions` 常量以及读取、保存时的截断逻辑，保留非法项过滤和去重；在 `frontend/src/agent-session-state.test.ts` 增加超过 20 个打开会话保存后全部读回的用例，并运行 `cd frontend && npx vitest run src/agent-session-state.test.ts` 验证通过

## 2. 聊天窗口保活层与生命周期

- [x] 2.1 在 `frontend/src/App.tsx` 内容区实现聊天窗口保活层：首次选中会话时才挂载对应聊天窗口，切换聊天会话、终端或任务详情时只隐藏不卸载；最多保活最近访问的 5 个会话，超出时淘汰最久未访问的窗口，关闭会话时立即卸载；在 `src/App.test.tsx` 增加切换后窗口保持挂载、访问第 6 个会话触发淘汰、关闭会话释放窗口的用例并通过 `cd frontend && npx vitest run src/App.test.tsx` 验证
- [x] 2.2 实现隐藏窗口包装组件：窗口隐藏时冻结传给 `AgentChatView` 的 props（仅保存最新数据到 ref，不触发内部渲染），重新选中时用最新数据补齐显示；在 `src/components/AgentChatView.test.tsx` 或新增测试中验证隐藏会话收到新事件不渲染时间线、重新选中后显示最新消息，并通过对应测试文件
- [x] 2.3 实现切换后的状态保留：隐藏前记录滚动位置与是否在底部，显示时按原位置恢复或滚到底部，恢复过程不误触发加载更早历史；保持卡片展开/折叠状态、输入框草稿和附件；在聊天视图或 App 测试中覆盖滚动位置、底部自动跟随、卡片状态和草稿附件保留并能通过 `cd frontend && npx vitest run` 中对应测试
- [x] 2.4 将 `frontend/src/App.tsx` 传给聊天窗口的 `queuedMessages`、`sideQuestions` 等默认空数组改为稳定常量，保证后台会话事件更新 `App` 时当前聊天窗口不会因新数组 props 重复渲染；通过 `src/App.test.tsx` 或聊天窗口渲染次数测试验证

## 3. 旁问列表删除与清空

- [x] 3.1 在 `frontend/src/App.tsx` 增加删除单条旁问和清空当前会话旁问列表的更新函数，并通过稳定回调传给 `AgentChatView`；在 `src/App.test.tsx` 验证删除单条只影响当前会话、清空只影响当前会话，并运行对应测试通过
- [x] 3.2 在 `frontend/src/components/AgentChatView.tsx` 旁问面板每条旁问增加删除按钮（等待中的条目也可删除），标题栏增加“清空”按钮（空列表时禁用）并接入二次确认；在 `src/components/AgentChatView.test.tsx` 验证单条删除、等待中删除后迟到答案被丢弃且可立即再发起旁问、清空取消与确认、空列表禁用，并运行对应测试通过
- [x] 3.3 验证删除或清空后的问答不再作为后续 `/btw` 的历史上下文传给代理，补充前端测试（检查传给 `askAgentSideQuestion` 的 history 不含已删除/已清空内容）并运行通过

## 4. 旁问面板折叠与 Markdown 渲染

- [x] 4.1 在 `frontend/src/components/AgentChatView.tsx` 将旁问条目拆为可折叠卡片：等待中的条目默认展开，其他条目默认收起，点击标题手动展开或收起，回答返回后保持展开；在 `frontend/src/components/AgentChatView.test.tsx` 覆盖默认展开、手动切换和操作按钮可见性，并运行对应测试通过
- [x] 4.2 旁问答案复用聊天 `Markdown` 渲染组件（ReactMarkdown + remark-gfm），补充 Markdown 渲染与原始 HTML 不渲染的测试并运行通过
- [x] 4.3 更新 `frontend/src/App.test.tsx` 中旁问相关断言并运行与折叠、Markdown 渲染相关的测试通过

## 5. 集成验证

- [x] 5.1 运行 `cd frontend && npm test && npm run build`，确认全部前端测试和构建通过
- [x] 5.2 手动验证：同时打开两个内容较多的聊天会话来回切换无重新解析卡顿；切到终端再切回保留原滚动位置和界面状态；隐藏会话执行结束后切回能补齐最新内容；打开超过 20 个会话退出重开后全部恢复；旁问面板单条删除、等待中删除、清空确认、默认折叠与手动展开、答案 Markdown 渲染均符合预期

## Workflow follow-up

- 在项目评审要求满足后归档本变更（openspec archive）。
