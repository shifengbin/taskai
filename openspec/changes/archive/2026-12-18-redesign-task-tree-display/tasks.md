# Tasks

## 1. 任务组结构与归属关系

- [x] 1.1 在 `frontend/src/components/TaskTree.tsx` 中把任务行和子项列表包进同一个任务组容器：外层容器加 `taskai-task-group` 并把 `--task-color` 挂到任务组容器上，子项列表加 `taskai-task-children`，保留 `data-task-container`、`data-task-id`、`data-task-selected`、拖动/右键/选择/折叠逻辑；在 `frontend/src/App.css` 中增加任务组间距、子项缩进和左侧任务色连接线样式；在 `TaskTree.test.tsx` 验证展开时任务行和子项同组、折叠时子项隐藏、多个任务分组清晰，并运行对应测试通过
- [x] 1.2 回归任务组内的现有交互测试：任务/子项选择、拖动排序、任务菜单、代理会话重命名、关闭终端/会话和生命周期开始反馈保持原有行为，并运行 `cd frontend && npx vitest run src/components/TaskTree.test.tsx` 验证通过

## 2. 子项比例和头像尺寸

- [x] 2.1 调整任务列表子项样式：代理会话子项行最小高度 60px、头像 `AgentCompactAvatar` 44px、标题与第二行文字按设计比例排版；终端子项行高约 46px，左侧图标列 44px 与头像列对齐，标题左边缘与代理会话标题对齐；在 `TaskTree.test.tsx` 增加头像尺寸、行高类和终端图标列对齐断言，并运行对应测试通过
- [x] 2.2 在 `AgentChatView.tsx` 与 `compact-chat.css` 中把精简模式会话标题栏头像改为 28px（OpenBot 风格小头像）、活动指示器头像改为 36px（含空步骤“思考中”状态）；更新 `AgentChatView.test.tsx` 的头像尺寸断言并运行对应测试通过

## 3. 卡片状态展示替代圆点

- [x] 3.1 在 `TaskTree.tsx` 中去掉终端行、代理会话行的 `TerminalStatusDot` 和折叠任务行的聚合状态点，改为在行上设置 `data-status` 并渲染视觉隐藏的 `role="status"` 状态文本（终端：idle/working/unread/error；代理会话：working/unread/question→waiting/error/idle；任务行使用折叠聚合状态）；在 `TaskTree.test.tsx` 验证子项和任务行不再出现可见状态圆点、隐藏状态名称和 data-status 正确
- [x] 3.2 在 `App.css` 中实现卡片状态样式：working 淡青底+青色边框+呼吸/流光动画，unread 淡紫底+紫色边框+柔和光晕，waiting 紫色/琥珀色边框+呼吸动画，error 淡红底+红色边框，idle 普通卡片；选中态保留主色边框，减少动态效果时停止动画；在测试中验证状态 data-status 类/样式规则存在并运行对应测试通过
- [x] 3.3 更新 TaskTree 原有测试中依赖状态圆点 DOM、聚合状态点显隐和 `.taskai-terminal-row` 旧 CSS 字符串的断言，确保全部测试与新的任务组、卡片状态展示一致

## 4. 集成验证

- [x] 4.1 运行 `cd frontend && npm test && npm run build`，确认全部前端测试和构建通过
- [x] 4.2 浏览器/手动验证：任务与子项归属清楚（缩进和任务色连接线）；代理会话头像 44px、终端标题对齐；任务列表无状态圆点，工作中/未读/等待/异常通过卡片颜色和动画区分；减少动态效果时动画停止；任务/子项选择、拖动、菜单、重命名、关闭均正常

## Workflow follow-up

- 在项目评审要求满足后归档本变更（openspec archive）。
