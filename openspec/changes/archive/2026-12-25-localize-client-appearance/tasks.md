# Tasks

## 1. 远程设置边界

- [x] 1.1 在远程 RPC 入口过滤显示外观和聊天背景：`GetSettings` 返回默认外观，`SaveSettings` 保留服务端现有外观和聊天背景，同时保持远程访问管理字段拒绝规则
- [x] 1.2 补充远程设置测试，覆盖读取不暴露 PC 外观、保存不改 PC 外观和聊天背景、仍可保存共享设置以及远程访问字段仍被拒绝，运行 `go test ./internal/desktopapi -run 'TestRemote'` 通过

## 2. 移除网页远程端

- [x] 2.1 移除远程服务网页前端和聊天背景媒体托管：删除 `Assets`/`MediaHandler`、静态资源注入处理器和远程背景媒体路由，保留鉴权、RPC 和 WebSocket；补充或调整测试确认根路径与背景媒体路径不再提供网页资源
- [x] 2.2 移除前端远程客户端入口和分支：删除 `RemoteGate`、`transport`、远程 API 调用、远程登录/登出界面和服务器目录选择器，改为只调用 Wails 绑定，并更新受影响的测试
- [x] 2.3 更新 `docs/remote-access.md`，说明远程访问只支持安卓原生 App，不再提供网页远程页面，并调整相关的背景和使用说明
- [x] 2.4 运行 `go test ./internal/remote ./internal/desktopapi` 和 `cd frontend && npm test`，确认移除网页远程端后测试通过

## 3. 安卓端本地外观

- [x] 3.1 在安卓本机存储增加 `LocalAppearance`（颜色方案、聊天界面样式、终端字体、字号、配色），提供归一化、从设置提取和合并本机外观的辅助函数；补充 `SettingsUtilsTest` 覆盖默认值、非法值和合并结果，运行安卓单元测试通过
- [x] 3.2 改造 `TaskAIViewModel` 的服务端设置读取/保存流程：启动、刷新和保存成功后合并本机外观；保存设置时先写本机外观再提交共享设置；首次聊天样式选择只保存本机，不调用远程 `SaveSettings`
- [x] 3.3 确认安卓设置页和聊天/终端页面使用合并后的外观与本机背景，保存操作不会修改服务端外观或聊天背景；补充或调整安卓测试并运行安卓单元测试通过

## 4. 集成验证

- [x] 4.1 运行 `go test -race ./...`，确认后端全量测试通过
- [x] 4.2 运行 `cd frontend && npm test && npm run build`，确认前端测试和生产构建通过
- [x] 4.3 使用 `scripts/build-linux.sh` 完成一次编译，并按项目现有安卓构建脚本验证安卓端能完成离线单元测试或构建

## Workflow follow-up

- 满足评审要求后归档本次 OpenSpec 变更。
