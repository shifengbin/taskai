import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowUp, ChevronRight, CircleQuestionMark, FileText, Scissors, Smile, Sparkles, TextQuote} from 'lucide-react'

import {
  messageTextSelection,
  SELECTION_ACTION_INSTRUCTIONS,
  selectionActionsPosition,
  serializeSelectionInstruction,
  type MessageTextSelection,
  type SelectionActionsPosition,
  type SelectionRect,
} from '../agent-selection-actions'
import {cn} from './ui'

export interface AgentSelectionActionsProps {
  contextKey: string
  disabled: boolean
  onSendInstruction(body: string): void
  onQuote(text: string): void
}

const TOOLBAR_SELECTOR = '.agent-selection-actions-layer'

/** 精简模式选中消息文字后的悬浮操作条，交互和布局参考 openbot SelectionActions。 */
export function AgentSelectionActions({contextKey, disabled, onSendInstruction, onQuote}: AgentSelectionActionsProps) {
  const [selection, setSelection] = useState<MessageTextSelection>()
  const [prompt, setPrompt] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [position, setPosition] = useState<SelectionActionsPosition>()
  const [highlightRects, setHighlightRects] = useState<SelectionRect[]>([])
  const [documentHolds, setDocumentHolds] = useState(true)
  const selectionRef = useRef<MessageTextSelection>()
  const disabledRef = useRef(disabled)
  const previousKeyRef = useRef('')
  const barRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<number>()
  const captureRef = useRef<() => void>(() => {})
  const dismissRef = useRef<() => void>(() => {})
  const updateGeometryRef = useRef<() => void>(() => {})
  const scheduleGeometryRef = useRef<() => void>(() => {})

  selectionRef.current = selection
  disabledRef.current = disabled

  const clearSelection = () => {
    setSelection(undefined)
    setPosition(undefined)
    setHighlightRects([])
    setPrompt('')
    setExpanded(false)
    setDocumentHolds(true)
  }

  const dismiss = () => {
    clearSelection()
    const active = window.getSelection()
    if (active && typeof active.removeAllRanges === 'function') {
      active.removeAllRanges()
    }
  }
  dismissRef.current = dismiss

  const captureSelection = () => {
    if (disabledRef.current) {
      if (selectionRef.current) {
        clearSelection()
      }
      return
    }
    const next = messageTextSelection(window.getSelection())
    if (!next) {
      if (selectionRef.current) {
        setSelection(undefined)
        setPosition(undefined)
        setHighlightRects([])
      }
      return
    }
    const key = `${next.messageId}:${next.text}`
    if (previousKeyRef.current !== key) {
      previousKeyRef.current = key
      setPrompt('')
      setExpanded(false)
    }
    setDocumentHolds(true)
    setSelection(next)
  }
  captureRef.current = captureSelection

  const updateGeometry = () => {
    const active = selectionRef.current
    const bar = barRef.current
    if (!active || !bar) {
      return
    }
    const rawRects = typeof active.range.getClientRects === 'function' ? Array.from(active.range.getClientRects()) : []
    const rects = rawRects.map(rectValue).filter((rect) => rect.width > 0)
    if (rects.length === 0) {
      return
    }
    setHighlightRects(rects)
    const bounds = bar.getBoundingClientRect()
    setPosition(selectionActionsPosition(rects, bounds, {width: window.innerWidth, height: window.innerHeight}))
  }
  updateGeometryRef.current = updateGeometry

  const scheduleGeometry = () => {
    if (frameRef.current !== undefined) {
      cancelAnimationFrame(frameRef.current)
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = undefined
      updateGeometryRef.current()
    })
  }
  scheduleGeometryRef.current = scheduleGeometry

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || isInsideToolbar(event.target)) {
        return
      }
      if (selectionRef.current) {
        dismissRef.current()
      }
    }
    const onPointerUp = (event: PointerEvent) => {
      if (isInsideToolbar(event.target)) {
        return
      }
      captureRef.current()
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismissRef.current()
        return
      }
      if (isInsideToolbar(event.target)) {
        return
      }
      captureRef.current()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && selectionRef.current) {
        event.preventDefault()
        dismissRef.current()
      }
    }
    const onSelectionChange = () => {
      const active = selectionRef.current
      if (!active) {
        return
      }
      setDocumentHolds(selectionTextHolds(window.getSelection(), active.text))
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('selectionchange', onSelectionChange)
      if (frameRef.current !== undefined) {
        cancelAnimationFrame(frameRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (disabled) {
      clearSelection()
      previousKeyRef.current = ''
    }
  }, [disabled])

  useEffect(() => {
    clearSelection()
    previousKeyRef.current = ''
  }, [contextKey])

  const hasSelection = Boolean(selection)
  useEffect(() => {
    if (!hasSelection) {
      return
    }
    const onScrollOrResize = () => scheduleGeometryRef.current()
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)
    let observer: ResizeObserver | undefined
    const bar = barRef.current
    if (bar && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => scheduleGeometryRef.current())
      observer.observe(bar)
    }
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
      observer?.disconnect()
    }
  }, [hasSelection])

  useLayoutEffect(() => {
    if (selection) {
      updateGeometryRef.current()
    }
  }, [selection, expanded, prompt])

  if (!selection) {
    return null
  }

  const hasPrompt = prompt.trim().length > 0
  const submitInstruction = (instruction: string) => {
    const normalized = instruction.trim()
    const active = selectionRef.current
    if (!normalized || !active) {
      return
    }
    onSendInstruction(serializeSelectionInstruction(normalized, active.text))
    dismiss()
  }
  const quoteSelection = () => {
    const active = selectionRef.current
    if (!active) {
      return
    }
    onQuote(active.text)
    dismiss()
  }
  const keepSelection = (event: React.PointerEvent) => event.preventDefault()

  return createPortal(
    <>
      {!documentHolds && highlightRects.length > 0 && (
        <div className="agent-selection-highlight-layer" aria-hidden="true">
          {highlightRects.map((rect, index) => (
            <span key={index} style={{top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px`, height: `${rect.height}px`}}/>
          ))}
        </div>
      )}
      <div
        className="agent-selection-actions-layer"
        data-placement={position?.placement ?? 'bottom'}
        data-ready={position ? 'true' : 'false'}
        data-testid="agent-selection-actions"
        style={{top: `${position?.top ?? 0}px`, left: `${position?.left ?? 0}px`}}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseUp={(event) => event.stopPropagation()}
      >
        <div ref={barRef} className="agent-selection-actions-bar" role="toolbar" aria-label="所选文本的操作">
          <input
            className="agent-selection-input"
            aria-label="描述修改"
            placeholder="描述修改"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                submitInstruction(prompt)
              }
            }}
          />
          <span className="agent-selection-divider" aria-hidden="true"/>
          {hasPrompt ? (
            <button
              type="button"
              className="agent-selection-action agent-selection-send"
              aria-label="发送修改指令"
              title="发送修改指令"
              onPointerDown={keepSelection}
              onClick={() => submitInstruction(prompt)}
            >
              <ArrowUp className="agent-selection-icon" aria-hidden="true"/>
            </button>
          ) : (
            <>
              <button type="button" className="agent-selection-action" aria-label="引用" onPointerDown={keepSelection} onClick={quoteSelection}>
                <TextQuote className="agent-selection-icon" aria-hidden="true"/>
                <span>引用</span>
              </button>
              <button
                type="button"
                className="agent-selection-action"
                aria-label="讲解"
                onPointerDown={keepSelection}
                onClick={() => submitInstruction(SELECTION_ACTION_INSTRUCTIONS.Explain)}
              >
                <CircleQuestionMark className="agent-selection-icon" aria-hidden="true"/>
                <span>讲解</span>
              </button>
              <button
                type="button"
                className="agent-selection-action"
                aria-label="改进"
                onPointerDown={keepSelection}
                onClick={() => submitInstruction(SELECTION_ACTION_INSTRUCTIONS.Improve)}
              >
                <Sparkles className="agent-selection-icon" aria-hidden="true"/>
                <span>改进</span>
              </button>
              {expanded && (
                <>
                  <button
                    type="button"
                    className="agent-selection-action"
                    aria-label="缩短"
                    onPointerDown={keepSelection}
                    onClick={() => submitInstruction(SELECTION_ACTION_INSTRUCTIONS.Shorten)}
                  >
                    <Scissors className="agent-selection-icon" aria-hidden="true"/>
                    <span>缩短</span>
                  </button>
                  <button
                    type="button"
                    className="agent-selection-action"
                    aria-label="语气"
                    onPointerDown={keepSelection}
                    onClick={() => submitInstruction(SELECTION_ACTION_INSTRUCTIONS.Tone)}
                  >
                    <Smile className="agent-selection-icon" aria-hidden="true"/>
                    <span>语气</span>
                  </button>
                  <button
                    type="button"
                    className="agent-selection-action"
                    aria-label="语法"
                    onPointerDown={keepSelection}
                    onClick={() => submitInstruction(SELECTION_ACTION_INSTRUCTIONS.Grammar)}
                  >
                    <FileText className="agent-selection-icon" aria-hidden="true"/>
                    <span>语法</span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="agent-selection-action agent-selection-icon-button"
                aria-label={expanded ? '显示更少操作' : '显示更多操作'}
                aria-expanded={expanded}
                onPointerDown={keepSelection}
                onClick={() => setExpanded((current) => !current)}
              >
                <ChevronRight className={cn('agent-selection-icon agent-selection-chevron', expanded && 'agent-selection-chevron--open')} aria-hidden="true"/>
              </button>
            </>
          )}
        </div>
      </div>
    </>,
    document.body,
  )
}

function isInsideToolbar(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TOOLBAR_SELECTOR) !== null
}

function selectionTextHolds(selection: Selection | null, text: string): boolean {
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) {
    return false
  }
  return selection.toString().replace(/\u00a0/gu, ' ').trim() === text
}

function rectValue(rect: DOMRect): SelectionRect {
  return {
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  }
}
