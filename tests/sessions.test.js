import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarMonth, totals, recentSessions, activityDays, timeSince } from '../ui/domain/sessions.js'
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

test('week and fortnight end on Sunday even across a year boundary', () => {
  for (const date of [new Date(2026, 0, 1), new Date(2026, 0, 4), new Date(2026, 0, 5)]) {
    for (const n of [7, 14]) {
      const days = activityDays([row(+date - 1000, +date + 1000)], date, n)
      assert.equal(days[0].day.getDay(), 1)
      assert.equal(days.at(-1).day.getDay(), 0)
      assert.equal(
        days.reduce((sum, d) => sum + d.ms, 0),
        date.getDay() === 1 && n === 7 ? 0 : 1000,
      )
    }
    assert.equal(+activityDays([], date, 30).at(-1).day, +date)
  }
})

test('calendar covers all local dates in short, leap and long months without future time', () => {
  for (const [year, month, count] of [[2024, 1, 29], [2026, 1, 28], [2026, 8, 30], [2026, 11, 31]]) {
    const now = new Date(year, month, 5, 12)
    const start = +new Date(year, month, 1)
    const days = calendarMonth([row(start - 1000, start + 2000), row(+now - 1000, +now + 600000000)], now)
    assert.equal(days.length, count)
    assert.equal(+days[0].day, start)
    assert.equal(days.at(-1).day.getDate(), count)
    assert.equal(days[0].ms, 2000)
    assert.equal(days[4].ms, 1000)
    assert.ok(days.slice(5).every(d => d.ms === 0))
  }
})

test('calendar splits a session across December and January', () => {
  const now = new Date(2027, 0, 1, 1)
  const start = +new Date(2027, 0, 1)
  const history = [row(start - 4000, start + 5000)]
  assert.equal(calendarMonth(history, now, new Date(2026, 11, 1)).at(-1).ms, 4000)
  assert.equal(calendarMonth(history, now)[0].ms, 5000)
})

test('saved history retains launch server and counts overlapping samples once', () => {
  const sessions = recentSessions([{ ...row(1, 5), server: 'Mirror' }, row(2, 6), row(8, 11)], 12)
  assert.equal(sessions[1].server, 'Mirror')
  assert.equal(sessions[0].server, undefined)
  assert.deepEqual(totals(sessions, 12), [8, 4, 5])
  assert.deepEqual(totals([], 12), [0, 0, 0])
})
