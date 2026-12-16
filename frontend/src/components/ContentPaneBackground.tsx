import {useEffect, useRef, useState, type CSSProperties} from 'react'

import {usePrefersReducedMotion} from '../motion'
import {cn} from './ui'

export interface ContentPaneBackgroundProps {
  backgroundImage?: string
  backgroundVideo?: string
  paused?: boolean
}

/** 右侧内容区公共背景：只在背景设置变化时重建，不随会话或视图切换卸载。 */
export function ContentPaneBackground({backgroundImage, backgroundVideo, paused = false}: ContentPaneBackgroundProps) {
  const [videoReady, setVideoReady] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const reducedMotion = usePrefersReducedMotion()
  const showVideo = Boolean(backgroundVideo) && !reducedMotion && !videoFailed

  useEffect(() => {
    setVideoReady(false)
    setVideoFailed(false)
  }, [backgroundVideo])

  // 背景视频持续循环播放；页面隐藏或被终端视图盖住时暂停，恢复后继续。
  useEffect(() => {
    const video = videoRef.current
    if (!video || !backgroundVideo || reducedMotion || videoFailed) {
      return
    }
    const sync = () => {
      if (document.hidden || paused) {
        video.pause()
        return
      }
      const playing = video.play()
      if (playing) {
        void playing.catch(() => {})
      }
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [backgroundVideo, reducedMotion, videoFailed, paused])

  // 视频元素卸载时停止播放，避免媒体资源继续占用；卸载时 ref 已置空，需要提前捕获元素。
  useEffect(() => {
    const video = videoRef.current
    if (!video) {
      return
    }
    return () => video.pause()
  }, [backgroundVideo, reducedMotion, videoFailed])

  if (!backgroundImage && !backgroundVideo) {
    return null
  }

  const showImage = Boolean(backgroundImage) && !showVideo
  return (
    <div
      className={cn('taskai-content-background pointer-events-none absolute inset-0 overflow-hidden', showImage && 'taskai-content-background--image')}
      data-testid="content-pane-background"
      aria-hidden="true"
      style={showImage ? {'--agent-chat-background-image': `url("${backgroundImage}")`} as CSSProperties : undefined}
    >
      {showVideo && (
        <>
          <video
            ref={videoRef}
            className={cn('pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300', videoReady ? 'opacity-100' : 'opacity-0')}
            src={backgroundVideo}
            autoPlay
            loop
            muted
            playsInline
            aria-hidden="true"
            tabIndex={-1}
            onCanPlay={() => setVideoReady(true)}
            onError={() => setVideoFailed(true)}
          />
          <div className="pointer-events-none absolute inset-0" style={{backgroundColor: 'var(--snap-surface)'}}/>
        </>
      )}
    </div>
  )
}
