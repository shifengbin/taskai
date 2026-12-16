# Tasks

## 1. 新安装内置数据

- [x] 1.1 在 `internal/settings/settings.go` 新增“普通git仓”预设和两条命令链的稳定 ID 常量，并在 `newInstallationLifecycleChains()` 中追加“git克隆”“普通git更新”两条链；用 `go test ./internal/settings` 验证新安装链数据包含两条新链
- [x] 1.2 在 `newInstallationLifecyclePresets()` 中追加“普通git仓”预设，并把 `Default()` 的默认预设 ID 改为该预设；验证默认预设的 `beforeStart`、`postEnd`、`updateTask` 映射正确
- [x] 1.3 确认两条内置链只引用更新默认分支、创建任务工作目录和 Git 仓库克隆，不包含 openspec 或自定义命令；用 `go test ./internal/settings` 验证链内容

## 2. 既有安装兼容

- [x] 2.1 更新 `internal/settings/settings_test.go` 和 `internal/storage/repository_test.go` 的新安装断言，并在已有设置用例中断言不会补入“普通git仓”、不会改变原默认预设；运行 `go test ./internal/settings ./internal/storage` 验证
- [x] 2.2 确认 `CurrentPresetVersion` 和 `ApplyPresetMigration` 未新增步骤，已有数据加载后预设、默认预设 ID 和命令链保持原样；运行相关测试验证

## 3. 前端新安装预期

- [x] 3.1 更新 `frontend/src/App.test.tsx` 中“新安装默认预设”相关断言为“普通git仓”，并验证开始前、结束后、任务更新的链名称；运行对应前端测试文件验证

## 4. 规格一致性

- [x] 4.1 确认 `openspec/changes/add-git-repository-default-preset/specs/` 下两个增量规格与实现一致；运行 `openspec validate add-git-repository-default-preset` 验证

## 5. 整体验证

- [x] 5.1 运行 `go test -race ./...`，确认 Go 全量测试通过
- [x] 5.2 运行 `cd frontend && npm test && npm run build`，确认前端测试和构建通过
