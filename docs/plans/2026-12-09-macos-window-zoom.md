# macOS 窗口最大化与全屏修复记录

## 问题

应用在 macOS 上显示系统标题栏时，绿色缩放按钮呈灰色不可用，无法最大化窗口或进入全屏。

## 原因

Wails 只在应用选项的 `Mac` 字段非空时把 macOS 窗口标记为可缩放：

```go
zoomable = bool2Cint(!frontendOptions.Mac.DisableZoom)
```

项目没有设置 `Mac` 选项，`zoomable` 保持默认的 0，Wails 随后执行：

```objc
NSButton *button = [self.mainWindow standardWindowButton:NSWindowZoomButton];
[button setEnabled: NO];
```

因此绿色按钮被禁用。

## 修改

在应用选项中显式提供默认的 macOS 标题栏配置：

```go
Mac: &mac.Options{TitleBar: mac.TitleBarDefault()},
```

该配置与原有默认标题栏行为一致，只把窗口标记为可缩放，启用绿色按钮。窗口最大化状态仍按 `application-window-behavior` 的既有规则持久化和恢复。

## 验证

- 新增 `TestApplicationOptionsEnableMacZoom`，确认应用选项包含 `Mac` 配置且未禁用缩放。
- 相关 Go 测试通过，macOS 通用包编译通过。
- 用户启动修复后的应用手动验证，确认绿色按钮可用并能进入全屏。
