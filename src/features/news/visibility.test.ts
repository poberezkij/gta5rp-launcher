import { afterEach, expect, it, vi } from 'vitest'
import { mediaVisible } from './visibility'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('shares visibility monitoring and releases on tray or prolonged minimisation only', () => {
  vi.useFakeTimers()
  let tray = false
  let change: () => void = () => {}
  const observe = vi.fn(), disconnect = vi.fn()
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { change = callback }
    observe = observe
    disconnect = disconnect
  })
  const doc = Object.assign(new EventTarget(), { hidden: false, body: { classList: { contains: () => tray } } })
  vi.stubGlobal('document', doc)
  const log: boolean[] = []
  const stop = mediaVisible.subscribe(value => log.push(value))
  const stopSecond = mediaVisible.subscribe(() => {})
  expect(observe).toHaveBeenCalledOnce()
  const hide = (value: boolean) => {
    doc.hidden = value
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  hide(true)
  vi.advanceTimersByTime(600)
  hide(false)
  vi.advanceTimersByTime(2000)
  expect(log).toEqual([true])
  tray = true
  change()
  expect(log.at(-1)).toBe(false)
  tray = false
  change()
  hide(true)
  vi.advanceTimersByTime(2000)
  expect(log).toEqual([true, false, true, false])
  stopSecond()
  expect(disconnect).not.toHaveBeenCalled()
  stop()
  expect(disconnect).toHaveBeenCalledOnce()
  hide(false)
  expect(log.at(-1)).toBe(false)
})
