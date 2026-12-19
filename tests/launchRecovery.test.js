import test from 'node:test'
import assert from 'node:assert/strict'
import { state } from '../ui/core/state.js'
import { bindNavigation } from '../ui/core/navigation.js'
import { current, selectedGame } from '../ui/core/select.js'
import { onStorageFailure, storedArray } from '../ui/core/storage.js'
import { launchChecks } from '../ui/domain/launch.js'
import { remedy } from '../ui/domain/remedies.js'

// Drive the real receive, selection and Play handlers. Never dispatch to Windows.
function element(tag = '') {
  return {
    tagName: tag.toUpperCase(), style: {setProperty() {}}, dataset: {}, children: [], hidden: true,
    classList: { toggle() {}, contains() { return false } },
    get childElementCount() { return this.children.length },
    get firstChild() { return this.children[0] },
    get lastChild() { return this.children.at(-1) },
    setAttribute() {}, removeAttribute() {}, querySelector() { return null },
    append(...items) { this.children.push(...items) },
    prepend(...items) { this.children.unshift(...items) },
    replaceChildren(...items) { this.children = items },
    showModal() { this.open = true }, close() { this.open = false },
  }
}
const elements = new Map()
const get = id => {
  if (!elements.has(id)) elements.set(id, element())
  return elements.get(id)
}
const commands = []
globalThis.document = { body: element(), createElement: element, querySelector: get, getElementById: get }
globalThis.window = { __TAURI__: { core: { async invoke(op, {message}) {
  assert.equal(op, 'dispatch')
  commands.push(message)
} } } }
globalThis.Node = { TEXT_NODE: 3 }
const disk = new Map()
let full = false
globalThis.localStorage = new Proxy({
  getItem(key) { return disk.get(key) ?? null },
  setItem(key, value) {
    if (full) throw new DOMException('Full', 'QuotaExceededError')
    disk.set(key, String(value))
  },
}, {
  get: (target, key) => key in target ? target[key] : target.getItem(key),
  set(target, key, value) { target.setItem(key, value); return true },
})
const { receive } = await import('../ui/events.js')
const { choose } = await import('../ui/screens/servers.js')
const { noticeCount } = await import('../ui/shell/notifications.js')
const { bindLaunch, launchStatus, selectEdition } = await import('../ui/shell/launch.js')
bindNavigation({ render() { launchStatus(); noticeCount() } })
bindLaunch()
const list = [
  {id: 'server1', name: 'Mirror', online: true, players: 1, max: 10},
  {id: 'server2', name: 'Eclipse', online: true, players: 2, max: 10},
]
const games = [{edition: 'Legacy'}, {edition: 'Enhanced'}]
const requests = () => commands.filter(c => c.startsWith('server'))
const play = () => get('play').onclick()
const option = label => get('body').children.find(b => b.textContent === label).onclick()
function ready() {
  Object.assign(state, { servers: list, games, rage: true, rageRepair: false,
    pendingServer: '', launchChecking: false, offline: false })
  full = false
  disk.clear()
  commands.length = 0
  disk.set('directNoticeV1', 'updater')
}

test('quota error keeps the first list, slot history, selection and a single launch in memory', t => {
  ready()
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
  const warnings = []
  onStorageFailure(message => warnings.push(message))
  Object.assign(state, { servers: [], offline: true })
  disk.set('watchSlots', '["server1"]')
  full = true
  receive({ list, news: [{id:'test', title:'Example'}] })
  assert.equal(state.servers, list)
  assert.equal(state.offline, false)
  assert.equal(get('play').disabled, false)
  assert.equal(storedArray('slotAlerts').length, 1)
  receive({ list, news: [] })
  assert.equal(storedArray('slotAlerts').length, 1)
  choose(list[1])
  selectEdition('Enhanced')
  assert.equal(current(), list[1])
  assert.equal(selectedGame(), games[1])
  play()
  play()
  assert.deepEqual(requests(), ['server2:Enhanced'])
  assert.equal(warnings.length, 1)
  assert.equal(disk.has('server'), false)
  assert.equal(disk.has('gameFor.server2'), false)
  full = false
  Object.assign(state, {pendingServer:'', launchChecking:false})
  selectEdition('Legacy')
  assert.equal(disk.get('gameFor.server2'), 'Legacy')
  choose(list[0])
  assert.equal(disk.get('server'), 'server1')
})

test('an unsaved launch acknowledgement still needs a click and is asked again', () => {
  ready()
  disk.delete('directNoticeV1')
  full = true
  launchStatus()
  play()
  const panel = document.body.lastChild
  assert.ok(panel.open)
  assert.deepEqual(requests(), [])
  panel.lastChild.lastChild.onclick()
  assert.deepEqual(requests(), ['server1:Legacy'])
  assert.equal(disk.has('directNoticeV1'), false)
  Object.assign(state, {pendingServer:'', launchChecking:false})
  launchStatus()
  play()
  assert.notEqual(document.body.lastChild, panel)
  document.body.lastChild.lastChild.firstChild.onclick()
  assert.equal(requests().length, 1)
})

for (const [missing, other] of [games, [...games].reverse()]) {
  test('missing ' + missing.edition + ' needs explicit fallback and keeps both server choices', t => {
    ready()
    const timer = globalThis.setTimeout
    t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
    selectEdition(missing.edition)
    choose(list[1])
    selectEdition(other.edition)
    choose(list[0])
    receive({ games: [other], rage: true })
    assert.equal(selectedGame(), undefined)
    assert.equal(get('play').dataset.phase, 'edition')
    const check = launchChecks(state, selectedGame(), missing.edition)[0]
    assert.equal(check.ok, false)
    assert.equal(check.command, 'pickGame:' + missing.edition)
    play()
    option('Отмена')
    play()
    option('Указать папку')
    assert.ok(commands.includes(check.command))
    assert.deepEqual(requests(), [])
    play()
    option('Играть один раз в ' + other.edition)
    assert.deepEqual(requests(), ['server1:' + other.edition])
    receive({command:requests()[0], error:'Запуск RAGE MP отменён в Windows.'})
    assert.equal(get('play').dataset.phase, 'edition')
    play()
    option('Играть один раз в ' + other.edition)
    receive({command:requests()[1], error:'Windows не запустила установщик RAGE MP'})
    get('dialog').close()
    assert.equal(disk.get('gameFor.server1'), missing.edition)
    assert.equal(disk.get('gameFor.server2'), other.edition)
    receive({ games, rage: true })
    assert.equal(selectedGame(), missing)
    choose(list[1])
    assert.equal(selectedGame(), other)
  })
}

test('an invalid updater offers another folder or a separately confirmed installation', () => {
  ready()
  receive({games, rage:false, rageRepair:true})
  assert.equal(get('play').textContent, 'Восстановить')
  assert.equal(launchChecks(state, games[0])[1].ok, false)
  play()
  let buttons = document.body.lastChild.lastChild.children
  assert.equal(buttons[1].textContent, 'Выбрать другую папку')
  buttons[1].onclick()
  assert.ok(commands.includes('pickRage'))
  assert.deepEqual(requests(), [])
  play()
  buttons = document.body.lastChild.lastChild.children
  assert.equal(buttons[2].textContent, 'Восстановить и играть')
  buttons[2].onclick()
  assert.deepEqual(requests(), ['server1:Legacy:setup'])
  assert.equal(remedy('Локальный updater.exe не прошёл проверку').at(-1), 'pickRage')
  assert.equal(remedy('Изменился установщик RAGE MP')[0], 'RAGE-03')
})

test('saved tray subscription is armed before the first free slot and delivered exactly once', async t => {
  const { initializeSlots, checkSlots } = await import('../ui/screens/slotWatch.js')
  const { savePreference } = await import('../ui/core/storage.js')
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
  for (const offline of [false, true]) {
    ready()
    state.inTray = true
    savePreference('watchSlots', '["server1"]')
    savePreference('slotThresholds', '[{"id":"server1","count":9}]')
    savePreference('slotAlerts','[]')
    await initializeSlots()
    if (offline) await checkSlots([])
    assert.deepEqual(commands, ['watchSlots'])
    const first = checkSlots(list)
    await checkSlots(list)
    await first
    assert.deepEqual(commands, ['watchSlots', 'slotsFree:server1', 'stopSlots'])
    assert.equal(storedArray('slotAlerts').length, 1)
    assert.deepEqual(storedArray('watchSlots'), [])
  }
  state.inTray = false
})

test('hidden Discord identity remains hidden in profile and account dialog across toggles', async t => {
  ready()
  const { accountPanel } = await import('../ui/screens/account.js')
  const name = 'P2_PRIVATE'
  const avatar = 'https://cdn.discordapp.com/avatars/1/0123456789abcdef0123456789abcdef.png?size=128'
  t.mock.method(window.__TAURI__.core, 'invoke', async () => ({name,avatar,created:1,lastLogin:2,sessions:[{current:true,since:2}]}))
  const flatten = root => [root, ...root.children.flatMap(flatten)]
  const showsName = nodes => nodes.some(el => el.textContent?.includes(name))
  localStorage.hideStats = 'true'
  accountPanel()
  await new Promise(resolve => setImmediate(resolve))
  for (const hidden of [true,false,true]) {
    const panel = flatten(accountPanel())
    assert.equal(showsName(panel), !hidden)
    assert.equal(panel.some(el => el.src === avatar), !hidden)
    panel.find(el => el.textContent === 'Аккаунт').onclick()
    const body = flatten(get('body'))
    assert.equal(showsName(body), !hidden)
    body.find(el => el.textContent === (hidden ? 'Показывать имя и аватар' : 'Скрыть имя и аватар')).onclick()
  }
})

test('a deferred package waits for another game, resumes once and can be cancelled', async t => {
  ready()
  const {checkDeferred, cancelDeferred} = await import('../ui/screens/releases.js')
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
  const version = '0.8.69'
  Object.assign(state, {availableVersion:version, updateProgress:80, runningEdition:'Legacy',
    rageInstalling:false, rageRunning:false, page:'home'})
  receive({installDeferred:version, packageReady:true})
  checkDeferred()
  assert.equal(state.heldVersion, version)
  assert.equal(state.updateProgress, null)
  assert.deepEqual(commands, [])
  state.runningEdition = ''
  checkDeferred()
  checkDeferred()
  assert.deepEqual(commands, ['installAfter:' + version])
  receive({installDeferred:version, packageReady:true})
  cancelDeferred()
  checkDeferred()
  assert.equal(state.heldVersion, '')
  assert.deepEqual(commands, ['installAfter:' + version,'cancelDeferred'])
})

test('Play can start a second game mid-download but not during EXE replacement', () => {
  ready()
  Object.assign(state, {updateProgress:32, updatePhase:'download', runningEdition:'', rageInstalling:false, rageRunning:false})
  launchStatus()
  assert.equal(get('play').disabled, false)
  play()
  assert.deepEqual(requests(), ['server1:Legacy'])
  ready()
  for (const phase of ['install','restart']) {
    receive({progress:100,phase})
    assert.equal(get('play').disabled, true)
    play()
    assert.deepEqual(requests(), [])
  }
})
