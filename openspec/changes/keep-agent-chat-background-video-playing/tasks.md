# Tasks

## 1. 播放行为调整

- [x] 1.1 修改 `AgentChatView.tsx` 的背景视频 effect：移除 `session.state`、`session.status` 触发的暂停，只在页面隐藏时暂停、可见时播放；验证：`npm test -- AgentChatView` 通过。
- [x] 1.2 更新测试：代理执行中和等待回答/审批时断言视频保持播放，页面隐藏暂停/恢复、减少动态效果和播放失败回退保持不变；验证：新增用例通过。

## 2. 集成验证

- [x] 2.1 运行 `npm run build`，验证类型检查和构建成功。
- [x] 2.2 运行 `openspec validate keep-agent-chat-background-video-playing --strict`，验证 change 校验通过。

## Workflow follow-up

- 评审通过后归档该 change。
