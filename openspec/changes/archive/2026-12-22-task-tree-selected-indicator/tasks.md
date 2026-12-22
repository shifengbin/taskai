# Tasks

## 1. 选中子项左侧色块样式

- [x] 1.1 在 `frontend/src/App.css` 为选中的终端子项和代理会话子项（`taskai-terminal-row[aria-pressed="true"]`、`taskai-agent-session-row[aria-pressed="true"]`）增加 `::after` 左侧窄色块，颜色使用 `--snap-cobalt`，覆盖所有 `data-status` 状态并设置 `pointer-events: none`；验证方式：运行 `cd frontend && npm test -- components/TaskTree.test.tsx`，并确认执行中的选中子项左侧显示色块、未选中子项和任务行样式不变。
- [x] 1.2 更新 `frontend/src/components/TaskTree.test.tsx` 的样式断言，覆盖选中终端/代理会话子项的左侧色块规则、所有状态可见以及减少动态效果时不播放动画；验证方式：运行 `cd frontend && npm test -- components/TaskTree.test.tsx` 通过。

## 2. 集成验证

- [x] 2.1 运行 `cd frontend && npm test && npm run build`，确认前端测试与构建通过；验证方式：命令退出码为 0，且浅色和深色主题下选中子项均有清晰的左侧色块。
- [x] 2.2 运行 `openspec validate task-tree-selected-indicator`，确认变更规格校验通过；验证方式：命令输出校验通过。

## Workflow follow-up

- 实现和验证完成后，按项目流程归档该变更。
