import { appStorage as localStorage } from '../core/storage.js'
import { runtime } from '../core/runtime.js'
import { content, dialog, popup, toast } from '../core/dom.js'
import { render } from '../core/navigation.js'
import { state } from '../core/state.js'
import { settingsClicks } from '../domain/preferences.js'

export const cancel = { label: 'Отмена', click: () => dialog.close() }

export function showDialog(title, view) {
  popup(title, [runtime.settingsUi.dialog(view)])
}

export function bindSettingsShortcut() {
  const clicked = settingsClicks()
  document.addEventListener('click', event => {
    const target = event.target.closest('#settings, .subnav h2')
    const source = target ? target.id || 'title' : null
    if (!clicked(source, performance.now()) || state.page !== 'settings') return
    localStorage.developerSettings = 'true'
    openPane('developer')
    toast('Открыты настройки разработчика')
  })
}

function openPane(id) {
  state.settingsPane = id
  state.settingsQuery = ''
  render()
  content.scrollTop = 0
  content.querySelector('.subnav .chosen')?.focus({ preventScroll: true })
}

export function hideDeveloperSettings() {
  localStorage.removeItem('developerSettings')
  openPane('launcher')
  toast('Настройки разработчика скрыты')
}
