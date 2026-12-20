import test from 'node:test'
import assert from 'node:assert/strict'
import { measuredPing, recordPing, pingStats, reached, weekdays } from '../src/domain/serverInsights.ts'

test('ICMP aggregates only valid replies, separately per server and only the latest 20', () => {
  for (const ms of [null, -1, NaN, undefined]) recordPing('a', ms)
  assert.equal(pingStats('a'), null)
  for (let ms = 1; ms <= 21; ms++) recordPing('a', ms)
  assert.deepEqual(pingStats('a'), { low:2, high:21, mean:12, count:20 })
  assert.equal(pingStats('b'), null)
})

test('Slot checks wait for the full group and skip offline or overfull servers', () => {
  const item = { online:true, players:96, max:100 }
  assert.ok(reached(item, 4))
  assert.ok(!reached(item, 5))
  assert.ok(!reached({ ...item, online:false }, 1))
  assert.ok(!reached({ ...item, players:101 }, 1))
  assert.ok(!reached(item, 0))
  assert.ok(!reached(item, undefined))
})

test('Weekday averages start on Monday and weight calendar days equally', () => {
  const rows = [[1,20],[1,40],[8,70],[7,0]].map(([d, players]) => ({time:+new Date(2024,0,d,12),players}))
  assert.deepEqual(weekdays(rows,100), [50,null,null,null,null,null,0])
  assert.deepEqual(weekdays(rows,0), Array(7).fill(null))
})

test('a current ping requires a live server and recent nonnegative reply', () => {
  const item = {id:'server1', online:true}
  const s = {timings:{server1:0}, measuredAt:{server1:10_000}}
  assert.equal(measuredPing(s, item, 99_999), 0)
  assert.equal(measuredPing(s, item, 100_000), null)
  assert.equal(measuredPing(s, item, 9_999), null)
  assert.equal(measuredPing(s, undefined, 10_000), null)
  assert.equal(measuredPing(s, {...item, online:false}, 10_000), null)
  assert.equal(measuredPing({...s, offline:true}, item, 10_000), null)
  for (const bad of [null, undefined, -1, NaN, Infinity])
    assert.equal(measuredPing({...s, timings:{server1:bad}}, item, 10_000), null)
})
