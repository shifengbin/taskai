# Tasks

## 1. 后端：Claude 消息定位与截断

- [x] 1.1 在 `internal/agent/manager.go`、`claude.go` 中记录前端用户消息标识到 Claude 原生消息 UUID 的映射：普通发送和执行中追加发送写入原生记录时保留生成的 UUID，随 `user.message` 事件和会话快照回放携带原生定位信息，历史解析继续返回原生 UUID；在 `internal/agent/` 单元测试中验证普通发送、追加发送、历史加载和事件回放都能定位到同一条原生用户消息
- [x] 1.2 新增 Claude 原生 JSONL 截断逻辑：按目标消息或完整回合边界计算截断起点，校验记录结构，从目标行起删除到文件末尾，使用同目录临时文件原子替换并处理写入失败，释放该会话的历史解析缓存；在 `internal/agent/` 用 JSONL 样例测试普通回合截断、删除第一条消息、追加消息回退到完整回合边界、格式异常拒绝修改和写入失败保留原记录
- [x] 1.3 实现 Claude 会话原地恢复：在保持 TaskAI 会话对象、会话 ID、附件目录和附件映射不变的前提下，按需中断并等待当前回合停止、清理审批和排队控制状态，截断后使用同一 `sessionRef` 以 `--resume` 重启子进程，保留权限模式、模型、思考等级和启动命令，恢复期间抑制历史回放；在 `internal/agent/` 测试中验证同 session ID 继续对话、附件仍可用、恢复失败显示错误且不破坏已截断记录
- [x] 1.4 在 `internal/agent/manager.go` 增加截断计划与执行接口：`PlanAgentTruncate` 返回实际截断起点、受影响消息数量和是否回退到完整回合边界；`TruncateAgentChat` 校验会话状态与所有权、执行中断/截断/恢复并返回最新历史页，同时清理或裁剪事件回放缓冲且保持事件序号递增；在 `internal/agent/` 测试中验证空闲、执行中、启动中、已退出、只读状态以及停止失败、非所有者错误和回放缓冲裁剪

## 2. 后端：Codex 截断与接口接入

- [x] 2.1 在 `internal/agent/codex.go` 中记录前端用户消息标识到 Codex turn ID 的映射，普通发送从 `turn/start` 响应取得 turn ID，追加发送使用当前回合 ID；通过 `thread/turns/list` 按原生消息项 ID 定位历史消息所在回合，调用 `thread/revert` 传入目标回合 `beforeTurnId` 截断历史并清理当前回合状态；在 `internal/agent/` 测试中验证普通消息、追加消息、历史消息定位、同线程 ID 继续对话和不支持协议时返回原始错误
- [x] 2.2 在 `internal/desktopapi/app.go` 增加 `PlanAgentTruncate`、`TruncateAgentChat` 导出方法并接入 `internal/desktopapi/remote_rpc.go` 映射，复用现有会话所有者校验；在 `internal/desktopapi/` 测试中验证远程调用、非所有者拒绝和错误透传
- [x] 2.3 在 `internal/agent/types.go`、`manager.go` 等用户消息事件和会话回放数据中补充图片附件预览字段，从会话附件映射读取 `PreviewDataURL` 并只对图片附件填充；在 `internal/agent/` 测试中验证图片预览随 `user.message` 事件和快照回放返回，非图片或无预览附件不带预览数据

## 3. 前端：消息操作与编辑删除流程

- [x] 3.1 在 `frontend/src/api.ts` 增加截断计划和截断 API 调用并接入远程调用包装，运行 `wails generate module` 更新 `frontend/wailsjs/` 后检查 `git diff -- frontend/wailsjs/` 只包含新方法绑定；在 `frontend/src/` 相关测试中验证 API 参数传递
- [x] 3.2 在 `frontend/src/components/AgentChatView.tsx` 实现用户消息气泡点击操作：只在会话 `idle` / `working` 且非只读时响应，单击某条用户消息仅在该气泡下方显示“编辑/删除”，点击其他消息切换、点击空白或再次点击收起，检测到文字选区时不触发，详细样式和精简样式都支持；在 `AgentChatView.test.tsx` 验证以上交互及启动中、已退出、只读会话不显示入口
- [x] 3.3 实现气泡原地编辑框：将点击编辑的消息气泡替换为多行输入框，预填原文并自动聚焦，保留原附件标签或缩略图且不可修改；支持取消恢复、回车换行、Ctrl/Cmd+Enter 提交、文字为空禁用保存并重发；在 `AgentChatView.test.tsx` 验证编辑、取消、键盘操作和附件保留
- [x] 3.4 实现确认对话框与编辑/删除流程：删除、编辑非最后一条消息和执行中追加消息前调用 `PlanAgentTruncate`，使用现有主题对话框展示删除数量、完整回合回退说明、停止当前回复提示和不还原文件改动提示；确认后调用 `TruncateAgentChat`，编辑成功截断后复用发送接口发送修改文字与原附件，发送失败保留截断后时间线并提供重试发送且重试不再截断；截断成功后替换时间线、重置历史分页状态、清空本地排队消息并提示数量；在 `AgentChatView.test.tsx`、`App.test.tsx` 验证各确认框文案、取消不修改、队列清理、分页重置、发送失败重试和错误提示

## 4. 前端：图片缩略图与大图查看

- [x] 4.1 在 `frontend/src/agent-chat.ts` 和 `AgentChatView.tsx` 中让已发送用户消息的图片附件在本会话气泡内显示缩略图，无预览数据时显示图片占位标记和文件名，非图片附件继续显示文件名；编辑状态下保持同样展示；在 `AgentChatView.test.tsx` 验证图片缩略图、占位回退、非图片标签和编辑态展示
- [x] 4.2 实现图片放大查看层：点击缩略图打开居中遮罩查看大图，点击遮罩、按 Esc 或点击关闭按钮收起，补齐主题样式；在 `AgentChatView.test.tsx` 验证打开和三种关闭方式

## 5. 集成验证

- [x] 5.1 在临时目录使用本机 `claude` CLI 验证 Claude 截断流程：两轮对话后截断目标消息并用同一 session ID `--resume` 继续，确认新回复只基于截断后内容，删除第一条消息后也能继续，验证后清理临时目录和测试会话记录
- [x] 5.2 使用本机 `codex app-server` 验证 `thread/revert` 后 TaskAI 读取到的历史仅保留目标回合之前内容，并确认同线程 ID 可以继续对话
- [x] 5.3 运行 `go test -race ./...`，确认全部 Go 测试通过
- [x] 5.4 运行 `cd frontend && npm test && npm run build`，确认全部前端测试和构建通过
- [x] 5.5 手动验证：在详细和精简样式下点击用户气泡显示编辑/删除；编辑旧消息有确认框、最后一条直接重发；删除有确认框；执行中操作先停止回合；排队消息被清空并提示；图片缩略图可放大和关闭；重新打开会话或重启应用后历史附件不还原

## Workflow follow-up

- 实现完成并通过验证后归档 `add-agent-message-edit-delete`，同步规格到 `openspec/specs/`。
