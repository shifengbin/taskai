# Design

## Context

当前实现集中在两处：

- `frontend/src/agent-thinking-tools.ts` 的 `groupThinkingWithTools` 会把思考后面连续的工具合并进一个条目；带 diff 的文件修改工具也是工具，因此被一起合并。
- `frontend/src/components/AgentChatView.tsx` 的 `ToolExecutionCard` 负责渲染思考/工具合并卡片，`DiffCard` 负责渲染文件修改。`DiffCard` 目前始终展开，标题是“文件修改 + 完整路径 + 增删行数 + 状态”。
- Claude 的 Edit/Write 事件和历史解析只提供 diff，没有 `additions` / `deletions`；Codex 的 file-change 事件两者都有。
- 现有规格要求文件修改显示文件路径和增删行数、完整 diff 折叠，但实现没有折叠，这次一起对齐。

## Goals / Non-Goals

**Goals:**

- 文件修改工具不再并入思考/工具分组，按原顺序独立成卡片。
- 文件变更卡片默认收起，标题显示文件名、绿色新增行数、红色删除行数；展开显示完整路径和 diff。
- Claude 缺失的增删行数从前端 diff 推导；多文件变更显示文件数量。
- 修正思考-only 卡片的底部留白和执行行箭头对齐。

**Non-Goals:**

- 不修改后端事件字段、历史记录格式和数据库。
- 不改变非文件工具的分组顺序和思考合并规则。
- 不拆分 Codex 多文件事件，不新增 `files` 数组字段。
- 不在文件变更失败时自动展开。

## Decisions

### 1. 用分组边界而不是新增条目类型

在 `groupThinkingWithTools` 中把“带非空 diff 的工具”视为分组边界：

```text
if isFileChangeTool(item) -> 单独产生 item 条目，继续扫描
```

思考或工具组扫描到文件修改工具时立即停止，文件修改工具按原位置输出为 `kind: 'item'`，由 `ChatItemView` 根据 `item.diff` 渲染成文件变更卡片。

- 备选：新增 `file-change` 条目类型。否决，`item` 已经能表达单个工具，新增类型只会让分组和渲染分支更多。
- 备选：保留在组内，渲染时把文件卡片放到思考卡片后面。否决，多个工具交错时顺序会错。
- 判定条件只用 `diff` 是否非空：没有 diff 的文件修改工具按规格退回普通工具卡片，因此也不需要参与边界判断。

### 2. 文件变更卡片默认收起

`DiffCard` 增加本地 `expanded` 状态，默认 `false`。标题行是按钮，点击切换：

- 收起：只显示 `[文件变更]`、文件名、`+x`、`-y`、状态和展开箭头。
- 展开：在标题行下增加一行完整路径，再显示 diff 内容。
- 文件名使用 `filePath || title` 的最后一段；完整路径放在展开区域和 `title` 提示里。

- 备选：继续默认展开。否决，用户明确要求默认收起，且和现有工具卡片的行为一致。
- 备选：失败时自动展开。否决，用户要求默认收起，状态文字已经能表达失败。

### 3. 行数从事件字段或 diff 推导

新增前端辅助函数：

```text
diffCounts(diff) -> { additions, deletions }
```

遍历 `diffLines` 的结果，统计 `add` / `del` 行；`diffLines` 已经把 `+++` / `---` 归为 header，不会误算。显示时优先使用 `item.additions` / `item.deletions`，缺失时使用推导值。

- 备选：后端为 Claude 补充 `additions` / `deletions`。否决，实时事件和历史解析都要改，前端推导可以一次覆盖两种来源。
- 局限：推导值来自生成的 diff，和真实的原始文件增删行数在极端情况下可能不同；对展示足够。

### 4. 多文件数量从 diff 头统计

新增辅助函数：

```text
diffFileCount(diff) -> number
```

解析以 `+++ ` 开头的行，去掉可选的 `b/` 前缀，用 `Set` 去重。数量大于 1 时标题显示 `N 个文件`，否则显示文件名。`item.filePath` 只作为单文件时的回退。

- 备选：后端把一次 file-change 拆成多个事件。否决，要改事件模型、历史解析和前后端类型，和本次展示优化的范围不匹配。
- 风险：diff 头格式可能带时间戳或引号；解析失败时回退为 1 个文件，使用 `item.filePath`。

### 5. 思考-only 留白和执行行对齐

- 思考 header 按钮在有工具时只需要 `pt-2`；没有工具时补 `pb-2`，让上下留白一致。条件是 `tools.length === 0`，不用 `!execution`，避免语义依赖。
- 只有工具组的执行行按钮从 `items-end` 改为 `items-center`；思考卡片下方的执行行没有箭头，保持 `items-end` 不变。

- 备选：给箭头单独加 `self-center`。否决，其他行内元素仍可能和箭头不齐，直接改整行对齐更稳定。

## Risks / Trade-offs

- [多文件行数是合计，不是每个文件的明细] → 标题显示 `N 个文件`，明确这是合计；不拆分事件。
- [diff 头解析失败导致文件数量显示错误] → 回退为 1 个文件并使用 `item.filePath`；不影响 diff 内容和行数。
- [从 diff 推导的行数和真实文件统计可能有差异] → 只用于展示；Codex 自带字段时优先使用自带字段。
- [现有 DiffCard 测试默认断言 diff 可见] → 更新测试为先点击标题再断言展开内容。
- [文件修改工具运行中就被拆出，diff 可能不完整] → 卡片显示“执行中”状态，完成后行数和 diff 再更新。
- [思考-only 留白修改只影响没有工具的卡片] → 有工具时保持原有间距，避免回归。

## Migration Plan

- 纯前端改动，不涉及数据迁移。
- 回滚时恢复 `agent-thinking-tools.ts` 和 `AgentChatView.tsx` 即可，后端和存储不受影响。
