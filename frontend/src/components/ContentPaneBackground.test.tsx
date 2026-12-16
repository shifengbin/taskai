import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {ContentPaneBackground} from './ContentPaneBackground'

const VIDEO = '/agent-chat-background/agent-chat-background-0123456789abcdef.mp4'
const IMAGE = '/agent-chat-background/agent-chat-background-0123456789abcdef.png'

/** 模拟视频播放接口，便于断言暂停和恢复。 */
function mockVideoPlayback() {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  return {play, pause}
}

afterEach(() => {
  cleanup()
  delete (document as {hidden?: boolean}).hidden
  vi.restoreAllMocks()
})

describe('ContentPaneBackground', () => {
  it('renders nothing without a background', () => {
    const {container} = render(<ContentPaneBackground/>)
    expect(container.firstChild).toBeNull()
  })

  it('applies an image background with a theme scrim', () => {
    render(<ContentPaneBackground backgroundImage={IMAGE}/>)
    const layer = screen.getByTestId('content-pane-background')
    expect(layer).toHaveClass('taskai-content-background--image')
    expect(layer.style.getPropertyValue('--agent-chat-background-image')).toBe(`url("${IMAGE}")`)
  })

  it('renders a muted looping video background', () => {
    mockVideoPlayback()
    render(<ContentPaneBackground backgroundVideo={VIDEO}/>)
    const video = document.querySelector('video') as HTMLVideoElement
    expect(video).toBeInTheDocument()
    expect(video).toHaveAttribute('src', VIDEO)
    expect(video.autoplay).toBe(true)
    expect(video.loop).toBe(true)
    expect(video.muted).toBe(true)
    expect(video.playsInline).toBe(true)
  })

  it('does not immediately replay the video on ended or pause', () => {
    const {play} = mockVideoPlayback()
    render(<ContentPaneBackground backgroundVideo={VIDEO}/>)
    const video = document.querySelector('video') as HTMLVideoElement
    play.mockClear()
    video.currentTime = 12
    fireEvent.ended(video)
    fireEvent.pause(video)
    expect(play).not.toHaveBeenCalled()
    expect(video.currentTime).toBe(12)
  })

  it('pauses while paused and resumes when active', () => {
    const {play, pause} = mockVideoPlayback()
    const {rerender} = render(<ContentPaneBackground backgroundVideo={VIDEO} paused/>)
    expect(pause).toHaveBeenCalled()
    expect(play).not.toHaveBeenCalled()

    play.mockClear()
    rerender(<ContentPaneBackground backgroundVideo={VIDEO} paused={false}/>)
    expect(play).toHaveBeenCalled()
  })

  it('pauses when hidden and resumes when visible', () => {
    const {play, pause} = mockVideoPlayback()
    render(<ContentPaneBackground backgroundVideo={VIDEO}/>)
    play.mockClear()

    Object.defineProperty(document, 'hidden', {configurable: true, value: true})
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(pause).toHaveBeenCalled()

    Object.defineProperty(document, 'hidden', {configurable: true, value: false})
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(play).toHaveBeenCalled()
  })

  it('hides the video after a playback error', async () => {
    mockVideoPlayback()
    render(<ContentPaneBackground backgroundVideo={VIDEO}/>)
    const video = document.querySelector('video') as HTMLVideoElement
    fireEvent.error(video)
    await waitFor(() => expect(document.querySelector('video')).toBeNull())
  })

  it('does not render a video when reduced motion is requested', () => {
    mockVideoPlayback()
    const original = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia
    try {
      render(<ContentPaneBackground backgroundVideo={VIDEO}/>)
      expect(document.querySelector('video')).toBeNull()
    } finally {
      window.matchMedia = original
    }
  })

  it('removes visibility listeners and pauses the video on unmount', () => {
    const {play, pause} = mockVideoPlayback()
    const {unmount} = render(<ContentPaneBackground backgroundVideo={VIDEO}/>)
    play.mockClear()
    pause.mockClear()

    unmount()
    expect(pause).toHaveBeenCalled()
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(play).not.toHaveBeenCalled()
  })
})
