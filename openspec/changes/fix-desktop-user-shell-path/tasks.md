# Tasks

## 1. 读取用户 Shell PATH

- [x] 1.1 新增交互式 Shell 环境读取，使用开始/结束标记解析 PATH，并设置超时；读取在后台执行，不阻塞窗口创建。
- [x] 1.2 新增 PATH 合并规则：用户 Shell 顺序优先、去重、跳过空项和相对路径。
- [x] 1.3 保留用户目录和常见系统目录作为兜底；Windows 不执行 Unix Shell 配置。
- [x] 1.4 在 `main` 启动时后台补齐 PATH，`app.startup` 等待读取完成或超时后再同步代理菜单，使代理检测和进程启动使用同一 PATH。

## 2. 测试

- [x] 2.1 覆盖 Shell 输出解析、启动输出干扰、缺少标记和缺少 PATH。
- [x] 2.2 覆盖 PATH 合并顺序、去重、空值和相对路径过滤。
- [x] 2.3 覆盖 Shell 读取失败、超时和空结果回退。
- [x] 2.4 覆盖 macOS 和 Linux 的兜底目录。

## 3. 文档与验证

- [x] 3.1 更新 `detected-agent-task-menus` 和 `agent-chat-sessions` 规格。
- [x] 3.2 新增本实施记录。
- [x] 3.3 运行验证：相关 Go 测试（含 race）通过，前端 486 个测试和构建通过，macOS 通用包编译通过。完整 `go test -race ./...` 仍有 `internal/agent`、`internal/lifecycle`、`internal/repositorygit`、`internal/terminal` 的既有环境相关失败，已在未修改的 HEAD 副本上复现。
- [ ] 3.4 使用 Finder 启动新构建的应用，确认 Codex 菜单自动出现并能启动会话。
