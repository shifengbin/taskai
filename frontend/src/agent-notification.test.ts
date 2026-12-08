import {describe, expect, it} from 'vitest'
import {agentSystemNotificationTitle, parseAgentSystemNotification} from './agent-notification'

const taskNotification = `<task-notification>
<task-id>bj4p8b25p</task-id>
<tool-use-id>call_00_xgG8MdVv8BfHbVYCcaPM1043</tool-use-id>
<output-file>/tmp/tasks/bj4p8b25p.output</output-file>
<status>completed</status>
<summary>Background command "Wait for release workflow to complete" completed (exit code 0)</summary>
</task-notification>`

describe('parseAgentSystemNotification', () => {
  it('识别后台任务通知并提取字段', () => {
    const notification = parseAgentSystemNotification(`\n${taskNotification}\n`)
    expect(notification).toMatchObject({
      kind: 'task-notification',
      taskId: 'bj4p8b25p',
      toolUseId: 'call_00_xgG8MdVv8BfHbVYCcaPM1043',
      outputFile: '/tmp/tasks/bj4p8b25p.output',
      status: 'completed',
      summary: 'Background command "Wait for release workflow to complete" completed (exit code 0)',
    })
    expect(notification?.raw.startsWith('<task-notification>')).toBe(true)
    expect(agentSystemNotificationTitle(notification!)).toBe('后台任务通知')
  })

  it('识别 SYSTEM NOTIFICATION 前缀', () => {
    const notification = parseAgentSystemNotification('[SYSTEM NOTIFICATION - NOT USER INPUT]\n<status>stopped</status>')
    expect(notification).toMatchObject({kind: 'system-notification', status: 'stopped'})
    expect(agentSystemNotificationTitle(notification!)).toBe('系统通知')
  })

  it('不识别用户引用的通知文本和普通消息', () => {
    expect(parseAgentSystemNotification(`原文：${taskNotification}\n备注：看看这个任务`)).toBeUndefined()
    expect(parseAgentSystemNotification('普通消息')).toBeUndefined()
    expect(parseAgentSystemNotification('')).toBeUndefined()
  })

  it('缺少可选字段时仍能识别', () => {
    const notification = parseAgentSystemNotification('<task-notification>\n<task-id>t1</task-id>\n</task-notification>')
    expect(notification).toMatchObject({kind: 'task-notification', taskId: 't1'})
    expect(notification?.status).toBeUndefined()
    expect(notification?.summary).toBeUndefined()
  })
})
