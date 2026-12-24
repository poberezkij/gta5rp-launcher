import test from 'node:test'
import assert from 'node:assert/strict'
import { launch as session, setGames, setRageStatus } from '../src/features/launch/session.ts'
import { serverState, applyServers } from '../src/features/servers/state.ts'
import { updates } from '../src/features/updates/state.ts'
import { newsFeed } from '../src/features/news/state.ts'
import { settingsState } from '../src/features/settings/state.ts'
import { selectPage, setInTray } from '../src/core/windowState.ts'
import { bindDom } from '../src/core/dom.ts'
import { current, selectedGame } from '../src/features/launch/select.ts'
import { prepareStorage, onStorageFailure, storedArray } from '../src/core/storage.ts'
import { launchChecks } from '../src/domain/launch.ts'
import { remedy } from '../src/domain/remedies.ts'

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
globalThis.window = { __TAURI__: { core: { async invoke(op, {message, request}) {
  if (op === 'launch_game') {
    commands.push(request)
    return
  }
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
prepareStorage(globalThis)
bindDom()
const { receive } = await import('../src/app/events.ts')
const { choose } = await import('../src/features/servers/controller.ts')
const { noticeCount } = await import('../src/features/notifications/controller.ts')
const { bindLaunch, launchStatus, selectEdition } = await import('../src/features/launch/controller.ts')
// Observe the same presentation model and dispatch the same actions as the Svelte bar.
const { bindRuntime } = await import('../src/core/runtime.ts')
let editionDialog, launchPrompt
bindRuntime({
  startupProgress() {},
  render() { launchStatus(); noticeCount() },
  ipc: window.__TAURI__.core, notify() {}, notices() {},
  launchUi: {
    bind(handlers) { get('play').onclick = handlers.play },
    update(view) {
      const el = get('play')
      el.disabled = view.disabled
      el.textContent = view.action
      el.dataset.phase = view.phase
      el.dataset.label = view.label
      el.dataset.ping = view.ping
    },
    missingEdition(model) { editionDialog = model; return element('div') },
  },
  updatesUi: { bar() {} },
  bootProgress() {},
  prompts: { failure() { return element('div') } },
  homeUi: { covers() {} },
  legalUi: { open(model) { launchPrompt = model } },
})
bindLaunch()
const list = [
  {id: 'server1', name: 'Mirror', online: true, players: 1, max: 10},
  {id: 'server2', name: 'Eclipse', online: true, players: 2, max: 10},
]
const games = [{edition: 'Legacy'}, {edition: 'Enhanced'}]
const requests = () => commands.filter(c => typeof c === 'object')
const launch = (serverId, edition, installIfMissing = false) => ({ serverId, edition, installIfMissing })
const play = () => get('play').onclick()
function option(label) {
  const { cancel, locate, once, alternate } = editionDialog
  return { 'Отмена': cancel, 'Указать папку': locate, ['Играть один раз в ' + alternate]: once }[label]()
}
function ready() {
  applyServers({ list })
  setGames(games)
  setRageStatus(true)
  Object.assign(session, { pendingServer: '', launchChecking: false })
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
  Object.assign(serverState, { servers: [], offline: true })
  disk.set('watchSlots', '["server1"]')
  full = true
  receive({ list, news: [{id:'test', title:'Example'}] })
  assert.equal(serverState.servers, list)
  assert.equal(serverState.offline, false)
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
  assert.deepEqual(requests(), [launch('server2', 'Enhanced')])
  assert.equal(warnings.length, 1)
  assert.equal(disk.has('server'), false)
  assert.equal(disk.has('gameFor.server2'), false)
  full = false
  Object.assign(session, { pendingServer: '', launchChecking: false })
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
  const panel = launchPrompt
  assert.equal(panel.kind, 'direct')
  assert.deepEqual(requests(), [])
  panel.proceed()
  assert.deepEqual(requests(), [launch('server1', 'Legacy')])
  assert.equal(disk.has('directNoticeV1'), false)
  Object.assign(session, { pendingServer: '', launchChecking: false })
  launchStatus()
  play()
  assert.notEqual(launchPrompt, panel)
  assert.equal(launchPrompt.kind, 'direct')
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
    const check = launchChecks(session, selectedGame(), missing.edition)[0]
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
    assert.deepEqual(requests(), [launch('server1', other.edition)])
    receive({command:'server', error:'Запуск RAGE MP отменён в Windows.'})
    assert.equal(get('play').dataset.phase, 'edition')
    play()
    option('Играть один раз в ' + other.edition)
    receive({command:'server', error:'Windows не запустила установщик RAGE MP'})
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
  assert.equal(launchChecks(session, games[0])[1].ok, false)
  play()
  assert.equal(launchPrompt.install.repair, true)
  launchPrompt.pick()
  assert.ok(commands.includes('pickRage'))
  assert.deepEqual(requests(), [])
  play()
  assert.equal(launchPrompt.install.repair, true)
  launchPrompt.proceed()
  assert.deepEqual(requests(), [launch('server1', 'Legacy', true)])
  assert.equal(remedy('Локальный updater.exe не прошёл проверку').at(-1), 'pickRage')
  assert.equal(remedy('Изменился установщик RAGE MP')[0], 'RAGE-03')
})

test('saved tray subscription is armed before the first free slot and delivered exactly once', async t => {
  const { initializeSlots, checkSlots } = await import('../src/features/servers/slotWatch.ts')
  const { savePreference } = await import('../src/core/storage.ts')
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
  for (const offline of [false, true]) {
    ready()
    setInTray(true)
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
  setInTray(false)
})

test('expired counts and disk snapshots cannot consume a notification or start the game', async () => {
  const { initializeSlots, checkSlots } = await import('../src/features/servers/slotWatch.ts')
  const { savePreference } = await import('../src/core/storage.ts')
  ready()
  savePreference('watchSlots', '["server1"]')
  savePreference('slotAlerts', '[]')
  await initializeSlots()
  serverState.lastRefresh = Date.now() - 180000
  await checkSlots(list)
  launchStatus()
  assert.equal(get('play').dataset.phase, 'refresh')
  assert.equal(get('play').dataset.label, 'Данные серверов устарели')
  play()
  assert.deepEqual(commands, ['watchSlots', 'refresh'])
  assert.deepEqual(requests(), [])
  receive({ offline: true })
  Object.assign(serverState, { lastRefresh: 0, savedAt: Date.now(), offline: true })
  await checkSlots(serverState.servers)
  assert.deepEqual(storedArray('watchSlots'), ['server1'])
  assert.deepEqual(storedArray('slotAlerts'), [])
  ready()
  await initializeSlots()
})

test('a deferred package waits for another game, resumes once and can be cancelled', async t => {
  ready()
  const {checkDeferred, cancelDeferred} = await import('../src/features/updates/releases.ts')
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
  const version = '0.8.69'
  selectPage('home')
  Object.assign(updates, { availableVersion: version, updateProgress: 80 })
  Object.assign(session, { runningEdition: 'Legacy', rageInstalling: false, rageRunning: false })
  receive({installDeferred:version, packageReady:true})
  checkDeferred()
  assert.equal(updates.heldVersion, version)
  assert.equal(updates.updateProgress, null)
  assert.deepEqual(commands, [])
  session.runningEdition = ''
  checkDeferred()
  checkDeferred()
  assert.deepEqual(commands, ['installAfter:' + version])
  receive({installDeferred:version, packageReady:true})
  cancelDeferred()
  checkDeferred()
  assert.equal(updates.heldVersion, '')
  assert.deepEqual(commands, ['installAfter:' + version,'cancelDeferred'])
})

test('Play can start a second game mid-download but not during EXE replacement', () => {
  ready()
  Object.assign(updates, { updateProgress: 32, updatePhase: 'download' })
  Object.assign(session, { runningEdition: '', rageInstalling: false, rageRunning: false })
  launchStatus()
  assert.equal(get('play').disabled, false)
  play()
  assert.deepEqual(requests(), [launch('server1', 'Legacy')])
  ready()
  for (const phase of ['install','restart']) {
    receive({progress:100,phase})
    assert.equal(get('play').disabled, true)
    play()
    assert.deepEqual(requests(), [])
  }
})

test('a combined startup snapshot and repeated game polls never hide the launcher twice', () => {
  ready()
  selectPage('home')
  Object.assign(updates, { updateProgress: null, updatePhase: '', afterGame: '' })
  Object.assign(session, { runningEdition: '', cancelledWait: '' })
  disk.set('minimize', 'true')
  disk.set('tray', 'true')
  receive({version:'0.8.72', game:'Legacy', pid:7})
  assert.equal(session.runningEdition, 'Legacy')
  assert.deepEqual(commands, [])
  receive({game:''})
  assert.equal(get('play').textContent, 'Играть')
  receive({game:'', pending:'Mirror', waitId:'live'})
  receive({game:'Legacy', pid:21})
  receive({game:'Legacy', pid:21})
  assert.deepEqual(commands, ['tray'])
  receive({game:''})
  assert.equal(get('play').textContent, 'Играть')
})

test('a late startup envelope still updates version and paths without reviving an exited game', () => {
  ready()
  selectPage('home')
  Object.assign(updates, { updateProgress: null, afterGame: '' })
  Object.assign(session, { runningEdition: '', hasGameStatus: false, cancelledWait: '' })
  const version = updates.version
  const oldPath = settingsState.hardware.ragePath
  try {
    receive({game:''})
    receive({version:'0.9.11', game:'Legacy', paths:{ragePath:'sample-rage-path'}})
    assert.equal(session.runningEdition, '')
    assert.equal(updates.version, '0.9.11')
    assert.equal(settingsState.hardware.ragePath, 'sample-rage-path')
    assert.equal(get('play').disabled, false)
    receive({game:'Legacy'})
    receive({gameStatusUnavailable:true})
    assert.equal(session.runningEdition, 'Legacy')
  } finally {
    receive({game:''})
    updates.version = version
    settingsState.hardware.ragePath = oldPath
  }
})

test('running status disables Play and never sends an exit or launch command', () => {
  ready()
  Object.assign(session, {runningEdition:'', gameStarting:false, rageRunning:false, cancelledWait:''})
  for (const game of ['Legacy','Enhanced']) {
    receive({game})
    assert.equal(get('play').disabled, true)
    assert.equal(get('play').textContent, 'В игре')
    assert.equal(get('play').dataset.phase, 'running')
    play()
    assert.deepEqual(commands, [])
    receive({game:''})
    assert.equal(get('play').disabled, false)
    assert.equal(get('play').textContent, 'Играть')
  }
})

test('a failed attempt leaves details and a single Play action until the next attempt or selection', () => {
  ready()
  selectPage('home')
  const button = get('play')
  const error = 'Windows не запустила установщик RAGE MP'
  for (const recovery of ['play', 'server', 'edition']) {
    play()
    receive({command:'server', error})
    get('dialog').close()
    receive({games, rage:true})
    receive({game:''})
    assert.equal(button.disabled, false)
    assert.equal(button.textContent, 'Играть')
    assert.equal(button.dataset.label, 'Не удалось открыть RAGE MP')
    if (recovery === 'play') {
      play()
      assert.equal(button.textContent, 'Проверка…')
      receive({command:'server', error:'Запуск RAGE MP отменён в Windows.'})
    } else if (recovery === 'server') choose(list[1])
    else selectEdition('Enhanced')
    assert.equal(button.textContent, 'Играть')
    assert.equal(button.dataset.label, 'Готово к запуску')
  }
  assert.equal(requests().length, 4)
})

test('an open RAGE MP client blocks clicks without sending a command to its window', () => {
  ready()
  receive({game:'', rageRunning:true})
  assert.equal(get('play').disabled, true)
  assert.equal(get('play').textContent, 'RAGE MP открыт')
  play()
  assert.deepEqual(commands, [])
  receive({game:'', rageRunning:false})
  assert.equal(get('play').disabled, false)
})

test('an idle poll cannot interrupt checks or resume a cancelled wait', () => {
  ready()
  Object.assign(session, {runningEdition:'', launchChecking:true, pendingServer:'Mirror'})
  receive({rageSetupStage:'download'})
  receive({game:''})
  assert.equal(session.launchChecking, true)
  assert.equal(session.rageSetupStage,'download')
  receive({game:'', pending:'Mirror', waitId:'w1'})
  receive({game:'', cancelled:'w1'})
  receive({game:'', pending:'Mirror', waitId:'w1'})
  assert.equal(session.pendingServer,'')
  assert.equal(get('play').textContent, 'Играть')
  receive({game:'', pending:'Eclipse', waitId:'w2'})
  assert.equal(session.pendingServer,'Eclipse')
  receive({game:''})
})

test('cancellation and repair clear progress, speed, ETA and the previous download token', async t => {
  ready()
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
  const {startMaintenance, cancelDownload, canCancelDownload} = await import('../src/features/updates/releases.ts')
  receive({progress:42, downloadId:'a', bytes:42, total:100, speed:3, eta:19, source:'mirror'})
  assert.equal(canCancelDownload(), true)
  cancelDownload()
  assert.equal(updates.cancelling, true)
  receive({downloadCancelled:true})
  assert.equal(updates.updateProgress, null)
  assert.equal(updates.downloadId, '')
  assert.equal(updates.cancelling, false)
  assert.equal(updates.updatePhase, '')
  assert.equal(canCancelDownload(), false)
  startMaintenance('repair')
  assert.equal(updates.updatePhase, 'repair')
  assert.equal(updates.updateSpeed + updates.downloadSize + updates.updateBytes + updates.updateEta, 0)
  assert.equal(updates.downloadSource, '')
  receive({integrity:true})
  assert.equal(updates.updateProgress, null)
  assert.equal(updates.updatePhase, '')
  assert.equal(get('play').disabled, false)
  assert.deepEqual(commands, ['cancelDownload:a','repair'])
})

test('an unavailable news or blog response keeps content and retries only the missing feed', t => {
  ready()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  selectPage('servers')
  const posts = [{id:'article72', title:'Example'}]
  const patches = [{id:'change72', lines:['Fix']}]
  receive({project:posts})
  receive({patches})
  receive({unavailable:'project',portalIssue:'network',project:[]})
  receive({unavailable:'blog',portalIssue:'network',patches:[]})
  assert.equal(newsFeed.projectNews, posts)
  assert.equal(newsFeed.patches, patches)
  assert.deepEqual(newsFeed.excerpts.change72, ['Fix'])
  assert.equal(newsFeed.newsIssue, 'network')
  assert.equal(newsFeed.blogIssue, 'network')
  receive({project:posts})
  t.mock.timers.tick(3000)
  assert.deepEqual(commands, ['devRefresh'])
  receive({patches})
  assert.equal(newsFeed.blogIssue, '')
  assert.equal(newsFeed.newsIssue, '')
})

test('a completed download waits through Mirror startup, game and exit before replacing the launcher', t => {
  ready()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const version = '0.8.76'
  selectPage('home')
  Object.assign(updates, { availableVersion: version, updateProgress: 56, updatePhase: 'download', afterGame: '', heldVersion: '' })
  Object.assign(session, { runningEdition: '', rageInstalling: false, rageRunning: false, gameStarting: false })
  play()
  receive({installDeferred:version, packageReady:true})
  t.mock.timers.tick(3000)
  const launch = { game:'', pending:'Mirror', waitId:'mirror76', rageRunning:true }
  receive(launch)
  receive({...launch, gameStarting:true})
  receive({game:'Legacy', pid:111})
  receive({game:'', rageRunning:true})
  const installs = () => commands.filter(c => typeof c === 'string' && c.startsWith('install'))
  assert.deepEqual(installs(), [])
  assert.equal(updates.heldVersion, version)
  receive({game:'', rageRunning:false})
  receive({game:'', rageRunning:false})
  assert.deepEqual(installs(), ['installAfter:' + version])
  receive({downloadCancelled:true})
})

test('a failed install restores Play for native errors and rejected commands', t => {
  ready()
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref())
  setInTray(true)
  try {
    for (const error of [{installError:'Error'}, {command:'installAfter:0.8.72', error:'Error'}]) {
      receive({progress:100, phase:'install'})
      assert.equal(get('play').disabled, true)
      receive(error)
      assert.equal(updates.updateProgress, null)
      assert.equal(updates.updatePhase, '')
      assert.equal(get('play').disabled, false)
    }
  } finally {
    setInTray(false)
  }
})

test('ready acknowledges the UI while Play waits for the scan', () => {
  ready()
  Object.assign(session, { scanned: false, runningEdition: '', gameStarting: false })
  Object.assign(updates, { updatePhase: '', updateProgress: null })
  receive({shellReady:true})
  launchStatus()
  assert.deepEqual(commands,['rendered'])
  play()
  assert.equal(get('play').disabled,true)
  assert.equal(requests().length,0)
  receive({games:[games[1]],rage:true,paths:{ragePath:'new'}})
  receive({system:{games:[games[0]],ragePath:null,rageRepair:true,volumes:{}}})
  assert.equal(session.scanned,true)
  assert.equal(session.games[0].edition,'Enhanced')
  assert.equal(settingsState.hardware.games,session.games)
  assert.equal(session.rage,true)
  assert.equal(settingsState.hardware.ragePath,'new')
  assert.equal(session.rageRepair,false)
})

test('same id edits and cache clearing discard stale articles and pending replies', async () => {
  ready()
  const {requestArticle,feedKey} = await import('../src/features/news/controller.ts')
  const id = 'article9'
  const first = {id,title:'before',date:'2026-01-01'}
  selectPage('settings')
  Object.assign(newsFeed, { projectNews: [first], excerpts: { [id]: ['old'], blog: ['keep'] } })
  const before = feedKey()
  requestArticle(id)
  const articleRequest = commands.at(-1).split(':').at(-1)
  receive({project:[{...first,title:'after'}]})
  assert.notEqual(feedKey(),before)
  assert.equal(newsFeed.excerpts[id],undefined)
  requestArticle(id)
  const current = commands.at(-1).split(':').at(-1)
  assert.notEqual(current,articleRequest)
  receive({articleId:id,lines:['stale'],articleRequest})
  assert.equal(newsFeed.excerpts[id],undefined)
  receive({cacheBytes:0})
  receive({articleId:id,lines:['late'],articleRequest:current})
  assert.equal(newsFeed.excerpts[id],undefined)
  assert.deepEqual(newsFeed.excerpts.blog,['keep'])
})

test('a late RAGE confirmation cannot launch over a pending launcher replacement', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const phase of ['install', 'restart']) {
    ready()
    selectPage('home')
    Object.assign(updates, { updateProgress: null, updatePhase: '' })
    Object.assign(session, { runningEdition: '', rageRunning: false, rageInstalling: false, gameStarting: false })
    receive({games, rage:false})
    play()
    const confirmation = launchPrompt
    assert.equal(confirmation.install.server, 'Mirror')
    receive({progress:100, phase})
    assert.equal(get('play').disabled, true)
    confirmation.proceed()
    assert.deepEqual(requests(), [])
    assert.equal(session.launchChecking, false)
  }
  Object.assign(updates, { updateProgress: null, updatePhase: '' })
})

test('temporary disappearance of a saved server never writes another server’s edition', () => {
  ready()
  disk.set('server', 'server1')
  disk.set('edition', 'Legacy')
  serverState.servers = [list[1]]
  assert.equal(current(), undefined)
  selectEdition('Enhanced')
  assert.equal(disk.get('edition'), 'Legacy')
  assert.equal(disk.get('gameFor.server1'), 'Enhanced')
  serverState.servers = list
  assert.equal(selectedGame(), games[1])
  choose(list[1])
  assert.equal(selectedGame(), games[0])
})

test('launch bar expires ICMP after 90 seconds, including time away in the tray', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  ready()
  disk.set('ping','true')
  receive({ping:'server1', ms:28})
  assert.equal(get('play').dataset.ping, ' · 28 мс')
  t.mock.timers.tick(90_000)
  launchStatus()
  assert.equal(get('play').dataset.ping, ' · ICMP —')
})

test('returning from tray requests fresh counts and restores Play only after a response', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  ready()
  setInTray(true)
  selectPage('servers')
  Object.assign(session, { runningEdition: '', pendingServer: '' })
  t.mock.timers.tick(180_000)
  receive({ inTray: false })
  assert.equal(serverState.offline, false)
  assert.equal(get('play').dataset.phase, 'refresh')
  assert.equal(get('play').dataset.label, 'Данные серверов устарели')
  assert.ok(commands.includes('refresh'))
  receive({ list })
  assert.equal(get('play').dataset.phase, 'ready')
  selectPage('home')
})

test('a late pending event cannot restart a timed out or completed attempt', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const game of ['', 'Legacy']) {
    ready()
    const pending = {game:'', pending:'Mirror', waitId:'trial-' + game}
    receive(pending)
    receive({game, timedOut:!game})
    if (!game) {
      assert.equal(get('play').textContent, 'Играть')
      assert.equal(get('play').dataset.label, 'Время ожидания запуска истекло')
    }
    receive(pending)
    assert.equal(session.pendingServer, '')
    assert.equal(session.runningEdition, game)
    assert.equal(session.waitId, '')
    get('dialog').close()
    receive({game:''})
  }
})

test('Play distinguishes the first server request from a failed connection and recovers', () => {
  ready()
  selectPage('home')
  updates.updateProgress = null
  Object.assign(serverState, { servers: [], lastRefresh: 0 })
  Object.assign(session, { runningEdition: '', rageRunning: false, gameStarting: false, rageInstalling: false })
  launchStatus()
  assert.equal(get('play').dataset.label, 'Получаем список серверов')
  assert.equal(get('play').dataset.phase, 'refresh')
  receive({offline:true, portalIssue:'site'})
  assert.equal(get('play').dataset.label, 'Сайт GTA5RP недоступен')
  assert.equal(get('play').dataset.phase, 'refresh')
  receive({list, news:[]})
  assert.equal(get('play').dataset.phase, 'ready')
  assert.deepEqual(requests(), [])
})

test('a partial refresh keeps the last news array available to notifications', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  ready()
  const news = [{ id: 'article1', title: 'News', date: '2026-12-01' }]
  receive({ list, news })
  receive({ list })
  assert.equal(newsFeed.news, news)
  receive({ list, news: [] })
  assert.deepEqual(newsFeed.news, [])
})

test('news and release outages cannot disable Play with a fresh server feed', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  ready()
  receive({ unavailable: 'project', portalIssue: 'network', project: [] })
  receive({ releaseError: true })
  assert.equal(newsFeed.newsIssue, 'network')
  assert.equal(updates.releaseFailed, true)
  launchStatus()
  assert.equal(get('play').disabled, false)
  play()
  assert.deepEqual(requests(), [launch('server1', 'Legacy')])
})
