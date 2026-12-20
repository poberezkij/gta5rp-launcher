import type { OrbitEvent } from '../../bridge/ipc.ts'
import { appStorage as localStorage } from '../../core/storage.ts'
import { state } from '../../core/state.ts'
import { toast } from '../../core/dom.ts'
import { render } from '../../core/navigation.ts'
import { post } from '../../bridge/commands.ts'
import { applyGameStatus } from '../../domain/gameStatus.ts'
import { afterLaunch } from '../../domain/preferences.ts'
import { checkDeferred } from '../updates/releases.ts'
import { launchStatus } from './controller.ts'
import { failure } from '../notifications/controller.ts'
import { journal } from '../diagnostics/controller.ts'

export function receiveGame(d: OrbitEvent) {
  if (d.gameStatusUnavailable) {
    journal('Игра', 'Не удалось определить состояние GTA V. Проверка повторится автоматически.')
    return true
  }
  if (d.rageSetupStage) {
    if (state.launchChecking && (d.rageSetupStage === 'download' || d.rageSetupStage === 'confirm')) {
      state.rageSetupStage = d.rageSetupStage
      launchStatus()
    }
    return true
  }
  if (!('game' in d)) return false
  const result = applyGameStatus(state, d)
  if (!result) return !d.version
  if (result.rescan) void post('scan')
  if (d.cancelled) toast('Ожидание отменено. Запущенные приложения остались открыты.')
  if (d.timedOut) failure(
    'Уже 90 секунд нет активного клиента RAGE MP. Проверьте вход в игровой магазин и пути к игре.',
    'timeout',
  )
  if (result.reconnect) toast('Игра завершена · можно повторить запуск')
  if (result.changed || result.controlsChanged) checkDeferred()
  if (result.changed) document.body.classList.toggle('playing', !!d.game)
  // Continue rendering the initial combined snapshot without hiding the window.
  if (d.version) return false
  if (result.started && !d.initialGame) {
    const action = afterLaunch(localStorage)
    if (action !== 'open') void post(action)
  }
  if (result.changed && state.page === 'profile') render()
  else if (result.changed || result.controlsChanged) launchStatus()
  return true
}
