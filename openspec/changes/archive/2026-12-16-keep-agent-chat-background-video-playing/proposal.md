# Proposal

## Why

用户希望代理聊天背景视频在对话进行期间也持续循环播放。当前实现会在会话启动、代理执行、等待回答或审批时暂停视频，回合结束回到空闲后才恢复，导致说话过程中背景静止。

## What Changes

- 移除“代理执行期间暂停背景视频”的会话状态限制：启动、执行、等待回答或审批期间都保持循环播放。
- 保留页面隐藏时暂停、恢复可见后继续播放。
- 保留系统“减少动态效果”时不播放，以及视频解码/播放失败时回退默认外观。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `agent-chat-window`: 新增“动态背景视频持续循环播放”的行为要求，替代原先按会话状态暂停的约定。

## Impact

- 仅前端：`frontend/src/components/AgentChatView.tsx` 的播放 effect 和 `AgentChatView.test.tsx` 的播放测试。
- 不修改后端、接口、设置存储或依赖。
- 代理执行期间视频持续解码会占用一部分 CPU/GPU，但本仓库的聊天渲染隔离已经降低了主线程竞争。
