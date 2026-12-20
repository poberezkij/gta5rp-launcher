import test from 'node:test'
import assert from 'node:assert/strict'
import { state } from '../ui/core/state.js'
import { applyGameStatus, watchLaunchResult } from '../ui/domain/gameStatus.ts'
import { launchView, gameForServer } from '../ui/domain/launch.ts'

const game = { edition: 'Legacy' }
const checking = () => ({
  ...state, launchChecking: true, launchProgress: { ...game }, pendingServer: 'Mirror', rage: true,
})
const poll = { game: '', pending: 'Mirror', waitId: 'w1', elapsed: 3, launch: { ...game, seen: ['rage'] } }

test('a later poll wins over an out-of-order launch response and released windows stay released', () => {
  const s = checking()
  applyGameStatus(s, { ...poll, launch: { ...game, released: true, seen: ['rage', 'eac'] } })
  assert.equal(applyGameStatus(s, { ...poll, elapsed: 0 }), null)
  assert.equal(applyGameStatus(s, poll), null)
  assert.equal(s.launchProgress.released, true)
  assert.equal(s.launchElapsed, 3)
  assert.match(launchView(s, game, true).label, /Easy Anti-Cheat/)
})

test('receiving a wait token enables controls and partial polls preserve that token', () => {
  const s = checking()
  applyGameStatus(s, { ...poll, waitId: null })
  assert.equal(applyGameStatus(s, poll).stageChanged, true)
  const reordered = { ...poll, launch: { seen: ['rage'], edition: 'Legacy' } }
  assert.equal(applyGameStatus(s, reordered).stageChanged, false)
  applyGameStatus(s, { game: '', pending: 'Mirror' })
  assert.equal(s.waitId, 'w1')
  assert.equal(s.launchElapsed, 3)
  assert.deepEqual(s.launchProgress.seen, ['rage'])
})

test('late cancellation cannot end another wait and old polls cannot replace a running game', () => {
  const s = checking()
  applyGameStatus(s, poll)
  applyGameStatus(s, { game: '', cancelled: 'w1' })
  assert.equal(launchView(s, game, true).action, 'Повторить')
  applyGameStatus(s, { ...poll, waitId: 'w2' })
  assert.equal(applyGameStatus(s, { game: '', cancelled: 'w1' }), null)
  assert.equal(applyGameStatus(s, poll), null)
  assert.equal(s.waitId, 'w2')
  assert.equal(applyGameStatus(s, { game: 'Legacy' }).started, true)
  for (const late of [poll, { ...poll, waitId: 'w2' }, { game: '', timedOut: true }, { game: '', cancelled: 'w2' }]) {
    assert.equal(applyGameStatus(s, late), null)
    assert.equal(launchView(s, game, true).disabled, true)
    assert.equal(launchView(s, game, true).action, 'Игра запущена')
  }
  assert.equal(applyGameStatus(s, { game: '' }).reconnect, true)
  assert.equal(s.reconnect, 'Mirror')
  assert.equal(s.retry, false)
})

test('malformed native data cannot replace a valid pending launch', () => {
  const s = checking()
  applyGameStatus(s, poll)
  const before = structuredClone(s)
  for (const bad of [null, {}, { game: 'unknown' }, { game: false }, { game: 'Legacy', pending: 'Mirror' },
    { ...poll, launch: { ...game, seen: {} } }, { ...poll, launch: { ...game, already: [true] } },
    { ...poll, elapsed: -1 }, { ...poll, elapsed: Infinity }, { ...poll, waitId: 7 }, { ...poll, rageRunning: 'false' }]) {
    assert.equal(applyGameStatus(s, bad), null)
    assert.deepEqual(s, before)
  }
  assert.equal(gameForServer([{edition:'bad', active:true}, game]), game)
})

test('delivery timeout starts after the native command returns, never during consent or a download', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const s = checking()
  s.rageSetupStage = 'confirm'
  let delivered, lost = 0
  const dispatch = new Promise(resolve => { delivered = resolve })
  const watch = watchLaunchResult(s, s.launchProgress, dispatch, () => lost++)
  t.mock.timers.tick(180_000)
  assert.equal(s.launchChecking, true)
  assert.equal(lost, 0)
  delivered()
  await watch
  t.mock.timers.tick(9_999)
  assert.equal(lost, 0)
  t.mock.timers.tick(1)
  assert.equal(lost, 1)
  assert.equal(s.launchChecking, false)
  assert.equal(s.rageSetupStage, '')
  assert.equal(s.pendingServer, '')
  assert.equal(launchView(s, game, true).action, 'Повторить')
})

test('the delivery timer cannot interrupt an accepted launch, GTA V or a later retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const next of [poll, { game: 'Enhanced' }, null]) {
    const s = checking()
    await watchLaunchResult(s, s.launchProgress, Promise.resolve(), () => assert.fail('stale timer'))
    if (next) applyGameStatus(s, next)
    else Object.assign(s, checking())
    const before = structuredClone(s)
    t.mock.timers.tick(10_000)
    assert.deepEqual(s, before)
  }
})

test('a cancel acknowledgement after the idle poll still refreshes the retry action', () => {
  const s = checking()
  applyGameStatus(s, poll)
  applyGameStatus(s, { game: '' })
  const result = applyGameStatus(s, { game: '', cancelled: 'w1' })
  assert.equal(result.changed, false)
  assert.equal(result.stageChanged, true)
  assert.equal(launchView(s, game, true).action, 'Повторить')
})
