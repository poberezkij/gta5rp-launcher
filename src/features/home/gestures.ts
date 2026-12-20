import { bannerSlot, swipeStep } from '../../../ui/domain/feed.ts'

const minimal = () => document.body.classList.contains('still')

interface Drag { id: number; x: number; y: number; width: number; from: number }
// Positions are physical slots. For two stories the track has two copies of each.
export function bindBanner(hero: HTMLElement, count: number, initial: number,
  onChange: (slot: number) => void, onTarget: (slot: number) => void) {
  const track = hero.querySelector<HTMLElement>('.bannerTrack')!
  const pages = Array.from(track.querySelectorAll<HTMLElement>('.bannerPage'))
  const size = pages.length
  const wrap = (i: number, n = count) => ((i % n) + n) % n
  let active = pages[initial]!
  let position = initial
  let goal = initial
  let frame = 0
  let drag: Drag | undefined
  let moved = false

  // One track step includes the gap. Recycle a card only when it is outside the viewport.
  function place(x: number) {
    position = x
    const center = Math.round(x)
    const fraction = x - center
    // At rest the card offsets already place the track. Only slide fractional steps.
    track.style.transform = fraction ? 'translateX(' + -100 * fraction + '%)' : ''
    pages.forEach((page, i) => {
      const slot = bannerSlot(i, center, size)
      const left = slot * 100 + '%'
      if (page.style.left !== left) page.style.left = left
      const depth = String(Math.min(1, Math.abs(slot - fraction)))
      if (page.style.getPropertyValue('--depth') !== depth) page.style.setProperty('--depth', depth)
    })
  }
  for (const page of pages) page.inert = page !== active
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
    active = pages[goal]!
    active.inert = false
    if (reading) active.querySelector<HTMLElement>('.read')?.focus({ preventScroll: true })
    onChange(goal)
  }
  function settle(target: number) {
    cancelAnimationFrame(frame)
    goal = target
    onTarget(wrap(goal, size))
    const from = position
    if (minimal() || from === goal) return finish()
    hero.classList.add('sliding')
    hero.dataset.requested = String(wrap(goal))
    const duration = 180 + Math.min(1.6, Math.abs(goal - from)) * 260
    const start = performance.now()
    function tick(now: number) {
      if (!hero.isConnected) return
      const t = Math.max(0, (now - start) / duration)
      if (t >= 1) return finish()
      place(from + (goal - from) * (1 - (1 - t) ** 3))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }
  function goToSlide(target: number, step?: number) {
    if (drag || target < 0 || target >= count || target === wrap(goal)) return
    const center = Math.round(position)
    let delta = bannerSlot(target, center, count)
    if (Math.abs(delta) === count / 2 && (step || target - wrap(center)) > 0) delta = -delta
    settle(center + delta)
  }
  function advance(step: number) {
    if (!drag) settle(goal + step)
  }
  hero.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    advance(e.key === 'ArrowLeft' ? -1 : 1)
  }
  hero.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element) || e.target.closest('.dots')) return
    moved = false
    const handle = e.target.closest('button') || hero
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: position, width: Math.max(1, track.getBoundingClientRect().width) }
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
  function release(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return
    const step = e.type === 'pointerup' ? swipeStep(e.clientX - drag.x, e.clientY - drag.y) : 0
    const start = drag.from
    drag = undefined
    if (moved) settle(Math.round(start) + step)
  }
  hero.onpointerup = hero.onpointercancel = hero.onlostpointercapture = release
  const click = (e: MouseEvent) => {
    if (moved && e.detail && e.target instanceof Element && !e.target.closest('.dots')) {
      e.preventDefault()
      e.stopPropagation()
    }
    moved = false
  }
  hero.addEventListener('click', click, true)
  return { advance, goToSlide, destroy() {
    cancelAnimationFrame(frame)
    hero.removeEventListener('click', click, true)
    hero.onkeydown = hero.onpointerdown = hero.onpointermove = hero.onlostpointercapture = hero.onpointerup = hero.onpointercancel = null
  } }
}

export function bindFreshStrip(strip: HTMLElement) {
  let drag: { id: number; x: number; left: number } | null = null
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
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
      : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? strip.clientWidth : 1
    strip.scrollLeft += e.deltaY * unit
  }, { passive: false })
  strip.onkeydown = e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return
    const cards = Array.from(strip.querySelectorAll('button'))
    const next = cards[cards.findIndex(card => card === e.target) + step]
    if (!next) return
    e.preventDefault()
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: minimal() ? 'instant' : 'smooth' })
  }
}
