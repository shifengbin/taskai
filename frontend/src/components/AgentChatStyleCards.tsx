import type {AgentChatDisplayStyle} from '../types'
import {cn} from './ui'

interface AgentChatStyleCardsProps {
  value?: AgentChatDisplayStyle | ''
  onChange(style: AgentChatDisplayStyle): void
  disabled?: boolean
  name?: string
  className?: string
}

const styleOptions: Array<{style: AgentChatDisplayStyle; label: string; description: string}> = [
  {style: 'detailed', label: '详细', description: '卡片式展示，完整信息'},
  {style: 'compact', label: '精简', description: '对话式展示，简洁轻量'},
]

/** 会话界面样式的单选卡片，用于首次启动选择框和设置弹窗。 */
export function AgentChatStyleCards({
  value = '',
  onChange,
  disabled = false,
  name = '会话界面样式',
  className,
}: AgentChatStyleCardsProps) {
  return (
    <div role="radiogroup" aria-label={name} className={cn('grid gap-3 sm:grid-cols-2', className)}>
      {styleOptions.map((option) => {
        const selected = value === option.style
        return (
          <button
            key={option.style}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${option.label}：${option.description}`}
            disabled={disabled}
            data-testid={`agent-chat-style-card-${option.style}`}
            data-style={option.style}
            onClick={() => onChange(option.style)}
            className={cn(
              'grid w-full gap-3 rounded-snap border-2 p-3 text-left outline-none transition-[border-color,box-shadow,transform] focus-visible:border-snap-cobalt focus-visible:ring-[3px] focus-visible:ring-snap-cobalt disabled:cursor-not-allowed disabled:opacity-60',
              selected
                ? 'border-snap-cobalt bg-snap-cobalt/10 shadow-snap'
                : 'border-snap-outline bg-snap-surface hover:-translate-x-px hover:-translate-y-px hover:shadow-snap',
            )}
          >
            <StylePreview style={option.style}/>
            <span className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold text-snap-ink">{option.label}</span>
              <span className="text-xs text-snap-muted">{option.description}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** 静态缩略示意图，仅用主题变量绘制，不渲染真实聊天组件。 */
export function StylePreview({style}: {style: AgentChatDisplayStyle}) {
  return (
    <span
      aria-hidden="true"
      data-testid={`agent-chat-style-preview-${style}`}
      className="flex h-36 flex-col gap-1.5 overflow-hidden rounded-snap border border-snap-outline bg-snap-surface-2 p-2"
    >
      <span className="flex items-center gap-1.5 border-b border-snap-outline/60 pb-1">
        <span className="h-2 w-2 rounded-full bg-snap-cobalt"/>
        <span className="h-1.5 w-14 rounded-full bg-snap-ink/40"/>
        <span className="ml-auto h-2 w-8 rounded-full bg-snap-surface"/>
        <span className="h-2 w-5 rounded-full bg-snap-surface"/>
      </span>
      {style === 'detailed' ? <DetailedPreviewBody/> : <CompactPreviewBody/>}
    </span>
  )
}

function DetailedPreviewBody() {
  return (
    <>
      <span className="ml-auto grid w-2/3 gap-1 rounded-snap border-2 border-snap-outline bg-snap-surface-2 px-1.5 py-1">
        <span className="h-1.5 w-full rounded-full bg-snap-ink/30"/>
        <span className="h-1.5 w-2/3 rounded-full bg-snap-ink/30"/>
      </span>
      <span className="grid gap-1 px-1">
        <span className="h-1.5 w-full rounded-full bg-snap-ink/15"/>
        <span className="h-1.5 w-4/5 rounded-full bg-snap-ink/15"/>
      </span>
      <span className="flex items-center gap-1.5 rounded-snap border-2 border-snap-outline bg-snap-surface px-1.5 py-1">
        <span className="h-1.5 w-1.5 rounded-full bg-snap-violet"/>
        <span className="h-1.5 flex-1 rounded-full bg-snap-ink/20"/>
        <span className="h-1.5 w-4 rounded-full bg-snap-muted/40"/>
      </span>
      <span className="flex items-center gap-1.5 rounded-snap border-2 border-snap-outline bg-snap-surface px-1.5 py-1">
        <span className="h-1.5 w-8 rounded-full bg-snap-cobalt/60"/>
        <span className="h-1.5 flex-1 rounded-full bg-snap-ink/15"/>
        <span className="h-1.5 w-3 rounded-full bg-snap-error/50"/>
      </span>
    </>
  )
}

function CompactPreviewBody() {
  return (
    <>
      <span className="ml-auto grid w-1/2 gap-1 rounded-2xl bg-snap-cobalt/15 px-2 py-1">
        <span className="h-1.5 w-full rounded-full bg-snap-cobalt/50"/>
        <span className="h-1.5 w-2/3 rounded-full bg-snap-cobalt/50"/>
      </span>
      <span className="grid gap-1 px-0.5">
        <span className="h-1.5 w-full rounded-full bg-snap-ink/15"/>
        <span className="h-1.5 w-5/6 rounded-full bg-snap-ink/15"/>
        <span className="h-1.5 w-1/2 rounded-full bg-snap-ink/15"/>
      </span>
      <span className="flex items-center gap-1.5 px-0.5">
        <span className="h-1.5 w-1.5 rounded-full border border-snap-muted"/>
        <span className="h-1 w-10 rounded-full bg-snap-ink/20"/>
        <span className="h-1 flex-1 rounded-full bg-snap-ink/10"/>
        <span className="h-1 w-4 rounded-full bg-snap-muted/40"/>
      </span>
      <span className="mt-auto flex items-center gap-1.5 rounded-full border border-snap-outline/70 bg-snap-surface px-2 py-1">
        <span className="h-1.5 flex-1 rounded-full bg-snap-ink/15"/>
        <span className="h-2.5 w-2.5 rounded-full bg-snap-cobalt"/>
      </span>
    </>
  )
}
