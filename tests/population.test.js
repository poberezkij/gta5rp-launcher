import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sample,
  hourly,
  dayAxis,
  hourRange,
  recentChange,
  free,
  elapsed,
  byFavorite,
  moveFavorite,
  pingAge,
  populationSummary,
  populationStats,
  occupancy,
} from '../ui/domain/population.js'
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
  assert.deepEqual(populationStats(samples, 'a', now), { average: 45, peak: 90, count: 2 })
  assert.equal(populationStats(samples, 'b', now), null)
  assert.deepEqual(hourly(samples, 'a', now).filter(x => x != null), [0, 90])
})

test('no invented population between samples', () => {
  const now = +new Date(2026, 11, 18, 16, 48)
  const s = { id: 'server1', players: 1, max: 1, online: true }
  assert.ok(!free(s))
  let h = sample([], [s], now)
  h = sample(h, [{ ...s, players: 0 }], now)
  assert.equal(h.length, 1)
  assert.deepEqual(hourly(h, s.id, now).slice(15, 17), [null, 0])
  assert.equal(sample(h, [], now + 86400000).length, 1)
  assert.equal(elapsed(3661000), '01:01:01')
  assert.ok(!free({ ...s, players: 0, online: false }))
})

test('server history covers local midnight through the last second of today', () => {
  const start = +new Date(2026, 11, 18)
  const next = +new Date(2026, 11, 19)
  const samples = [start - 1, start, start + 3599999, start + 3600000, next - 1, next]
    .map((time, i) => ({ time, counts: { a: [700, 0, 10, 40, 30, 600][i] } }))
  const hours = hourly(samples, 'a', next - 1)
  assert.equal(hours.length, 24)
  assert.deepEqual(hours.slice(0, 3), [5, 40, null])
  assert.equal(hours[23], 30)
  assert.deepEqual(populationStats(samples, 'a', next - 1), { average: 20, peak: 40, count: 4 })
  assert.deepEqual(populationStats(samples, 'a', next), { average: 600, peak: 600, count: 1 })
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
  assert.deepEqual(hourly(history, 'a', now).filter(x => x != null), [12])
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
test('ping age and history exclude missing and expired samples', () => {
  assert.equal(pingAge(0, 62000), '1 мин назад')
  assert.equal(pingAge(5500, 7000), '1 с назад')
  assert.match(
    populationSummary(
      [
        { time: 0, counts: { a: 500 } },
        { time: 86400001, counts: { a: 0 } },
        { time: 86400002, counts: { a: 10 } },
      ],
      'a',
      86400003,
    ),
    /онлайн 5 · пик 10 · замеров 2/,
  )
})
