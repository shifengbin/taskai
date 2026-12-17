import {describe, expect, it} from 'vitest'

import {
  composeQuotedMessage,
  formatQuoteBlock,
  messageTextSelection,
  SELECTION_ACTION_INSTRUCTIONS,
  serializeSelectionInstruction,
  selectionActionsPosition,
} from './agent-selection-actions'

function selectRange(range: Range, text: string): Selection {
  return {
    rangeCount: 1,
    isCollapsed: false,
    getRangeAt: () => range,
    toString: () => text,
  } as unknown as Selection
}

describe('selection instructions', () => {
  it('uses the openbot preset instruction texts', () => {
    expect(SELECTION_ACTION_INSTRUCTIONS).toEqual({
      Explain: 'Explain this selected text.',
      Improve: 'Improve this selected text.',
      Shorten: 'Shorten this selected text.',
      Tone: 'Change the tone of this selected text.',
      Grammar: 'Fix the grammar in this selected text.',
    })
  })

  it('formats quotes and serializes preset instructions with multiline selections', () => {
    expect(formatQuoteBlock('第一行\n\n第三行')).toBe('> 第一行\n>\n> 第三行')
    expect(serializeSelectionInstruction(SELECTION_ACTION_INSTRUCTIONS.Explain, '第一行\r\n第二行')).toBe(
      'Explain this selected text.\n\n> 第一行\n> 第二行',
    )
  })

  it('composes quoted messages with and without draft text', () => {
    expect(composeQuotedMessage('选中的话', '我的回复')).toBe('> 选中的话\n\n我的回复')
    expect(composeQuotedMessage('选中的话', '   ')).toBe('> 选中的话')
  })
})

describe('selectionActionsPosition', () => {
  const viewport = {width: 1000, height: 800}
  const toolbar = {width: 200, height: 40}

  it('places the toolbar below the selection when there is room', () => {
    const position = selectionActionsPosition([{top: 100, right: 300, bottom: 120, left: 100, width: 200, height: 20}], toolbar, viewport)
    expect(position).toEqual({top: 128, left: 100, placement: 'bottom'})
  })

  it('flips above the selection when the bottom is too close to the viewport edge', () => {
    const position = selectionActionsPosition([{top: 740, right: 300, bottom: 760, left: 100, width: 200, height: 20}], toolbar, viewport)
    expect(position).toEqual({top: 692, left: 100, placement: 'top'})
  })

  it('clamps the toolbar inside the viewport horizontally', () => {
    const right = selectionActionsPosition([{top: 100, right: 995, bottom: 120, left: 900, width: 95, height: 20}], toolbar, viewport)
    expect(right.left).toBe(788)
    const left = selectionActionsPosition([{top: 100, right: 30, bottom: 120, left: 5, width: 25, height: 20}], toolbar, viewport)
    expect(left.left).toBe(12)
  })
})

describe('messageTextSelection', () => {
  function makeMessage(id: string, html: string): HTMLElement {
    const element = document.createElement('div')
    element.setAttribute('data-selection-message-id', id)
    element.innerHTML = html
    document.body.append(element)
    return element
  }

  function rangeOf(start: Node, startOffset: number, end: Node, endOffset: number): Range {
    const range = document.createRange()
    range.setStart(start, startOffset)
    range.setEnd(end, endOffset)
    return range
  }

  it('accepts a selection inside one message body', () => {
    const message = makeMessage('m1', '<p>选中的文字</p>')
    const text = message.querySelector('p')!.firstChild!
    const selection = selectRange(rangeOf(text, 0, text, 5), '选中的文字')
    const result = messageTextSelection(selection)
    expect(result?.messageId).toBe('m1')
    expect(result?.text).toBe('选中的文字')
    cleanup()
  })

  it('rejects selections that cross two messages', () => {
    const first = makeMessage('m1', '<p>第一段</p>')
    const second = makeMessage('m2', '<p>第二段</p>')
    const firstText = first.querySelector('p')!.firstChild!
    const secondText = second.querySelector('p')!.firstChild!
    const selection = selectRange(rangeOf(firstText, 0, secondText, 3), '第一段第二段')
    expect(messageTextSelection(selection)).toBeNull()
    cleanup()
  })

  it('rejects selections that intersect interactive controls', () => {
    const message = makeMessage('m1', '<p>正文 <button>复制</button> 继续</p>')
    const paragraph = message.querySelector('p')!
    const selection = selectRange(rangeOf(paragraph, 0, paragraph, paragraph.childNodes.length), '正文 复制 继续')
    expect(messageTextSelection(selection)).toBeNull()
    cleanup()
  })

  it('rejects collapsed or empty selections', () => {
    const message = makeMessage('m1', '<p>文字</p>')
    const text = message.querySelector('p')!.firstChild!
    expect(messageTextSelection(selectRange(rangeOf(text, 0, text, 0), ''))).toBeNull()
    expect(messageTextSelection(selectRange(rangeOf(text, 0, text, 2), '   '))).toBeNull()
    cleanup()
  })
})

function cleanup() {
  document.body.innerHTML = ''
}
