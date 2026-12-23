import test from 'node:test'
import assert from 'node:assert/strict'
import { attempts, recordUpdate, canDefer, deferredReady, resumeChecks } from '../src/domain/updateHistory.ts'
import { applyProgress } from '../src/domain/transfer.ts'
import { repairPreferences } from '../src/domain/preferences.ts'

function storage(seed) {
  const values = new Map(Object.entries(seed))
  return {
    key: i => [...values.keys()][i],
    get length() { return values.size },
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
}

test('Deferred installation requires the same offer, a stopped game and no pending launch', () => {
  const offer = { availableVersion: '0.8.27', updateProgress: null }
  const launch = { runningEdition: 'Enhanced' }
  assert.equal(canDefer(offer, '0.8.27', launch), true)
  assert.equal(canDefer(offer, '0.8.28', launch), false)
  assert.equal(deferredReady(offer, launch), false)
  offer.afterGame = '0.8.27'
  assert.equal(deferredReady(offer, launch), false)
  launch.runningEdition = ''
  assert.equal(deferredReady(offer, launch), true)
  assert.equal(canDefer(offer, '0.8.27', launch), false)
  for (const change of [{ pendingServer: 'Mirror' }, { launchChecking: true }, { rageInstalling: true }, { rageRunning: true }, {gameStarting: true}]) {
    const pending = { ...launch, ...change }
    assert.ok(canDefer(offer, '0.8.27', pending))
    assert.equal(deferredReady(offer, pending), false)
  }
  for (const change of [{ updateProgress: 0 },
    { availableVersion: '0.8.28' }, { afterGame: '' }])
    assert.equal(deferredReady({ ...offer, ...change }, launch), false)
})

test('Success is recorded only on startup of the requested version', () => {
  const db = storage({ updateAttempts: '{bad' })
  for (const version of ['0.8.25', '0.8.26']) {
    recordUpdate(db, version, 'pending')
    recordUpdate(db, '0.8.26', 'startup')
  }
  assert.deepEqual(attempts(db).map(x => x.result), ['installed', 'interrupted'])
  for (const result of ['failed', 'cancelled']) {
    recordUpdate(db, '0.8.27', 'pending')
    recordUpdate(db, '', result)
    recordUpdate(db, '0.8.27', 'startup')
    assert.equal(attempts(db)[0].result, result)
  }
  for (let i = 0; i < 42; i++) {
    recordUpdate(db, '0.8.27', 'pending')
    recordUpdate(db, '', 'cancelled')
  }
  assert.equal(attempts(db).length, 20)
})

test('Recovery keeps valid ordered favorites and avoids resetting history and consent', () => {
  const db = storage({ favorites: '["server4",3,["server8"],"server2","server4"]', watchSlots: '{',
    'gameFor.server4': 'Legacy', 'gameFor.server2': 'x', lastServer: 'server4', server: 'junk',
    playHistory: 'record', reporting: 'false' })
  assert.deepEqual(repairPreferences(db).sort(), ['favorites', 'gameFor.server2', 'server', 'watchSlots'])
  assert.deepEqual(repairPreferences(db), [])
  assert.equal(db.getItem('favorites'), '["server4","server2"]')
  assert.equal(db.getItem('watchSlots'), '[]')
  assert.equal(db.getItem('gameFor.server4'), 'Legacy')
  assert.equal(db.getItem('lastServer'), 'server4')
  assert.equal(db.getItem('playHistory'), 'record')
  assert.equal(db.getItem('reporting'), 'false')
})

test('a new transfer clears the cancelled attempt and its counters', () => {
  const state = { downloadId: 'old', cancelling: true, updateBytes: 120, downloadSize: 250 }
  applyProgress(state, { downloadId: 'new', phase: 'download', progress: 0 })
  assert.equal(state.downloadId, 'new')
  assert.equal(state.cancelling, false)
  assert.equal(state.updateBytes, 0)
  assert.equal(state.downloadSize, 0)
})

test('update history skips invalid dates and array-shaped status codes', () => {
  const valid = { version: '0.8.99', result: 'installed', at: 100 }
  const db = storage({ updateAttempts: JSON.stringify([null, { ...valid, at: 1e30 },
    { ...valid, result: ['failed'] }, valid]) })
  assert.deepEqual(attempts(db), [valid])
})

test('release checks resume once after reconnection and respect settings, backoff and transfers', () => {
  let now = 100
  let calls = 0
  const resume = resumeChecks(() => calls++, () => now)
  const failed = { releaseFailed: true, updateProgress: null }
  resume(failed, false)
  for (const blocked of [{ releaseFailed: false }, { releaseRetryAt: 200 }, { checkingRelease: true }, { updateProgress: 0 }])
    resume({ ...failed, ...blocked }, true)
  assert.equal(calls, 0)
  resume(failed, true)
  now += 10
  resume(failed, true)
  assert.equal(calls, 1)
  now += 30000
  resume(failed, true)
  assert.equal(calls, 2)
})

test('a reconnect during a check is consumed once and rechecks every guard on completion', () => {
  let now = 100
  let calls = 0
  const resume = resumeChecks(() => calls++, () => now)
  const running = { checkingRelease: true, releaseFailed: false, updateProgress: null }
  const failed = { ...running, checkingRelease: false, releaseFailed: true }
  for (const result of [{ releaseFailed: false }, { releaseRetryAt: 200 }, { updateProgress: 0 }]) {
    resume(running, true)
    resume({ ...failed, ...result }, true, 'settled')
    resume(failed, true, 'settled')
  }
  resume(running, true)
  resume(failed, false, 'settled')
  resume(running, false)
  resume(failed, true, 'settled')
  assert.equal(calls, 0)
  resume(running, true)
  resume(running, true)
  resume(failed, true, 'settled')
  assert.equal(calls, 1)
  resume(running, true)
  resume(failed, true, 'settled')
  now += 30_000
  resume(failed, true, 'settled')
  assert.equal(calls, 1)
})

test('a periodic release check shares the request guard but never counts as a reconnect', () => {
  let now = 100
  let calls = 0
  const resume = resumeChecks(() => calls++, () => now)
  const idle = { checkingRelease: false, releaseFailed: false, updateProgress: null }
  const running = { ...idle, checkingRelease: true }
  const failed = { ...idle, releaseFailed: true }
  resume(idle, false, 'periodic')
  for (const blocked of [running, { ...idle, releaseRetryAt: 200 }, { ...idle, updateProgress: 0 }])
    resume(blocked, true, 'periodic')
  resume(failed, true, 'settled')
  assert.equal(calls, 0)
  resume(idle, true, 'periodic')
  assert.equal(calls, 1)
  resume(running, true)
  resume(running, true, 'periodic')
  resume(failed, true, 'settled')
  assert.equal(calls, 2)
  resume(failed, true, 'periodic')
  assert.equal(calls, 2)
  now += 30_000
  resume(failed, true, 'periodic')
  assert.equal(calls, 3)
})
