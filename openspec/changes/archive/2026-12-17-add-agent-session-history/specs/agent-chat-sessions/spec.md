# Spec Delta

## MODIFIED Requirements

### Requirement: 聊天记录保存在本地且会话 ID 可复制

系统 MUST 只把会话别名、自定义标题、启动命令、权限模式和打开/选中的会话列表保存在本地 localStorage；MUST NOT 把聊天消息内容写入 localStorage 或任务/设置的持久化数据文件。聊天历史的唯一来源是 Claude/Codex 自己的会话记录。应用重启时，系统 MUST 只恢复原生记录仍存在的会话；记录不存在或无法读取时 MUST 跳过，不列出、不恢复，也不使用本地缓存替代。聊天窗口 MUST 显示当前代理会话 ID（Claude 的 session ID 或 Codex 的线程 ID）并提供复制操作，供用户在终端手动恢复。

#### Scenario: 重启后恢复聊天记录

- **WHEN** 用户关闭并重新启动应用，且退出前打开的会话在 Claude/Codex 的原生记录中仍存在
- **THEN** 任务树下恢复这些代理聊天会话，聊天内容从原生记录读取，并可继续对话

#### Scenario: 原生记录已清理

- **WHEN** 用户关闭应用后删除了某个会话的原生记录，然后重新启动应用
- **THEN** 系统不恢复该会话，也不在 `/resume` 中显示它

#### Scenario: 任务数据不包含聊天记录

- **WHEN** 系统保存任务、设置或会话元数据
- **THEN** 持久化的数据中不包含聊天消息内容

#### Scenario: 复制会话 ID

- **WHEN** 用户打开会话信息
- **THEN** 系统显示当前会话 ID，并允许复制到剪贴板
