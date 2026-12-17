import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {AgentSelectionActions} from './AgentSelectionActions'

interface RectSpec {
  top: number
  right: number
  bottom: number
  left: number
  width: number
  height: number
}

function rect(spec: Partial<RectSpec> = {}): DOMRect {
  const top = spec.top ?? 100
  const left = spec.left ?? 100
  const width = spec.width ?? 200
  const height = spec.height ?? 20
  return {
    top,
    left,
    right: spec.right ?? left + width,
    bottom: spec.bottom ?? top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

let originalGetBoundingClientRect: typeof HTMLElement.prototype.getBoundingClientRect
let originalGetClientRects: typeof Range.prototype.getClientRects
let activeClientRects: DOMRect[] = []

beforeEach(() => {
  originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = function () {
    return rect({top: 0, left: 0, width: 200, height: 36})
  }
  originalGetClientRects = Range.prototype.getClientRects
  Range.prototype.getClientRects = function () {
    return activeClientRects as unknown as DOMRectList
  }
  activeClientRects = []
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect
  Range.prototype.getClientRects = originalGetClientRects
  document.body.innerHTML = ''
  activeClientRects = []
})

function createMessage(id: string, html: string): HTMLElement {
  const message = document.createElement('div')
  message.setAttribute('data-selection-message-id', id)
  message.innerHTML = html
  document.body.append(message)
  return message
}

function rangeFor(start: Node, startOffset: number, end: Node, endOffset: number, rects: DOMRect[]): Range {
  const range = document.createRange()
  range.setStart(start, startOffset)
  range.setEnd(end, endOffset)
  activeClientRects = rects
  return range
}

function pointerDown(target: Element) {
  const event = new MouseEvent('pointerdown', {bubbles: true, cancelable: true, button: 0})
  fireEvent(target, event)
  return !event.defaultPrevented
}

function installSelection(range: Range, text: string) {
  const removeAllRanges = vi.fn()
  const selection = {
    rangeCount: 1,
    isCollapsed: false,
    getRangeAt: () => range,
    toString: () => text,
    removeAllRanges,
  } as unknown as Selection
  vi.spyOn(window, 'getSelection').mockReturnValue(selection)
  return {selection, removeAllRanges}
}

function captureSelection(textNode: Node, text: string, rects: DOMRect[] = [rect()]) {
  const range = rangeFor(textNode, 0, textNode, textNode.textContent?.length ?? 0, rects)
  const installed = installSelection(range, text)
  fireEvent.pointerUp(document.body, {button: 0})
  return {...installed, range}
}

function renderActions(overrides: Partial<React.ComponentProps<typeof AgentSelectionActions>> = {}) {
  const onSendInstruction = overrides.onSendInstruction ?? vi.fn()
  const onQuote = overrides.onQuote ?? vi.fn()
  const view = render(
    <AgentSelectionActions
      contextKey={overrides.contextKey ?? 'session-1'}
      disabled={overrides.disabled ?? false}
      onSendInstruction={onSendInstruction}
      onQuote={onQuote}
    />,
  )
  return {...view, onSendInstruction, onQuote}
}

describe('AgentSelectionActions', () => {
  it('shows the toolbar for a selection inside one message and expands more presets', async () => {
    const user = userEvent.setup()
    const message = createMessage('m1', '这段文字可以选中')
    renderActions()

    captureSelection(message.firstChild!, '这段文字可以选中')

    const toolbar = await screen.findByRole('toolbar', {name: '所选文本的操作'})
    expect(toolbar).toHaveClass('agent-selection-actions-bar')
    expect(screen.getByTestId('agent-selection-actions')).toHaveClass('agent-selection-actions-layer')
    expect(screen.getByRole('textbox', {name: '描述修改'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '引用'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '讲解'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '改进'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '缩短'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '语气'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '语法'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '发送修改指令'})).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '显示更多操作'}))
    expect(screen.getByRole('button', {name: '缩短'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '语气'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '语法'})).toBeInTheDocument()

    await user.click(screen.getByRole('button', {name: '显示更少操作'}))
    expect(screen.queryByRole('button', {name: '缩短'})).not.toBeInTheDocument()
  })

  it('hides presets and shows the send button when typing a custom instruction', async () => {
    const user = userEvent.setup()
    const message = createMessage('m1', '这段文字可以选中')
    renderActions()
    captureSelection(message.firstChild!, '这段文字可以选中')
    const input = await screen.findByRole('textbox', {name: '描述修改'})

    await user.type(input, '改得更正式')
    expect(screen.queryByRole('button', {name: '引用'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '讲解'})).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name: '发送修改指令'})).toBeInTheDocument()

    await user.clear(input)
    expect(screen.getByRole('button', {name: '引用'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '讲解'})).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '发送修改指令'})).not.toBeInTheDocument()
  })

  it('does not show the toolbar for selections crossing messages or when disabled', () => {
    const first = createMessage('m1', '第一段')
    const second = createMessage('m2', '第二段')
    const range = rangeFor(first.firstChild!, 0, second.firstChild!, 3, [rect()])
    installSelection(range, '第一段第二段')
    renderActions()
    fireEvent.pointerUp(document.body, {button: 0})
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()

    cleanup()
    const message = createMessage('m3', '禁用的文字')
    installSelection(rangeFor(message.firstChild!, 0, message.firstChild!, 3, [rect()]), '禁用的文字')
    renderActions({disabled: true})
    fireEvent.pointerUp(document.body, {button: 0})
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
  })

  it('positions above the selection near the bottom and clamps horizontally', async () => {
    const message = createMessage('m1', '位置测试')
    renderActions()
    captureSelection(message.firstChild!, '位置测试', [rect({top: 740, bottom: 760, left: 900, right: 1000, width: 100})])

    const layer = await screen.findByTestId('agent-selection-actions')
    await waitFor(() => expect(layer).toHaveAttribute('data-ready', 'true'))
    expect(layer).toHaveAttribute('data-placement', 'top')
    expect(layer.style.left).toBe(`${window.innerWidth - 200 - 12}px`)
    expect(layer.style.top).toBe(`${740 - 8 - 36}px`)
  })

  it('repositions when the timeline scrolls', async () => {
    const message = createMessage('m1', '滚动测试')
    renderActions()
    const captured = captureSelection(message.firstChild!, '滚动测试', [rect({top: 100, bottom: 120})])
    const layer = await screen.findByTestId('agent-selection-actions')
    await waitFor(() => expect(layer).toHaveAttribute('data-ready', 'true'))
    expect(layer).toHaveAttribute('data-placement', 'bottom')

    activeClientRects = [rect({top: 700, bottom: 720})]
    fireEvent.scroll(window)

    await waitFor(() => expect(layer).toHaveAttribute('data-placement', 'top'))
    expect(captured.removeAllRanges).not.toHaveBeenCalled()
  })

  it('keeps the toolbar while pressing inside and closes on outside pointerdown or Escape', async () => {
    const message = createMessage('m1', '关闭测试')
    renderActions()
    const captured = captureSelection(message.firstChild!, '关闭测试')
    await screen.findByRole('toolbar', {name: '所选文本的操作'})

    expect(pointerDown(screen.getByRole('button', {name: '引用'}))).toBe(false)
    expect(screen.getByRole('toolbar')).toBeInTheDocument()

    pointerDown(document.body)
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
    expect(captured.removeAllRanges).toHaveBeenCalled()

    cleanup()
    const second = createMessage('m2', '再选一次')
    renderActions()
    captureSelection(second.firstChild!, '再选一次')
    expect(await screen.findByRole('toolbar')).toBeInTheDocument()
    fireEvent.keyDown(window, {key: 'Escape'})
    await waitFor(() => expect(screen.queryByRole('toolbar')).not.toBeInTheDocument())
  })

  it('closes when the context key or disabled state changes', async () => {
    const message = createMessage('m1', '上下文切换')
    const view = renderActions()
    captureSelection(message.firstChild!, '上下文切换')
    expect(await screen.findByRole('toolbar')).toBeInTheDocument()

    view.rerender(
      <AgentSelectionActions contextKey="session-2" disabled={false} onSendInstruction={vi.fn()} onQuote={vi.fn()}/>,
    )
    await waitFor(() => expect(screen.queryByRole('toolbar')).not.toBeInTheDocument())

    cleanup()
    const second = createMessage('m2', '禁用切换')
    const secondView = renderActions()
    captureSelection(second.firstChild!, '禁用切换')
    expect(await screen.findByRole('toolbar')).toBeInTheDocument()
    secondView.rerender(
      <AgentSelectionActions contextKey="session-3" disabled onSendInstruction={vi.fn()} onQuote={vi.fn()}/>,
    )
    await waitFor(() => expect(screen.queryByRole('toolbar')).not.toBeInTheDocument())
  })
})
