import test from 'node:test'
import assert from 'node:assert/strict'
import { attempts, recordUpdate, canDefer, deferredReady } from '../ui/domain/updateHistory.js'
import { repairPreferences } from '../ui/domain/preferences.js'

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
  const state = { runningEdition: 'Enhanced', availableVersion: '0.8.27', updateProgress: null }
  assert.equal(canDefer(state, '0.8.27'), true)
  assert.equal(canDefer(state, '0.8.28'), false)
  assert.equal(deferredReady(state), false)
  state.afterGame = '0.8.27'
  assert.equal(deferredReady(state), false)
  state.runningEdition = ''
  assert.equal(deferredReady(state), true)
  assert.equal(canDefer(state, '0.8.27'), false)
  for (const change of [{ pendingServer: 'Mirror' }, { launchChecking: true }, { rageInstalling: true }, { rageRunning: true }, {gameStarting: true}]) {
    assert.ok(canDefer({...state, ...change}, '0.8.27'))
    assert.equal(deferredReady({ ...state, ...change }), false)
  }
  for (const change of [{ updateProgress: 0 },
    { availableVersion: '0.8.28' }, { afterGame: '' }])
    assert.equal(deferredReady({ ...state, ...change }), false)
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
