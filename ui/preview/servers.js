import { serverState } from '../../src/features/servers/state.ts'
import { $, content, dialog } from '../../src/core/dom.ts'
import { navigate, render } from '../../src/core/navigation.ts'
import { pause, capturePreview } from './common.js'

export async function checkServers() {
  navigate('servers')
  const historyButtons = content.querySelectorAll('.serverHistory')
  if (historyButtons.length !== serverState.servers.length || $('short').getClientRects().length)
    throw Error('Server list layout')
  if (historyButtons.length) {
    const page = content.querySelector('.serverPage')
    const searchBox = page.querySelector('.serverSearch input')
    const searchIcon = page.querySelector('.serverSearch i')
    const textLeft = searchBox.getBoundingClientRect().left + parseFloat(getComputedStyle(searchBox).paddingLeft)
    if (searchIcon.getBoundingClientRect().right >= textLeft)
      throw Error('Search icon overlaps text')
    for (const width of ['100%', '616px']) {
      page.style.width = width
      const columns = [...page.querySelectorAll('.serverColumns span')]
      for (const pick of page.querySelectorAll('.pickServer')) {
        for (const [index, cell] of [...pick.children].entries()) {
          const offset = cell.getBoundingClientRect().left - columns[index].getBoundingClientRect().left
          if (Math.abs(offset) > 1 || cell.scrollWidth > cell.clientWidth + 1)
            throw Error('Server column ' + index + ' at ' + width)
        }
      }
    }
    page.style.width = ''
    const openChart = historyButtons[0]
    openChart.focus({ preventScroll: true })
    openChart.dispatchEvent(new PointerEvent('pointerenter'))
    openChart.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    await pause(350)
    if (openChart.hasAttribute('title') || dialog.open || !openChart.getAttribute('aria-label'))
      throw Error('Graph button should stay quiet until activated')
    openChart.click()
    const plot = document.querySelector('dialog[open] canvas.populationPlot')
    if (!plot?.width || !plot.height || !document.querySelector('.populationMetrics') ||
        document.querySelectorAll('.populationControls .segments button').length !== 4)
      throw Error('Server history')
    const periods = document.querySelectorAll('.populationControls .segments button')
    periods[1].click()
    if (!periods[1].matches('.chosen[aria-pressed=true]') || periods[0].matches('.chosen'))
      throw Error('Incorrect chart period')
    const chips = document.querySelectorAll('.compareServers button')
    if (chips.length !== serverState.servers.length) throw Error('Compare choices')
    if (chips.length >= 3) {
      chips[1].click()
      chips[2].click()
      if (document.querySelectorAll('.compareServers button[aria-pressed=true]').length !== 3 ||
          (chips[3] && !chips[3].disabled)) throw Error('Comparison limit')
      periods[2].click()
      if (serverState.servers[0].max && document.querySelectorAll('.weekdaySummary>div').length !== 7)
        throw Error('Weekday stats')
      chips[1].click()
      chips[2].click()
    }
    periods[0].click()
    const rect = plot.getBoundingClientRect()
    plot.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.right - 19 }))
    await new Promise(resolve => requestAnimationFrame(resolve))
    if (!document.querySelector('.populationCaption').textContent.startsWith('23:00 – 00:00'))
      throw Error('Last hour of the day')
    plot.dispatchEvent(new PointerEvent('pointerleave'))
    await capturePreview('daily')
    document.querySelector('dialog').close()
  }
  const slots = content.querySelector('.availableSlots')
  slots.click()
  const expected = serverState.offline ? 0 : serverState.servers.filter((s) => s.online && s.players < s.max).length
  if (content.querySelectorAll('.row').length !== expected) throw Error('Free slot filter')
  slots.click()
  const field = content.querySelector('.tools input')
  field.value = 'xxxxx'
  field.dispatchEvent(new Event('input'))
  if (serverState.servers.length) {
    field.focus()
    field.setSelectionRange(1, 3)
    render()
    const current = content.querySelector('.tools input')
    if (current.value !== 'xxxxx' || current.selectionStart !== 1 || current.selectionEnd !== 3)
      throw Error('Search selection lost on refresh')
    content.querySelector('.serverEmpty button').click()
    if (serverState.serverFilter || serverState.slotsOnly || serverState.favoritesOnly) throw Error('Filter reset')
  }
  content.querySelector('.tools .segments button:nth-child(2)').click()
  const online = [...content.querySelectorAll('.row .serverCount strong')]
    .map((el) => Number(el.textContent.replace(/\s/g, '')))
    .filter(Number.isFinite)
  if (online.some((n, i) => i && online[i - 1] < n)) throw Error('Server sort')
  content.querySelector('.tools .segments button').click()
}
