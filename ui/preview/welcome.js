import { invoke } from '../../src/core/runtime.ts'
import { confirmDirect } from '../../src/features/legal/controller.ts'
import { pause, capturePreview } from './common.js'

function consentCheckbox(panel) {
  const input = panel.querySelector('.legalChoice input[type=checkbox]')
  const box = input.getBoundingClientRect()
  if (input.hasAttribute('role') || box.width !== box.height ||
      box.right >= input.nextElementSibling.getBoundingClientRect().left)
    throw Error('Consent must use a square checkbox before its label')
  return input
}

export async function checkWelcome(panel) {
  window.agreementReadyMs = Date.now() - Number(window.previewStarted)
  const check = consentCheckbox(panel)
  const go = panel.querySelector('.legalPrimary')
  if (!check.checked || go.disabled || !panel.open) throw Error('Default agreement controls')
  if (await invoke('agreement', { action: 'status' })) throw Error('Unexpected agreement on preview')
  const refused = await invoke('dispatch', { message: 'watchReleases' }).then(() => false, () => true)
  for (const command of ['settings_read', 'settings_save']) {
    const blocked = await invoke(command, command === 'settings_save' ? { expectedRevision: 0, values: {} } : undefined)
      .then(() => false, () => true)
    if (!blocked) throw Error('Settings accessible before acceptance')
  }
  if (!refused) throw Error('Release monitor started before acceptance')
  await capturePreview('welcome')
  check.click()
  if (!go.disabled || panel.querySelector('.legalPlain').disabled) throw Error('Cannot decline terms')
  go.click()
  if (await invoke('agreement', { action: 'status' })) throw Error('Unchecked agreement was accepted')
  panel.querySelector('.legalLinks button').click()
  const reader = document.querySelector('.legalReader')
  for (const tab of reader.querySelectorAll('.legalTabs button')) {
    tab.click()
    const page = reader.querySelector('.legalText')
    for (let n = 0; n < 60 && !page.children.length; n++)
      await pause(50)
    if (page.textContent.length < 500) throw Error('Document unavailable: ' + tab.dataset.key)
    if (tab.dataset.key === 'terms') await capturePreview('legal')
    if (tab.dataset.key === 'licenses' && !page.textContent.includes('WebView2Loader'))
      throw Error('Missing licence notices')
  }
  reader.querySelector('.legalPlain').click()
  if (!panel.open || !go.disabled) throw Error('Viewing documents accepted them')
  check.click()
  if (go.disabled) throw Error('Missing agreement action')
  go.click()
}

export async function checkPrompts() {
  delete localStorage.directNoticeV1
  confirmDirect(() => { throw Error('Unexpected game launch') })
  await capturePreview('direct')
  document.querySelector('.legalDirect .legalPlain').click()
  if (localStorage.directNoticeV1) throw Error('Cancelled launch remembered')
  localStorage.directNoticeV1 = 'updater'
  confirmDirect(() => { throw Error('Unexpected installation') }, { server: 'Mirror', edition: 'Legacy' })
  const setupDialog = document.querySelector('.legalDirect[open]')
  if (setupDialog?.querySelector('.legalPrimary')?.textContent !== 'Установить и играть' ||
      !setupDialog.textContent.includes('Mirror · GTA V Legacy') ||
      setupDialog.scrollWidth > setupDialog.clientWidth + 1)
    throw Error('RAGE MP installation prompt missing or overflowing')
  await capturePreview('rageSetup')
  setupDialog.querySelector('.legalPlain').click()
  confirmDirect(() => { throw Error('Unexpected repair') }, { server: 'Mirror', edition: 'Legacy', repair: true })
  const repair = document.querySelector('.legalDirect[open]')
  if (repair?.querySelector('.legalPrimary')?.textContent !== 'Восстановить и играть' ||
      !repair.textContent.includes('Выбрать другую папку') || repair.scrollWidth > repair.clientWidth + 1)
    throw Error('RAGE MP recovery prompt missing or overflowing')
  await capturePreview('rageRepair')
  repair.querySelector('.legalPlain').click()
  delete localStorage.directNoticeV1
}
