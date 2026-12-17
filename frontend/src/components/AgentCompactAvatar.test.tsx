import {cleanup, render} from '@testing-library/react'
import {afterEach, describe, expect, it} from 'vitest'

import {AgentCompactAvatar, agentCompactAvatarProfile} from './AgentCompactAvatar'

afterEach(cleanup)

describe('AgentCompactAvatar', () => {
  it('generates a stable profile from the seed', () => {
    const first = agentCompactAvatarProfile('claude:session-1')
    const second = agentCompactAvatarProfile('claude:session-1')
    expect(first).toEqual(second)
    expect(first.shape).toBeTruthy()
    expect(first.color.fill).toMatch(/^#[0-9a-f]{6}$/i)
  })

  it('produces a varied set of avatars for different seeds', () => {
    const profiles = Array.from({length: 16}, (_, index) => agentCompactAvatarProfile(`seed:${index}`))
    expect(new Set(profiles.map((profile) => profile.shape)).size).toBeGreaterThan(1)
    expect(new Set(profiles.map((profile) => profile.color.fill)).size).toBeGreaterThan(1)
    expect(new Set(profiles.map((profile) => profile.expression)).size).toBeGreaterThan(1)
  })

  it('renders an accessible-hidden svg with size and mood state', () => {
    const {container} = render(<AgentCompactAvatar seed="claude:session-1" mood="working" size={40}/>)
    const root = container.querySelector('.agent-svg-avatar')
    expect(root).toHaveClass('agent-svg-avatar--working')
    expect(root).toHaveAttribute('data-avatar-style', 'openbot-plush')
    expect(root).toHaveStyle({width: '40px', height: '40px'})
    expect(root).toHaveAttribute('aria-hidden', 'true')
    expect(root?.querySelector('svg')).toBeInTheDocument()
    expect(root?.querySelector('.agent-svg-avatar-face')).toHaveAttribute('data-mood', 'working')
  })

  it('changes the face for waiting and failed states', () => {
    const {container, rerender} = render(<AgentCompactAvatar seed="claude:session-1" mood="waiting"/>)
    expect(container.querySelector('.agent-svg-avatar--waiting')).toBeInTheDocument()
    rerender(<AgentCompactAvatar seed="claude:session-1" mood="failed"/>)
    expect(container.querySelector('.agent-svg-avatar--failed')).toBeInTheDocument()
    expect(container.querySelector('.agent-svg-avatar-face')).toHaveAttribute('data-mood', 'failed')
  })
})
