import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {AgentChatView} from './AgentChatView'
import {createAgentChatState, createAgentSessionRecord, type AgentChatItem, type AgentChatState, type AgentSessionRecord, type QueuedAgentMessage} from '../agent-chat'

const runtime = vi.hoisted(() => ({
  ClipboardGetText: vi.fn().mockResolvedValue(''),
  ClipboardSetText: vi.fn().mockResolvedValue(true),
  BrowserOpenURL: vi.fn(),
  OnFileDrop: vi.fn(),
  OnFileDropOff: vi.fn(),
}))

vi.mock('../../wailsjs/runtime/runtime', () => runtime)

afterEach(() => {
  cleanup()
  runtime.ClipboardGetText.mockReset()
  runtime.ClipboardGetText.mockResolvedValue('')
})

function session(overrides: Partial<AgentSessionRecord> = {}): AgentSessionRecord {
  return {
    ...createAgentSessionRecord({
      id: 'session-1', taskId: 'task-1', agent: 'claude', state: 'idle', mode: 'bypass',
      commands: [{name: 'compact', kind: 'command', description: '压缩上下文'}],
      skills: [{name: 'my-skill', description: '测试技能', path: '/tmp/skill'}],
    }),
    ...overrides,
  }
}

function chatState(items: AgentChatItem[] = []): AgentChatState {
  return {...createAgentChatState(), items}
}

function renderView(overrides: {
  session?: AgentSessionRecord
  chat?: AgentChatState
  queuedMessages?: QueuedAgentMessage[]
  onSend?: ReturnType<typeof vi.fn>
  onQueue?: ReturnType<typeof vi.fn>
  onEditQueued?: ReturnType<typeof vi.fn>
  onRemoveQueued?: ReturnType<typeof vi.fn>
  onSteerQueued?: ReturnType<typeof vi.fn>
  onRespondApproval?: ReturnType<typeof vi.fn>
  onAnswerQuestion?: ReturnType<typeof vi.fn>
  onSelectAttachments?: ReturnType<typeof vi.fn>
  onAddAttachmentPaths?: ReturnType<typeof vi.fn>
  onAddAttachmentData?: ReturnType<typeof vi.fn>
  onRemoveAttachment?: ReturnType<typeof vi.fn>
  notes?: Array<{original: string; note: string}>
  onSetModel?: ReturnType<typeof vi.fn>
  histories?: Array<{taskId: string; agent: 'claude' | 'codex'; sessionRef: string; title?: string; mode: 'bypass' | 'approval'; updatedAt: number; items: never[]}>
  onRestoreHistory?: ReturnType<typeof vi.fn>
  onClearChat?: ReturnType<typeof vi.fn>
  onRetryLastMessage?: ReturnType<typeof vi.fn>
} = {}) {
  const onSend = overrides.onSend ?? vi.fn()
  const onQueue = overrides.onQueue ?? vi.fn()
  const onEditQueued = overrides.onEditQueued ?? vi.fn()
  const onRemoveQueued = overrides.onRemoveQueued ?? vi.fn()
  const onSteerQueued = overrides.onSteerQueued ?? vi.fn()
  const onRespondApproval = overrides.onRespondApproval ?? vi.fn()
  const onAnswerQuestion = overrides.onAnswerQuestion ?? vi.fn()
  const onSelectAttachments = overrides.onSelectAttachments ?? vi.fn().mockResolvedValue([])
  const onAddAttachmentPaths = overrides.onAddAttachmentPaths ?? vi.fn().mockResolvedValue([])
  const onAddAttachmentData = overrides.onAddAttachmentData ?? vi.fn().mockResolvedValue([])
  const onRemoveAttachment = overrides.onRemoveAttachment ?? vi.fn()
  const onSetModel = overrides.onSetModel ?? vi.fn()
  const onRestoreHistory = overrides.onRestoreHistory ?? vi.fn()
  const onClearChat = overrides.onClearChat ?? vi.fn()
  const onRetryLastMessage = overrides.onRetryLastMessage ?? vi.fn()
  render(
    <AgentChatView
      session={overrides.session ?? session()}
      chat={overrides.chat ?? chatState()}
      queuedMessages={overrides.queuedMessages ?? []}
      onSend={onSend}
      onQueue={onQueue}
      onEditQueued={onEditQueued}
      onRemoveQueued={onRemoveQueued}
      onSteerQueued={onSteerQueued}
      onStop={vi.fn()}
      onNewSession={vi.fn()}
      onClose={vi.fn()}
      onSetMode={vi.fn()}
      onRespondApproval={onRespondApproval}
      onAnswerQuestion={onAnswerQuestion}
      onSelectAttachments={onSelectAttachments}
      onAddAttachmentPaths={onAddAttachmentPaths}
      onAddAttachmentData={onAddAttachmentData}
      onRemoveAttachment={onRemoveAttachment}
      onCompact={vi.fn()}
      onSetModel={onSetModel}
      histories={overrides.histories ?? []}
      onRestoreHistory={onRestoreHistory}
      onClearChat={onClearChat}
      onRetryLastMessage={onRetryLastMessage}
      notes={overrides.notes ?? []}
    />,
  )
  return {onSend, onQueue, onEditQueued, onRemoveQueued, onSteerQueued, onRespondApproval, onAnswerQuestion, onSelectAttachments, onAddAttachmentPaths, onAddAttachmentData, onRemoveAttachment, onSetModel, onRestoreHistory, onClearChat, onRetryLastMessage}
}

describe('AgentChatView', () => {
  it('renders user messages and assistant Markdown', () => {
    renderView({
      chat: chatState([
        {id: 'u1', kind: 'user', text: '你好'},
        {id: 'a1', kind: 'assistant', text: '# 标题\n\n- 项目一'},
      ]),
    })
    expect(screen.getByText('你好')).toBeInTheDocument()
    expect(screen.getByRole('heading', {name: '标题'})).toBeInTheDocument()
    expect(screen.getByText('项目一')).toBeInTheDocument()
  })

  it('sends on Enter and does not send on Shift+Enter', async () => {
    const user = userEvent.setup()
    const {onSend} = renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '第一行')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(onSend).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledWith([{type: 'text', text: '第一行'}], '第一行', [])
  })

  it('does not send while the input method is composing', async () => {
    const user = userEvent.setup()
    const {onSend} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '你好')
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input)
    fireEvent.keyDown(input, {key: 'Enter', code: 'Enter'})
    expect(onSend).toHaveBeenCalled()
  })

  it('queues the message instead of sending while the agent is working', async () => {
    const user = userEvent.setup()
    const {onSend, onQueue} = renderView({session: session({state: 'working'})})
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '补充一条要求')
    await user.keyboard('{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).toHaveBeenCalledWith([{type: 'text', text: '补充一条要求'}], '补充一条要求', [])
    expect(input.value).toBe('')
  })

  it('queues a structured Codex skill while the agent is working', async () => {
    const user = userEvent.setup()
    const {onQueue} = renderView({session: session({agent: 'codex', state: 'working'})})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/my-skill 参数')
    await user.keyboard('{Enter}')
    expect(onQueue).toHaveBeenCalledWith(
      [{type: 'skill', name: 'my-skill', path: '/tmp/skill'}, {type: 'text', text: '参数'}],
      '/my-skill 参数',
      [],
    )
  })

  it('does not queue application commands while the agent is working', async () => {
    const user = userEvent.setup()
    const {onSend, onQueue} = renderView({session: session({state: 'working'})})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/clear ')
    await user.keyboard('{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).not.toHaveBeenCalled()
  })

  it('shows queued messages with edit, delete and immediate send actions', async () => {
    const user = userEvent.setup()
    const {onEditQueued, onRemoveQueued, onSteerQueued} = renderView({
      session: session({state: 'working'}),
      queuedMessages: [{id: 'q1', text: '排队一', parts: [{type: 'text', text: '排队一'}], attachments: []}],
    })
    expect(screen.getByTestId('agent-message-queue')).toHaveTextContent('待发送队列（1）')
    expect(screen.getByLabelText('加入队列')).toBeInTheDocument()
    expect(screen.getByLabelText('停止代理回合')).toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '立即发送排队消息 排队一'}))
    expect(onSteerQueued).toHaveBeenCalledWith('q1')

    await user.click(screen.getByRole('button', {name: '删除排队消息 排队一'}))
    expect(onRemoveQueued).toHaveBeenCalledWith('q1')

    await user.click(screen.getByRole('button', {name: '编辑排队消息 排队一'}))
    const editor = screen.getByLabelText('编辑排队消息')
    await user.clear(editor)
    await user.type(editor, '排队一改')
    await user.click(screen.getByRole('button', {name: '保存'}))
    expect(onEditQueued).toHaveBeenCalledWith('q1', '排队一改')
  })

  it('opens the command palette only for a slash command', async () => {
    const user = userEvent.setup()
    renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/')
    expect(screen.getByTestId('agent-command-palette')).toBeInTheDocument()
    await user.clear(input)
    await user.type(input, '/usr/bin')
    expect(screen.queryByTestId('agent-command-palette')).not.toBeInTheDocument()
  })

  it('selects a command from the palette', async () => {
    const user = userEvent.setup()
    renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '/')
    await user.click(screen.getByText('/compact'))
    expect(input.value).toBe('/compact ')
  })

  it('sends a structured skill input for Codex', async () => {
    const user = userEvent.setup()
    const {onSend} = renderView({session: session({agent: 'codex'})})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/my-skill 参数')
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledWith(
      [{type: 'skill', name: 'my-skill', path: '/tmp/skill'}, {type: 'text', text: '参数'}],
      '/my-skill 参数',
      [],
    )
  })

  it('shows approval actions and reports the decision', () => {
    const {onRespondApproval} = renderView({
      chat: chatState([{
        id: 'a1', kind: 'approval',
        request: {requestId: 'a1', kind: 'tool', title: 'Bash', description: 'ls', options: []},
      }]),
    })
    fireEvent.click(screen.getByText('允许一次'))
    expect(onRespondApproval).toHaveBeenCalledWith('a1', 'allow-once')
  })

  it('renders a question card and submits the selected answer', () => {
    const {onAnswerQuestion} = renderView({
      chat: chatState([{
        id: 'q1', kind: 'question',
        questions: [{
          id: '今天天气如何？', header: '天气', question: '今天天气如何？',
          options: ['晴天', '雨天'], optionDescriptions: ['现在是晴天', '现在是雨天'],
        }],
      }]),
    })
    expect(screen.getByText('需要你的回答')).toBeInTheDocument()
    fireEvent.click(screen.getByText('晴天'))
    fireEvent.click(screen.getByText('提交回答'))
    expect(onAnswerQuestion).toHaveBeenCalledWith('q1', [{questionId: '今天天气如何？', answers: ['晴天']}])
  })

  it('shows failed tool output by default and hides successful output until expanded', () => {
    renderView({
      chat: chatState([
        {id: 't1', kind: 'tool', name: 'command', title: 'false', status: 'error', output: '失败输出'},
      ]),
    })
    expect(screen.getByText('失败输出')).toBeInTheDocument()

    renderView({
      chat: chatState([
        {id: 't2', kind: 'tool', name: 'command', title: 'true', status: 'success', output: '成功输出'},
      ]),
    })
    expect(screen.queryByText('成功输出')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('true'))
    expect(screen.getByText('成功输出')).toBeInTheDocument()
  })

  it('shows the command inline in the tool header and the skill name for skill calls', () => {
    renderView({
      chat: chatState([
        {id: 't1', kind: 'tool', name: 'Bash', title: 'npm install', status: 'success'},
        {id: 't2', kind: 'tool', name: 'skill', title: 'draw-diagram', status: 'running'},
      ]),
    })
    expect(screen.getByText('工具：')).toBeInTheDocument()
    expect(screen.getByText('npm install')).toBeInTheDocument()
    expect(screen.getByText('技能：')).toBeInTheDocument()
    expect(screen.getByText('draw-diagram')).toBeInTheDocument()
  })

  it('adds pasted image files as attachment data', async () => {
    const {onAddAttachmentData} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'pixel.png', {type: 'image/png'})
    fireEvent.paste(input, {clipboardData: {files: [file], items: []}})
    await waitFor(() => expect(onAddAttachmentData).toHaveBeenCalledWith('pixel.png', 'image/png', expect.any(String)))
  })

  it('marks the chat view as a Wails drop target', () => {
    renderView()
    const view = screen.getByTestId('agent-chat-view')
    expect(view.style.getPropertyValue('--wails-drop-target')).toBe('drop')
  })

  it('pastes a copied file URI as an attachment instead of text', async () => {
    const {onAddAttachmentPaths} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/uri-list' ? 'file:///tmp/pasted.png' : '',
    }})
    await waitFor(() => expect(onAddAttachmentPaths).toHaveBeenCalledWith(['/tmp/pasted.png']))
  })

  it('pastes a copied absolute path as an attachment', async () => {
    const {onAddAttachmentPaths} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    fireEvent.paste(input, {clipboardData: {
      files: [],
      items: [],
      getData: (type: string) => type === 'text/plain' ? '/home/user/pictures/photo.png' : '',
    }})
    await waitFor(() => expect(onAddAttachmentPaths).toHaveBeenCalledWith(['/home/user/pictures/photo.png']))
  })

  it('truncates a long tool title to one line', () => {
    const longTitle = `npm ${'x'.repeat(300)}`
    renderView({
      chat: chatState([{id: 't-long', kind: 'tool', name: 'Bash', title: longTitle, status: 'success'}]),
    })
    const title = screen.getByText(`${longTitle.slice(0, 120)}…`)
    expect(title).toBeInTheDocument()
  })

  it('uses native clipboard text when the paste payload has no text', async () => {
    runtime.ClipboardGetText.mockResolvedValue('file:///tmp/native.png')
    const {onAddAttachmentPaths} = renderView()
    fireEvent.paste(screen.getByLabelText('代理聊天输入框'), {clipboardData: {files: [], items: [], getData: () => ''}})
    await waitFor(() => expect(onAddAttachmentPaths).toHaveBeenCalledWith(['/tmp/native.png']))
  })

  it('inserts normal clipboard text into the input', async () => {
    runtime.ClipboardGetText.mockResolvedValue('粘贴的文字')
    renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    fireEvent.paste(input, {clipboardData: {files: [], items: [], getData: () => ''}})
    await waitFor(() => expect(input.value).toBe('粘贴的文字'))
  })

  it('shows a live working status with the running command', () => {
    renderView({
      session: session({state: 'working'}),
      chat: chatState([{id: 't-working', kind: 'tool', name: 'Bash', title: 'npm install', status: 'running'}]),
    })
    const status = screen.getByTestId('agent-working-status')
    expect(status).toHaveTextContent('正在执行：npm install')
    expect(status).toHaveClass('text-sm')
    expect(status).not.toHaveClass('absolute', 'border-y', 'bg-snap-surface')
  })

  it('shows the session title in the header', () => {
    renderView({session: session({title: '帮我画一张图'})})
    expect(screen.getByText('帮我画一张图')).toBeInTheDocument()
  })

  it('fills the input with notes instead of sending them', async () => {
    const user = userEvent.setup()
    renderView({notes: [{original: '原文', note: '备注'}]})
    await user.click(screen.getByRole('button', {name: '对话备注（1 条）'}))
    expect(screen.getByText('原文：原文')).toBeInTheDocument()
    await user.click(screen.getByRole('button', {name: '填入输入框'}))
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    expect(input.value).toBe('原文：原文\n备注：备注')
  })

  it('marks the first command as selected and selects it with Tab', async () => {
    const user = userEvent.setup()
    renderView()
    const input = screen.getByLabelText('代理聊天输入框') as HTMLTextAreaElement
    await user.type(input, '/')
    const first = screen.getAllByRole('button').find((button) => button.getAttribute('aria-selected') === 'true')
    expect(first).toBeTruthy()
    await user.keyboard('{Tab}')
    expect(input.value).toBe('/resume ')
  })

  it('opens the model picker and switches model', async () => {
    const user = userEvent.setup()
    const onSetModel = vi.fn()
    renderView({
      session: session({models: [{value: 'model-a', displayName: 'Model A'}, {value: 'model-b', displayName: 'Model B'}]}),
      onSetModel,
    })
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/model ')
    await user.keyboard('{Enter}')
    expect(screen.getByText('切换模型')).toBeInTheDocument()
    await user.click(screen.getByText('Model B'))
    expect(onSetModel).toHaveBeenCalledWith('model-b')
  })

  it('opens the resume picker and restores a history session', async () => {
    const user = userEvent.setup()
    const onRestoreHistory = vi.fn()
    const history = {taskId: 'task-1', agent: 'claude' as const, sessionRef: 'ref-2', title: '旧会话', mode: 'bypass' as const, updatedAt: 1, items: []}
    renderView({histories: [history], onRestoreHistory})
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/resume ')
    await user.keyboard('{Enter}')
    expect(screen.getByText('恢复历史会话')).toBeInTheDocument()
    await user.click(screen.getByText('旧会话'))
    expect(onRestoreHistory).toHaveBeenCalledWith(history)
  })

  it('clears the chat when Claude receives /clear', async () => {
    const user = userEvent.setup()
    const {onSend, onClearChat} = renderView()
    const input = screen.getByLabelText('代理聊天输入框')
    await user.type(input, '/clear ')
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledWith([{type: 'text', text: '/clear'}], '/clear', [])
    expect(onClearChat).toHaveBeenCalled()
  })

  it('offers retrying the last message from an error card', () => {
    const {onRetryLastMessage} = renderView({chat: chatState([{id: 'e1', kind: 'error', text: 'Upstream gateway error'}])})
    fireEvent.click(screen.getByText('重试上一条消息'))
    expect(onRetryLastMessage).toHaveBeenCalled()
  })

  it('shows file diffs expanded with git-style lines and no outer tool header', () => {
    renderView({
      chat: chatState([{
        id: 'f1', kind: 'tool', name: 'file-change', title: 'a.txt', filePath: 'a.txt', status: 'success',
        additions: 1, deletions: 1,
        diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new',
      }]),
    })
    expect(screen.getByTestId('agent-diff-f1')).toBeInTheDocument()
    expect(screen.queryByText('工具：')).not.toBeInTheDocument()
    expect(screen.getByText('+new')).toHaveClass('agent-diff-line--add')
    expect(screen.getByText('-old')).toHaveClass('agent-diff-line--del')
    expect(screen.getByText('@@ -1 +1 @@')).toHaveClass('agent-diff-line--hunk')
  })
})
