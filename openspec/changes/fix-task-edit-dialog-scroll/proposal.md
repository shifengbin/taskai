# Proposal

## Why

任务编辑弹窗当前把整个表单（包括标题和底部取消、保存按钮）放在同一个滚动区域里。用户滚动时会把标题和操作按钮一起滚走，滚动到内容边界后还可能继续传递到底层任务列表，出现空白或失去上下文。需要把滚动限制在表单内容区。

## What Changes

- 新建和编辑任务共用的弹窗改为固定标题和底部操作栏，只有表单内容区纵向滚动。
- 表单内容区使用独立滚动容器，滚动到边界时不把滚动传递给背景任务列表或任务详情。
- 表单内容不足一屏时不出现滚动条，也不出现可滚动的空白区域。
- 保留现有表单字段、校验、取消和保存行为。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `pine-night-run-visual-system`: 新增“任务编辑弹窗仅在内容区滚动”的行为要求。

## Impact

- `frontend/src/App.tsx`：调整新建/编辑任务弹窗的内容结构和滚动容器。
- `frontend/src/components/ui/dialog.tsx`：如需要，为内容区滚动提供可复用的布局类或属性。
- `frontend/src/App.test.tsx`：更新长任务表单滚动测试，并补充内容不足一屏和滚动边界的断言。
- `openspec/specs/pine-night-run-visual-system/spec.md`：同步行为规格。
- 不修改 Go 后端、任务保存接口或数据库。
