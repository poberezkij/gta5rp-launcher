import test from 'node:test'
import assert from 'node:assert/strict'
import { swipeStep, recordFailure } from '../ui/domain/feed.js'

test('Banner swipe respects intent and ignores scrolling and taps', () => {
  assert.equal(swipeStep(0, 0), 0)
  assert.equal(swipeStep(45, 0), 0)
  assert.equal(swipeStep(60, -50), 0)
  assert.equal(swipeStep(-60, 12), 1)
  assert.equal(swipeStep(120, 10), -1)
})
const item = (min, source = 'launch') => ({
  id: 'event' + min, date: new Date(60000 * min).toISOString(),
  desc: 'Ошибка', source, title: 'Тест',
})
test('Repeated alerts retain the new unread identity without losing unrelated alerts', () => {
  const history = [item(10, 'update'), item(0)]
  const result = recordFailure(history, item(29))
  assert.equal(result.length, 2)
  assert.equal(result[0].count, 2)
  assert.equal(result[0].id, 'event29')
  assert.equal(result[1].source, 'update')
  assert.equal(recordFailure(result, item(32))[0].count, 3)
  assert.equal(history[1].count, undefined)
})
test('The notification window is bounded and keeps distinct failures separate', () => {
  assert.equal(recordFailure([item(0)], item(30)).length, 2)
  assert.equal(recordFailure([item(1)], item(0)).length, 2)
  assert.equal(recordFailure([item(0)], { ...item(1), desc:'Другая ошибка' }).length, 2)
  assert.equal(recordFailure([1,2,3,4,5].map(i => item(i * 60)), item(360)).length, 5)
})
