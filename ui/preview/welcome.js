import { askReporting, confirmDirect } from '../screens/legal.js'
import { state } from '../core/state.js'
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
  const invoke = window.__TAURI__.core.invoke
  if (await invoke('agreement', { action: 'status' })) throw Error('Unexpected agreement on preview')
  const refused = await invoke('dispatch', { message: 'watchReleases' }).then(() => false, () => true)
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

export async function checkReportOffer(panel) {
  const confirm = panel.querySelector('.legalPrimary')
  const decline = panel.querySelector('.legalPlain')
  const toggle = consentCheckbox(panel)
  if (!toggle || toggle.checked || !confirm.disabled || decline.disabled || !panel.open ||
      document.querySelector('.legalWelcome[open]')) throw Error('Invalid reporting step')
  await capturePreview('reports')
  toggle.click()
  if (confirm.disabled) throw Error('Reporting opt-in unavailable')
  toggle.click()
  if (!confirm.disabled || decline.disabled) throw Error('Reporting opt-out unavailable')
  decline.click()
}

export async function checkPrompts() {
  askReporting()
  const reports = document.querySelector('.legalReports')
  if (consentCheckbox(reports).checked || state.reporting !== false)
    throw Error('Sentry changed before confirmation')
  reports.querySelector('.legalPlain').click()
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
