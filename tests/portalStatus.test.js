import test from 'node:test'
import assert from 'node:assert/strict'
import { portalMessage, portalRetries, serverStatus } from '../src/domain/portalStatus.ts'
import { launchView } from '../src/domain/launch.ts'

test('network, HTTP and page format errors have different labels', () => {
  const labels = ['network','site','format'].map(portalMessage)
  assert.equal(new Set(labels).size, 3)
  assert.match(labels[2], /Формат/)
})

test('network retries are bounded and cancelled independently when fresh data arrives', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const requests = []
  const receive = portalRetries(cmd => requests.push(cmd))
  const offline = { offline: true, portalIssue: 'network' }
  receive(offline)
  receive({ project: [], unavailable: 'project', portalIssue: 'network' })
  receive({ patches: [], unavailable: 'patches', portalIssue: 'network' })
  receive({ patches: [{id: 'patch1'}] })
  t.mock.timers.tick(2999)
  assert.deepEqual(requests, [])
  t.mock.timers.tick(1)
  assert.deepEqual(requests, ['refresh', 'projects'])
  receive({ project: [{id: 'news1'}] })
  for (const delay of [12000, 30000]) {
    receive(offline)
    t.mock.timers.tick(delay - 1)
    assert.equal(requests.length, 2)
    t.mock.timers.tick(1)
    assert.equal(requests.pop(), 'refresh')
  }
  receive(offline)
  t.mock.timers.tick(120000)
  assert.equal(requests.length, 2)
  receive({ list: [{id: 'server1'}] })
  receive(offline)
  t.mock.timers.tick(3000)
  assert.equal(requests.length, 3)
})

test('network recovery wakes only failed feeds, including exhausted and suspended retries', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const requests = []
  let hidden = false
  const receive = portalRetries(cmd => requests.push(cmd), () => hidden)
  const down = { offline: true, portalIssue: 'network' }
  for (const ms of [3000, 12000, 30000, 60000]) {
    receive(down)
    t.mock.timers.tick(ms)
  }
  assert.equal(requests.length, 3)
  receive({ project: [], portalIssue: 'network', unavailable: 'project' })
  hidden = true
  t.mock.timers.tick(5000)
  receive.resume()
  assert.equal(requests.length, 3)
  hidden = false
  receive.resume()
  receive.resume()
  assert.deepEqual(requests.slice(3), ['refresh', 'projects'])
  receive({ list: [] })
  receive({ project: [] })
  receive.resume()
  t.mock.timers.tick(60000)
  assert.equal(requests.length, 5)
  assert.equal(receive.waitingForServers(), false)
})

test('HTTP and format failures do not cause repeated portal requests', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const receive = portalRetries(() => assert.fail('Unexpected retry'))
  receive({ offline: true, portalIssue: 'network' })
  receive({ offline: true, portalIssue: 'site' })
  receive({ project: [], unavailable: 'project', portalIssue: 'format' })
  t.mock.timers.tick(120000)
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

test('a partial refresh keeps the last news array available to notifications', () => {
  const news = [{ id: 'article1', title: 'News', date: '2026-12-01' }]
  const state = { news }
  assert.ok(serverStatus(state, { list: [] }))
  assert.equal(state.news, news)
  assert.ok(serverStatus(state, { list: [], news: [] }))
  assert.deepEqual(state.news, [])
})
