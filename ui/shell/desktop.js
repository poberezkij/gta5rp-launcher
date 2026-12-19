import { journal } from '../screens/diagnostics.js'
import { observeDelays } from '../domain/responsiveness.js'
import { storedArray } from '../core/storage.js'
import { probe } from '../screens/servers.js'
import { pingAge } from '../domain/population.js'
import { $, content, dialog, node } from '../core/dom.js'
import { state } from '../core/state.js'
import { refreshPing } from './launch.js'
import { post } from '../core/bridge.js'

function animatePage() {
  if (document.body.classList.contains('still')) return
  content.getAnimations().forEach((a) => a.cancel())
  content.animate(
    [
      { opacity: 0.45 },
      { opacity: 1 },
    ],
    { duration: 165, easing: 'cubic-bezier(.2,.8,.2,1)' },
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
    if (!el || dialog.open || el.hasAttribute('data-no-tip')) return
    target = el
    delay = setTimeout(() => {
      if (!el.isConnected || dialog.open) return hide()
      tip.textContent = el.dataset.tip || el.getAttribute('aria-label') || el.textContent
      if (el.dataset.measured)
        tip.textContent += ' · ' + pingAge(Number(el.dataset.measured), Date.now())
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
  observeDelays(window.PerformanceObserver, () => ({
    visible: !document.hidden && !state.inTray && !state.runningEdition,
    page: state.page,
  }), journal)
  function focusState() {
    document.body.classList.toggle('backgrounded', document.hidden)
    document.body.classList.toggle('unfocused', !window.orbitPreview && !document.hasFocus())
  }
  document.addEventListener('visibilitychange', focusState)
  window.addEventListener('blur', focusState)
  window.addEventListener('focus', focusState)
  focusState()
  let lastPoll = Date.now()
  setInterval(() => {
    const now = Date.now()
    const visible = !state.inTray && !document.hidden
    const refreshVisible = visible && (!state.runningEdition || state.page === 'servers')
    if (now - lastPoll >= 119000 && now - state.lastRefresh >= 110000 &&
        (refreshVisible || storedArray('watchSlots').length)) {
      lastPoll = now
      post('refresh')
    }
    if (!refreshVisible) return
    if (state.page === 'servers') probe()
    else refreshPing()
  }, 30000)
  let lastScan = Date.now()
  window.addEventListener('focus', () => {
    if (!state.pendingServer && !state.runningEdition && Date.now() - lastScan > 15000) {
      lastScan = Date.now()
      post('scan')
    }
  })
}
export { animatePage, initDesktop }
