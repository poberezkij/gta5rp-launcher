import test from 'node:test'
import assert from 'node:assert/strict'
import { launchView } from '../ui/domain/launch.js'
import { brands } from '../ui/brands.js'
const game = { edition: 'Legacy' }
const view = (s, choice = game, online = true) => launchView({ rage: true, ...s }, true, choice, online)

test('Game, client and server checks lead to the relevant action', () => {
  assert.equal(view({}, null).action, 'Указать папку')
  assert.equal(view({ rage: false }).action, 'Настроить')
  assert.equal(view({}, game, false).phase, 'refresh')
  assert.equal(view({}).phase, 'ready')
  assert.equal(launchView({ official: true }, false, null, false).action, 'Играть')
})
test('Launching never reports a server connection based on process state alone', () => {
  const s = { pendingServer: 'Mirror', launchChecking: true }
  assert.equal(view(s).action, 'Проверка…')
  s.launchChecking = false
  s.launchElapsed = 10
  assert.match(view(s).hint, /Ожидаем/)
  s.rageRunning = true
  assert.match(view(s).hint, /RAGE MP/)
  s.launchElapsed = 50
  assert.match(view(s).hint, /магазин/)
  assert.equal(view(s).disabled, true)
  const running = view({ ...s, runningEdition: 'Legacy', gamePid: 123 })
  assert.equal(running.label, 'GTA V Legacy запущена')
  assert.doesNotMatch(running.label + running.hint, /Mirror|\d+:\d+/)
})
test('Exit needs a PID, and the play action returns after both processes exit', () => {
  assert.equal(view({ runningEdition: 'Legacy' }).disabled, true)
  assert.equal(view({ runningEdition: 'Enhanced', gamePid: 123 }).action, 'Закрыть игру')
  assert.equal(view({ rageRunning: true }).phase, 'waiting')
  assert.equal(view({ retry: true }).action, 'Повторить')
  assert.equal(view({}).action, 'Играть')
})
test('Bundled community logos have local SVG paths', () => {
  for (const name of ['discord', 'telegram', 'vk', 'youtube']) assert.match(brands[name], /^[Mm][0-9]/)
})

test('A lingering RAGE client offers its existing window, never a second launch', () => {
  for (const retry of [true, false]) {
    const item = view({ rageRunning: true, retry })
    assert.equal(item.action,'Открыть RAGE MP')
    assert.ok(!item.disabled)
  }
  assert.equal(view({pendingServer:'Mirror', rageRunning:true}).phase, 'pending')
})
