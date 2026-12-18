import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, hourly, free, elapsed } from '../ui/domain/population.js'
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
