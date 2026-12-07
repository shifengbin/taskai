# Proposal

## Why

当前 `/resume` 只能列出 TaskAI 自己写入 localStorage 的会话，用户在 CLI 或客户端里、在同一任务目录中启动的 Claude/Codex 会话看不到，也无法在 TaskAI 里继续。localStorage 还把聊天内容限制在 200 条，和 Claude/Codex 自己的完整会话记录重复，既存不全，也容易和原生记录不一致。另外，输入框粘贴文件夹路径时会把它当附件处理，文件夹被拒绝后文本也不会进入输入框。

## What Changes

- `/resume` 直接扫描并列出**当前任务操作目录**下 Claude/Codex 的原生会话记录；目录不同不显示。
- 选择会话后读取完整原生记录并恢复聊天窗口，同时用同一个 `sessionRef` 在同一目录续接 CLI。
- 聊天内容不再写入 localStorage；localStorage 只保留别名、自定义标题、启动命令、权限模式和打开/选中状态。
- 原生记录不存在的会话不显示、不能选，不做 localStorage 内容兜底。**BREAKING**：升级后聊天历史的唯一来源是 Claude/Codex 自己的记录，记录被清理则历史不可恢复。
- 全部历史可查看：取消 200 条限制，后端流式解析，前端分批加载更早的消息；单条大输出完整保留，界面默认折叠。
- 粘贴路径：普通文件路径仍作为附件；文件夹、不存在的路径或附件添加失败时，把原文本插入输入框。
- 第一版只扫描默认 Home 和环境变量指定的 Claude/Codex 配置目录，不处理多 profile、Cursor 等其它编辑器的记录。

## Capabilities

### New Capabilities

- `agent-session-history`: 按任务目录发现 Claude/Codex 原生会话记录，解析完整历史，在聊天窗口恢复并续接会话。

### Modified Capabilities

- `agent-chat-sessions`: 聊天内容和恢复来源从 localStorage 改为 Claude/Codex 原生记录；localStorage 只保留会话元数据和打开状态。
- `agent-chat-window`: 增加粘贴路径时的文件/文件夹区分行为。

## Impact

- 后端：`internal/agent` 新增 Claude JSONL 与 Codex rollout 的发现、过滤和解析；`app.go` 新增会话历史列表/读取的 Wails 绑定；恢复仍复用 `ResumeAgentChat`，目录使用 `taskOperationDirectory`。
- 前端：`AgentChatView` 的 `/resume` 对话框接入原生会话列表；`agent-history.ts` 去掉聊天条目存储，只保留元数据；`agent-session-state.ts` 的打开/选中状态保留；`App.tsx` 启动恢复改为按原生记录校验。
- 依赖：可能需要 zstd 解码以支持 Codex `.zst` rollout（当前机器没有此类文件，可在设计中决定是否本期支持）。
- 规格：`agent-chat-sessions` 的“聊天记录保存在本地且会话 ID 可复制”要求需要修改；`agent-chat-window` 的附件要求需要补充粘贴路径行为。
- 兼容性：老的 localStorage 聊天条目不再作为恢复来源；原生记录仍在的会话可以正常恢复，别名等元数据按 `sessionRef` 继续可用。
