# Agent 管理员授权说明

## 用途

TaskAI 为 Agent 聊天进程提供一个兼容 `pkexec` 用法的授权命令。在 Agent 会话中执行需要管理员权限的命令时，不依赖 PC 本机的 polkit 对话框，而是在拥有该 Agent 会话的 TaskAI 客户端（PC 或安卓 App）中弹出密码输入框；用户输入系统登录密码后，由本机 `sudo` 完成认证并执行命令。

## 使用方式

TaskAI 启动 Agent 进程时会在其 `PATH` 前面加入应用数据目录下的 `bin` 目录，并在其中创建指向 TaskAI 可执行文件的软链接：

- `pkexec`
- `taskai-pkexec`

Agent 在 TaskAI 代理聊天中直接执行即可：

```sh
pkexec apt-get update
pkexec --user root systemctl restart nginx
taskai-pkexec whoami
```

注意：

- 仅通过 `PATH` 查找的 `pkexec` 会被拦截；显式执行 `/usr/bin/pkexec` 仍调用系统原生程序。
- 授权命令只在 TaskAI Agent 会话环境中生效；在普通终端、任务生命周期命令或系统脚本中直接运行会返回明确错误。
- 仅当当前用户具备 `sudo` 权限时才能执行；没有 sudo 权限时返回 `sudo` 的原始错误。
- 如果当前用户已经配置无密码 sudo 或 sudo 凭证仍在有效期内，命令会直接执行，不弹出密码框。

## 交互流程

1. Agent 调用 `pkexec` 或 `taskai-pkexec`。
2. 授权命令通过本机 Unix socket 向 TaskAI 桌面程序发起带令牌的授权请求。
3. TaskAI 根据 `TASKAI_AGENT_SESSION_ID` 找到 Agent 会话及其所有者，并向该客户端发送 `task-privilege:requested` 事件。客户端自动切换到发起请求的 Agent 会话，并在该聊天时间线中显示类似提问框的内嵌密码授权卡片，显示 Agent 类型、任务和会话信息。
4. 用户在弹窗中输入系统登录密码并点击“授权”，或点击“取消”。
5. TaskAI 将本次密码通过本机 socket 仅转发给发起请求的授权命令，并发送 `task-privilege:resolved` 事件关闭弹窗。
6. 授权命令使用 `sudo -S -v`（密码只通过 stdin 传入）验证密码；失败时最多重新弹出三次并提示“密码错误，请重试”。
7. 认证成功后使用 `sudo -n` 执行原命令，标准输入输出和退出码原样返回给 Agent。

## 安全边界

- 密码只存在于客户端弹窗组件局部状态、当前 HTTPS/Wails 请求和本机授权 socket 响应中；不写入 TaskAI 事件数据、事件回放、Agent 原生聊天记录、本地存储或日志。
- 密码不会传给 Agent 进程的标准输入，也不会进入大模型上下文；Agent 只能看到命令的标准输出、错误输出和退出码。
- 本机授权 socket 文件权限为 0600，并校验随机令牌；只有当前用户可以连接。
- 授权事件只发送给请求所属 Agent 会话的所有者，远程响应接口会校验请求属于当前设备。
- 密码框使用遮蔽输入，提交或取消后立即清空；授权卡片只存在于当前聊天界面，不进入聊天历史。
- 本工具不修改系统 `/usr/bin/pkexec`，也不实现 polkit 认证代理。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| 提示“只能在 TaskAI 代理聊天会话中使用该命令” | 确认命令由 TaskAI 代理聊天中的 Agent 执行，不要使用 `/usr/bin/pkexec` 绝对路径 |
| 提示“未找到 sudo 命令” | 确认系统已安装 sudo，或检查 Agent 的 PATH 配置 |
| 一直不弹出密码框 | 确认对应 Agent 会话在 PC 或安卓端保持打开并已登录；超过 5 分钟会超时失败 |
| 提示密码错误并重新弹窗 | 输入当前系统用户的 sudo 密码；最多尝试 3 次 |
| 提示用户不在 sudoers 中 | 当前用户没有 sudo 权限，需要使用有权限的账户登录系统或调整 sudo 配置 |
| 授权后命令没有输出 | 查看 Agent 工具输出；命令的标准输出、错误输出和退出码会原样返回 |
