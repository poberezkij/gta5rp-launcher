import { appStorage as localStorage } from '../core/storage.js'
import { state } from '../core/state.js'
import { toast } from '../core/dom.js'
import { render } from '../core/navigation.js'
import { post } from '../core/bridge.js'
import { applyGameStatus } from '../domain/gameStatus.js'
import { afterLaunch } from '../domain/preferences.js'
import { checkDeferred } from '../screens/releases.js'
import { launchStatus } from '../shell/launch.js'
import { failure } from '../shell/notifications.js'

export function receiveGame(d) {
  if (d.rageSetupStage) {
    if (state.launchChecking) {
      state.rageSetupStage = d.rageSetupStage
      launchStatus()
    }
    return true
  }
  if (!('game' in d)) return false
  const previousWait = state.waitId
  const result = applyGameStatus(state, d)
  if (!result) return true
  // A progress snapshot already queued by the poller must not reopen a
  // completed attempt. Use the same token guard as explicit cancellation.
  if (previousWait && (d.game || d.timedOut)) state.cancelledWait = previousWait
  if (result.rescan) post('scan')
  if (d.cancelled) toast('Ожидание отменено. Запущенные приложения остались открыты.')
  if (d.timedOut) failure(
    'Уже 90 секунд нет активного клиента RAGE MP. Проверьте вход в игровой магазин и пути к игре.',
    'timeout',
  )
  if (result.reconnect) toast('Игра завершена · можно повторить запуск')
  if (result.changed || result.stageChanged) checkDeferred()
  if (result.changed) document.body.classList.toggle('playing', !!d.game)
  // Continue rendering the initial combined snapshot without hiding the window.
  if (d.version) return false
  if (result.started) {
    const action = afterLaunch(localStorage)
    if (action !== 'open') post(action)
  }
  if (result.changed && state.page === 'profile') render()
  else if (result.changed || result.stageChanged) launchStatus()
  return true
}
