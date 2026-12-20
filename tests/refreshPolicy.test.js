import test from 'node:test'
import assert from 'node:assert/strict'
import { allowBackgroundRefresh } from '../src/domain/probes.ts'

test('latency probes pause during handoff, behind the game and in the tray', () => {
  const idle = { inTray: false, pendingServer: '', launchChecking: false,
    gameStarting: false, rageInstalling: false, runningEdition: '' }
  assert.ok(allowBackgroundRefresh(idle, false, false))
  for (const reason of [{ inTray: true }, { pendingServer: 'Mirror' },
    { launchChecking: true }, { gameStarting: true }, { rageInstalling: true }]) {
    assert.equal(allowBackgroundRefresh({ ...idle, ...reason }, false, true), false)
  }
  for (const runningEdition of ['Legacy', 'Enhanced']) {
    const playing = { ...idle, runningEdition }
    assert.equal(allowBackgroundRefresh(playing, false, false), false)
    assert.equal(allowBackgroundRefresh(playing, true, true), false)
    assert.equal(allowBackgroundRefresh(playing, false, true), true)
  }
})
