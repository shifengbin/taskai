# Proposal

## Why

TaskAI 当前的远程设置接口把整份 `Settings` 在服务端统一保存，导致颜色方案、Agent 聊天界面样式、终端字体/字号/配色和聊天背景在 PC 与安卓 App 之间互相同步和覆盖。这些设置属于各端自己的显示偏好，不应该由服务端共享；同时网页远程端已经不再支持，只需要保留 PC 桌面端和安卓原生 App。

## What Changes

- 调整远程设置边界：远程 `GetSettings` 不返回 PC 本机的显示外观和聊天背景，远程 `SaveSettings` 保留服务端已有的这些字段，拒绝被远程客户端覆盖；PC 本机设置行为保持不变。
- 移除网页远程端：远程服务不再提供网页前端资源、登录页面和聊天背景媒体服务；前端移除远程模式登录、传输和浏览器适配代码；文档和规格同步为只支持 PC 与安卓 App。
- 安卓端改为本地保存显示外观：颜色方案、Agent 聊天界面样式、终端字体、终端字号和终端配色与已有的本机聊天背景一起保存在安卓本地存储中，不再读写服务端这些字段；首次样式选择也只保存到本机。
- 更新 `remote-client-protocol` 和 `android-client` 规格，明确共享数据与本端外观设置的边界。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `remote-client-protocol`：共享数据与本地界面状态边界增加客户端本地外观和聊天背景；移除网页远程端相关场景；远程设置接口不再传输或覆盖外观设置。
- `android-client`：安卓端显示外观和聊天背景改为本地保存，聊天界面样式首次选择只保存本机，不再读取或修改 PC 端外观设置。

## Impact

- 后端：`internal/remote/`、`internal/desktopapi/remote_rpc.go`、`internal/desktopapi/remote_access.go` 及测试。
- 前端：移除远程客户端入口和远程模式分支，删除相关组件和测试。
- 安卓端：本地外观存储、设置合并与保存逻辑、设置页和首次样式选择流程及测试。
- 文档：`docs/remote-access.md` 更新为 PC 与安卓 App 两种客户端。
- 不修改任务/任务模板等共享持久化数据结构；安卓新增本机偏好字段，PC 设置文件字段保持不变。
