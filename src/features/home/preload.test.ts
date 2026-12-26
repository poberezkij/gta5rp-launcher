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
  return { create, observe, disconnect, play() { playing = true; wake() }, resume() { playing = false; wake() } }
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
  expect(create).toHaveBeenCalledOnce()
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
  stop()
  expect(disconnect).toHaveBeenCalled()
  vi.runAllTimers()
  expect(request).toHaveBeenCalledOnce()
})

it('drops an already prepared full cover during play and ignores short wake-ups', () => {
  const { play, resume } = environment()
  const request = vi.fn()
  const stop = prepareBanners(4, 0, request)
  vi.advanceTimersByTime(8000)
  expect(request.mock.calls).toEqual([[1]])
  play()
  play()
  expect(request.mock.calls).toEqual([[1], [undefined]])
  resume()
  vi.advanceTimersByTime(90)
  play()
  vi.advanceTimersByTime(5000)
  expect(request).toHaveBeenCalledTimes(2)
  resume()
  vi.advanceTimersByTime(200)
  expect(request.mock.calls).toEqual([[1], [undefined], [1]])
  stop()
  expect(vi.getTimerCount()).toBe(0)
})
