import test from 'node:test'
import assert from 'node:assert/strict'
import { readPopulation } from '../src/domain/population.ts'
import { chartSeries, chartHint } from '../src/domain/populationChart.ts'
import { weekdays } from '../src/domain/serverInsights.ts'

test('history drops corrupt rows and keeps valid counts, including zero, in a mixed row', () => {
  for (const broken of [undefined, '{', 'null', '{}', '[null]', '[false]'])
    assert.deepEqual(readPopulation(broken), [])
  const input = JSON.stringify([
    {time: 1, counts: {server1: 0, server2: -1, server3: '12', server4: 20}},
    {time: Number.MAX_SAFE_INTEGER, counts: {server1: 20}},
    {time: '2', counts: {}}, {time: 3, counts: []}, {time: 4, counts: null},
  ])
  assert.deepEqual(readPopulation(input), [{time: 1, counts: {server1: 0, server4: 20}}])
})

test('loading an old oversized history respects the same 750-sample cap as the writer', () => {
  const rows = Array.from({length: 755}, (_, time) => ({time, counts: {server1: time}}))
  assert.deepEqual(readPopulation(JSON.stringify(rows)), rows.slice(-750))
})

test('chart readings are chronological, repeated times use the last valid value only', () => {
  const now = 5_000_000
  const samples = [
    {time: now, players: 1}, {time: now - 60_000, players: 4},
    {time: now, players: 10}, {time: now, players: -1}, null,
  ]
  const series = chartSeries('24h', now, samples, [], 'server1')
  assert.deepEqual(series.points.map(p => p.players), [4, 10])
  assert.equal(series.average, 7)
  assert.equal(chartHint(series, now).point.players, 10)
  assert.deepEqual(samples.map(p => p?.players), [1, 4, 10, -1, undefined])
})

test('out-of-range timestamps cannot produce an invalid weekday bucket', () => {
  const rows = [{time: Number.MAX_SAFE_INTEGER, players: 200}, null]
  assert.deepEqual(weekdays(rows, 100), Array(7).fill(null))
})
