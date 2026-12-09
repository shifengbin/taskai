# Proposal

## Why

macOS 上窗口的绿色缩放按钮被禁用，用户无法最大化窗口或进入全屏。原因是 Wails 只有在应用选项的 `Mac` 字段非空时才启用 macOS 窗口缩放，而项目没有设置该字段。

## What Changes

- 在应用选项中提供默认的 macOS 标题栏配置，启用绿色缩放按钮。
- 保持原有标题栏外观、窗口尺寸、最大化状态持久化和其他平台行为不变。
- 新增回归测试，防止再次遗漏 `Mac` 配置导致缩放按钮被禁用。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `application-window-behavior`：增加窗口可调整大小、macOS 绿色缩放按钮可用的要求。

## Impact

- 后端：仅修改 Wails 应用选项。
- 前端：无变化。
- 兼容性：不修改任务、设置或窗口持久化格式；Windows 与 Linux 行为不变。
