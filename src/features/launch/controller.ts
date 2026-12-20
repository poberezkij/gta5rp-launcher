import type { launchUi } from './index.ts'
import type { Server } from '../servers/model.ts'
import { isEdition, watchLaunchResult, type Edition } from '../../domain/gameStatus.ts'
import { appStorage as localStorage } from '../../core/storage.ts'
import { blocksLaunch } from '../../domain/transfer.ts'
import { measure } from '../../core/probes.ts'
import { measuredPing } from '../../domain/serverInsights.ts'
import { hasFreshServers } from '../../domain/serverFreshness.ts'
import { confirmDirect } from '../legal/controller.ts'
import { checkPaths } from '../diagnostics/maintenance.ts'
import { gameForServer, launchView, type LaunchView } from '../../domain/launch.ts'
import { runtime } from '../../core/runtime.ts'
import { current, preferredEdition, selectedGame, rememberEdition } from '../../core/select.ts'
import { state } from '../../core/state.ts'
import { post, postLaunch } from '../../bridge/commands.ts'
import { toast, popup, dialog } from '../../core/dom.ts'
import { render, settings, navigate } from '../../core/navigation.ts'

function ui(): typeof launchUi {
  return runtime.launchUi
}

function refreshPing() {
  const selected = current()
  if (localStorage.ping === 'true' && selected?.online && hasFreshServers(state)) measure(selected.id)
}
function pingText(value: number | null) {
  return localStorage.ping !== 'true' || !hasFreshServers(state)
    ? ''
    : value == null
      ? ' · ICMP —'
      : ' · ' + value + ' мс'
}
function selectEdition(value: string) {
  if (state.pendingServer || state.launchChecking || state.gameStarting) return toast('Дождитесь запуска игры')
  if (!isEdition(value) || !state.games.some((g) => g.edition === value)) return
  rememberEdition(value)
  render()
  if (state.runningEdition) toast(value + ' выбрана для следующего запуска')
}
function launchContext() {
  const target = current()
  const fresh = hasFreshServers(state)
  const ready = !!target?.online && fresh
  const preferred: Edition | '' = preferredEdition()
  const choice = gameForServer(state.games, preferred)
  const missing = fresh && !target
  const view: LaunchView = !state.scanned && !state.runningEdition && !state.gameStarting && !state.pendingServer
    ? { phase: 'scanning', action: 'Проверка…', label: 'Проверяем установку', hint: 'Ищем GTA V и RAGE MP', disabled: true }
    : launchView(state, choice, ready, missing, preferred)
  return { view, target, choice, preferred }
}

function launchStatus() {
  const { view, target, choice } = launchContext()
  const latency = hasFreshServers(state) ? measuredPing(state, target) : null
  const reconnect = !state.runningEdition && state.rage && view.phase === 'ready' && state.reconnect === target?.name
  const status = {
    ...view,
    label: reconnect ? 'Игра завершена' : view.label,
    action: reconnect ? 'Снова играть' : view.action,
    disabled: !!view.disabled || blocksLaunch(state),
  }
  ui().update({
    ...status,
    edition: choice?.edition,
    multiple: state.games.length > 1,
    setup: view.phase === 'setup' && state.scanned,
    choosing: !state.pendingServer && !state.launchChecking && !state.gameStarting,
    waiting: !!state.pendingServer && !!state.waitId && !state.runningEdition,
    ping: view.phase === 'ready' ? pingText(latency) : '',
    latency,
  })
}

export { launchStatus, refreshPing, selectEdition }

function startLaunch(target: Server, edition: Edition, onceFor?: Edition) {
  const install = !state.rage
  const unchanged = () =>
    state.scanned && !blocksLaunch(state) &&
    target.id === current()?.id && current()?.online && hasFreshServers(state) &&
    !state.runningEdition && !state.gameStarting && !state.pendingServer && !state.launchChecking &&
    !state.rageRunning && !state.rageInstalling && install === !state.rage &&
    state.games.some(g => g.edition === edition) &&
    (onceFor ? preferredEdition() === onceFor && !selectedGame() : selectedGame()?.edition === edition)
  const changed = () => toast('Параметры изменились. Проверьте выбор перед запуском.')
  if (!unchanged()) return changed()
  confirmDirect(() => {
    if (!unchanged()) return changed()
    state.waitId = ''
    state.reconnect = null
    state.retry = false
    state.launchChecking = true
    state.pendingServer = target.name
    launchStatus()
    const dispatch = postLaunch({ serverId: target.id, edition, installIfMissing: install })
    void watchLaunchResult(state, dispatch, () => {
      launchStatus()
      toast('Нет ответа о запуске. Проверьте RAGE MP перед повторной попыткой.')
    })
  }, install ? { server: target.name, edition, repair: state.rageRepair } : null)
}

function missingEdition(target: Server, preferred: Edition) {
  const alternate = state.games.find(game => isEdition(game.edition))?.edition
  if (!alternate) return void post('pickGame:' + preferred)
  popup('GTA V ' + preferred + ' не найдена', [ui().missingEdition({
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
    // The launcher can receive another native snapshot between render and click.
    const { view, target, choice, preferred } = launchContext()
    if (view.disabled) return
    if (view.phase === 'choose') return navigate('servers')
    if (view.phase === 'refresh') {
      void post('refresh')
      return toast('Обновляем список серверов…')
    }
    if (view.phase === 'setup') return post('pickGame')
    if (!target?.online || !hasFreshServers(state)) return toast('Нет актуального адреса доступного сервера')
    if (!choice) return preferred ? missingEdition(target, preferred) : post('pickGame')
    startLaunch(target, choice.edition)
  }
  ui().bind({
    play, settings, selectEdition, checkPaths,
    stopWait: async () => {
      if (!state.runningEdition && state.pendingServer && state.waitId) await post('stopWait:' + state.waitId)
    },
  })
}
