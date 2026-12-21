import { appStorage as localStorage } from '../../src/core/storage.ts'
import { checkPaths, confirmRepair } from '../../src/features/diagnostics/maintenance.ts'
import { launch } from '../../src/features/launch/session.ts'
import { updates } from '../../src/features/updates/state.ts'
import { $, content, dialog } from '../../src/core/dom.ts'
import { navigate, render } from '../../src/core/navigation.ts'
import { pause, capturePreview } from './common.js'

export const openSettingsPane = id => content.querySelector('[data-pane="' + id + '"]').click()
export const activeSettingsPane = () => content.querySelector('.settingsPane:not([hidden])')

export async function checkSettings() {
  navigate('settings')
  const search = content.querySelector('.subnav input')
  if (content.querySelector('.settingsPane[hidden] .block')) throw Error('Inactive tabs built at startup')
  search.value = 'Журнал диагностики'
  search.dispatchEvent(new Event('input'))
  if (activeSettingsPane() || content.querySelector('#settings-developer'))
    throw Error('Developer tools exposed in normal settings')
  search.value = 'кэш'
  search.dispatchEvent(new Event('input'))
  if (!content.querySelector('.pref:not([hidden])') || !CSS.highlights.get('match')?.size)
    throw Error('Search highlight')
  search.value = ''
  search.dispatchEvent(new Event('input'))
  if (activeSettingsPane()?.id !== 'settings-game' || content.querySelector('#launcherData').open)
    throw Error('Settings search did not restore the current pane')
  if (activeSettingsPane().textContent.includes('Способ запуска')) throw Error('Obsolete launch mode')
  openSettingsPane('launcher')
  const method = activeSettingsPane().querySelector('.segments button')
  method.focus()
  method.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  if (document.activeElement !== method.nextElementSibling) throw Error('Segment keyboard focus')
  openSettingsPane('game')
  const pathRows = activeSettingsPane().querySelectorAll('#gamePaths .pref')
  if (pathRows.length !== launch.games.length + Number(!!launch.rage)) throw Error('Unexpected game paths')
  checkPaths()
  for (let i=0; i<40 && !dialog.querySelector('.pathChecks .serviceRow'); i++)
    await pause(75)
  const checkedFiles = [...dialog.querySelectorAll('.pathChecks .serviceRow b')].map(el => el.textContent)
  if (checkedFiles.length !== 3 || checkedFiles.slice(0, 2).join(',') !== 'GTA V,RAGE MP' ||
      !['Магазин', 'Steam', 'Epic Games Launcher', 'Rockstar Games Launcher'].includes(checkedFiles[2]) ||
      dialog.scrollWidth > dialog.clientWidth + 2) throw Error('Path check layout')
  await capturePreview('paths')
  dialog.close()
  confirmRepair()
  if (!dialog.querySelector('.installRelease') || !dialog.textContent.includes(updates.version))
    throw Error('Repair confirmation')
  dialog.close()
  openSettingsPane('about')
  if (activeSettingsPane().querySelectorAll('.pref').length !== 2 ||
      !activeSettingsPane().textContent.includes('Документы и права'))
    throw Error('Unexpected About items')
  openSettingsPane('launcher')
  if (!activeSettingsPane().querySelector('#launcherData'))
    throw Error('Local settings missing')
  document.querySelector('output').hidden = true
  await capturePreview('launcher')
  for (let i = 0; i < 4; i++) $('settings').click()
  if (content.querySelector('#settings-developer')) throw Error('Developer tools opened too early')
  $('settings').click()
  if (activeSettingsPane()?.id !== 'settings-developer') throw Error('Developer shortcut')
  render()
  if (!activeSettingsPane().textContent.includes('Журнал диагностики')) throw Error('Developer tab lost')
  document.querySelector('output').hidden = true
  await capturePreview('developer')
  activeSettingsPane().querySelector('.paneTitle button').click()
  document.querySelector('output').hidden = true
  if (content.querySelector('#settings-developer') || localStorage.developerSettings)
    throw Error('Developer tab still visible')
  window.safeMode = true
  navigate('settings')
  openSettingsPane('appearance')
  const restore = [...content.querySelectorAll('button')].find(
    (el) => el.textContent === 'Вернуть сохранённое оформление',
  )
  if (!restore) throw Error('Missing recovery action')
  restore.click()
  if (window.safeMode || !content.querySelector('.themeEditor'))
    throw Error('Failed to exit safe mode')
}
