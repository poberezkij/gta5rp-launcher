import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sample,
  hourly,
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
  const now = 100000000
  const samples = [-86400000, -3600000, 0, 10].map((t, i) => ({ time: now + t, counts: { a: [120, 0, 90, 130][i] } }))
  assert.deepEqual(populationStats(samples, 'a', now), { average: 45, peak: 90, count: 2 })
  assert.equal(populationStats(samples, 'b', now), null)
  assert.deepEqual(hourly(samples, 'a', now).filter(x => x != null), [0, 90])
})

test('no invented population between samples', () => {
  const now = 100000000
  const s = { id: 'server1', players: 1, max: 1, online: true }
  assert.ok(!free(s))
  let h = sample([], [s], now)
  h = sample(h, [{ ...s, players: 0 }], now)
  assert.equal(h.length, 1)
  assert.deepEqual(hourly(h, s.id, now).slice(-2), [null, 0])
  assert.equal(sample(h, [], now + 86400000).length, 1)
  assert.equal(elapsed(3661000), '01:01:01')
  assert.ok(!free({ ...s, players: 0, online: false }))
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
