import { welcome } from './screens/legal.js'
import { bindSettingsShortcut } from './screens/settingsView.js'
import { readyIcons, noticeCount } from './shell/notifications.js'
import { pollSubscriptions, refreshBulletins } from './core/bulletins.js'
import { activeNewsTab, redrawBulletins } from './screens/bulletins.js'
import { connect, post } from './core/bridge.js'
import { $, brand, dialog, button, node, popup, toast } from './core/dom.js'
import { bindCommunity } from './shell/community.js'
import { bindNavigation, pages, toggle } from './core/navigation.js'
import { storedArray } from './core/storage.js'
import { state } from './core/state.js'
import { bindLaunch } from './shell/launch.js'
import { initDesktop } from './shell/desktop.js'
import { appearance } from './screens/appearance.js'
import { opening } from './shell/intro.js'
import { syncReleaseMonitor, updateBar } from './screens/releases.js'
import { navigate, render } from './shell/layout.js'
import { receive } from './events.js'

import { repairPreferences } from './domain/preferences.js'

function recoveryNotice(repaired) {
  if (!window.safeMode && !repaired.length) return
  function notify() {
    if (!$('intro').hidden || dialog.open || state.inTray) return setTimeout(notify, 500)
    if (!window.safeMode) return toast('Повреждённые настройки восстановлены · ' + repaired.length)
    if (!state.version) return setTimeout(notify, 500)
    const previous = state.previousPatch
    const rollback = () =>
      popup('Вернуться к версии ' + previous + '?', [
        node(
          'p',
          'Лаунчер загрузит предыдущий выпуск, проверит подпись и перезапустится. История и настройки сохранятся.',
        ),
        button(
          'Вернуться к ' + previous,
          () => {
            dialog.close()
            post('recover')
          },
          'installRelease',
        ),
        button('Отмена', () => dialog.close()),
      ])
    popup('Безопасный запуск', [
      node(
        'p',
        'Временно включена стандартная тема без анимаций. Ваши цвета, история и избранное сохранены.',
      ),
      node('p', 'Если проблема повторяется, можно вернуться к предыдущему выпуску.'),
      button('Продолжить', () => dialog.close(), 'installRelease'),
      previous
        ? button('Предыдущая версия · ' + previous, rollback)
        : button('Открыть архив версий', () => post('releaseArchive')),
    ])
  }
  setTimeout(notify, 500)
}
export async function start() {
  bindNavigation({ navigate, render })
  if (!(await connect(receive))) return
  await welcome(window.orbitPreview ? await import('./preview.js') : null)
  const repaired = repairPreferences(localStorage)
  if (!localStorage.server && localStorage.lastServer) localStorage.server = localStorage.lastServer
  state.favorites = new Set(storedArray('favorites'))
  readyIcons()
  window.addEventListener('bulletins-changed', () => {
    if (state.page === 'news') {
      redrawBulletins()
      if (activeNewsTab() === 'project') render()
    }
    noticeCount()
  })
  document
    .querySelectorAll('[data-go]')
    .forEach(
      (b) =>
        (b.onclick = () =>
          post(b.dataset.go === 'close' && localStorage.onClose === 'tray' ? 'tray' : b.dataset.go)),
    )
  $('dismiss').onclick = () => dialog.close()
  bindCommunity()
  bindSettingsShortcut()
  bindLaunch()
  for (const id of pages) $(id).onclick = () => {
    if (state.page !== id) navigate(id)
  }
  $('select').onclick = () => toggle(!state.choosing)
  $('refresh').onclick = () => {
    post('refresh')
    $('status').textContent = 'Обновляем…'
  }
  document.onkeydown = (e) => {
    if (e.key === 'Escape' && !dialog.open) toggle(false)
  }
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'F4' && localStorage.onClose === 'tray') {
      e.preventDefault()
      post('tray')
    }
  })
  initDesktop()
  appearance()
  opening()
  recoveryNotice(repaired)
  updateBar()
  render()
  post('ready')
  pollSubscriptions()
  syncReleaseMonitor()
  setInterval(() => {
    if (state.page === 'news' && !state.inTray) refreshBulletins()
    else pollSubscriptions()
    if (!state.inTray || storedArray('watchSlots').length) post('refresh')
  }, 120000)

  brand
    .decode()
    .then(() => {
      brand.hidden = false
      $('fallback').hidden = true
    })
    .catch(() => {})

  if (window.orbitPreview) (await import('./preview.js')).runPreview()
}
