import test from 'node:test'
import assert from 'node:assert/strict'
import { chartSeries } from '../src/domain/populationChart.ts'
import {
  sample,
  dayAxis,
  hourRange,
  recentChange,
  free,
  byFavorite,
  moveFavorite,
  occupancy,
} from '../src/domain/population.ts'
test('occupancy distinguishes a full server from a last available slot and missing data', () => {
  const item = { online: true, players: 3499, max: 3500 }
  assert.deepEqual(occupancy(item), { remaining: 1, percent: 99, level: 'bad' })
  assert.deepEqual(occupancy({ ...item, players: 3986 }), { remaining: 0, percent: 100, level: 'bad' })
  assert.deepEqual(occupancy({ ...item, players: 0 }), { remaining: 3500, percent: 0, level: 'good' })
  assert.equal(occupancy({ ...item, max: 0 }), null)
  assert.equal(occupancy({ ...item, online: false }), null)
})

test('daily metrics exclude missing hours, future and expired samples', () => {
  const now = +new Date(2026, 11, 18, 16, 48)
  const samples = [-86400000, -3600000, 0, 10].map((t, i) => ({ time: now + t, counts: { a: [120, 0, 90, 130][i] } }))
  const series = chartSeries('today', now, [], samples, 'a')
  assert.equal(series.average, 45)
  assert.equal(series.peak, 90)
  assert.deepEqual(series.points.map(p => p.players), [0, 90])
  assert.equal(chartSeries('today', now, [], samples, 'b').average, null)
})

test('no invented population between samples', () => {
  const now = +new Date(2026, 11, 18, 16, 48)
  const s = { id: 'server1', players: 1, max: 1, online: true }
  assert.ok(!free(s))
  let h = sample([], [s], now)
  h = sample(h, [{ ...s, players: 0 }], now)
  assert.equal(h.length, 1)
  assert.deepEqual(chartSeries('today', now, [], h, s.id).points, [{ time: now, players: 0 }])
  assert.equal(sample(h, [], now + 86400000).length, 1)
  assert.ok(!free({ ...s, players: 0, online: false }))
})

test('server history covers local midnight through the last second of today', () => {
  const start = +new Date(2026, 11, 18)
  const next = +new Date(2026, 11, 19)
  const samples = [start - 1, start, start + 3599999, start + 3600000, next - 1, next]
    .map((time, i) => ({ time, counts: { a: [700, 0, 10, 40, 30, 600][i] } }))
  const today = chartSeries('today', next - 1, [], samples, 'a')
  assert.deepEqual(today.points.map(p => p.players), [0, 10, 40, 30])
  assert.equal(today.average, 20)
  assert.equal(today.peak, 40)
  assert.deepEqual(chartSeries('today', next, [], samples, 'a').points, [{time:next, players:600}])
  assert.deepEqual(dayAxis, ['00:00', '06:00', '12:00', '18:00', '00:00'])
  assert.equal(hourRange(0), '00:00 – 01:00')
  assert.equal(hourRange(16), '16:00 – 17:00')
  assert.equal(hourRange(23), '23:00 – 00:00')
})

test('15-minute comparison still works across a local day boundary', () => {
  const now = +new Date(2027, 0, 1, 0, 5)
  const server = { id: 'a', online: true, players: 12 }
  const history = sample([{time: now - 900000, counts: {a: 20}}], [server], now)
  assert.equal(recentChange(history, 'a', 12, now), -8)
  assert.deepEqual(chartSeries('today', now, [], history, 'a').points, [{ time: now, players: 12 }])
})

test('favorites keep their order and unknown servers retain theirs', () => {
  const ids = moveFavorite(new Set(['a', 'b']), 'b', 'a')
  const list = ['c', 'a', 'd', 'b'].map((id) => ({ id }))
  assert.deepEqual(
    list.sort(byFavorite(ids)).map((s) => s.id),
    ['b', 'a', 'c', 'd'],
  )
  assert.equal(moveFavorite(ids, 'c', 'b'), ids)
})

test('invalid player counts never produce free slots, negative bars or false trends', () => {
  const item = { id: 'a', online: true, players: 2, max: 10 }
  const now = 1_000_000
  for (const bad of [null, -1, 0.1, '7', Infinity, NaN]) {
    const invalid = { ...item, players: bad }
    assert.equal(free(invalid), false)
    assert.equal(occupancy(invalid), null)
    assert.equal(occupancy({ ...item, max: bad }), null)
    assert.deepEqual(sample([], [invalid], now)[0].counts, {})
    const history = [{time: now - 900_000, counts: {a: bad}}]
    assert.equal(recentChange(history, 'a', 2, now), null)
  }
  const mixed = [
    { time: now - 900_000, counts: {a: -1} },
    { time: now - 898_000, counts: {a: 9} },
    { time: now - 900_500, counts: {a: 6} },
  ]
  assert.equal(recentChange(mixed, 'a', 2, now), -4)
})
