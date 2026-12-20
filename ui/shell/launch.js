import { appStorage as localStorage } from '../core/storage.js'
import { blocksLaunch } from '../domain/transfer.ts'
import { measure } from '../core/probes.js'
import { measuredPing } from '../domain/serverInsights.js'
import { confirmDirect } from '../screens/legal.js'
import { checkPaths } from '../screens/maintenance.js'
import { gameForServer, launchView } from '../domain/launch.js'
import { runtime } from '../core/runtime.js'
import { launchSteps } from '../domain/launchSteps.js'
import { current, preferredEdition, selectedGame, rememberEdition } from '../core/select.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { toast, popup, dialog } from '../core/dom.js'
import { render, settings, navigate } from '../core/navigation.js'

function refreshPing() {
  const selected = current()
  if (localStorage.ping === 'true' && selected?.online && !state.offline) measure(selected.id)
}
function pingText(value) {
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
let phase = 'scanning'
function launchStatus() {
  const target = current()
  const ready = target?.online && !state.offline
  const preferred = preferredEdition()
  const choice = gameForServer(state.games, preferred)
  const missing = !state.offline && state.servers.length > 0 && !target
  const latency = measuredPing(state, target)
  const view = !state.scanned && !state.runningEdition && !state.gameStarting
    ? { phase: 'scanning', action: 'Проверка…', label: 'Проверяем установку', hint: 'Ищем GTA V и RAGE MP', disabled: true }
    : launchView(state, choice, ready, missing, preferred)
  const reconnect = !state.runningEdition && state.rage && view.phase === 'ready' && state.reconnect === target?.name
  const status = {
    ...view,
    label: reconnect ? 'Игра завершена' : view.label,
    action: reconnect ? 'Снова играть' : view.action,
    disabled: !!view.disabled || blocksLaunch(state),
  }
  const server = state.pendingServer && !state.runningEdition ? state.pendingServer : ''
  phase = view.phase
  runtime.launchUi.update({
    ...status,
    edition: choice?.edition,
    multiple: state.games.length > 1,
    setup: view.phase === 'setup' && state.scanned,
    choosing: !state.pendingServer && !state.gameStarting,
    step: state.launchChecking ? 'check' : state.rageRunning ? 'game' : 'client',
    waiting: view.phase === 'pending' && !!state.waitId,
    reveal: !!state.waitId && !state.launchProgress?.released,
    rageRunning: state.rageRunning,
    ping: view.phase === 'ready' ? pingText(latency) : '',
    latency,
    server,
    steps: server ? launchSteps(state) : [],
  })
}

export { launchStatus, refreshPing, selectEdition }

function startLaunch(target, edition, onceFor = null) {
  const install = !state.rage
  const unchanged = () =>
    state.scanned && !blocksLaunch(state) &&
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
  popup('GTA V ' + preferred + ' не найдена', [runtime.launchUi.missingEdition({
    preferred, alternate, server: target.name,
    locate() {
      dialog.close()
      post('pickGame:' + preferred)
    },
    once() {
      dialog.close()
      startLaunch(target, alternate, preferred)
    },
    cancel: () => dialog.close(),
  })])
}

export function bindLaunch() {
  const play = () => {
    if (!state.scanned || blocksLaunch(state)) return
    if (state.runningEdition || state.gameStarting || state.pendingServer || state.launchChecking || (state.rageInstalling && !state.rageRunning)) return
    if (phase === 'waiting') return post('focusRage')
    if (phase === 'choose') return navigate('servers')
    if (phase === 'refresh') {
      post('refresh')
      return toast('Обновляем список серверов…')
    }
    if (!state.games.length) return post('pickGame')
    if (!current()?.online || state.offline) return toast('Нет актуального адреса доступного сервера')
    const choice = selectedGame()
    if (!choice) return missingEdition(current())
    startLaunch(current(), choice.edition)
  }
  const reveal = () => state.waitId && post('revealLaunch:' + state.waitId)
  runtime.launchUi.bind({
    play, settings, selectEdition, checkPaths, reveal,
    focusRage: async () => { await reveal(); await post('focusRage') },
    stopWait: async () => { if (state.waitId) await post('stopWait:' + state.waitId) },
  })
}
