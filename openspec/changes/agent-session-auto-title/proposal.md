# Proposal

## Why

当前聊天会话标题直接把第一条用户消息截断到 40 字，用户发送长句或先做背景说明时，标题不能反映真正想做的事情。Claude 和 Codex 本身都有生成任务标题的能力，但 TaskAI 没有触发或读取；旧版保存在本地的第一条消息标题还会覆盖原生标题。需要改为由用户设置标题优先，未设置时使用 Claude/Codex 自己生成的标题。

## What Changes

- 会话标题显示优先级改为：用户手动设置的标题（alias）> Claude/Codex 自己生成的标题 > 中性的未命名占位（“新会话”）。
- 用户手动设置的标题仍然只保存在 TaskAI 本地，不写回 Claude/Codex 会话记录；清空手动标题后回退到自动标题，如果自动标题尚未生成，继续显示占位。
- 无论用户是否已设置手动标题，会话自动标题都照常生成并保存，只是显示时手动标题优先。
- 每个新会话在发送首条用户消息后触发一次自动标题生成，成功后固定；返回空、超时、报错或没有标题时保留中性占位，自动重试有限次数，并在后续回合结束时继续重试，直到成功。
- Claude 会话：优先采用会话记录里已有的 `ai-title` / `custom-title`；没有时通过 CLI 的 `generate_session_title` 控制请求让 Claude 自己生成标题，并使用 `persist` 写入 Claude 会话记录。
- Codex 会话：优先采用已有线程名或 `session_index.jsonl` 的 `thread_name`；没有时按 Codex 终端界面的做法，通过临时隐藏线程和结构化输出让 Codex 模型生成标题，再调用 `thread/name/set` 写回原线程，并处理 `thread/name/updated` 通知。
- 标题生成异步执行，不阻塞用户消息和代理回合；标题更新通过统一代理事件推送给前端。
- Codex 历史会话列表补充读取原生线程名，Claude 历史列表继续使用现有标题读取逻辑。
- localStorage 中旧版本保存的第一条消息标题不再作为会话标题显示，也不压过原生标题或后续生成的自动标题。
- 自动标题只生成一次，不随后续每个回合重新生成；用户需要改名时使用手动重命名。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-chat-sessions`: 增加 Claude/Codex 会话自动标题生成、已有原生标题读取、标题事件推送和失败重试要求。
- `agent-chat-window`: 调整会话标题显示优先级、手动标题清空后的回退、旧本地标题占位处理和历史列表标题展示。

## Impact

- `internal/agent/`：Claude 控制请求与响应处理、Codex 线程名读取/通知/设置与临时标题生成线程、统一标题事件。
- `internal/desktopapi/`：沿用现有代理事件通道透传标题更新事件，必要时在会话信息中带回已有标题。
- `frontend/src/App.tsx`、`frontend/src/agent-chat.ts`、`frontend/src/agent-session-state.ts`、`frontend/src/agent-history.ts`、会话列表和聊天窗口组件：标题优先级、占位与更新、本地元数据保存和恢复、手动标题清空回退。
- `openspec/specs/agent-chat-sessions/spec.md`、`openspec/specs/agent-chat-window/spec.md`：同步行为规格。
- 不涉及数据库、任务/设置持久化文件结构和其它项目。
