export const SELECTION_MESSAGE_ATTRIBUTE = 'data-selection-message-id'

/** openbot 选区预设指令原文，点击后直接拼接引用发送给代理。 */
export const SELECTION_ACTION_INSTRUCTIONS = {
  Explain: 'Explain this selected text.',
  Improve: 'Improve this selected text.',
  Shorten: 'Shorten this selected text.',
  Tone: 'Change the tone of this selected text.',
  Grammar: 'Fix the grammar in this selected text.',
} as const

export interface MessageTextSelection {
  messageId: string
  text: string
  range: Range
}

export interface SelectionRect {
  top: number
  right: number
  bottom: number
  left: number
  width: number
  height: number
}

export interface SelectionActionsPosition {
  top: number
  left: number
  placement: 'top' | 'bottom'
}

const VIEWPORT_MARGIN = 12
const TOOLBAR_GAP = 8
const INTERACTIVE_SELECTOR = 'button, input, textarea, select, [contenteditable="true"], [role="button"]'

/** 把选中文字格式化为 Markdown 引用块，每行前缀 `> `，空行输出 `>`。 */
export function formatQuoteBlock(quote: string): string {
  return quote
    .replace(/\r\n?/gu, '\n')
    .trim()
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n')
}

/** 组装“指令 + 空行 + 引用块”，格式与 openbot selection-instruction 一致。 */
export function serializeSelectionInstruction(instruction: string, quote: string): string {
  return `${instruction.trim()}\n\n${formatQuoteBlock(quote)}`
}

/** 输入区引用卡片发送时，把引用块放在用户文字前面并用空行分隔。 */
export function composeQuotedMessage(quote: string, text: string): string {
  const quoteBlock = formatQuoteBlock(quote)
  const draft = text.trim()
  return draft ? `${quoteBlock}\n\n${draft}` : quoteBlock
}

/** 取出同一条消息正文内的选区；跨消息或包含交互控件时返回 null。 */
export function messageTextSelection(selection: Selection | null): MessageTextSelection | null {
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) {
    return null
  }
  const range = selection.getRangeAt(0)
  if (range.collapsed) {
    return null
  }
  const startBlock = messageTextBlock(range.startContainer)
  const endBlock = messageTextBlock(range.endContainer)
  if (!startBlock || startBlock !== endBlock) {
    return null
  }
  const messageId = startBlock.getAttribute(SELECTION_MESSAGE_ATTRIBUTE)
  const text = selection.toString().replace(/\u00a0/gu, ' ').trim()
  if (!messageId || !text || rangeIntersectsInteractiveContent(range, startBlock)) {
    return null
  }
  return {messageId, text, range: range.cloneRange()}
}

/** 计算悬浮条位置：优先选区下方，下方放不下且上方放得下时放到上方，并限制在窗口内。 */
export function selectionActionsPosition(
  rects: SelectionRect[],
  toolbar: Pick<SelectionRect, 'width' | 'height'>,
  viewport: {width: number; height: number},
): SelectionActionsPosition {
  const firstLine = rects[0]
  const lastLine = rects[rects.length - 1]
  if (!firstLine || !lastLine) {
    return {top: VIEWPORT_MARGIN, left: VIEWPORT_MARGIN, placement: 'bottom'}
  }
  const leftEdge = Math.min(...rects.map((rect) => rect.left))
  const rightEdge = Math.max(...rects.map((rect) => rect.right))
  const idealLeft = leftEdge + (rightEdge - leftEdge - toolbar.width) / 2
  const maximumLeft = Math.max(VIEWPORT_MARGIN, viewport.width - toolbar.width - VIEWPORT_MARGIN)
  const left = clamp(idealLeft, VIEWPORT_MARGIN, maximumLeft)
  const bottomTop = lastLine.bottom + TOOLBAR_GAP
  const topTop = firstLine.top - TOOLBAR_GAP - toolbar.height
  const bottomFits = bottomTop + toolbar.height <= viewport.height - VIEWPORT_MARGIN
  const topFits = topTop >= VIEWPORT_MARGIN
  const placement = bottomFits || !topFits ? 'bottom' : 'top'
  const idealTop = placement === 'bottom' ? bottomTop : topTop
  const maximumTop = Math.max(VIEWPORT_MARGIN, viewport.height - toolbar.height - VIEWPORT_MARGIN)
  return {top: clamp(idealTop, VIEWPORT_MARGIN, maximumTop), left, placement}
}

function messageTextBlock(node: Node): HTMLElement | null {
  const element = node instanceof HTMLElement ? node : node.parentElement
  return element?.closest<HTMLElement>(`[${SELECTION_MESSAGE_ATTRIBUTE}]`) ?? null
}

function rangeIntersectsInteractiveContent(range: Range, root: HTMLElement): boolean {
  return Array.from(root.querySelectorAll(INTERACTIVE_SELECTOR)).some((element) => {
    try {
      return range.intersectsNode(element)
    } catch {
      return false
    }
  })
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum)
}
