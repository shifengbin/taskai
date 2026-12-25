# Proposal

## Why

代理聊天中的 Agent 或远程安卓用户在需要管理员权限的命令里调用 `pkexec` 时，系统会在 PC 本机弹出 polkit 对话框或直接失败，远程用户无法输入密码；同时密码属于敏感凭证，不能进入代理原生历史、TaskAI 回放或传给大模型。

## What Changes

- 新增 pkexec 兼容的授权命令：TaskAI 在代理进程 PATH 前提供 `pkexec` 和 `taskai-pkexec` 包装命令，支持 `--user`、`--` 等基本 pkexec 选项。
- 新增本机 Unix socket 授权代理：授权命令通过带令牌的本地 socket 向 TaskAI 桌面程序发起请求，TaskAI 将请求推送给拥有该代理会话的客户端（PC 或远程安卓）。
- PC 与安卓端在聊天界面弹出密码授权对话框，用户输入系统登录密码后授权执行；密码只在本次请求内使用，不写入事件、回放、聊天记录、本地存储或日志，也不传入 Agent 进程。
- 授权成功后使用本机 `sudo` 验证密码并以 root 或指定用户执行命令，实时回传命令输出和退出码；密码错误可重试，取消或超时返回失败。
- 更新 agent-chat-sessions、remote-client-protocol 和 android-client 规格，并补充文档与测试。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-sessions`: 增加代理特权命令授权要求，规定授权命令、密码保密、sudo 执行和取消/重试行为。
- `remote-client-protocol`: 增加远程客户端接收和响应特权授权请求的规则，事件只发送给会话所有者，密码不进入事件。
- `android-client`: 增加安卓端在代理聊天界面显示密码授权对话框、输入密码并响应授权的行为。

## Impact

- 后端：新增 `internal/privilege` 协议与命令行工具，`internal/desktopapi` 新增本机授权代理和 RPC，`internal/agent` 注入授权环境变量与 PATH。
- PC 前端：新增全局密码授权对话框与 RPC 调用。
- 安卓端：新增授权事件处理、RPC 调用和密码对话框。
- 仅 Linux 使用 sudo/pkexec 授权；其他平台保持现有行为。不新增外部依赖。
