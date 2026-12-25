# Tasks

## 1. 授权协议与 pkexec 兼容命令

- [x] 1.1 新增 `internal/privilege` 协议与客户端，定义 Unix socket 请求/响应、环境变量和事件数据，确保事件结构不含密码字段
- [x] 1.2 实现 `pkexec`/`taskai-pkexec` 命令行模式：参数解析、通过本地 socket 请求授权、`sudo -S -v` 认证、`sudo -n` 执行、重试/取消/超时与退出码
- [x] 1.3 在 `main.go` 启动 Wails 前识别授权命令 argv0 并执行命令行模式；补充单元测试覆盖参数解析、授权成功、密码错误重试、取消、无密码 sudo 和密码不进入 stdout/stderr，运行 `go test ./internal/privilege` 通过

## 2. 桌面授权代理与会话环境

- [x] 2.1 在 `internal/desktopapi` 实现 Unix socket 授权代理：令牌校验、会话归属解析、待处理请求管理、超时和取消、事件推送（`task-privilege:requested`/`task-privilege:resolved`）以及 `RespondPrivilegeRequest` 响应方法
- [x] 2.2 为 Agent 进程注入授权环境变量和 `PATH` 垫片：启动时/首次使用时创建 `dataDirectory/bin/pkexec` 与 `taskai-pkexec` 软链接，注入 `TASKAI_PRIVILEGE_SOCKET`/`TASKAI_PRIVILEGE_TOKEN`/`TASKAI_AGENT_SESSION_ID`/`TASKAI_AGENT_KIND`，确保密码不进入 Agent 输入或事件
- [x] 2.3 在远程 RPC 白名单加入 `RespondPrivilegeRequest` 并校验请求归属；关闭应用时清理 socket 和待处理请求；补充后端测试覆盖授权流程、所有者校验、事件不含密码和取消清理，运行 `go test ./internal/desktopapi ./internal/agent` 通过

## 3. PC 端授权对话框

- [x] 3.1 前端新增授权请求与结果事件订阅和 `respondPrivilegeRequest` API，重新生成 Wails 绑定并检查 `frontend/wailsjs/` 变更
- [x] 3.2 在对应 Agent 聊天时间线中新增类似提问框的内嵌密码授权卡片（不使用独立弹窗）：自动切换到发起请求的会话，展示 Agent、任务、会话和命令，密码遮蔽输入、授权/取消按钮，密码仅保存在组件局部状态并在提交/取消后清空，补充前端测试覆盖事件触发、提交、取消、错误和密码不进入聊天状态，运行 `cd frontend && npm test` 通过

## 4. 安卓端授权对话框

- [x] 4.1 安卓端处理 `task-privilege:requested`/`task-privilege:resolved` 事件，维护全局授权请求状态并新增 `RespondPrivilegeRequest` RPC 调用（密码不持久化、不进入聊天记录）
- [x] 4.2 在对应 Agent 聊天时间线内新增内嵌密码授权卡片（不使用独立弹窗）：收到请求自动导航到该会话，展示 Agent、任务、会话和命令、密码遮蔽输入、授权/取消按钮，提交/取消后清空输入；补充安卓单元测试或序列化测试并运行安卓单元测试通过

## 5. 文档与集成验证

- [x] 5.1 新增 `docs/privilege-authorization.md` 说明授权工具使用方式、sudo 要求、安全边界和密码不进入历史/大模型的规则；更新 `docs/remote-access.md` 相关说明
- [x] 5.2 运行 `go test -race ./...`、`cd frontend && npm test && npm run build`、安卓离线单元测试和 `scripts/build-linux.sh`，确认全部通过
