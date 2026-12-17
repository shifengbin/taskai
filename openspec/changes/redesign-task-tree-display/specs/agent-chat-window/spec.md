# Spec Delta

## ADDED Requirements

### Requirement: 精简样式代理头像尺寸比例

样式为 compact 时，会话标题栏代理头像 MUST 为 28px，代理活动指示器头像 MUST 为 36px；两处头像 MUST 保持与任务列表代理会话条目相同的 OpenBot plush 风格生成头像，并与标题、状态文字比例协调。

#### Scenario: 标题栏头像尺寸

- **WHEN** 样式为 compact 时打开聊天会话
- **THEN** 标题栏显示 28px 的 OpenBot plush 风格生成代理头像

#### Scenario: 活动指示器头像尺寸

- **WHEN** 样式为 compact 时代理正在思考或执行
- **THEN** 活动指示器显示 36px 的生成代理头像
