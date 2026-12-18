import { button, icon, node } from '../core/dom.js'
import { bannerSlot, swipeStep } from '../domain/feed.js'

const minimal = () => document.body.classList.contains('still')

export function bindBanner(hero, count, initial, makePage, onChange) {
  const track = node('div', '', 'bannerTrack')
  hero.append(track)
  if (count < 2) {
    track.append(makePage(initial))
    return
  }
  hero.tabIndex = 0
  hero.setAttribute('role', 'region')
  hero.setAttribute('aria-label', 'Новости проекта. Листайте стрелками влево и вправо')

  // Two stories need two copies each to show both edges of a continuous loop.
  const size = count === 2 ? 4 : count
  const wrap = (i, n = count) => ((i % n) + n) % n
  const pages = Array.from({ length: size }, (_, i) => makePage(i % count))
  let active = pages[initial]
  let position = initial
  let goal = initial
  let frame = 0
  let drag
  let moved = false

  // One track step includes the gap. Recycle a card only when it is outside the viewport.
  function place(x) {
    position = x
    const center = Math.round(x)
    const fraction = x - center
    track.style.transform = 'translate3d(' + -100 * fraction + '%,0,0)'
    pages.forEach((page, i) => {
      const slot = bannerSlot(i, center, size)
      const left = slot * 100 + '%'
      if (page.style.left !== left) page.style.left = left
      page.style.setProperty('--depth', Math.min(1, Math.abs(slot - fraction)))
    })
  }
  for (const page of pages) page.inert = page !== active
  track.append(...pages)
  place(initial)

  function finish() {
    frame = 0
    goal = wrap(goal, size)
    place(goal)
    hero.classList.remove('sliding')
    delete hero.dataset.requested
    if (active === pages[goal]) return
    const reading = active.contains(document.activeElement)
    active.inert = true
    active = pages[goal]
    active.inert = false
    if (reading) active.querySelector('.read').focus({ preventScroll: true })
    onChange(wrap(goal))
  }
  function settle(target) {
    cancelAnimationFrame(frame)
    goal = target
    const from = position
    if (minimal() || from === goal) return finish()
    hero.classList.add('sliding')
    hero.dataset.requested = wrap(goal)
    const duration = 180 + Math.min(1.6, Math.abs(goal - from)) * 260
    const start = performance.now()
    function tick(now) {
      if (!hero.isConnected) return
      const t = Math.max(0, (now - start) / duration)
      if (t >= 1) return finish()
      place(from + (goal - from) * (1 - (1 - t) ** 3))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }
  hero.goToSlide = (target, step) => {
    if (drag || target < 0 || target >= count || target === wrap(goal)) return
    const center = Math.round(position)
    let delta = bannerSlot(target, center, count)
    if (Math.abs(delta) === count / 2 && (step || target - wrap(center)) > 0) delta = -delta
    settle(center + delta)
  }
  function advance(step) {
    if (!drag) settle(goal + step)
  }
  for (const step of [-1, 1]) {
    const edge = button('', () => advance(step), 'bannerEdge')
    edge.setAttribute('aria-label', step < 0 ? 'Предыдущая новость' : 'Следующая новость')
    edge.append(icon(step < 0 ? 'chevron-left' : 'chevron-right'))
    edge.dataset.side = step < 0 ? 'left' : 'right'
    hero.append(edge)
  }
  hero.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    advance(e.key === 'ArrowLeft' ? -1 : 1)
  }
  hero.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('.dots')) return
    moved = false
    const handle = e.target.closest('button') || hero
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, width: track.getBoundingClientRect().width }
    handle.setPointerCapture(e.pointerId)
  }
  hero.onpointermove = e => {
    if (drag?.id !== e.pointerId) return
    const dx = e.clientX - drag.x
    if (!moved) {
      if (Math.abs(dx) < 4 || Math.abs(dx) <= Math.abs(e.clientY - drag.y)) return
      cancelAnimationFrame(frame)
      moved = true
      drag.from = position
      hero.classList.add('sliding')
    }
    if (!minimal()) place(drag.from - Math.max(-1, Math.min(1, dx / drag.width)))
  }
  function release(e) {
    if (drag?.id !== e.pointerId) return
    const step = e.type === 'pointerup' ? swipeStep(e.clientX - drag.x, e.clientY - drag.y) : 0
    const start = drag.from
    drag = null
    if (moved) settle(Math.round(start) + step)
  }
  hero.onpointerup = hero.onpointercancel = hero.onlostpointercapture = release
  hero.addEventListener('click', e => {
    if (moved && e.detail && !e.target.closest('.dots')) {
      e.preventDefault()
      e.stopPropagation()
    }
    moved = false
  }, true)
}

export function bindFreshStrip(strip) {
  let drag
  let moved = false
  strip.onpointerdown = e => {
    moved = false
    if (e.button !== 0 || e.pointerType !== 'mouse' || strip.scrollWidth <= strip.clientWidth) return
    drag = { id: e.pointerId, x: e.clientX, left: strip.scrollLeft }
  }
  strip.onpointermove = e => {
    if (drag?.id !== e.pointerId || !(e.buttons & 1)) return
    const delta = e.clientX - drag.x
    if (!moved && Math.abs(delta) < 5) return
    if (!moved) {
      moved = true
      strip.setPointerCapture(e.pointerId)
      strip.classList.add('dragging')
    }
    strip.scrollLeft = drag.left - delta
  }
  strip.onpointerup = strip.onpointercancel = strip.onlostpointercapture = () => {
    drag = null
    strip.classList.remove('dragging')
  }
  strip.addEventListener('click', e => {
    if (moved && e.detail) {
      e.preventDefault()
      e.stopPropagation()
    }
    moved = false
  }, true)
  strip.addEventListener('wheel', e => {
    // Let touchpads and Shift+wheel use native horizontal scrolling.
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
    const limit = strip.scrollWidth - strip.clientWidth
    if (limit <= 0 || (e.deltaY < 0 ? strip.scrollLeft <= 0 : strip.scrollLeft >= limit - 1)) return
    e.preventDefault()
    const distance = e.deltaMode || Math.abs(e.deltaY) >= 80
      ? (strip.querySelector('button:not([hidden])').offsetWidth + 10) * Math.sign(e.deltaY)
      : e.deltaY
    strip.scrollBy({ left: distance, behavior: minimal() || distance === e.deltaY ? 'instant' : 'smooth' })
  }, { passive: false })
  strip.onkeydown = e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return
    const cards = [...strip.querySelectorAll('button:not([hidden])')]
    const next = cards[cards.indexOf(e.target) + step]
    if (!next) return
    e.preventDefault()
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: minimal() ? 'instant' : 'smooth' })
  }
}
