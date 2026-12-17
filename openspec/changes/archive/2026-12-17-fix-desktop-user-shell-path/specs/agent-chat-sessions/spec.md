# Spec Delta

## MODIFIED Requirements

### Requirement: 聊天会话使用菜单项保存的启动命令

系统 MUST 在创建聊天会话时使用代理聊天菜单项保存的启动命令；菜单项没有启动命令时 MUST 使用代理默认命令（`claude` 或 `codex`）。系统 MUST 使用应用启动时合并后的 PATH 解析启动命令；桌面启动环境缺少用户 Shell 配置的目录时，不得因此误报命令不存在。会话信息 MUST 返回启动命令，聊天历史和打开会话状态 MUST 保存该命令。恢复会话 MUST 使用保存的启动命令。启动命令无法解析或启动失败时 MUST 沿用现有错误处理，不得静默改用其他命令或终端。

#### Scenario: 自建项使用绝对路径启动

- **WHEN** 用户选择启动命令为 `/opt/claude/bin/claude` 的自建 Claude 聊天项
- **THEN** 系统使用该路径启动 Claude 协议进程，并继续按统一事件推送消息和工具调用

#### Scenario: 自动项使用默认命令

- **WHEN** 用户选择没有启动命令的自动 Claude 或 Codex 聊天项
- **THEN** 系统分别使用 `claude` 或 `codex` 作为可执行命令

#### Scenario: 桌面启动后解析默认命令

- **WHEN** 应用由桌面启动器启动，codex 和 node 位于用户 Shell 配置的目录中
- **THEN** 系统使用合并后的 PATH 启动 codex 会话，不显示命令不存在错误

#### Scenario: 恢复使用保存的命令

- **WHEN** 应用重启并恢复一个由自建项创建的聊天会话
- **THEN** 系统使用保存的启动命令恢复该会话，不使用代理默认命令

#### Scenario: 启动命令不存在

- **WHEN** 自建聊天项的启动命令在创建会话时无法解析或执行
- **THEN** 系统把会话标记为异常，显示原始错误和重试入口，不改用默认命令或终端
