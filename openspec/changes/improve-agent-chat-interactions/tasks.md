# Tasks

## 1. 清空会话后的历史分页

- [x] 1.1 在 `clearAgentChat` 中删除该会话的 `agentHistoryPages` 记录；验证：App 测试构造 `hasMore = true` 的会话，执行 `/clear` 后“加载更早消息”消失，且没有用旧游标调用历史读取接口。

## 2. 命令面板选中效果

- [x] 2.1 在 `style.css` 增加 `--snap-cobalt-rgb` 亮色/暗色变量，在 `tailwind.config.cjs` 中把 cobalt 改为支持 `<alpha-value>`；验证：Tailwind 构建产物包含 `bg-snap-cobalt/15` 规则，前端测试通过。
- [x] 2.2 命令面板选项增加 `data-palette-index`，选中项变化时滚动到可见区域；验证：组件测试覆盖默认选中第一项、`ArrowDown` 后按 `Tab` 选择第二项，并断言选中项调用了滚动。
- [x] 2.3 确认选中项保留可见背景类；验证：组件测试断言 `aria-selected` 为 true 的选项带有 `bg-snap-cobalt/15` 类。

## 3. Ask 问题卡片与重复提示

- [x] 3.1 `QuestionCard` 改为竖向两列布局：左选项、右详情，详情始终显示，删除原生 `title`；验证：组件测试确认详情文字无需悬停即可找到，没有详情的选项正常显示，长文字使用换行样式。
- [x] 3.2 删除重复的 Codex 权限模式提示，只保留一条；验证：组件测试在 Codex + 审批模式下断言提示文案只出现一次。

## 4. 备注按钮跟随鼠标

- [x] 4.1 `captureSelection` 接受锚点参数，`onMouseUp` 传鼠标坐标，`onKeyUp` 回退到选区位置，并按窗口边界限制；验证：组件测试模拟带坐标的 `mouseup`，断言按钮出现在鼠标附近；键盘选中时仍按选区显示；靠近边缘时位置被限制在窗口内。

## 5. 模型偏好设置与存储

- [x] 5.1 `settings.Settings` 增加按代理类型保存模型的字段和规范化逻辑，只接受 `claude`、`codex` 键并去空格；验证：设置单元测试覆盖合法值、未知键、空值和旧设置缺少字段。
- [x] 5.2 增加只更新模型偏好的仓储方法，并让普通 `SaveSettings` 保留当前模型偏好；验证：仓储测试覆盖只改一个代理的模型、旧设置快照不覆盖已保存的模型偏好。

## 6. 模型偏好应用到会话

- [x] 6.1 `Manager.Start` 接收模型，Claude 启动参数在模型非空且不是 `default` 时追加 `--model`，`Resume` 不传模型；验证：Claude 假进程测试覆盖带模型、`default` 和恢复三种启动参数。
- [x] 6.2 Codex 在 `thread/start` 前调用 `model/list` 校验保存的模型，列表为空、请求失败或模型不存在时不传模型；验证：Codex 假 app-server 测试覆盖模型存在、模型不存在、校验失败和恢复不传模型。
- [x] 6.3 `App.StartAgentChat` 读取当前代理的模型偏好并传给 `Manager.Start`，`SetAgentModel` 成功后保存偏好，保存失败不回滚当前会话；验证：App 层测试覆盖新建会话带模型、切换后保存偏好、保存失败时接口仍成功。
- [x] 6.4 重新生成 Wails 绑定并同步前端设置类型；验证：`wails generate module` 成功，`frontend/wailsjs/` 的差异只包含新增设置字段。

## 7. 集成验证

- [x] 7.1 运行最小相关测试后执行完整验证：`cd frontend && npm test && npm run build`、`go test -race ./...`，并使用 `scripts` 下的编译脚本完成构建；验证：命令全部成功。
- [x] 7.2 在 dev 模式用真实会话逐项验证：`/clear` 后按钮消失、命令面板高亮和滚动、切换模型后新建会话使用上次模型、恢复会话保持原模型、问题卡片左选项右详情、备注按钮跟随鼠标、Codex 提示只出现一次；验证：逐项记录结果。

## Workflow follow-up

- 实现和验证完成后归档本变更。

## 验证记录（2026-12-09）

- 环境：`wails dev -browser -tags webkit2_41`，使用临时 `XDG_CONFIG_HOME` 隔离任务数据；验证结束后已停止进程并清理测试会话。
- 命令面板：真实 Claude 会话有 136 个命令/skill；打开 `/` 后第一项 `aria-selected`，背景计算值为 `rgba(11, 165, 190, 0.15)`；`ArrowDown` 选中 `/clear`，`Tab` 填入 `/clear `；连续按 12 次 `ArrowDown` 后滚动位置为 280，选中项仍完整可见。
- 备注按钮：选中时间线文字后在 `(600, 300)` 触发 `mouseup`，按钮实际位置为 `(608, 308)`；边缘限制由组件测试覆盖。
- Codex 提示：切到“需要审批”后，“Codex 权限模式切换从下一个回合开始生效。”只出现 1 次。
- 模型偏好：选择 `sub2/glm-5.3-flash` 后 `settings.json` 保存为 `{"codex":"sub2/glm-5.3-flash"}`；关闭会话后新建 Codex 聊天，头部显示 `sub2/glm-5.3-flash`。恢复会话不覆盖模型由 Agent 层测试覆盖。
- 问题卡片：使用真实 Claude AskUserQuestion 触发，两个选项均为两列网格（列宽约 359px / 530px），详情文字不用悬停即可见。
- `/clear`：恢复一个 150 条消息的 Claude 会话后“加载更早消息”可见；执行 `/clear` 后按钮消失、没有“历史游标无效”、旧消息清空，会话 ID 切换为新的 ID。
- 自动化：前端 26 个测试文件、528 个用例通过，前端构建通过；Go 全量 `go test -race ./...` 800 个用例通过；`scripts/build-linux.sh` 构建成功。
