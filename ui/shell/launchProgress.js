import { $, icon, node } from '../core/dom.js'
import { launchSteps } from '../domain/launchSteps.js'

export function showLaunchProgress(s) {
  const panel = $('launchPanel')
  panel.hidden = !s.pendingServer || !!s.runningEdition
  if (panel.hidden) {
    panel.dataset.key = ''
    return
  }
  $('launchTarget').textContent = s.pendingServer
  $('revealLaunch').hidden = !s.waitId || !!s.launchProgress?.released
  const rows = launchSteps(s)
  const key = JSON.stringify(rows)
  if (key === panel.dataset.key) return
  panel.dataset.key = key
  $('launchSteps').replaceChildren(...rows.map(({name, status, tone}) => {
    const row = node('li', '', tone)
    const mark = tone === 'done' ? icon('check') : node('i')
    mark.setAttribute('aria-hidden', 'true')
    row.append(mark, node('span', name), node('small', status))
    return row
  }))
}
