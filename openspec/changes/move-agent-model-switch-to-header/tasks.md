# Tasks

## 1. 标题栏模型下拉

- [x] 1.1 在 `frontend/src/components/AgentChatView.tsx` 的会话标题栏新增模型下拉按钮和菜单，显示当前模型并默认选中；用 `npm test -- AgentChatView` 验证当前模型显示为选中项
- [x] 1.2 实现 `value` 和 `resolvedModel` 双重匹配；无匹配时按钮显示原始模型名且菜单不勾选；补测试验证
- [x] 1.3 在模型列表为空、只读或已退出会话时禁用下拉；补测试验证不可点击
- [x] 1.4 标题栏第二行移除重复的模型名，只保留会话状态；用现有状态相关测试验证

## 2. 删除旧模型入口

- [x] 2.1 删除命令面板中的 `model` 命令、`isAppLevelCommand` 的 `model` 分支和“切换模型”弹窗；运行 `npm test -- AgentChatView` 验证命令面板不再出现“切换模型”
- [x] 2.2 验证手动输入 `/model` 会作为普通消息发送给代理，不打开任何模型界面；补测试验证 `onSend` 被调用
- [x] 2.3 更新 `frontend/src/agent-chat.ts` 的 Codex 上游网关错误提示，指向会话标题栏；运行 `npm test -- agent-chat` 验证提示不再包含 `/model`

## 3. 规格一致性

- [x] 3.1 确认 `openspec/changes/move-agent-model-switch-to-header/specs/agent-chat-sessions/spec.md` 与实现一致；运行 `openspec validate move-agent-model-switch-to-header` 验证

## 4. 整体验证

- [x] 4.1 运行 `cd frontend && npm test && npm run build`，确认前端测试和构建通过
- [x] 4.2 运行 `go test -race ./...`，确认后端未受影响
