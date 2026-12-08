# 桌面启动读取用户 Shell PATH 实施记录

## 问题

从 Finder 或 Dock 启动 TaskAI 时，进程环境只有系统目录：

```text
PATH=/usr/bin:/bin:/usr/sbin:/sbin
```

用户通过 `~/.zshrc` 安装的 Node 和 Codex 位于 `~/.local/node/current/bin`，因此应用检测不到 `codex`。即使手动把 Codex 菜单项的启动命令写成绝对路径，`codex` 文件开头的 `#!/usr/bin/env node` 仍会因为 PATH 中没有 `node` 而启动失败。

## 实现

- 启动时在后台执行用户交互式 Shell，读取配置完成后的 PATH，不阻塞窗口创建。
- Shell 只输出带 `PATH=` 前缀的 PATH；使用开始/结束标记解析，忽略 Shell 配置打印的提示和插件输出，不把其他环境变量写入临时文件。
- 用户 Shell 的目录排在前面，应用原有目录和兜底目录排在后面。
- 代理菜单同步最多等待 6 秒；失败、超时或没有 PATH 时保留原 PATH 和兜底目录。
- Windows 不执行 Unix Shell 配置，继续使用系统命令查找规则。

相关文件：

- `application_path.go`
- `application_path_unix.go`
- `application_path_windows.go`
- `application_path_test.go`
- `application_path_unix_test.go`

## 验证

模拟桌面启动环境读取真实 `/bin/zsh`：

```sh
env -i HOME="$HOME" USER="$USER" SHELL=/bin/zsh \
  PATH=/usr/bin:/bin:/usr/sbin:/sbin TERM=dumb \
  /bin/zsh -i -c "command -v codex; command -v node"
```

输出为：

```text
/Users/frank/.local/node/current/bin/codex
/Users/frank/.local/node/current/bin/node
```

本次相关 Go 测试全部通过。完整项目测试和编译结果记录在任务清单中。
