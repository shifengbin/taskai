# Proposal

## Why

从 macOS Finder 或 Dock 启动 TaskAI 时，应用进程只继承系统目录，例如 `/usr/bin:/bin:/usr/sbin:/sbin`。通过 npm、nvm、Homebrew 或用户 Shell 配置安装的 `codex`、`node` 和 `claude` 不在这些目录中，导致应用检测不到已安装的代理，或者检测到绝对路径后仍因找不到 `node` 而启动失败。

## What Changes

- 应用启动时在后台读取用户交互式 Shell 的 PATH，并合并到自身 PATH。
- 用户 Shell 的目录保持原有顺序，并优先于桌面启动环境补充的目录。
- 代理菜单同步等待后台读取完成；读取设置超时，失败或超时后保留原 PATH，继续启动应用。
- 保留 `~/.local/bin`、`~/bin`、`/usr/local/bin` 和 `/opt/homebrew/bin` 作为兜底目录。
- Windows 保持系统命令查找规则，不执行 Unix Shell 配置。
- 代理检测、聊天会话启动和终端命令都使用合并后的 PATH。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `detected-agent-task-menus`：启动检测前读取用户 Shell PATH，并增加读取失败回退规则。
- `agent-chat-sessions`：启动代理会话时使用合并后的 PATH 解析默认命令。

## Impact

- 后端：新增 Shell 环境读取和 PATH 合并逻辑，`main` 启动时执行一次。
- 前端：无接口和界面变化。
- 兼容性：不修改任务、设置或聊天记录的数据格式；Windows 行为保持不变。
- 风险：用户 Shell 配置执行时间过长时会等待最多 5 秒；超时后自动回退，不阻塞应用启动。
