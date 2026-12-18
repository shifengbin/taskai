# Tasks

## 1. 后端样式设置

- [x] 1.1 在 `internal/settings/settings.go` 的 `Settings` 中新增会话界面样式字段（JSON 字段 `agentChatDisplayStyle`）和合法值常量（`detailed`、`compact`、空值），默认值为空；在 `Validate` 中归一化样式值，保留合法值，把非法值归一化为空；在 `internal/settings/settings_test.go` 增加默认值、合法值保留和非法值归一化用例，并运行 `go test ./internal/settings` 验证
- [x] 1.2 在 `internal/storage` 增加读取缺少 `agentChatDisplayStyle` 字段的旧设置文件用例，以及非法样式值读取后归一化为空并写回的用例；运行 `go test ./internal/storage` 验证
- [x] 1.3 在 `frontend/src/types.ts` 的 `SettingsRecord` 增加 `agentChatDisplayStyle` 字段，重新生成 Wails 绑定（`wails generate module`），确认 `frontend/wailsjs/` 中设置类型包含新字段且无无关改动；运行 `cd frontend && npx tsc --noEmit` 验证类型通过

## 2. 静态样式预览组件

- [x] 2.1 新增静态样式预览卡片组件（如 `frontend/src/components/AgentChatStyleCards.tsx`），展示“详细”和“精简”两张卡片：上方为静态缩略示意图、下方为名称，支持单选选中态并跟随亮色/暗色主题变量；新增 `frontend/src/components/AgentChatStyleCards.test.tsx` 验证卡片名称、选择切换、选中态和暗色模式渲染，并运行对应测试通过
- [x] 2.2 在 `frontend/src/App.tsx` 的「工作区与外观」页签新增“会话界面样式”选项，读写 `settingsDraft.agentChatDisplayStyle` 并复用预览卡片组件；在 `frontend/src/App.test.tsx` 增加设置中修改样式后保存更新设置、取消保持原样和保存失败保持设置弹窗打开的用例，并运行 `cd frontend && npx vitest run src/App.test.tsx` 验证通过

## 3. 首次启动样式选择框

- [x] 3.1 在 `frontend/src/App.tsx` 启动加载设置完成后，当设置已加载且样式为未选择时显示不可跳过的样式选择弹窗：两张卡片复用预览组件，没有关闭按钮，Esc 和点击遮罩不关闭；选择完成前背景聊天界面按详细样式显示；点击卡片后调用 `api.saveSettings` 立即保存该样式并关闭弹窗，成功时更新当前设置，保存期间禁用重复提交，保存失败时报错、保持弹窗打开且不切换样式并允许重试；加载设置失败时不显示选择框。在 `frontend/src/App.test.tsx` 覆盖未选择启动弹窗、无法跳过、选择成功保存并切换且重启不再弹、保存失败重试、加载失败不弹窗等用例，并运行对应测试通过

## 4. 聊天窗口双样式渲染

- [x] 4.1 给 `AgentChatView`、`KeepAliveAgentChatView` 增加 `displayStyle` 属性，在聊天窗口根节点写入 `data-display-style`，在 `App.tsx` 传入设置中的样式（未选择或未知值按详细处理）；在 `frontend/src/components/AgentChatView.test.tsx` 增加两种样式的根节点标记用例，并运行现有聊天窗口测试确认详细样式行为不变
- [x] 4.2 实现精简样式的顶部栏和消息展示：在 `frontend/src/compact-chat.css` 建立以 `.taskai-agent-chat[data-display-style="compact"]` 为作用域的独立视觉变量（参考 openbot 亮色/暗色 tokens）；顶部栏保留标题与状态、模型选择、权限模式和关闭按钮，备注与复制会话 ID 收进“更多”菜单；新增 `AgentCompactAvatar` 按 `agent:session.id` 种子生成 SVG 头像并接入精简标题栏、活动指示器和任务列表代理会话条目，按会话状态切换表情；应用左上角品牌标记换成同风格机器人脸图标；用户消息显示为右对齐圆角气泡，代理消息以柔和表面圆角气泡显示 Markdown；在 `AgentChatView.test.tsx` 与 `AgentCompactAvatar.test.tsx` 验证精简样式可直接看到顶部主要控件、头像生成与状态、消息使用圆角气泡展示，以及详细样式不出现“更多”菜单
- [x] 4.3 实现精简样式的聚合代理活动指示器：在 `agent-thinking-tools.ts` 增加 `groupCompactAgentActivity`，把相邻思考和工具（含文件变更）聚合为步骤块；执行中显示 openbot 风格的代理头像和活动行（运行工具显示当前工具摘要，工具完成后保持“正在分析刚才的工具结果…”，还没有工具时显示“思考中…”，不在工具之间反复切回思考中），文字使用 `ActivityShine` 流光遮罩动画（减少动态效果时隐藏），完成后显示步骤摘要行（`共 N 步`、文件变更累计 `+x -y`、思考图标、失败数量、总耗时、旋转箭头），点击展开带左侧竖线的步骤列表，按原顺序显示思考原文、工具和文件变更明细，再次点击收起；在 `agent-thinking-tools.test.ts` 与 `AgentChatView.test.tsx` 验证聚合边界、折叠展开、文件变更行数累计、执行中流光状态、失败状态以及详细样式保持原有展示，并确保现有测试通过
- [x] 4.4 实现精简样式的交互卡片和输入区视觉：在 `compact-chat.css` 中把审批卡片、问题卡片、错误卡片和系统通知改为 openbot 风格的轻量圆角卡片；精简样式下移除输入框上方的思考/执行状态行，仅在等待回答或确认时保留等待状态；消息发出后且时间线末尾没有活动块或流式回复时立即显示“思考中…”活动指示器；输入区改为半透明圆角输入面板，附件/发送/停止按钮改为圆形轻量按钮，保留排队列表、附件列表和斜杠命令面板；旁问面板使用轻量样式；备注弹层、选区备注按钮和恢复历史会话弹窗功能不变。在 `AgentChatView.test.tsx` 验证两种样式下审批、问题、错误、输入、旁问、立即思考指示器和状态行行为均符合预期；用户发送消息或附加排队消息后自动滚动到底部并隐藏“回到底部”按钮（即使发送前向上滚动），补充对应测试
- [x] 4.5 验证切换样式保留会话数据：样式属性变化只更新展示，不清空消息、输入草稿、附件和会话状态；在 `AgentChatView.test.tsx` 或 `App.test.tsx` 增加切换样式后当前会话消息、草稿、附件和会话状态保留的用例，并运行对应测试通过

## 5. 集成验证

- [x] 5.1 运行 `go test -race ./...`，确认后端设置、存储及相关测试全部通过
- [x] 5.2 运行 `cd frontend && npm test && npm run build`，确认全部前端测试和构建通过
- [x] 5.3 手动验证：新安装和无样式字段的旧设置首次启动弹出选择框且不能跳过；选择“精简”后立即生效，重启不再弹；设置中切换样式保存、取消和保存失败行为符合预期；精简样式下圆角消息气泡、openbot 风格聚合代理活动指示器（执行中流光动画、默认折叠、展开步骤）、文件变更、轻量审批/问题/错误卡片、圆角输入区和备注等展示与功能正常，详细样式保持原有外观

## Workflow follow-up

- 在项目评审要求满足后归档本变更（openspec archive）。
