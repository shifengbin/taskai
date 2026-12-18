# Proposal

## Why

任务列表中的代理会话头像和行比例偏小，与两行文字不成比例；任务下子项只靠缩进区分归属，任务和子项的从属关系不够明显；子项状态用一个 2px 小圆点表示不够醒目。参考 openbot 侧边栏 bot item 的比例（行高 62px、头像 46px、状态叠加在头像上），需要重做任务列表样式，在放大头像的同时明确每个 item 属于哪个 task，并用卡片本身的状态色和动画替代圆点。

## What Changes

- 任务列表改为任务组结构：每个任务行和它的子项放在同一个任务组容器内，子项向内缩进并用左侧任务色连接线贯穿整组，组与组之间留更大间距；折叠任务时整组子项收起，保留现有展开、选择、拖动排序、右键菜单、重命名和关闭行为。
- 调整代理会话和终端子项的尺寸比例：代理会话 item 行高约 58–60px、头像 44px；终端 item 左侧图标放在同宽 44px 列中居中，保证代理会话和终端的标题左边缘对齐。
- 整个任务列表移除状态圆点（包括子项右侧圆点和任务行折叠时的聚合状态圆点），改为卡片本身展示状态：
  - 工作中：淡青色底色 + 青色边框 + 轻微呼吸/流光动画
  - 未读：淡紫色底色 + 紫色边框 + 柔和光晕
  - 等待回答/审批：紫色或琥珀色边框 + 呼吸动画
  - 异常：淡红色底色 + 红色边框
  - 空闲：普通卡片
- 任务行折叠时用任务卡片本身的边框/光晕/左侧色条表现子项聚合状态（执行中、有未读、等待回答、异常）。
- 保留隐藏的无障碍状态文本供读屏和现有测试使用；系统开启减少动态效果时停止状态动画。
- 精简模式会话标题栏头像缩小到 28px（参考 OpenBot 标题栏小头像比例）并改为 OpenBot plush 风格生成头像，活动指示器头像 32→36px。
- 不在本次范围：任务状态迁移和开始反馈逻辑、任务颜色分配、任务列表滚动行为、代理聊天内容和选区交互。

## Capabilities

### New Capabilities

- `task-tree-display`: 任务列表的任务组归属展示、代理会话/终端子项的比例与头像尺寸、用卡片状态色和动画替代状态圆点的规则。

### Modified Capabilities

- `agent-chat-window`: 更新精简样式代理头像的尺寸比例要求（标题栏头像 28px、活动指示器头像 36px）。

## Impact

- 前端：
  - `frontend/src/components/TaskTree.tsx`（任务组容器、子项结构、移除状态圆点、头像尺寸）
  - `frontend/src/App.css` / `frontend/src/style.css`（任务组、子项卡片状态色与动画）
  - `frontend/src/compact-chat.css`、`frontend/src/components/AgentChatView.tsx`（标题栏和活动指示器头像尺寸）
  - `frontend/src/components/TaskTree.test.tsx`、`frontend/src/components/AgentChatView.test.tsx`（新增/更新布局、状态、比例和无障碍用例）
- 后端：无。
- 规格：新增 `task-tree-display` 规格并更新 `agent-chat-window` 规格。
