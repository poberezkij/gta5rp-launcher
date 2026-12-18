import { post } from '../core/bridge.js'
import { state } from '../core/state.js'
import { render } from '../core/navigation.js'
import { $, button, dialog, icon, node, popup, toast } from '../core/dom.js'

function syncReleaseMonitor() {
  const enabled = localStorage.check !== 'false'
  post(enabled ? 'watchReleases' : 'stopReleases')
  if (enabled) checkUpdates()
}
function checkUpdates(manual = false) {
  if (state.updateProgress !== null || state.checkingRelease) return
  state.manualUpdateCheck = manual
  state.checkingRelease = true
  post('history')
  if (state.page === 'settings') render()
}
function updateBar() {
  const btn = $('updateNow')
  btn.hidden = !state.availableVersion && state.updateProgress === null
  btn.disabled = state.updateProgress !== null
  btn.classList.toggle('available', !!state.availableVersion)
  btn.textContent =
    state.updateProgress === null
      ? state.availableVersion
        ? 'Обновить до ' + state.availableVersion
        : ''
      : state.updateProgress < 100
        ? 'Загрузка  ' + state.updateProgress + '%'
        : 'Перезапуск…'
  if (btn.hidden) return
  btn.prepend(icon('download'))
  const offered = state.availableVersion
  btn.onclick = () =>
    popup('Обновить до ' + offered + '?', [
      node(
        'p',
        'Лаунчер загрузит подписанную версию с GitHub и перезапустится. Игра останется открытой.',
      ),
      button('Обновить и перезапустить', () => {
        dialog.close()
        if (offered === state.availableVersion) post('install:' + offered)
        else toast('Список обновлений изменился. Выберите версию заново.')
      }),
      button('Позже', () => dialog.close()),
    ])
}
function updateNote() {
  return state.updateProgress !== null
    ? 'Обновление…'
    : state.checkingRelease
      ? 'Проверяем GitHub…'
      : state.releaseFailed
        ? 'Не удалось проверить GitHub'
        : !state.releases
          ? 'Проверка ещё не выполнялась'
          : !state.releases.length
            ? 'GitHub недоступен'
            : state.unsigned
              ? 'Новый выпуск без проверенной подписи'
              : state.availableVersion
                ? 'Доступна версия ' + state.availableVersion
                : 'Установлена актуальная версия'
}

export { checkUpdates, syncReleaseMonitor, updateBar, updateNote }
