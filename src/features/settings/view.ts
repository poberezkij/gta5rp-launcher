import type { DialogModel } from '../diagnostics/model.ts'
import type { PaneId } from './model.ts'
import { appStorage as localStorage } from '../../core/storage.ts'
import { runtime } from '../../core/runtime.ts'
import { content, dialog, popup, toast } from '../../core/dom.ts'
import { render } from '../../core/navigation.ts'
import { selectPane } from './state.ts'
import { windowState } from '../../core/windowState.ts'
import { applyPreferences, settingsClicks } from '../../domain/preferences.ts'

export const cancel = { label: 'Отмена', click: () => dialog.close() }

export function showDialog(title: string, view: DialogModel) {
  popup(title, [runtime.settingsUi.dialog(view)])
}

export function bindSettingsShortcut() {
  const clicked = settingsClicks()
  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target.closest('#settings, .subnav h1') : null
    const source = target ? target.id || 'title' : null
    if (!clicked(source, performance.now()) || windowState.page !== 'settings') return
    const error = applyPreferences(localStorage, { developerSettings: 'true' })
    if (error) return toast(error)
    openPane('developer')
    toast('Открыты настройки разработчика')
  })
}

function openPane(id: PaneId) {
  selectPane(id)
  render()
  content.scrollTop = 0
  content.querySelector<HTMLElement>('.subnav .chosen')?.focus({ preventScroll: true })
}

export function hideDeveloperSettings() {
  const error = applyPreferences(localStorage, { developerSettings: null })
  if (error) return toast(error)
  openPane('launcher')
  toast('Настройки разработчика скрыты')
}
