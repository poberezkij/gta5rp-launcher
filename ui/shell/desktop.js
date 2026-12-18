import { probe } from '../screens/servers.js'
import { pingAge } from '../domain/population.js'
import { $, content, dialog, node } from '../core/dom.js'
import { saveSession } from '../domain/sessions.js'
import { configureExtras } from '../screens/appearance.js'
import { state } from '../core/state.js'
import { switchSlide } from '../screens/news.js'
import { launchStatus, refreshPing } from './launch.js'
import { render } from '../core/navigation.js'
import { post } from '../core/bridge.js'

function animatePage() {
  if (document.body.classList.contains('still')) return
  content.getAnimations().forEach((a) => a.cancel())
  content.animate(
    [
      { opacity: 0.25, transform: 'translateY(7px)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' },
  )
}
function initTips() {
  const tip = node('div', '', 'hintBubble')
  tip.hidden = true
  tip.setAttribute('aria-hidden', 'true')
  document.body.append(tip)
  let target = null,
    delay
  function hide() {
    clearTimeout(delay)
    tip.hidden = true
    target = null
  }
  function show(el) {
    if (el === target) return
    hide()
    if (!el || dialog.open) return
    target = el
    delay = setTimeout(() => {
      if (!el.isConnected || dialog.open) return hide()
      tip.textContent = el.dataset.tip || el.getAttribute('aria-label') || el.textContent
      if (el.dataset.measured)
        tip.textContent += ' · ' + pingAge(Number(el.dataset.measured), Date.now())
      if (el.dataset.graph) {
        const graph = node('div', '', 'tipGraph')
        for (const v of JSON.parse(el.dataset.graph)) {
          const bar = node('span')
          bar.style.height = (v == null ? 3 : Math.max(5, Math.min(100, 100 * v / Math.max(1, Number(el.dataset.capacity))))) + '%'
          if (v == null) bar.className = 'unknown'
          graph.append(bar)
        }
        const axis = node('div', '', 'tipAxis')
        axis.append(node('span','24 ч назад'), node('span','Сейчас'))
        tip.append(graph, axis)
      }
      tip.hidden = false
      const rect = el.getBoundingClientRect()
      tip.style.left =
        Math.max(
          8,
          Math.min(innerWidth - tip.offsetWidth - 8, rect.left + (rect.width - tip.offsetWidth) / 2),
        ) + 'px'
      tip.style.top =
        Math.max(
          8,
          rect.bottom + tip.offsetHeight + 12 < innerHeight
            ? rect.bottom + 7
            : rect.top - tip.offsetHeight - 7,
        ) + 'px'
    }, 260)
  }
  const selector = 'button[aria-label],[data-tip],.path small'
  document.addEventListener('pointerover', (e) => show(e.target.closest(selector)))
  new MutationObserver(() => {
    if (target && !target.isConnected) hide()
  }).observe(content, { childList: true, subtree: true })
  document.addEventListener('pointerout', (e) => {
    if (target && !target.contains(e.relatedTarget)) hide()
  })
  document.addEventListener('focusin', (e) =>
    show(e.target.matches(':focus-visible') ? e.target.closest(selector) : null),
  )
  document.addEventListener('focusout', hide)
  for (const event of ['pointerdown', 'keydown', 'blur', 'resize', 'scroll'])
    window.addEventListener(event, hide, true)
}
function initDesktop() {
  window.addEventListener('pagehide', saveSession)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.runningEdition) launchStatus()
  })
  matchMedia('(prefers-color-scheme:light)').addEventListener('change', configureExtras)
  initTips()
  $('status').dataset.tip = 'Общий онлайн GTA5RP'
  $('mode').dataset.tip = 'Настройки запуска. ICMP показывает время ответа хоста, если оно доступно.'
  content.addEventListener('animationend', (event) => {
    if (event.animationName !== 'bannerTime' || !event.target.matches('.dots .current')) return
    const n = event.target.parentElement.childElementCount
    if (n > 1) switchSlide((state.slide + 1) % n)
  })
  document.addEventListener('visibilitychange', () =>
    document.body.classList.toggle('backgrounded', document.hidden),
  )
  setInterval(() => {
    if (!state.inTray && !document.hidden) {
      if (state.page === 'servers') probe()
      else refreshPing()
    }
  }, 30000)
  setInterval(() => {
    if (
      !state.inTray &&
      state.page === 'profile' &&
      !document.hidden &&
      (state.runningEdition || content.querySelector('.heat')?.dataset.day !== new Date().toDateString())
    )
      render()
  }, 30000)
  let lastScan = Date.now()
  window.addEventListener('focus', () => {
    if (!state.pendingServer && Date.now() - lastScan > 15000) {
      lastScan = Date.now()
      post('scan')
    }
  })
}
export { animatePage, initDesktop }
