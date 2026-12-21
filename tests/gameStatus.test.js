import test from 'node:test'
import assert from 'node:assert/strict'
import { launch } from '../src/features/launch/session.ts'
import { applyGameStatus, watchLaunchResult } from '../src/domain/gameStatus.ts'
import { launchView, gameForServer } from '../src/domain/launch.ts'

const game = { edition: 'Legacy' }
const checking = () => ({
  ...launch, launchChecking: true, pendingServer: 'Mirror', rage: true,
})
const poll = { game: '', pending: 'Mirror', waitId: 'w1' }

test('a late initial game snapshot cannot override a newer exit or open game', () => {
  for (const initial of [{ initialGame: true }, { version: '0.9.11' }]) {
    for (const [first, latest] of [['Legacy', ''], ['', 'Enhanced']]) {
      for (const reversed of [true, false]) {
        const s = { ...launch }
        const events = [{ ...initial, game: first }, { game: latest }]
        for (const event of reversed ? events.reverse() : events) applyGameStatus(s, event)
        assert.equal(s.runningEdition, latest)
        assert.equal(!!launchView(s, {}, game, true).disabled, !!latest)
      }
    }
  }
})

test('a process without a game window never triggers the after-launch action', () => {
  const s = checking()
  assert.equal(applyGameStatus(s, { ...poll, gameStarting: true }).started, false)
  assert.equal(launchView(s, {}, game, true).action, 'Запуск игры…')
  assert.equal(applyGameStatus(s, { game: '', gameStarting: true, cancelled: 'w1' }).started, false)
  assert.equal(launchView(s, {}, game, true).disabled, true)
  assert.equal(applyGameStatus(s, poll), null)
  assert.equal(applyGameStatus(s, { game: 'Legacy' }).started, true)
  assert.equal(s.gameStarting, false)
})

test('receiving a wait token enables controls and partial polls preserve that token', () => {
  const s = checking()
  applyGameStatus(s, { ...poll, waitId: null })
  assert.equal(applyGameStatus(s, poll).controlsChanged, true)
  assert.equal(applyGameStatus(s, { ...poll }).controlsChanged, false)
  assert.equal(applyGameStatus(s, { game: '', pending: 'Mirror' }).controlsChanged, false)
  assert.equal(s.waitId, 'w1')
})

test('late cancellation cannot end another wait and old polls cannot replace a running game', () => {
  const s = checking()
  applyGameStatus(s, poll)
  applyGameStatus(s, { game: '', cancelled: 'w1' })
  assert.equal(launchView(s, {}, game, true).action, 'Повторить')
  applyGameStatus(s, { ...poll, waitId: 'w2' })
  assert.equal(applyGameStatus(s, { game: '', cancelled: 'w1' }), null)
  assert.equal(applyGameStatus(s, poll), null)
  assert.equal(s.waitId, 'w2')
  assert.equal(applyGameStatus(s, { game: 'Legacy' }).started, true)
  for (const late of [poll, { ...poll, waitId: 'w2' }, { game: '', timedOut: true }, { game: '', cancelled: 'w2' }]) {
    assert.equal(applyGameStatus(s, late), null)
    assert.equal(launchView(s, {}, game, true).disabled, true)
    assert.equal(launchView(s, {}, game, true).action, 'Игра запущена')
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
    { ...poll, pending: 7 }, { ...poll, timedOut: true }, { ...poll, gameStarting: 'true' },
    { ...poll, cancelled: 'w1' }, { ...poll, rageInstalling: null }, { ...poll, waitId: 7 }, { ...poll, rageRunning: 'false' }]) {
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
  const watch = watchLaunchResult(s, dispatch, () => lost++)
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
  assert.equal(launchView(s, {}, game, true).action, 'Повторить')
})

test('the delivery timer cannot interrupt an accepted launch, GTA V or a later retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const next of [poll, { game: 'Enhanced' }, null]) {
    const s = checking()
    await watchLaunchResult(s, Promise.resolve(), () => assert.fail('stale timer'))
    if (next) applyGameStatus(s, next)
    else {
      t.mock.timers.tick(100)
      await watchLaunchResult(s, Promise.resolve(), () => assert.fail('new attempt'))
    }
    const before = structuredClone(s)
    t.mock.timers.tick(next ? 10_000 : 9_900)
    assert.deepEqual(s, before)
  }
})

test('a cancel acknowledgement after the idle poll still refreshes the retry action', () => {
  const s = checking()
  applyGameStatus(s, poll)
  applyGameStatus(s, { game: '' })
  const result = applyGameStatus(s, { game: '', cancelled: 'w1' })
  assert.equal(result.changed, false)
  assert.equal(result.controlsChanged, true)
  assert.equal(launchView(s, {}, game, true).action, 'Повторить')
})
