# Design

## Context

新安装数据由 `internal/settings/settings.go` 的 `Default()` 和 `newInstallationLifecycleChains()`、`newInstallationLifecyclePresets()` 生成。已有安装通过 `ApplyPresetMigration` 和 `NormalizeLifecycle` 加载，必须保持现有预设、默认预设选择和迁移版本不变。相关背景见 `proposal.md`。

已有的“默认预设”使用系统创建目录链，“公司框架”使用 iterations-ai 和更新框架仓库链。用户希望新安装默认使用普通 Git 仓库预设，且不依赖本机 openspec 自定义命令。

## Goals / Non-Goals

**Goals:**

- 新安装默认预设为“普通git仓”，开始前和任务更新按普通 Git 项目克隆。
- 新链和新预设使用稳定 ID，可像现有预设一样编辑、复制和删除。
- 已有安装的数据完全不变，不提升预设迁移版本。

**Non-Goals:**

- 不把 openspec 或任何本机自定义命令写入内置数据。
- 不修改公司框架、默认预设和既有仓库更新链的现有定义。
- 不改变任务保存展开后链映射的现有规则。

## Decisions

### 新增独立预设 ID，而不是改写“默认预设”

新增 `preset.lifecycle-preset.git-repository`，显示名称为“普通git仓”。“默认预设”保持原有映射不变。

原因：迁移逻辑按 ID、名称和精确内容识别旧的“默认预设”，改写它会破坏既有迁移判断；用户也可能已经引用“默认预设”。新增 ID 不会和已有数据冲突。曾考虑的替代方案是直接把“默认预设”改成 Git 克隆映射，但这会影响已有安装和迁移识别，放弃。

### 新增独立链 ID，而不是复用系统“创建任务工作目录”链

新增 `preset.lifecycle-chain.git-clone` 和 `preset.lifecycle-chain.git-update` 两条链，预设只引用新链。

原因：系统创建目录链会执行同步目录链接，而且用户可以自由编辑；把它作为新预设的一部分会让预设行为随用户改动而变化。新链只包含稳定系统命令，顺序与用户现有“普通 git 仓”一致：开始前为更新默认分支、创建目录、克隆；任务更新为更新默认分支、克隆。曾考虑直接引用系统创建目录链，但语义和稳定性都不合适。

### 新数据只在新安装路径追加

`DefaultLifecycleChains()` 和 `DefaultLifecyclePresets()` 保持现有内容；两条新链追加在 `newInstallationLifecycleChains()`，新预设追加在 `newInstallationLifecyclePresets()`，`Default()` 的默认预设 ID 改为新预设。

原因：旧数据迁移会复用 `DefaultLifecycleChains()` 和 `DefaultLifecyclePresets()`，如果直接改这两个函数，会把新预设注入已有安装，违反“只影响新安装”的决定。`CurrentPresetVersion` 保持 7，`ApplyPresetMigration` 不增加新步骤。

### 内置链不包含 openspec

openspec 是用户本机的自定义命令，指向本机脚本路径。内置链只引用更新默认分支、创建任务工作目录和 Git 仓库克隆三个系统命令；用户仍可在自己的数据里手工添加 openspec。

## Risks / Trade-offs

- [新安装默认预设变化导致现有测试失败] → 更新 `internal/settings`、`internal/storage` 和前端 `App.test.tsx` 中断言新安装默认预设的用例。
- [用户删除“普通git仓”后默认预设指向空] → 沿用现有删除默认预设时清空默认预设 ID 的规则，不需要额外逻辑。
- [已有安装看不到新预设] → 这是本次明确的范围；已有安装可以手动创建同样的链和预设。
- [链名称与用户自定义链重名] → 预设名称才要求唯一，命令链名称允许重名；新安装不会与已有数据共存，风险只在同一份新数据内，而内置链名称固定且不重复。
