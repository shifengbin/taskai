# Spec Delta

## ADDED Requirements

### Requirement: 允许调整窗口大小并进入最大化或全屏

系统 MUST 保持窗口可调整大小，并在 macOS 上启用系统标题栏的绿色缩放按钮，使用户可以最大化窗口或进入全屏。系统 MUST NOT 通过禁用调整大小或禁用缩放的方式限制窗口尺寸。窗口最大化状态仍按既有规则跨启动持久化和恢复。

#### Scenario: macOS 绿色按钮可用

- **WHEN** 应用在 macOS 上启动并显示系统标题栏
- **THEN** 绿色缩放按钮处于可用状态，点击后可以最大化窗口或进入全屏

#### Scenario: 其他平台保持可调整大小

- **WHEN** 应用在 Windows 或 Linux 上启动
- **THEN** 窗口保持可调整大小，并沿用各自的系统最大化行为
