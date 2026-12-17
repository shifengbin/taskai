import {useEffect, useId, useMemo, useState} from 'react'

import {cn} from './ui'
import shapeCapsule from '../assets/openbot-avatar/forme-capsule.webp'
import shapeCarre from '../assets/openbot-avatar/forme-carre.webp'
import shapeCercle from '../assets/openbot-avatar/forme-cercle.webp'
import shapeGalet from '../assets/openbot-avatar/forme-galet.webp'
import shapeHexagone from '../assets/openbot-avatar/forme-hexagone.webp'
import shapeLosange from '../assets/openbot-avatar/forme-losange.webp'
import shapeNuage from '../assets/openbot-avatar/forme-nuage.webp'
import shapePentagone from '../assets/openbot-avatar/forme-pentagone.webp'
import shapeSquircle from '../assets/openbot-avatar/forme-squircle.webp'
import shapeTriangle from '../assets/openbot-avatar/forme-triangle.webp'

export type AgentCompactAvatarMood = 'idle' | 'thinking' | 'working' | 'waiting' | 'failed' | 'happy'

export interface AgentCompactAvatarProps {
  seed: string
  mood?: AgentCompactAvatarMood
  size?: number
  className?: string
}

const SHAPES = ['cercle', 'galet', 'squircle', 'capsule', 'triangle', 'hexagone', 'nuage', 'carre', 'losange', 'pentagone'] as const
type AvatarShapeId = (typeof SHAPES)[number]
type AvatarExpressionId = 'calm' | 'smile' | 'curious' | 'wink'

interface AvatarColor {
  fill: string
}

export interface AgentCompactAvatarProfile {
  shape: AvatarShapeId
  color: AvatarColor
  expression: AvatarExpressionId
  blush: boolean
  phaseMs: number
}

const SHAPE_URLS: Record<AvatarShapeId, string> = {
  cercle: shapeCercle,
  galet: shapeGalet,
  squircle: shapeSquircle,
  capsule: shapeCapsule,
  triangle: shapeTriangle,
  hexagone: shapeHexagone,
  nuage: shapeNuage,
  carre: shapeCarre,
  losange: shapeLosange,
  pentagone: shapePentagone,
}

const EXPRESSIONS: readonly AvatarExpressionId[] = ['calm', 'smile', 'curious', 'wink']
const COLORS: readonly AvatarColor[] = [
  {fill: '#ef6c6c'},
  {fill: '#f59e4b'},
  {fill: '#f0c44d'},
  {fill: '#5cc978'},
  {fill: '#3fc6b8'},
  {fill: '#5b9ff0'},
  {fill: '#6470e8'},
  {fill: '#9d7bf0'},
  {fill: '#ef78a8'},
  {fill: '#9ed158'},
]

const EYE_COLOR = '#fffdf8'
const TINT_BASE = 0.55
const TINT_GAMMA = 0.6
const TINT_SHEEN = 0.08
const TINT_SIZE = 256
const tintCache = new Map<string, Promise<string | null>>()

/** 根据 seed 稳定生成头像的形状、颜色、基础表情和细节。 */
export function agentCompactAvatarProfile(seed: string): AgentCompactAvatarProfile {
  const value = seed || 'agent'
  return {
    shape: pick(SHAPES, value, 'shape'),
    color: pick(COLORS, value, 'color'),
    expression: pick(EXPRESSIONS, value, 'expression'),
    blush: hashSeed(`${value}:blush`) % 3 !== 0,
    phaseMs: hashSeed(`${value}:phase`) % 3200,
  }
}

/**
 * 参考 OpenBot 的 plush 代理头像：使用 Bloub（MIT）形状素材并按 OpenBot 的 tint 曲线上色，
 * 叠加白色椭圆眼睛与状态表情。
 */
export function AgentCompactAvatar({seed, mood = 'idle', size = 32, className}: AgentCompactAvatarProps) {
  const profile = useMemo(() => agentCompactAvatarProfile(seed), [seed])
  const [tintedUrl, setTintedUrl] = useState<string | null>(null)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/gu, '')
  const shapeUrl = SHAPE_URLS[profile.shape]
  const expression = avatarExpression(profile.expression, mood)

  useEffect(() => {
    let active = true
    setTintedUrl(null)
    void tintAvatarShape(profile.shape, profile.color.fill).then((url) => {
      if (active && url) {
        setTintedUrl(url)
      }
    })
    return () => {
      active = false
    }
  }, [profile.shape, profile.color.fill])

  return (
    <span
      className={cn('agent-svg-avatar', `agent-svg-avatar--${mood}`, className)}
      style={{width: size, height: size}}
      data-avatar="generated"
      data-avatar-style="openbot-plush"
      data-avatar-shape={profile.shape}
      data-avatar-color={profile.color.fill}
      data-avatar-expression={profile.expression}
      aria-hidden="true"
    >
      <span className="agent-svg-avatar-art">
        {tintedUrl ? (
          <img className="agent-svg-avatar-body" src={tintedUrl} alt="" draggable={false}/>
        ) : (
          <span
            className="agent-svg-avatar-body agent-svg-avatar-body--fallback"
            style={{
              backgroundColor: profile.color.fill,
              WebkitMaskImage: `url(${shapeUrl})`,
              maskImage: `url(${shapeUrl})`,
            }}
          />
        )}
        <svg className="agent-svg-avatar-face-layer" viewBox="0 0 100 100" role="presentation" focusable="false">
          <AvatarFace expression={expression} mood={mood} phaseMs={profile.phaseMs}/>
        </svg>
      </span>
    </span>
  )
}

function avatarExpression(
  base: AvatarExpressionId,
  mood: AgentCompactAvatarMood,
): AvatarExpressionId | 'happy' | 'failed' | 'thinking' | 'working' | 'waiting' {
  switch (mood) {
    case 'happy':
      return 'happy'
    case 'failed':
      return 'failed'
    case 'thinking':
      return 'thinking'
    case 'working':
      return 'working'
    case 'waiting':
      return 'waiting'
    default:
      return base
  }
}

type AvatarFaceExpression = ReturnType<typeof avatarExpression>

function AvatarFace({expression, mood, phaseMs}: {
  expression: AvatarFaceExpression
  mood: AgentCompactAvatarMood
  phaseMs: number
}) {
  const phaseStyle = {animationDelay: `-${phaseMs}ms`}
  if (expression === 'failed') {
    // 难过表情：两只眼睛向外下方倾斜。
    return (
      <g className="agent-svg-avatar-face" data-mood={mood}>
        <ellipse cx="37" cy="49" rx="4.4" ry="7" transform="rotate(18 37 49)" fill={EYE_COLOR}/>
        <ellipse cx="63" cy="49" rx="4.4" ry="7" transform="rotate(-18 63 49)" fill={EYE_COLOR}/>
      </g>
    )
  }
  if (expression === 'happy' || expression === 'smile') {
    // OpenBot 风格的弯月笑眼。
    return (
      <g className="agent-svg-avatar-face" data-mood={mood}>
        <g fill="none" stroke={EYE_COLOR} strokeWidth="4.6" strokeLinecap="round">
          <path d="M28 50Q35.5 41.5 43 50"/>
          <path d="M57 50Q64.5 41.5 72 50"/>
        </g>
      </g>
    )
  }
  const waiting = expression === 'waiting' || expression === 'curious'
  const rx = waiting ? 5.6 : expression === 'working' ? 5.1 : 5
  const ry = waiting ? 9 : expression === 'working' ? 7.4 : 8
  const cy = waiting ? 47.5 : 48.5
  const rightEye = expression === 'wink'
    ? <path d="M57 49Q64 42 71 49" stroke={EYE_COLOR} strokeWidth="4.4" strokeLinecap="round" fill="none"/>
    : <ellipse cx="63" cy={cy} rx={rx} ry={ry} fill={EYE_COLOR}/>
  return (
    <g className="agent-svg-avatar-face" data-mood={mood}>
      <g className="agent-svg-avatar-eyes" style={phaseStyle}>
        <g className={expression === 'thinking' || expression === 'working' ? 'agent-svg-avatar-look' : undefined}>
          <ellipse cx="37" cy={cy} rx={rx} ry={ry} fill={EYE_COLOR}/>
          {rightEye}
        </g>
      </g>
    </g>
  )
}

/** 复刻 Bloub/OpenBot 的 plush 上色曲线，把灰色形状素材染成头像主色。 */
function buildTintRamp(hex: string): Uint8ClampedArray {
  const value = Number.parseInt(hex.slice(1), 16)
  const rgb = [
    srgbToLinear(((value >> 16) & 255) / 255),
    srgbToLinear(((value >> 8) & 255) / 255),
    srgbToLinear((value & 255) / 255),
  ]
  const base = srgbToLinear(TINT_BASE)
  const ramp = new Uint8ClampedArray(768)
  for (let level = 0; level < 256; level += 1) {
    const factor = (srgbToLinear(level / 255) / base) ** TINT_GAMMA
    const sheen = TINT_SHEEN * Math.max(0, (level / 255 - TINT_BASE) / 0.45) ** 2
    for (let channel = 0; channel < 3; channel += 1) {
      const tinted = Math.min(1, rgb[channel] * factor)
      ramp[level * 3 + channel] = Math.round(linearToSrgb(tinted + (1 - tinted) * sheen) * 255)
    }
  }
  return ramp
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
}

function loadAvatarImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('读取头像形状失败'))
    image.src = url
  })
}

function tintAvatarShape(shape: AvatarShapeId, color: string): Promise<string | null> {
  const url = SHAPE_URLS[shape]
  const key = `${color.toLowerCase()}|${url}`
  const cached = tintCache.get(key)
  if (cached) {
    return cached
  }
  const task = loadAvatarImage(url)
    .then((image) => {
      const canvas = document.createElement('canvas')
      canvas.width = TINT_SIZE
      canvas.height = TINT_SIZE
      const context = canvas.getContext('2d', {willReadFrequently: true})
      if (!context) {
        return null
      }
      context.drawImage(image, 0, 0, TINT_SIZE, TINT_SIZE)
      const pixels = context.getImageData(0, 0, TINT_SIZE, TINT_SIZE)
      const ramp = buildTintRamp(color)
      const data = pixels.data
      for (let index = 0; index < data.length; index += 4) {
        const offset = data[index] * 3
        data[index] = ramp[offset]
        data[index + 1] = ramp[offset + 1]
        data[index + 2] = ramp[offset + 2]
      }
      context.putImageData(pixels, 0, 0)
      return canvas.toDataURL('image/webp', 0.92)
    })
    .catch(() => null)
    .then((result) => {
      if (result === null) {
        tintCache.delete(key)
      }
      return result
    })
  tintCache.set(key, task)
  return task
}

function pick<T>(items: readonly T[], seed: string, key: string): T {
  return items[hashSeed(`${seed}:${key}`) % items.length]
}

function hashSeed(value: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}
