# Proposal

## Why

TaskAI 的代理聊天已经支持菜单创建会话、`/resume`、`/clear` 等应用级命令，但还缺少 Claude 中常用的 `/btw` 旁问和 `/fork` 复制会话能力。用户希望在不打断主任务、不污染主对话记录的情况下快速追问，并可以把当前对话复制成一个后台会话继续处理另一件事。

## What Changes

- 在代理聊天命令面板增加 `/btw` 和 `/fork` 两个应用级命令。
- `/btw [问题]` 支持 Claude 和 Codex：
  - 主会话空闲或执行中都可以使用，不打断当前回合。
  - Claude：通过 CLI 的 `side_question` 控制请求回答，只基于当前对话上下文，不提供工具权限；再次旁问时携带已有旁问历史。
  - Codex：按原生语义创建临时 fork 旁聊线程并附加边界说明，可读取/搜索文件和只读检查，支持多轮追问，不写入主线程记录。
  - 问题和答案只在聊天区右侧的抽屉面板显示，不写入主对话时间线和主会话记录；面板显示本次应用运行期间的旁问问答历史，答案支持复制；非等待中的旁问支持“在后台确认”，创建带工具权限的 fork 会话并发送问题和已有答案去确认。不带问题的 `/btw` 打开面板查看历史，没有历史时提示用法。
  - 旁问记录只在本次运行期间保留，重启后清空。
- `/fork [指令]` 支持 Claude 和 Codex：
  - 当前会话空闲或执行中都可以使用，复制当前已经落盘的对话内容创建新会话。
  - 新会话和当前会话共用任务工作目录，不创建额外 worktree。
  - 当前会话保持选中不变，新会话在任务树中作为独立会话出现，可后台执行。
  - 带指令时新会话自动发送该指令，并按指令自动生成标题；不带指令时新会话保持空闲等待输入，标题继承当前标题并加“副本”后缀，当前标题为“新会话”时保持“新会话”。
  - 当前会话没有可复制内容时提示先发送消息；创建或发送指令失败时不留下半成品，当前会话不受影响。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-chat-sessions`: 增加 Claude 旁问控制请求、Codex 侧边旁聊线程、Claude/Codex 会话复制、fork 会话创建和失败处理要求。
- `agent-chat-window`: 增加 `/btw` 旁问面板、`/fork` 命令交互、执行中可用命令、fork 会话标题和会话列表行为要求。

## Impact

- `frontend/src/components/AgentChatView.tsx`：命令面板按代理展示 `/btw`、`/fork`，执行中允许这两个应用级命令，新增旁问面板展示问答和复制。
- `frontend/src/App.tsx`：旁问状态（仅内存，按会话保存）、fork 会话创建、自动发送指令、新会话标题和选中关系。
- `internal/agent/claude.go`：`side_question` 控制请求和响应关联、旁问历史传递、fork 会话启动参数。
- `internal/agent/codex.go`：`thread/fork` 创建复制线程并接入新会话，以及 Codex 临时旁聊线程、边界说明和事件隔离。
- `internal/agent/manager.go`、`internal/desktopapi/app.go`：新增旁问和 fork 会话接口及会话生命周期处理。
- `frontend/src/agent-chat.ts`、会话面板/测试：命令和事件处理。
- `openspec/specs/agent-chat-sessions/spec.md`、`openspec/specs/agent-chat-window/spec.md`：同步行为规格。
- 不涉及数据库查询和索引，不涉及其它项目。
