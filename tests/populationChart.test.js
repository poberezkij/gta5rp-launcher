import test from 'node:test'
import assert from 'node:assert/strict'
import { apiRange, chartSeries, chartHint, chartStep } from '../src/domain/populationChart.ts'

const hour = 3600000
const midnight = +new Date(2026, 11, 18)
const now = midnight + 8 * hour
const local = [{ time: now, counts: { server26: 500, server1: 250 } }]
const samples = [
  { time: midnight - 1, players: 100 },
  { time: midnight, players: 0 },
  { time: midnight + hour / 4, players: 3000 },
  { time: now + hour, players: 7000 },
]

test('Today and 24 hours share a request, with independent bounds and stats', () => {
  assert.equal(apiRange('today'), apiRange('24h'))
  const today = chartSeries('today', now, samples, local, 'server26')
  const rolling = chartSeries('24h', now, samples, local, 'server26')
  assert.equal(today.start, midnight)
  assert.equal(today.average, 1500)
  assert.equal(today.peak, 3000)
  assert.deepEqual(today.ticks.map(t => t.label), ['00:00', '06:00', '12:00', '18:00', '00:00'])
  assert.equal(rolling.end - rolling.start, 24 * hour)
  assert.equal(rolling.points.length, 3)
  assert.equal(chartHint(today, midnight).point.players, 0)
  assert.equal(chartHint(today, midnight + 4 * hour).note, 'Нет данных')
  assert.deepEqual(chartHint(today, today.end), { label: '23:00 – 00:00', note: 'Час ещё не наступил' })
})

test('Empty, stale or invalid results only fall back to measurements for this server', () => {
  const result = chartSeries('today', now, [samples[0], { time: now, players: null }], local, 'server1')
  assert.equal(result.external, false)
  assert.equal(result.average, 250)
  const empty = chartSeries('today', now, [], local, 'server27')
  assert.equal(empty.peak, null)
  assert.equal(empty.average, null)
  assert.equal(chartHint(empty, now).point, undefined)
  assert.equal(chartSeries('today', +new Date(2026, 11, 19), samples, local, 'server26').points.length, 0)
})

test('Long range charts use sample timestamps and scale above the actual peak', () => {
  for (const days of [7, 30]) {
    const range = days + 'd'
    const result = chartSeries(range, now, samples, local, 'server26')
    assert.equal(apiRange(range), range)
    assert.equal(result.end - result.start, days * 24 * hour)
    assert.equal(result.ticks.at(-1).label, '18.12')
    assert.equal(chartHint(result, midnight).label, '18.12')
    assert.equal(chartHint(result, midnight).time, days === 30 ? '' : '00:00')
  }
  for (const peak of [0, 9, 41, 999, 3567, 4800, 8000, 100000]) {
    assert.ok(chartStep(peak) * 4 > peak)
  }
})
