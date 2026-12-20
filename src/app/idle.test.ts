import { afterEach, expect, it, vi } from 'vitest'
import { watchActivity } from './idle'

afterEach(() => vi.useRealTimers())

it('keeps the view active through input and emits one message per transition', () => {
  vi.useFakeTimers()
  const win = new EventTarget()
  const notify = vi.fn()
  const stop = watchActivity(win, notify)
  vi.advanceTimersByTime(5900)
  for (let i = 0; i < 100; i++) win.dispatchEvent(new Event('pointermove'))
  vi.advanceTimersByTime(5900)
  expect(notify).not.toHaveBeenCalled()
  vi.advanceTimersByTime(12000)
  expect(notify.mock.calls).toEqual([[true]])
  win.dispatchEvent(new Event('keydown'))
  win.dispatchEvent(new Event('click'))
  expect(notify.mock.calls).toEqual([[true], [false]])
  vi.advanceTimersByTime(6000)
  win.dispatchEvent(new Event('focus'))
  expect(notify.mock.calls).toEqual([[true], [false], [true], [false]])
  stop()
  expect(vi.getTimerCount()).toBe(0)
})

it('stops listening when an idle page is unloaded', () => {
  vi.useFakeTimers()
  const win = new EventTarget()
  const notify = vi.fn()
  const stop = watchActivity(win, notify)
  vi.advanceTimersByTime(6000)
  stop()
  win.dispatchEvent(new Event('input'))
  expect(notify.mock.calls).toEqual([[true]])
  expect(vi.getTimerCount()).toBe(0)
})
