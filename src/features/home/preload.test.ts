import { afterEach, expect, it, vi } from 'vitest'
import { prepareBanners } from './preload'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('staggers neighbours, pauses during gameplay and cancels pending work on unmount', () => {
  vi.useFakeTimers()
  let playing = true
  let wake: () => void = () => {}
  const observe = vi.fn()
  const disconnect = vi.fn()
  vi.stubGlobal('document', {
    hidden: false, body: { matches: () => playing },
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { wake = callback }
    observe = observe
    disconnect = disconnect
  })
  const ready = new Set<number>()
  const stop = prepareBanners(4, () => 1, ready)
  vi.advanceTimersByTime(2500)
  expect(ready.size).toBe(0)
  expect(observe).toHaveBeenCalledOnce()
  playing = false
  wake()
  vi.advanceTimersByTime(200)
  expect([...ready]).toEqual([2])
  expect(disconnect).toHaveBeenCalled()
  stop()
  vi.runAllTimers()
  expect([...ready]).toEqual([2])
})
