# Spec Delta

## MODIFIED Requirements

### Requirement: 应用启动时跨平台检测代理命令

系统 MUST 在每次应用启动并读取持久化设置后，分别按当前操作系统的可执行命令查找规则检测 `codex` 和 `claude`。在 macOS 和 Linux 上，如果应用由桌面启动器启动，系统 MUST 读取用户交互式 Shell 的 PATH，并把其中的目录合并到应用 PATH；用户 Shell 的目录 MUST 保持原有顺序，并优先于桌面启动环境补充的目录。读取 Shell 配置 MUST 有超时，读取失败、超时或输出缺少 PATH 时 MUST 保留桌面启动 PATH 并继续启动，不得阻止应用启动。代理菜单同步 MUST 等待 PATH 读取完成或等待超时后再执行；PATH 读取 MUST NOT 阻塞应用窗口创建。Windows MUST 使用系统命令查找规则，不执行 Unix Shell 配置。Linux、macOS 与 Windows MUST 使用相同的候选命令和菜单补充语义；Windows 检测 MUST 接受系统命令查找规则解析出的 `.exe`、`.cmd` 等可执行命令形式。单个命令未找到或检测失败 MUST 仅将该命令视为不可用，不得阻止应用启动或影响另一个命令的检测。

#### Scenario: 桌面启动后找到 Shell 安装的命令

- **WHEN** 应用由 macOS 或 Linux 桌面启动器启动，当前 PATH 只有系统目录，而用户 Shell 配置把 codex 和 node 所在目录加入 PATH
- **THEN** 系统读取该 Shell 的 PATH，在其中找到 codex，并按自动检测规则补充 Codex 任务菜单

#### Scenario: 读取 Shell 配置失败

- **WHEN** 用户 Shell 启动失败、超时或没有返回 PATH
- **THEN** 系统保留桌面启动时的 PATH 继续启动，不阻塞应用，也不影响另一个代理命令的检测
