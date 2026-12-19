import { measure } from '../core/probes.js'
import { confirmDirect } from '../screens/legal.js'
import { elapsed } from '../domain/population.js'
import { launchView } from '../domain/launch.js'
import { current, direct, selectedGame, rememberEdition } from '../core/select.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { $, icon, node, segments, toast, popup, button, dialog } from '../core/dom.js'
import { render, settings, navigate } from '../core/navigation.js'

function refreshPing() {
  const selected = current()
  if (localStorage.ping === 'true' && selected?.online && !state.offline) measure(selected.id)
}
function pingText() {
  const value = state.timings[current()?.id]
  return localStorage.ping !== 'true' || state.offline
    ? ''
    : value == null
      ? ' · ICMP —'
      : ' · ' + value + ' мс'
}
function selectEdition(value) {
  if (state.pendingServer) return toast('Дождитесь запуска игры')
  if (!state.games.some((g) => g.edition === value)) return
  rememberEdition(value)
  localStorage.edition = value
  render()
  if (state.runningEdition) toast(value + ' выбрана для следующего запуска')
}
let sessionClock
function tickSession() {
  $('mode').lastChild.textContent = 'GTA V · ' + elapsed(Date.now() - state.sessionStart)
}
export function syncSessionClock() {
  if (state.inTray || document.hidden || !state.runningEdition || !state.sessionStart) {
    clearInterval(sessionClock)
    sessionClock = undefined
    return
  }
  tickSession()
  sessionClock ??= setInterval(tickSession, 1000)
}

function launchStatus() {
  const ready = current()?.online && !state.offline,
    choice = selectedGame()
  const missing = !state.offline && state.servers.length > 0 && !current()
  const view = launchView(state, direct(), choice, ready, missing)
  const dock = $('editions'),
    play = $('play')
  const waiting = view.phase === 'pending' && !!state.waitId
  $('waitActions').hidden = !waiting
  $('focusRage').hidden = !state.rageRunning
  dock.hidden = !direct() || !choice || waiting
  const key = dock.hidden ? '' : [choice.edition, state.games.length, !!state.pendingServer].join(':')
  if (dock.dataset.key !== key) {
    dock.replaceChildren()
    dock.dataset.key = key
  }
  if (!dock.hidden && !dock.childElementCount) {
    if (state.games.length > 1) {
      const picker = segments({ Legacy: 'Legacy', Enhanced: 'Enhanced' }, choice.edition, selectEdition)
      picker.setAttribute('role', 'group')
      picker.setAttribute('aria-label', 'Версия GTA V для следующего запуска')
      for (const b of picker.children) {
        b.disabled = !!state.pendingServer
        b.setAttribute('aria-pressed', String(b.classList.contains('chosen')))
      }
      dock.append(picker)
    } else dock.append(node('b', choice.edition))
  }
  play.disabled = !!view.disabled
  play.classList.toggle('running', view.phase === 'running')
  play.dataset.phase = view.phase
  play.dataset.step = state.launchChecking ? 'check' : state.rageRunning ? 'game' : 'client'
  if (view.phase === 'pending' && play.dataset.stage === view.label + view.hint && play.lastChild?.nodeType === Node.TEXT_NODE) {
    play.lastChild.data = view.action
    return
  }
  play.dataset.stage = view.label + view.hint
  play.textContent = view.action
  const glyph = {
    ready: 'play',
    setup: 'folder',
    running: 'square',
    refresh: 'refresh-cw',
    pending: 'refresh-cw',
  }[view.phase]
  if (glyph) play.prepend(icon(glyph))
  $('mode').replaceChildren(node('b', view.label), node('small', view.hint))
  if (view.phase === 'ready' && direct() && pingText()) {
    const ms = state.timings[current()?.id]
    const ping = node('span', pingText())
    if (ms != null)
      ping.style.color =
        ms < 70 ? 'var(--good, #42bc8d)' : ms < 140 ? 'var(--warn, #eda945)' : 'var(--bad, #ed6767)'
    ping.dataset.measured = state.measuredAt[current()?.id] || ''
    ping.dataset.tip = 'ICMP · время ответа узла сервера'
    $('mode').lastChild.append(ping)
  }
  syncSessionClock()
  if (!state.runningEdition && view.phase === 'ready' && direct() && state.reconnect === current()?.name) {
    $('mode').firstChild.textContent = 'Игра завершена'
    play.lastChild.textContent = 'Снова играть'
  }
  $('mode').dataset.tip = view.label + ' · ' + view.hint
}
function confirmExit() {
  const pid = state.gamePid
  popup('Закрыть GTA V ' + state.runningEdition + '?', [
    node('p', 'Сохраните прогресс перед выходом. Если игра запросит подтверждение, ответьте в её окне.'),
    button('Отмена', () => dialog.close()),
    button(
      'Закрыть игру',
      () => {
        dialog.close()
        if (state.gamePid === pid && pid) {
          state.requestedExit = true
          post('closeGame:' + pid)
        }
      },
      'exitGame',
    ),
  ])
}

export { launchStatus, refreshPing, selectEdition }

export function bindLaunch() {
  $('mode').onclick = settings
  $('focusRage').onclick = () => post('focusRage')
  $('stopWait').onclick = async () => {
    if (!state.waitId) return
    $('stopWait').disabled = true
    try { await post('stopWait:' + state.waitId) }
    finally { $('stopWait').disabled = false }
  }
  $('play').onclick = () => {
    if (state.runningEdition && state.gamePid) return confirmExit()
    if (state.runningEdition || state.pendingServer || state.launchChecking) return
    if ($('play').dataset.phase === 'waiting') return post('focusRage')
    if ($('play').dataset.phase === 'choose') return navigate('servers')
    if ($('play').dataset.phase === 'refresh') {
      post('refresh')
      return toast('Обновляем список серверов…')
    }
    if (direct()) {
      if (!selectedGame()) return post('pickGame')
      if (!state.rage) {
        settings()
        return toast('Укажите ragemp_v.exe в настройках игры')
      }
      if (!current()?.online || state.offline) return toast('Нет актуального адреса доступного сервера')
      const target = current()
      const edition = selectedGame().edition
      if (localStorage.directNoticeV1 !== 'seen') return confirmDirect(() => {
        if (target.id !== current()?.id || edition !== selectedGame()?.edition || !direct() || state.offline)
          return toast('Параметры изменились. Проверьте выбор перед запуском.')
        $('play').click()
      })
      rememberEdition(edition)
      state.pendingId = target.id
      state.launchChecking = true
      state.launchElapsed = 0
      state.pendingServer = target.name
      launchStatus()
      post(target.id + ':' + edition)
    } else if (state.official) post('official')
    else settings()
  }
}
