import {cleanup, render, screen} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {AgentChatStyleCards} from './AgentChatStyleCards'

afterEach(cleanup)

describe('AgentChatStyleCards', () => {
  it('shows both style cards with previews above and names below', () => {
    render(<AgentChatStyleCards value="" onChange={vi.fn()}/>)

    const detailed = screen.getByTestId('agent-chat-style-card-detailed')
    const compact = screen.getByTestId('agent-chat-style-card-compact')
    expect(detailed).toHaveTextContent('详细')
    expect(compact).toHaveTextContent('精简')
    expect(screen.getByTestId('agent-chat-style-preview-detailed')).toBeInTheDocument()
    expect(screen.getByTestId('agent-chat-style-preview-compact')).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', {name: '会话界面样式'})).toBeInTheDocument()
  })

  it('marks the selected card and reports clicks', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const {rerender} = render(<AgentChatStyleCards value="detailed" onChange={onChange}/>)

    const detailed = screen.getByRole('radio', {name: /详细/})
    const compact = screen.getByRole('radio', {name: /精简/})
    expect(detailed).toHaveAttribute('aria-checked', 'true')
    expect(compact).toHaveAttribute('aria-checked', 'false')
    expect(detailed.className).toContain('border-snap-cobalt')

    await user.click(compact)
    expect(onChange).toHaveBeenCalledWith('compact')

    rerender(<AgentChatStyleCards value="compact" onChange={onChange}/>)
    expect(screen.getByRole('radio', {name: /精简/})).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', {name: /详细/})).toHaveAttribute('aria-checked', 'false')
  })

  it('ignores clicks while disabled', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<AgentChatStyleCards value="" onChange={onChange} disabled/>)

    await user.click(screen.getByTestId('agent-chat-style-card-compact'))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByTestId('agent-chat-style-card-compact')).toBeDisabled()
  })

  it('uses theme token classes so previews follow light and dark modes', () => {
    const {container} = render(
      <div className="dark">
        <AgentChatStyleCards value="detailed" onChange={vi.fn()}/>
      </div>,
    )

    const preview = screen.getByTestId('agent-chat-style-preview-detailed')
    expect(preview.className).toContain('bg-snap-surface-2')
    expect(preview.className).toContain('border-snap-outline')
    expect(preview.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(container.querySelector('.dark')).toContainElement(preview)
  })
})
