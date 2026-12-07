# 代理聊天实施记录

日期：2026-12-04

## 本机 CLI

- Claude Code：`2.1.336`
- Codex CLI：`0.174.0`，`codex app-server` 可用，支持 `turn/steer`

## 协议冒烟

- Claude：使用 `-p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool=stdio --allow-dangerously-skip-permissions --permission-mode bypassPermissions --session-id <uuid>` 启动成功，发送一条用户消息后收到 `system/init`、`stream_event`、`assistant` 和 `result`。
- Claude 回合中消息：在回合执行中再写入一条普通 `user` 消息即可；带 `priority: "next"` 和 `origin: {"kind":"human"}` 时，CLI 在下一个工具结果后读取，回合已结束时作为下一回合处理。`result` 里的 `queued_turn_count` 表示仍在排队的用户消息数。
- Codex：`codex app-server` 完成 `initialize`/`initialized` 握手，`thread/start` 返回线程 ID，`skills/list` 返回 83 个已启用 skill；`turn/start` 发送一条消息后收到 `item/agentMessage/delta`、`item/completed` 和 `turn/completed`。回合执行中可用 `turn/steer`（携带 `threadId`、`expectedTurnId` 和 `input`）插入消息。
- PDF：Claude 自定义模型收到 document 内容块后会挂起，因此只有 Anthropic 模型（`claude-` 前缀）尝试 document 块，其他模型使用 PDF 路径。

## 已落地内容

- 后端 `internal/agent`：会话管理、Claude stream-json 适配、Codex app-server 适配、统一事件、权限模式、审批、附件和清理。
- 应用层：Wails 绑定、生命周期组合关闭器、应用退出清理。
- 前端：聊天窗口、Markdown、工具卡片、命令面板、附件、审批卡片、任务树会话行。
- 输入消息队列：执行中可继续输入并排队，输入框上方显示队列；可编辑文字或删除；每次工具调用完成后自动把队首消息附加到当前回合，没有工具调用或还有剩余消息时在回合结束发送；停止或报错后继续发送；队列项也可手动“立即发送”，Claude 写入当前输入流，Codex 使用 `turn/steer` 插入当前回合。
- 停止回合：用户点击停止后，Claude CLI 返回的 `error_during_execution` 按正常停止处理，不显示错误卡片。
- 输入框和备注：输入框随多行内容自动增高，最多显示 10 行；对话备注面板改为把格式化后的备注填入输入框，不再直接发送。
- 会话恢复：退出前打开的聊天会话和上次选中的会话保存在 localStorage，启动时自动恢复消息、会话行并继续对话；任务不存在、已完成或恢复失败的会话跳过。
- 设置：代理聊天默认权限模式，旧自动菜单项迁移。

## 自动化验证

- `go test -race ./...`：757 个测试通过。
- `cd frontend && npm test`：453 个测试通过。
- `cd frontend && npm run build`：构建通过。
- `scripts/build-linux.sh`：Linux 应用构建成功。

## 待人工验证

- 在真实桌面窗口中逐项验证聊天、停止、审批、附件和任务结束清理；对应任务清单 9.4、9.5。
- 在真实会话中验证排队、编辑、删除、立即附加、停止后继续和报错后继续；对应任务清单 10.10 和 11.4。
