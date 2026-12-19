import { expect, test, vi } from 'vitest'
import { startupTracker } from './startup'

test('startup paints only newly observed stages, even for combined and repeated replies', () => {
  const paint = vi.fn()
  const { startupProgress: receive } = startupTracker(paint)
  receive({ ping: 11 }, false)
  receive({ desktop: {}, project: [] }, false)
  receive({ desktop: {} }, false)
  receive({ offline: true, patches: [] }, true)
  receive({ list: [], project: [] }, false)
  expect(paint.mock.calls).toEqual([[2, 'Получаем серверы'], [4, 'Автономный режим']])
})
