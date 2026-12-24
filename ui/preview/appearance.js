import { presets } from '../../src/domain/themes.ts'
import { invoke } from '../../src/core/runtime.ts'
import { parseDiagnostic } from '../../src/bridge/ipc.ts'
import { themeTransition } from '../../src/features/settings/appearance.ts'
import { $, content } from '../../src/core/dom.ts'
import { navigate } from '../../src/core/navigation.ts'
import { diagnostics, showJournal, showServices, observeService } from '../../src/features/diagnostics/controller.ts'
import { pause, capture } from './common.js'
import { openSettingsPane } from './settings.js'
import { previewRelease } from './updates.js'

export async function checkAppearance() {
  navigate('settings')
  await pause(750)
  const badge = $('badge')
  const original = badge.textContent
  badge.textContent = '1'
  const { width, height } = badge.getBoundingClientRect()
  if (!width || Math.abs(width - height) > 0.1) throw Error('Notification badge is not square')
  openSettingsPane('appearance')
  content.querySelector('.themeEditor').scrollIntoView({ block: 'start', behavior: 'instant' })
  await capture('appearance')
  const still = document.body.classList.contains('still')
  document.body.classList.remove('still')
  content.querySelector('.themes button:first-child').click()
  await themeTransition?.finished
  content.querySelector('.themes button:last-child').click()
  await themeTransition?.ready
  const effects = document.getAnimations()
  const sweep = effects.find((a) => a.animationName === 'revealPalette')
  if (sweep) {
    const light = effects.find((a) => a.animationName === 'travelLight')
    if (!light) throw Error('Missing theme light')
    for (const effect of [sweep, light]) {
      effect.pause()
      effect.currentTime = 225
    }
    await capture('themeSweep')
  }
  content.querySelector('.themes button:nth-child(3)').click()
  content.querySelector('.themes button:nth-child(2)').click()
  await themeTransition?.finished
  if (document.querySelector('.paletteLight')) throw Error('Theme light still visible')
  if (document.body.style.getPropertyValue('--accent') !== '#ffbe32') throw Error('Theme race')
  document.body.classList.add('still')
  content.querySelector('.themes button:first-child').click()
  if (themeTransition) throw Error('Unexpected theme animation')
  const themes = [...content.querySelectorAll('.themes button')]
  if (themes.length !== presets.length) throw Error('Theme gallery incomplete')
  for (const [index, option] of themes.entries()) {
    option.click()
    const { name, theme } = presets[index]
    const style = getComputedStyle(document.body)
    if (style.getPropertyValue('--accent').trim() !== theme.accent ||
        style.getPropertyValue('--radius').trim() !== theme.radius + 'px' ||
        content.scrollWidth > content.clientWidth + 2)
      throw Error('Theme controls changed size or palette: ' + name)
  }
  themes[0].click()
  content.querySelector('.themes button:nth-child(2)').click()
  document.body.classList.toggle('still', still)
  if (document.body.style.getPropertyValue('--radius') !== '10px') throw Error('OLED radius')
  await capture('oled')
  if (themes.length !== 3 || themes[1].getAttribute('aria-pressed') !== 'true' ||
      content.querySelector('.colorButton,.themeSharing,.fineTune'))
    throw Error('Unexpected appearance controls')
  badge.textContent = original
  return { themesChecked: themes.length, themeSweep: !!sweep, badge: [width, height] }
}

export async function checkDiagnostics() {
  const inspect = async (name) => {
    openSettingsPane('computer')
    for (let i = 0; i < 80 && !content.querySelector('.diagnostics .verdict'); i++) await pause(50)
    const panel = content.querySelector('.diagnostics')
    if (!panel.querySelector('.verdict')) throw Error('Hardware check did not finish')
    panel.parentElement.previousElementSibling.scrollIntoView({ block: 'start', behavior: 'instant' })
    await capture(name)
    return [panel.querySelector('.verdict')?.textContent, panel.querySelectorAll('.gauge').length]
  }
  const pc = await inspect('computer')
  if (
    [...content.querySelectorAll('.gauge circle')].some(
      (el) => getComputedStyle(el).animationName !== 'none',
    )
  )
    throw Error('Gauge replay')
  const icons = document.querySelectorAll('#short .serverBadge :is(img,svg)').length
  openSettingsPane('appearance')
  const editor = content.querySelector('.themeEditor')
  editor.querySelector('.themes button:last-child').click()
  await themeTransition?.finished
  const enhanced = diagnostics('Enhanced')
  openSettingsPane('computer')
  content.querySelector('.diagnostics').replaceWith(enhanced)
  await inspect('enhanced')
  navigate('settings')
  await capture('light')
  await previewRelease('releaseLight')
  navigate('profile')
  await capture('profileLight')
  navigate('settings')
  openSettingsPane('appearance')
  content.querySelector('.themes button:first-child').click()
  await themeTransition?.finished
  showServices()
  for (const result of [{offline:true}, {project:[]}, {patches:[{}]}, {history:[]}]) observeService(result)
  if (document.querySelectorAll('.serviceRow[data-ok=true]').length !== 2) throw Error('Service status')
  document.querySelector('dialog').close()
  showJournal()
  const log = !!document.querySelector('.logText')
  if (!log) throw Error('Journal was not rendered')
  await capture('journal')
  document.querySelector('dialog').close()
  const report = await invoke('diagnostic_report', { measure: true })
  try {
    const { startup, resources } = parseDiagnostic(report.text).performance
    const offsets = [startup.coreReadyMs, startup.windowStartMs, startup.windowReadyMs, startup.frontendReadyMs]
    if (offsets.some((ms, i) => !Number.isFinite(ms) || (i && ms < offsets[i - 1])))
      throw Error('Missing or unordered startup stages')
    if (!resources || resources.status === 'notRequested') throw Error('No resource probe')
    return { pc, icons, log, startup, resources }
  } finally {
    await invoke('diagnostic_close', { id: report.id })
  }
}
