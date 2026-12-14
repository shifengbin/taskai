# Tasks

## 1. 任务弹窗滚动布局

- [x] 1.1 在 `frontend/src/App.tsx` 中把新建/编辑任务弹窗改为 flex 纵向布局：外层 `overflow: hidden`，表单 `flex: 1 1 auto; min-height: 0`，内容区 `flex: 1 1 auto; min-height: 0; overflow-y: auto`；用组件测试验证只有内容区是滚动容器
- [x] 1.2 给表单内容区增加 `overscroll-behavior: contain`，滚动到边界不传递给背景；在浏览器中验证背景任务列表不滚动
- [x] 1.3 确认标题和底部取消、保存按钮位于滚动区之外且不被压缩；用组件测试验证结构与样式

## 2. 测试和边界

- [x] 2.1 更新 `frontend/src/App.test.tsx` 的“长任务表单在弹窗内滚动”用例，断言标题和操作栏在滚动区外、内容区可滚动；运行对应测试验证
- [x] 2.2 补充内容不足一屏的用例，验证弹窗没有滚动条和可滚动空白区域；运行对应测试验证
- [x] 2.3 在浏览器中用长模板字段和短内容分别验证：标题/按钮固定、末尾无空白、背景不滚动；记录验证结果

## 3. 规格一致性

- [x] 3.1 确认 `openspec/changes/fix-task-edit-dialog-scroll/specs/pine-night-run-visual-system/spec.md` 与实现一致；运行 `openspec validate fix-task-edit-dialog-scroll` 验证

## 4. 整体验证

- [x] 4.1 运行 `cd frontend && npm test && npm run build`，确认前端测试和构建通过
- [x] 4.2 运行 `go test -race ./...`，确认后端未受影响
