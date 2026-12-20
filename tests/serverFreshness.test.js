import test from 'node:test'
import assert from 'node:assert/strict'
import { serverReading, serverCount, hasFreshServers } from '../src/domain/serverFreshness.ts'
import { serverStatus } from '../src/domain/portalStatus.ts'

const now = +new Date(2026, 11, 20, 12, 15, 20)
const servers = [
  { id: 'server1', name: 'Mirror', online: true, players: 2450, max: 2500 },
  { id: 'server2', name: 'Eclipse', online: false, players: 500, max: 1000 },
]
const feed = { servers, lastRefresh: now, offline: false, savedAt: 0, serverIssue: '' }

test('only online servers contribute until exactly three minutes, without inventing a network error', () => {
  const live = serverReading(feed, now + 179999)
  assert.equal(live.total, 2450)
  assert.equal(live.status, '2 450 онлайн')
  const expired = serverReading(feed, now + 180000)
  assert.equal(expired.total, undefined)
  assert.equal(expired.issue, '')
  assert.equal(expired.previous, true)
  assert.match(expired.status, /Устарело.*12:15:20/)
  assert.equal(hasFreshServers(feed, now - 1), false)
  assert.equal(hasFreshServers({ ...feed, servers: [] }, now), false)
  assert.equal(hasFreshServers({ ...feed, offline: true }, now), false)
})

test('recent saved counts are historical until the first live response', () => {
  const state = { ...feed, servers: [], lastRefresh: 0 }
  const snapshot = { rows: servers, time: now }
  serverStatus(state, { offline: true, portalIssue: 'network', snapshot }, now)
  const saved = serverReading(state, now)
  assert.equal(saved.fresh, false)
  assert.equal(saved.total, undefined)
  assert.match(saved.checked, /Копия.*12:15:20/)
  assert.equal(serverCount(state.servers[0], saved.snapshot), '2 450 / 2 500')
  assert.equal(state.servers[0].online, false)
  serverStatus(state, { list: servers }, now + 1)
  assert.equal(serverReading(state, now + 1).total, 2450)
  assert.equal(serverReading(state, now + 1).previous, false)
})
