import { afterEach, expect, it, vi } from 'vitest'
import { prepareBanners } from './preload'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function environment(playing = false) {
  vi.useFakeTimers()
  let wake: () => void = () => {}
  const create = vi.fn()
  const observe = vi.fn()
  const disconnect = vi.fn()
  vi.stubGlobal('document', {
    hidden: false, body: { matches: () => playing },
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { create(); wake = callback }
    observe = observe
    disconnect = disconnect
  })
  return { create, observe, disconnect, resume() { playing = false; wake() } }
}

it('prepares just the next physical slot after eight seconds, including wraparound', () => {
  const { create } = environment()
  const request = vi.fn()
  const stop = prepareBanners(4, 3, request)
  vi.advanceTimersByTime(7999)
  expect(request).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(request).toHaveBeenCalledWith(0)
  vi.runAllTimers()
  expect(request).toHaveBeenCalledOnce()
  expect(create).not.toHaveBeenCalled()
  stop()
})

it('cancels the former destination after a jump, and pending work on unmount', () => {
  environment()
  const request = vi.fn()
  const stop = prepareBanners(4, 0, request)
  vi.advanceTimersByTime(7900)
  stop()
  const cancel = prepareBanners(4, 2, request)
  vi.advanceTimersByTime(200)
  expect(request).not.toHaveBeenCalled()
  cancel()
  vi.runAllTimers()
  expect(request).not.toHaveBeenCalled()
})

it('pauses during gameplay and prepares once when the foreground becomes available', () => {
  const { observe, disconnect, resume } = environment(true)
  const request = vi.fn()
  const stop = prepareBanners(4, 1, request)
  vi.advanceTimersByTime(9000)
  expect(request).not.toHaveBeenCalled()
  expect(observe).toHaveBeenCalledOnce()
  resume()
  vi.advanceTimersByTime(200)
  expect(request).toHaveBeenCalledWith(2)
  expect(disconnect).toHaveBeenCalled()
  stop()
  vi.runAllTimers()
  expect(request).toHaveBeenCalledOnce()
})
