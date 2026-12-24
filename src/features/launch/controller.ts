import type { launchUi } from './index.ts'
import type { Server } from '../servers/model.ts'
import { isEdition, type Edition } from '../../domain/gameStatus.ts'
import { appStorage as localStorage } from '../../core/storage.ts'
import { blocksLaunch } from '../../domain/transfer.ts'
import { measure } from '../servers/probes.ts'
import { measuredPing } from '../../domain/serverInsights.ts'
import { hasFreshServers } from '../../domain/serverFreshness.ts'
import { confirmDirect } from '../legal/controller.ts'
import { checkPaths } from '../diagnostics/maintenance.ts'
import { gameForServer, launchView, type LaunchView } from '../../domain/launch.ts'
import { runtime } from '../../core/runtime.ts'
import { current, preferredEdition, selectedGame, rememberEdition } from './select.ts'
import { serverState } from '../servers/state.ts'
import { updates } from '../updates/state.ts'
import { showFailure } from '../notifications/controller.ts'
import { serverRefresh } from '../../app/manualRefresh.ts'
import { beginLaunch, clearLaunchIssue, launch, launchFor } from './session.ts'
import { post, postLaunch } from '../../bridge/commands.ts'
import { toast, popup, dialog } from '../../core/dom.ts'
import { render, settings, navigate } from '../../core/navigation.ts'

function ui(): typeof launchUi {
  return runtime.launchUi
}

function refreshPing() {
  const selected = current()
  if (localStorage.ping === 'true' && selected?.online && hasFreshServers(serverState)) measure(selected.id)
}
function pingText(value: number | null) {
  return localStorage.ping !== 'true' || !hasFreshServers(serverState)
    ? ''
    : value == null
      ? ' · ICMP —'
      : ' · ' + value + ' мс'
}
function selectEdition(value: string) {
  if (launch.pendingServer || launch.launchChecking || launch.gameStarting) return toast('Дождитесь запуска игры')
  if (!isEdition(value) || !launch.games.some((g) => g.edition === value)) return
  if (selectedGame()?.edition !== value) clearLaunchIssue()
  rememberEdition(value)
  render()
  if (launch.runningEdition) toast(value + ' выбрана для следующего запуска')
}
function launchContext() {
  const target = current()
  const fresh = hasFreshServers(serverState)
  const ready = !!target?.online && fresh
  const preferred: Edition | '' = preferredEdition()
  const choice = gameForServer(launch.games, preferred)
  const missing = fresh && !target
  const view: LaunchView = !launch.scanned && !launch.runningEdition && !launch.gameStarting && !launch.pendingServer
    ? { phase: 'scanning', action: 'Проверка…', label: 'Проверяем установку', hint: 'Ищем GTA V и RAGE MP', disabled: true }
    : launchView(launchFor(target?.id, choice?.edition), serverState, choice, ready, missing, preferred)
  return { view, target, choice, preferred }
}

function launchStatus() {
  const { view, target, choice } = launchContext()
  const latency = hasFreshServers(serverState) ? measuredPing(serverState, target) : null
  ui().update({
    ...view,
    disabled: !!view.disabled || blocksLaunch(updates),
    edition: view.phase !== 'pending' && choice && launch.games.some(game => game.edition !== choice.edition)
      ? choice.edition : undefined,
    waiting: !!launch.pendingServer && !!launch.waitId && !launch.runningEdition,
    ping: view.phase === 'ready' ? pingText(latency) : '',
    latency,
  })
}

export { launchStatus, refreshPing, selectEdition }

function startLaunch(target: Server, edition: Edition, onceFor?: Edition) {
  const install = !launch.rage
  const unchanged = () =>
    launch.scanned && !blocksLaunch(updates) &&
    target.id === current()?.id && current()?.online && hasFreshServers(serverState) &&
    !launch.runningEdition && !launch.gameStarting && !launch.pendingServer && !launch.launchChecking &&
    !launch.rageRunning && !launch.rageInstalling && install === !launch.rage &&
    launch.games.some(g => g.edition === edition) &&
    (onceFor ? preferredEdition() === onceFor && !selectedGame() : selectedGame()?.edition === edition)
  const changed = () => toast('Параметры изменились. Проверьте выбор перед запуском.')
  if (!unchanged()) return changed()
  confirmDirect(() => {
    if (!unchanged()) return changed()
    void beginLaunch(target, edition, () => {
      launchStatus()
      return postLaunch({ serverId: target.id, edition, installIfMissing: install })
    }, message => {
      launchStatus()
      toast(message)
    })
  }, install ? { server: target.name, edition, repair: launch.rageRepair } : null)
}

function missingEdition(target: Server, preferred: Edition) {
  const alternate = launch.games.find(game => isEdition(game.edition))?.edition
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
    if (!launch.scanned || blocksLaunch(updates)) return
    // The launcher can receive another native snapshot between render and click.
    const { view, target, choice, preferred } = launchContext()
    if (view.disabled) return
    if (view.phase === 'choose') return navigate('servers')
    if (view.phase === 'refresh') {
      serverRefresh.start()
      return toast('Обновляем список серверов…')
    }
    if (view.phase === 'setup') return post('pickGame')
    if (!target?.online || !hasFreshServers(serverState)) return toast('Нет актуального адреса доступного сервера')
    if (!choice) return preferred ? missingEdition(target, preferred) : post('pickGame')
    startLaunch(target, choice.edition)
  }
  ui().bind({
    play, selectEdition, checkPaths,
    mode() {
      if (launch.issue && launchContext().view.phase === 'failed') {
        showFailure(launch.issue.message, launch.issue.source)
      } else settings()
    },
    stopWait: async () => {
      if (!launch.runningEdition && launch.pendingServer && launch.waitId) await post('stopWait:' + launch.waitId)
    },
  })
}
