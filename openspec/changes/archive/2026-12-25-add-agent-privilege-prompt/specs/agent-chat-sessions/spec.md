# Spec Delta

## ADDED Requirements

### Requirement: Agent 特权命令通过 TaskAI 界面授权

TaskAI MUST 为 Agent 进程提供 pkexec 兼容的授权命令；Agent 调用 `pkexec` 或 `taskai-pkexec` 时，TaskAI MUST 在发起请求的 Agent 会话聊天记录中，以类似提问卡片的内嵌卡片显示密码授权提示（MUST NOT 使用独立弹窗），并标明 Agent 类型、任务和会话信息；如果当前不在该会话，界面 MUST 自动切换到该会话。授权后 MUST 使用本机 `sudo` 以目标用户身份执行命令。内嵌授权卡片 MUST 展示将要执行的命令并支持授权和取消。密码 MUST 只用于本机 sudo 认证，MUST NOT 写入 TaskAI 事件、回放、聊天历史、日志或本地存储，MUST NOT 传给 Agent 进程或大模型。密码错误 MUST 允许重新输入；用户取消、等待超时或 sudo 不可用时 MUST 返回失败并停止执行。

#### Scenario: 授权成功执行命令

- **WHEN** Agent 调用 `pkexec whoami`，用户在授权提示输入正确的系统登录密码
- **THEN** TaskAI 在本机验证密码后以 root 执行命令，命令输出返回给 Agent，命令退出码一致

#### Scenario: 在发起请求的 Agent 会话中显示授权

- **WHEN** 某个 Agent 会话调用特权命令，而用户当前正在查看其他会话或页面
- **THEN** 客户端自动切换到该 Agent 会话的聊天页面，并在聊天时间线中内嵌显示包含 Agent、任务、会话和命令的密码授权卡片

#### Scenario: 密码不进入事件和历史

- **WHEN** 用户通过授权提示提交密码
- **THEN** 密码只通过响应接口传给本机授权进程，不出现在事件数据、回放、Agent 原生聊天记录、TaskAI 日志或本地存储中，也不写入 Agent 进程标准输入

#### Scenario: 密码错误重试

- **WHEN** 用户输入的密码验证失败
- **THEN** 当前授权提示结束，命令发起新的授权提示并显示密码错误信息，用户可重新输入密码

#### Scenario: 取消或超时终止命令

- **WHEN** 用户在授权提示点击取消，或长时间没有响应导致超时
- **THEN** 授权命令返回失败并终止本次执行，不运行目标命令

#### Scenario: 仅限 Agent 会话授权

- **WHEN** 在不是由 TaskAI Agent 会话启动的进程中使用该授权命令
- **THEN** 命令返回明确错误，不弹出授权提示，不执行目标命令

#### Scenario: 无密码 sudo 直接执行

- **WHEN** 本机 sudo 配置允许当前用户无密码执行目标命令
- **THEN** 命令不弹出密码提示，直接通过 sudo 执行并返回结果
