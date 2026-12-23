import test from 'node:test'
import assert from 'node:assert/strict'
import { launchView, storeCheck } from '../src/domain/launch.ts'
import { brands } from '../src/components/ui/brands.ts'
const game = { edition: 'Legacy' }
test('Store checks keep unknown, closed and open separate without claiming account access', () => {
  for (const platform of ['steam', 'egs', 'rgl']) {
    assert.match(storeCheck({platform}, {}).detail, /Не удалось/)
    assert.match(storeCheck({platform}, {[platform]:false}).detail, /не обнаружен/)
    assert.match(storeCheck({platform}, {[platform]:true}).detail, /Клиент открыт/)
  }
  assert.equal(storeCheck(null).name, 'Магазин')
  assert.equal(storeCheck({platform:'custom'}).name, 'Магазин')
})
const view = (s, choice = game, online = true) => launchView({ rage: true, ...s }, {}, choice, online)

test('the launch button stays stable while the client and the game start', () => {
  const pending = { pendingServer: 'Mirror' }
  const launching = view(pending)
  assert.equal(launching.phase, 'pending')
  assert.equal(launching.action, 'Запуск…')
  assert.equal(launching.disabled, true)
  const confirmation = view({ ...pending, launchChecking: true, rageSetupStage: 'confirm' })
  assert.equal(confirmation.action, launching.action)
  assert.match(confirmation.hint, /Windows/)
  assert.deepEqual(view({ ...pending, rageInstalling: true }), launching)
  assert.deepEqual(view({ ...pending, rageRunning: true }), launching)
  assert.deepEqual(view({ ...pending, gameStarting: true }), launching)
  assert.equal(view({ ...pending, runningEdition: 'Legacy' }).phase, 'running')
})

test('Game, client and server checks lead to the relevant action', () => {
  assert.equal(view({}, null).action, 'Указать папку')
  assert.equal(view({ rage: false }).action, 'Играть')
  assert.equal(view({}, game, false).phase, 'refresh')
  assert.equal(view({}).phase, 'ready')
})
test('Launching never reports a server connection based on process state alone', () => {
  const s = { pendingServer: 'Mirror', launchChecking: true }
  assert.equal(view(s).action, 'Проверка…')
  s.launchChecking = false
  s.rageRunning = true
  assert.match(view(s).hint, /Ожидаем/)
  assert.equal(view(s).disabled, true)
  const running = view({ ...s, runningEdition: 'Legacy' })
  assert.equal(running.label, 'Игра запущена')
  assert.match(running.hint, /GTA V Legacy/)
  assert.doesNotMatch(running.label + running.hint, /Mirror|\d+:\d+/)
})
test('Installation requires the game and an online server, and never enables a second launch', () => {
  const clean = { rage: false }
  assert.equal(view(clean, null).phase, 'setup')
  assert.equal(view(clean, game, false).phase, 'refresh')
  assert.equal(launchView(clean, {}, game, false, true).phase, 'choose')
  assert.equal(view(clean).phase, 'ready')
  for (const stage of ['download', 'confirm']) {
    const v = view({ ...clean, rageSetupStage: stage, pendingServer: 'Mirror' })
    assert.equal(v.disabled, true)
    assert.equal(v.action, 'Установка RAGE MP…')
    assert.match(v.hint, stage === 'download' ? /установщик/ : /Windows/)
  }
  assert.equal(view({ ...clean, rageInstalling: true }).disabled, true)
  assert.equal(view({ ...clean, rageInstalling: true }).action, 'Установка RAGE MP…')
  assert.equal(view({ ...clean, rageRunning: true }).phase, 'waiting')
  assert.equal(view({ pendingServer: 'Mirror', rageRunning: true }).phase, 'pending')
})
test('Both editions disable Play during a session and recover after exit', () => {
  for (const runningEdition of ['Legacy', 'Enhanced']) {
    const active = view({ runningEdition, rageRunning: true }, null, false)
    assert.equal(active.label, 'Игра запущена')
    assert.equal(active.hint, 'GTA V ' + runningEdition)
    assert.equal(active.action, 'В игре')
    assert.equal(active.disabled, true)
  }
  assert.equal(view({ rageRunning: true }).phase, 'waiting')
  assert.equal(view({}).action, 'Играть')
})
test('Bundled community logos have local SVG paths', () => {
  for (const name of ['discord', 'telegram', 'vk', 'youtube']) assert.match(brands[name], /^[Mm][0-9]/)
})

test('A lingering RAGE client keeps Play passive even after cancelling the wait', () => {
  const item = view({ rageRunning: true })
  assert.equal(item.action,'RAGE MP открыт')
  assert.equal(item.disabled, true)
  assert.equal(view({pendingServer:'Mirror', rageRunning:true}).phase, 'pending')
})
