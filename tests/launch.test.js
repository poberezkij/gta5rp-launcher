import test from 'node:test'
import assert from 'node:assert/strict'
import { launchView, storeCheck } from '../ui/domain/launch.js'
import { brands } from '../ui/brands.js'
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
const view = (s, choice = game, online = true) => launchView({ rage: true, ...s }, choice, online)

test('slow RAGE MP opens guidance without stopping the download or hiding a running game', () => {
  for (const rageRunning of [true, false]) {
    const pending = { pendingServer: 'Mirror', rageRunning, rageInstalling: !rageRunning }
    for (const launchElapsed of [10, 89, 90, 3600]) {
      const result = view({...pending, launchElapsed})
      assert.equal(result.phase, 'pending')
      assert.equal(result.disabled, true)
      assert.equal(/RAGE MP.*загрузку.*магазин/.test(result.hint), launchElapsed >= 90)
    }
    assert.equal(view({...pending, launchElapsed: 3600, runningEdition: 'Legacy'}).phase, 'running')
  }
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
  s.launchElapsed = 10
  assert.match(view(s).hint, /Ожидаем/)
  s.rageRunning = true
  assert.match(view(s).hint, /RAGE MP/)
  s.launchElapsed = 50
  assert.match(view(s).hint, /загрузка файлов/)
  assert.equal(view(s).disabled, true)
  const running = view({ ...s, runningEdition: 'Legacy' })
  assert.equal(running.label, 'GTA V Legacy')
  assert.doesNotMatch(running.label + running.hint, /Mirror|\d+:\d+/)
})
test('Installation requires the game and an online server, and never enables a second launch', () => {
  const clean = { rage: false }
  assert.equal(view(clean, null).phase, 'setup')
  assert.equal(view(clean, game, false).phase, 'refresh')
  assert.equal(launchView(clean, game, false, true).phase, 'choose')
  assert.equal(view(clean).phase, 'ready')
  for (const stage of ['download', 'confirm']) {
    const v = view({ ...clean, rageSetupStage: stage, pendingServer: 'Mirror' })
    assert.equal(v.disabled, true)
    assert.match(v.hint, stage === 'download' ? /установщик/ : /Windows/)
  }
  assert.equal(view({ ...clean, rageInstalling: true }).disabled, true)
  assert.equal(view({ ...clean, rageRunning: true }).phase, 'waiting')
  assert.equal(view({ pendingServer: 'Mirror', rageRunning: true, launchElapsed: 1900 }).phase, 'pending')
})
test('Both editions disable Play during a session and recover after exit', () => {
  for (const runningEdition of ['Legacy', 'Enhanced']) {
    const active = view({ runningEdition, rageRunning: true, retry: true }, null, false)
    assert.equal(active.action, 'Игра запущена')
    assert.equal(active.disabled, true)
  }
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
