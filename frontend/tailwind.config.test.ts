import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {describe, expect, it} from 'vitest'

const require = createRequire(import.meta.url)
const config = require('./tailwind.config.cjs') as {
  theme: {
    extend: {
      colors: {snap: Record<string, string>}
      fontFamily: Record<string, string[]>
      borderRadius: Record<string, string>
    }
  }
}

describe('Nebula visual tokens', () => {
  it('uses the Nebula font stack for body, display, and terminal content', () => {
    expect(config.theme.extend.fontFamily).toMatchObject({
      sans: ['"Sora"', '"Noto Sans SC"', 'sans-serif'],
      display: ['"Chakra Petch"', '"Noto Sans SC"', 'sans-serif'],
      mono: ['"JetBrains Mono Variable"', 'ui-monospace', 'monospace'],
    })
  })

  it('keeps the Nebula surface aliases available to existing UI classes', () => {
    expect(config.theme.extend.colors.snap).toMatchObject({
      canvas: 'var(--snap-canvas)',
      surface: 'var(--snap-surface)',
      'surface-2': 'var(--snap-surface-2)',
      detail: 'var(--snap-detail)',
      overlay: 'var(--snap-overlay)',
      drawer: 'var(--snap-drawer)',
      'drawer-header': 'var(--snap-drawer-header)',
      ink: 'var(--snap-ink)',
      muted: 'var(--snap-muted)',
      outline: 'var(--snap-outline)',
      cobalt: 'rgb(var(--snap-cobalt-rgb) / <alpha-value>)',
      violet: 'var(--snap-violet)',
    })
  })

  it('uses 30% transparency surfaces for side question drawer and opaque header', () => {
    const styles = readFileSync('src/style.css', 'utf8')
    expect(styles).toContain('--snap-drawer: rgba(255, 255, 255, 0.7);')
    expect(styles).toContain('--snap-drawer-header: rgba(255, 255, 255, 0.97);')
    expect(styles).toContain('--snap-drawer: rgba(22, 29, 54, 0.7);')
    expect(styles).toContain('--snap-drawer-header: rgba(22, 29, 54, 0.97);')
    const compactStyles = readFileSync('src/compact-chat.css', 'utf8')
    expect(compactStyles).toContain('--compact-drawer-bg: rgba(255, 255, 255, 0.7);')
    expect(compactStyles).toContain('--compact-drawer-bg: rgba(33, 33, 33, 0.7);')
    expect(compactStyles).toContain('[data-testid^="agent-side-question-"]:not([data-testid="agent-side-question-panel"])')
  })

  it('defines RGB channels for cobalt so opacity modifiers render', () => {
    const styles = readFileSync('src/style.css', 'utf8')
    expect(styles).toContain('--snap-cobalt-rgb: 11 165 190;')
    expect(styles).toContain('--snap-cobalt-rgb: 45 226 230;')
  })

  it('uses Nebula geometry for compact, card, and overlay surfaces', () => {
    expect(config.theme.extend.borderRadius).toMatchObject({
      'snap-sm': '8px',
      snap: '10px',
      'snap-lg': '10px',
    })
  })
})
