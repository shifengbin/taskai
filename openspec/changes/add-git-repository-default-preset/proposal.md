# Proposal

## Why

新下载安装默认使用“公司框架”预设，会先克隆 iterations-ai 仓库并生成清单，对普通 Git 仓库任务来说步骤过多。用户希望新安装后默认就能按任务选中的 Git 项目完成克隆，且不依赖本机是否存在 openspec 自定义命令。

## What Changes

- 新安装的默认生命周期预设从“公司框架”改为新增的“普通git仓”。
- 新增内置命令链“git克隆”，仅适用于 `beforeStart`，依次执行：更新默认分支、创建任务工作目录、Git 仓库克隆。
- 新增内置命令链“普通git更新”，仅适用于 `updateTask`，依次执行：更新默认分支、Git 仓库克隆。
- 新增内置预设“普通git仓”：`beforeStart` 使用“git克隆”，`postEnd` 使用“删除任务工作目录”，`updateTask` 使用“普通git更新”。
- 内置链不包含 openspec 自定义命令；openspec 属于用户本机自定义配置，不进入内置数据。
- 保留“默认预设”和“公司框架”，它们仍可被手动选择。
- 只影响新安装：已有持久化设置不补入新预设或新链，不提升预设迁移版本。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-lifecycle-command-chains`: 新安装默认预设从“公司框架”改为“普通git仓”，并说明该预设的钩子映射。
- `default-branch-lifecycle-presets`: 新增普通 Git 仓库开始前命令链和任务更新命令链的固定命令顺序。

## Impact

- `internal/settings/settings.go`：新增内置链和预设的稳定 ID、默认链定义、新安装预设列表，以及新安装默认预设选择。
- `internal/settings/settings_test.go`、`internal/storage/repository_test.go`：更新新安装默认数据的断言。
- `frontend/src/App.test.tsx`：更新“新安装默认预设”相关断言。
- `openspec/specs/task-lifecycle-command-chains/spec.md`、`openspec/specs/default-branch-lifecycle-presets/spec.md`：同步行为规格。
- 不修改已有安装的数据迁移逻辑，不新增数据库查询或索引。
