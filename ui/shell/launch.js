import { blocksLaunch } from '../domain/transfer.js'
import { measure } from '../core/probes.js'
import { confirmDirect } from '../screens/legal.js'
import { launchView } from '../domain/launch.js'
import { showLaunchProgress } from './launchProgress.js'
import { current, preferredEdition, selectedGame, rememberEdition } from '../core/select.js'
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
  render()
  if (state.runningEdition) toast(value + ' выбрана для следующего запуска')
}
function launchStatus() {
  const ready = current()?.online && !state.offline,
    choice = selectedGame()
  const missing = !state.offline && state.servers.length > 0 && !current()
  const view = launchView(state, choice, ready, missing, preferredEdition())
  const dock = $('editions'),
    play = $('play')
  const waiting = view.phase === 'pending' && !!state.waitId
  showLaunchProgress(state)
  $('waitActions').hidden = !waiting
  $('focusRage').hidden = !state.rageRunning
  dock.hidden = !choice || !!state.pendingServer || state.gameStarting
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
  play.disabled = !!view.disabled || blocksLaunch(state)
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
    edition: 'gamepad-2',
    running: 'square',
    refresh: 'refresh-cw',
    pending: 'refresh-cw',
  }[view.phase]
  if (glyph) play.prepend(icon(glyph))
  $('mode').replaceChildren(node('b', view.label), node('small', view.hint))
  if (view.phase === 'ready' && pingText()) {
    const ms = state.timings[current()?.id]
    const ping = node('span', pingText())
    if (ms != null)
      ping.style.color =
        ms < 70 ? 'var(--good, #42bc8d)' : ms < 140 ? 'var(--warn, #eda945)' : 'var(--bad, #ed6767)'
    ping.title = 'ICMP · время ответа узла сервера'
    $('mode').lastChild.append(ping)
  }
  if (!state.runningEdition && state.rage && view.phase === 'ready' && state.reconnect === current()?.name) {
    $('mode').firstChild.textContent = 'Игра завершена'
    play.lastChild.textContent = 'Снова играть'
  }
  $('mode').title = view.label + ' · ' + view.hint
}
function confirmExit() {
  const pid = state.gamePid
  popup('Закрыть GTA V ' + state.runningEdition + '?', [
    node('p', 'Сохраните прогресс. Лаунчер переключится на GTA V и запросит выход. Если игра не отреагирует, нажмите Alt + F4 в её окне.'),
    button('Отмена', () => dialog.close()),
    button(
      'Закрыть игру',
      () => {
        dialog.close()
        if (state.gamePid === pid && pid) {
          state.requestedExit = true
          launchStatus()
          post('closeGame:' + pid)
        }
      },
      'exitGame',
    ),
  ])
}

export { launchStatus, refreshPing, selectEdition }

function startLaunch(target, edition, onceFor = null) {
  const install = !state.rage
  const unchanged = () =>
    target.id === current()?.id && current()?.online && !state.offline &&
    !state.runningEdition && !state.gameStarting && !state.pendingServer && !state.launchChecking &&
    !state.rageRunning && !state.rageInstalling && install === !state.rage &&
    state.games.some(g => g.edition === edition) &&
    (onceFor ? preferredEdition() === onceFor && !selectedGame() : selectedGame()?.edition === edition)
  const changed = () => toast('Параметры изменились. Проверьте выбор перед запуском.')
  if (!unchanged()) return changed()
  confirmDirect(() => {
    if (!unchanged()) return changed()
    state.launchChecking = true
    state.launchElapsed = 0
    state.launchProgress = { edition, platform: state.games.find(g => g.edition === edition)?.platform }
    state.pendingServer = target.name
    launchStatus()
    post(target.id + ':' + edition + (install ? ':setup' : ''))
  }, install ? { server: target.name, edition, repair: state.rageRepair } : null)
}

function missingEdition(target) {
  const preferred = preferredEdition()
  const alternate = state.games[0].edition
  popup('GTA V ' + preferred + ' не найдена', [
    node('p', 'Проверьте подключение диска или укажите папку игры. Для сервера ' +
      target.name + ' останется выбрана ' + preferred + '.'),
    button('Указать папку', () => {
      dialog.close()
      post('pickGame:' + preferred)
    }),
    button('Играть один раз в ' + alternate, () => {
      dialog.close()
      startLaunch(target, alternate, preferred)
    }, 'installRelease'),
    button('Отмена', () => dialog.close()),
  ])
}

export function bindLaunch() {
  $('mode').onclick = settings
  const reveal = () => state.waitId && post('revealLaunch:' + state.waitId)
  $('revealLaunch').onclick = reveal
  $('focusRage').onclick = async () => { await reveal(); post('focusRage') }
  $('stopWait').onclick = async () => {
    if (!state.waitId) return
    $('stopWait').disabled = true
    try { await post('stopWait:' + state.waitId) }
    finally { $('stopWait').disabled = false }
  }
  $('play').onclick = () => {
    if (blocksLaunch(state)) return
    if (state.runningEdition && state.gamePid) return confirmExit()
    if (state.runningEdition || state.gameStarting || state.pendingServer || state.launchChecking || (state.rageInstalling && !state.rageRunning)) return
    if ($('play').dataset.phase === 'waiting') return post('focusRage')
    if ($('play').dataset.phase === 'choose') return navigate('servers')
    if ($('play').dataset.phase === 'refresh') {
      post('refresh')
      return toast('Обновляем список серверов…')
    }
    if (!state.games.length) return post('pickGame')
    if (!current()?.online || state.offline) return toast('Нет актуального адреса доступного сервера')
    const choice = selectedGame()
    if (!choice) return missingEdition(current())
    startLaunch(current(), choice.edition)
  }
}
