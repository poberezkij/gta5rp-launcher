import test from 'node:test'
import assert from 'node:assert/strict'
import { portalMessage, serverStatus } from '../ui/domain/portalStatus.js'
import { launchView } from '../ui/domain/launch.js'

test('network, HTTP and page format errors have different labels', () => {
  const labels = ['network','site','format'].map(portalMessage)
  assert.equal(new Set(labels).size, 3)
  assert.match(labels[2], /Формат/)
})

test('saved servers survive a cold offline start but cannot offer a launch or slots', () => {
  const state = { servers: [], rage: true, lastRefresh: 0 }
  const server = { id: 'server26', name: 'Mirror', players: 123, max: 3500, online: true }
  const failure = { offline: true, portalIssue: 'format', snapshot: {rows: [server], time: 100} }
  assert.equal(serverStatus(state, failure), false)
  assert.equal(state.servers[0].online, false)
  assert.equal(state.lastRefresh, 0)
  assert.equal(state.savedAt, 100)
  assert.equal(launchView(state, {edition:'Legacy'}, false).phase, 'refresh')
  assert.ok(serverStatus(state, { list: [{...server, players: 140}], news: [] }, 200))
  assert.equal(state.serverIssue, '')
  assert.equal(state.savedAt, 0)
  assert.equal(state.offline, false)
  assert.equal(serverStatus(state, failure), false)
  assert.equal(state.lastRefresh, 200)
  assert.equal(state.servers[0].players, 140)
})
