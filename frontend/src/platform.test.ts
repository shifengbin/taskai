import {afterEach, describe, expect, it, vi} from 'vitest'

import {clearRememberedAdminPassword, copyTextToClipboard, hasRememberedAdminPasswordBridge, installAndroidBackBridge, openExternalURL, readRememberedAdminPassword, readTextFromClipboard, saveRememberedAdminPassword, selectNativeDirectory, setAppBackHandler, subscribeFilePathDrop} from './platform'

describe('platform adapter in remote mode', () => {
  afterEach(() => {
    delete (window as unknown as {__TASKAI_REMOTE__?: boolean}).__TASKAI_REMOTE__
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('uses navigator.clipboard in remote mode', async () => {
    Object.assign(window, {__TASKAI_REMOTE__: true})
    const writeText = vi.fn().mockResolvedValue(undefined)
    const readText = vi.fn().mockResolvedValue('剪贴板内容')
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText, readText}})
    await expect(copyTextToClipboard('复制内容')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('复制内容')
    await expect(readTextFromClipboard()).resolves.toBe('剪贴板内容')
  })

  it('opens external links through window.open', () => {
    Object.assign(window, {__TASKAI_REMOTE__: true})
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    openExternalURL('https://example.com')
    expect(open).toHaveBeenCalledWith('https://example.com', '_blank', 'noopener,noreferrer')
  })

  it('rejects native directory dialog and ignores file drop in remote mode', async () => {
    Object.assign(window, {__TASKAI_REMOTE__: true})
    await expect(selectNativeDirectory()).rejects.toThrow('服务器目录')
    const unsubscribe = subscribeFilePathDrop(vi.fn())
    expect(unsubscribe).toBeTypeOf('function')
    unsubscribe()
  })

  it('falls back to Android clipboard bridge when navigator.clipboard is unavailable', async () => {
    Object.assign(window, {__TASKAI_REMOTE__: true})
    const bridge = {copyText: vi.fn().mockReturnValue(true), pasteText: vi.fn().mockReturnValue('原生内容')}
    Object.assign(window, {TaskAIAndroid: bridge})
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: undefined})
    await expect(copyTextToClipboard('复制')).resolves.toBe(true)
    expect(bridge.copyText).toHaveBeenCalledWith('复制')
    await expect(readTextFromClipboard()).resolves.toBe('原生内容')
    delete (window as unknown as {TaskAIAndroid?: unknown}).TaskAIAndroid
  })

  it('reads, saves and clears remembered admin password through Android bridge', () => {
    const bridge = {
      getSavedAdminPassword: vi.fn().mockReturnValue('saved-pass'),
      saveAdminPassword: vi.fn().mockReturnValue(true),
      clearAdminPassword: vi.fn().mockReturnValue(true),
    }
    Object.assign(window, {TaskAIAndroid: bridge})
    expect(hasRememberedAdminPasswordBridge()).toBe(true)
    expect(readRememberedAdminPassword()).toBe('saved-pass')
    expect(saveRememberedAdminPassword('new-pass')).toBe(true)
    expect(bridge.saveAdminPassword).toHaveBeenCalledWith('new-pass')
    expect(clearRememberedAdminPassword()).toBe(true)
    expect(bridge.clearAdminPassword).toHaveBeenCalledTimes(1)
    delete (window as unknown as {TaskAIAndroid?: unknown}).TaskAIAndroid
    expect(hasRememberedAdminPasswordBridge()).toBe(false)
    expect(readRememberedAdminPassword()).toBe('')
    expect(saveRememberedAdminPassword('new-pass')).toBe(false)
    expect(clearRememberedAdminPassword()).toBe(false)
  })

  it('treats incomplete or failing Android credential bridge as unavailable', () => {
    Object.assign(window, {TaskAIAndroid: {copyText: vi.fn(), pasteText: vi.fn()}})
    expect(hasRememberedAdminPasswordBridge()).toBe(false)
    expect(readRememberedAdminPassword()).toBe('')
    expect(saveRememberedAdminPassword('x')).toBe(false)
    expect(clearRememberedAdminPassword()).toBe(false)

    Object.assign(window, {
      TaskAIAndroid: {
        getSavedAdminPassword: vi.fn(() => { throw new Error('boom') }),
        saveAdminPassword: vi.fn(() => { throw new Error('boom') }),
        clearAdminPassword: vi.fn(() => { throw new Error('boom') }),
      },
    })
    expect(readRememberedAdminPassword()).toBe('')
    expect(saveRememberedAdminPassword('x')).toBe(false)
    expect(clearRememberedAdminPassword()).toBe(false)
    delete (window as unknown as {TaskAIAndroid?: unknown}).TaskAIAndroid
  })

  it('installs Android back handler that closes dialogs before app navigation', () => {
    Object.assign(window, {__TASKAI_REMOTE__: true})
    const uninstall = installAndroidBackBridge()
    const back = (window as unknown as {__taskaiHandleBack?: () => boolean}).__taskaiHandleBack
    expect(back).toBeTypeOf('function')
    const appHandler = vi.fn().mockReturnValue(true)
    setAppBackHandler(appHandler)
    expect(back?.()).toBe(true)
    expect(appHandler).toHaveBeenCalledTimes(1)

    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('data-state', 'open')
    document.body.appendChild(dialog)
    const escapeListener = vi.fn()
    document.addEventListener('keydown', escapeListener)
    expect(back?.()).toBe(true)
    expect(escapeListener).toHaveBeenCalled()
    expect(appHandler).toHaveBeenCalledTimes(1)
    document.removeEventListener('keydown', escapeListener)
    dialog.remove()
    setAppBackHandler(undefined)
    uninstall()
    expect((window as unknown as {__taskaiHandleBack?: unknown}).__taskaiHandleBack).toBeUndefined()
  })
})
