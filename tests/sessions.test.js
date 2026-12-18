import test from 'node:test'
import assert from 'node:assert/strict'
import { recentSessions, activityDays, timeSince } from '../ui/domain/sessions.js'
const row = (start, end, edition = 'Legacy') => ({ start, end, edition })
test('overlapping observations are merged by edition without changing storage', () => {
  const history = [
    row(10, 25),
    row(3, 8),
    row(1, 5),
    row(2, 7, 'Enhanced'),
    null,
    row(3, 2),
    row(25, 26),
  ]
  const copy = structuredClone(history)
  const sessions = recentSessions(history, 20)
  assert.deepEqual(sessions, [row(10, 20), row(1, 8), row(2, 7, 'Enhanced')])
  assert.deepEqual(history, copy)
  assert.equal(timeSince(sessions, 0, 20), 17)
})
test('local midnight separates days and the current day stops at now', () => {
  const midnight = +new Date(2026, 0, 1)
  const days = activityDays([row(midnight - 5000, midnight + 8000)], new Date(midnight + 3000), 3)
  assert.deepEqual(
    days.map((d) => d.ms),
    [0, 5000, 3000],
  )
})
