# Tasks

## 1. 后端：原生会话发现与解析

- [x] 1.1 新增历史数据类型和目录规范化工具：`ExternalSessionSummary`、`HistoryPage`、`AttachmentPathCheck`，以及解析符号链接、清理路径、Windows 大小写不敏感的目录比较。验证：单元测试覆盖同一目录的符号链接、相对路径和大小写写法。
- [x] 1.2 实现 Claude 会话发现：按任务操作目录计算项目文件夹名，列出该目录下的 `.jsonl`，读取 `sessionRef`、标题、最后活动时间；没有记录时返回空列表。验证：fixture 测试覆盖同目录列出、不同目录不列出、标题优先级和空目录。
- [x] 1.3 实现 Codex 会话发现：扫描 `sessions/` 和 `archived_sessions/`，读取 `session_meta.cwd` 过滤目录，按 thread ID 分组并合并多个 rollout。验证：fixture 测试覆盖同目录、不同目录、多 rollout 合并和坏行跳过。
- [x] 1.4 实现 Claude 历史解析：`user`/`assistant` 文本、`thinking`、`tool_use`、`tool_result`，跳过 `isSidechain`/`isMeta`，处理标题和没有结果的工具。验证：fixture 测试断言条目顺序、工具成功/失败状态和中断标记。
- [x] 1.5 实现 Codex 历史解析：`response_item` 的消息、`reasoning`、`function_call`/`custom_tool_call` 及其输出，跳过 `developer` 和内部事件，合并同一 thread 的 rollout。验证：fixture 测试断言消息、思考、工具和输出条目。
- [x] 1.6 实现分页和缓存：按条目序号返回一页（默认 100 条），提供 `nextCursor`/`hasMore`，按文件大小和修改时间失效缓存，会话关闭时释放。验证：单元测试覆盖首页、加载更早、缓存命中和文件变化后的失效。
- [x] 1.7 新增 Wails 绑定 `ListAgentSessionHistory`、`ReadAgentSessionHistory`、`CheckAgentAttachmentPaths`，运行 `wails generate module`，同步 `api.ts` 和前端类型。验证：绑定生成成功，`cd frontend && npm run build` 类型检查通过。

## 2. 前端：历史列表与恢复

- [x] 2.1 扩展 `/resume` 对话框：打开时请求原生会话列表，显示加载、空列表和错误状态；合并 TaskAI 别名，排除已经打开的会话，按最后活动时间排序。验证：AgentChatView 组件测试覆盖列表展示、去重、别名和空状态。
- [x] 2.2 恢复外部会话：读取第一页历史后调用 `resumeAgentChat`，成功时创建会话记录并填充时间线；失败时显示原始错误和只读历史预览，提供重试。验证：App 测试用 mock 绑定覆盖成功、恢复失败和重试。
- [x] 2.3 分批加载更早消息：增加“加载更早”入口，把更早的条目插到时间线顶部并保持当前滚动位置。验证：组件测试覆盖分页请求、条目追加和滚动位置。
- [x] 2.4 改造启动恢复：对打开状态中的每个会话先校验原生记录是否存在，缺失时跳过并移出打开状态，存在时读取第一页恢复。验证：App 启动恢复测试覆盖记录存在、缺失和读取失败。
- [x] 2.5 瘦身 localStorage 元数据：`AgentHistoryRecord` 不再写入 `items`，保留别名、标题、启动命令、权限模式和更新时间；打开/选中状态保持不变；旧 `items` 保留但不再读取。验证：存储单元测试和 App 回归测试。

## 3. 前端：粘贴路径修复

- [x] 3.1 实现后端路径检查绑定：返回每个路径是普通文件、文件夹还是不存在，并返回文件大小。验证：单元测试覆盖文件、文件夹、不存在路径和符号链接。
- [x] 3.2 改造粘贴处理：普通文件路径作为附件；文件夹和不存在的路径把原文本插入输入框且不显示附件错误；普通文件附件失败时保留错误并插入文本；多路径分别处理。验证：组件测试覆盖文件、文件夹、不存在、超限文件和混合多路径。
- [x] 3.3 回归确认：粘贴文件夹路径不再出现“附件不是普通文件”错误，原有粘贴文本和添加附件行为不受影响。验证：相关组件测试全部通过。

## 4. 集成验证

- [x] 4.1 运行完整验证：`go test -race ./...`、`cd frontend && npm test && npm run build`、`PATH=$HOME/go/bin:$PATH ./scripts/build-linux.sh`，修复所有失败。验证：三组命令全部成功。
- [ ] 4.2 使用真实会话手动验证：在任务目录用 CLI 启动 Claude/Codex 会话，在 `/resume` 中看到并恢复，继续对话；重启应用后仍可恢复；删除原生记录后会话不再出现；粘贴文件夹路径得到文本，粘贴文件得到附件。验证：逐项记录结果。
- [x] 4.3 归档前检查：主规格与实现一致，`openspec validate add-agent-session-history --strict` 通过；同时把归档老变更时遗留的 `detected-agent-task-menus` Purpose 更新为当前代理聊天菜单行为。

## Workflow follow-up

- 完成实现和手动验证后归档本变更。
- 后续版本清理旧的 localStorage 聊天条目。
- 后续评估 Codex `.zst` rollout、Claude fork 会话去重和多配置目录支持。
