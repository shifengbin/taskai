# Design

## Context

动机见 `proposal.md`，行为要求见 `specs/`。

当前任务列表在 `frontend/src/components/TaskTree.tsx`：
- 每个任务在 `[data-task-container]` 内渲染 `.taskai-task-row`，展开时下面跟一个 `<ul className="... pl-3 pr-2">` 渲染终端和代理会话子项；子项是独立 `.taskai-terminal-row`，没有共同的任务组容器或连接线。
- 代理会话子项头像 `AgentCompactAvatar` 为 26px，行高 `min-h-[38px]`；终端子项图标 16px。
- 终端行和代理会话行右侧各渲染一个 `TerminalStatusDot`；任务折叠时任务行右侧也渲染一个聚合状态点。
- `.taskai-task-row` 左侧用任务色内嵌色条；`.taskai-terminal-row` 只有基础边框和选中态。

参考 openbot 侧边栏 `SidebarAgentRow` / `app-shell.css`：
- `.agent-row` 高度 62px、padding 8px、头像 46px，头像高度约占整行 74%；
- 标题 15px/20px，第二行预览 14px/18px；
- 状态不是右侧圆点，而是叠在头像右下角的小徽标（工作中为三个跳动小球，未读为数量胶囊，等待/失败/完成各有图标）。

## Goals / Non-Goals

**Goals:**

- 用任务组容器和左侧任务色连接线明确任务与子项的归属关系。
- 把代理会话/终端子项的头像和行高放大到接近 openbot 的比例，并让终端标题和代理会话标题左边缘对齐。
- 移除所有任务列表状态圆点，用卡片状态色和动画表示状态，同时保留无障碍状态文本。

**Non-Goals:**

- 不改变任务状态迁移、开始反馈闪烁、任务颜色分配、拖动排序的数据逻辑。
- 不改变代理聊天窗口内容和选区操作。
- 不引入新的图标库或外部资源。

## Decisions

### 1. 任务组容器与归属关系

- 在任务 `[data-task-container]` 上增加 `taskai-task-group` 类，并把 `--task-color` CSS 变量挂到任务组容器上（任务行继续继承使用），这样连接线和子项能引用同一个任务色。
- 任务行保持现有 `.taskai-task-row` 类和 60px 高度、拖动/右键/选择处理器不变；子项 `<ul>` 保持在任务组内，增加 `taskai-task-children` 类。
- CSS 在 `.taskai-task-children` 左侧画一条任务色半透明竖线（用 `border-left` 或伪元素），并增加左缩进；任务组之间用 `margin-bottom` 留出更大间距。折叠任务时子项列表不渲染，行为沿用现有 `isExpanded` 条件。
- 保留 `data-task-id`、`data-task-container`、`data-task-selected`、`data-task-start-feedback` 等现有属性和测试定位方式，避免影响拖动排序、生命周期反馈和任务菜单测试。

### 2. 子项比例与头像尺寸

- 代理会话子项：`.taskai-agent-session-row` 类，最小高度 60px，padding `8px 10px`，gap 10px；头像 `AgentCompactAvatar` 尺寸 44px，标题 14px/20px，状态/标签文字 12px/16px，保留 Claude/Codex 标签和双击重命名。
- 终端子项：`.taskai-terminal-row` 固定左侧 44px 图标列，终端图标 20px 居中；行高 46px，标题左边缘与代理会话标题对齐。
- 任务行不变 60px 高，使任务组头和子项视觉节奏一致。
- 精简模式聊天窗口：`AgentChatView.tsx` 的标题栏头像 `size={28}` 并在 `compact-chat.css` 中同步 28px（参考 OpenBot 标题栏小头像比例，头像风格改为 OpenBot plush 风格：柔和色块、毛绒边缘和白色椭圆眼睛）；活动指示器的头像 `size={36}`（含空步骤“思考中”状态）。任务列表、标题栏、活动指示器仍共用同一个 `agent:session.id` 种子。

### 3. 卡片状态色与动画替代圆点

- 从终端行、代理会话行移除 `TerminalStatusDot`，从折叠任务行移除聚合状态点；不改变 `TerminalStatusDot` 组件本身（其他位置可能继续使用）。
- 给终端行和代理会话行增加 `data-status` 属性，值包括 `idle`、`working`、`unread`、`waiting`、`error`。映射规则：
  - 终端：`terminalRealtimeStatus(terminal)`（idle/working/unread/error）
  - 代理会话：working→working，unread→unread，question→waiting，error→error，idle→idle
- 给任务行也增加 `data-status` 表示折叠聚合状态（沿用 `taskDisplayStatus`，question 聚合可映射为 waiting 并在隐藏文本保留“等待回答”）。
- 在 `App.css` 用状态变量统一控制卡片颜色：
  - 默认 `--item-status-color` 为中性边框色；
  - `working`：淡青背景 + 青色边框，叠加轻微呼吸/流光动画；
  - `unread`：淡紫背景 + 紫色边框 + 柔和光晕；
  - `waiting`：紫色或琥珀色边框 + 呼吸动画；
  - `error`：淡红背景 + 红色边框。
- 选中态 `[aria-pressed="true"]` 继续使用主色边框；状态背景色和光晕保留，避免选中后丢失状态。
- 动画只作用于背景/阴影/伪元素，不改变元素尺寸、padding 或布局，避免影响 `task-start-feedback-reveal` / `task-status-transition-feedback` 的“不改变任务尺寸和排序”约束；`prefers-reduced-motion: reduce` 下不播放动画。
- 读取现有 `TaskTree.test.tsx` 对 `.taskai-terminal-row` 样式字符串的断言，按新 CSS 更新或改写为行为断言。

### 4. 无障碍状态保留

- 删除可见圆点后，在终端行、代理会话行、折叠任务行保留带 `role="status"`、`aria-label` 和 `data-status` 的隐藏 `<span className="sr-only">`（或等效隐藏样式），不影响视觉和布局。
- 任务折叠时只在折叠状态渲染聚合状态隐藏文本，展开后改为各子项自己的隐藏状态文本；这样保留读屏信息并让现有状态查询可继续工作（同步更新期望状态值）。

### 5. 测试策略

- `TaskTree.test.tsx` 增加：
  - 任务展开时任务行和子项在同一任务组容器，子项区域带连接线类/缩进类；
  - 折叠任务时子项不渲染；
  - 代理会话头像 44px、终端图标列 44px、行高类符合新样式；
  - 子项和任务行不再渲染状态圆点，改为 `data-status` 和隐藏状态文本；
  - working/unread/waiting/error/idle 的 data-status 映射和减少动态效果样式存在。
- 更新原有用例（包括“任务收起时显示聚合状态点，展开后仅展示终端状态点”和 CSS 字符串断言）。
- `AgentChatView.test.tsx` 更新头像尺寸断言（标题栏 28px、活动指示器 36px）。

## Risks / Trade-offs

- [任务行和子项 DOM 结构变化影响拖动排序、右键菜单、重命名测试] → 保留现有 data 属性和角色，只增加类和包装；逐项回归现有 TaskTree 测试。
- [状态动画影响任务开始反馈闪烁或行尺寸] → 状态动画只改背景/阴影/伪元素，不变尺寸；减少动态效果下关闭。
- [终端和代理会话两类状态值不完全一致（question 没有对应终端状态）] → 使用 waiting 作为状态值，聚合任务状态在隐藏文本中保留原标签。
- [头像放大使任务列表变长] → 任务组和子项间距统一加大，列表继续依赖现有滚动容器，不改变滚动行为。

## Migration Plan

无后端和数据结构迁移；仅前端样式与结构修改，现有任务、终端、会话和任务颜色数据不变。

## Open Questions

无。
