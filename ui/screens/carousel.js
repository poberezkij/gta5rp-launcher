import { node } from '../core/dom.js'
import { swipeStep } from '../domain/feed.js'

const minimal = () => document.body.classList.contains('still')

// Both pages move on one track, including the text and the link to the article.
export function bindBanner(hero, count, initial, makePage, onChange) {
  const track = node('div', '', 'bannerTrack')
  let index = initial
  let page = makePage(index)
  track.append(page)
  hero.append(track)
  if (count < 2) return
  hero.tabIndex = 0
  hero.setAttribute('role', 'region')
  hero.setAttribute('aria-label', 'Новости проекта. Листайте стрелками влево и вправо')
  const wrap = i => (i + count) % count
  let neighbor, drag, queued
  let offset = 0
  let frame = 0

  function place(i, side) {
    if (neighbor?.index === i && neighbor.side === side) return
    neighbor?.page.remove()
    const adjacent = makePage(i)
    adjacent.inert = true
    adjacent.style.left = side * 100 + '%'
    track.append(adjacent)
    neighbor = { index: i, side, page: adjacent }
  }
  function position(x) {
    offset = x
    track.style.transform = x ? 'translate3d(' + -100 * x + '%,0,0)' : ''
  }
  function finish(end) {
    frame = 0
    if (end) {
      const reading = page.contains(document.activeElement)
      page.remove()
      page = neighbor.page
      index = neighbor.index
      page.style.left = ''
      page.inert = false
      if (reading) page.querySelector('.read').focus({ preventScroll: true })
      onChange(index)
    } else neighbor?.page.remove()
    neighbor = null
    position(0)
    delete hero.dataset.requested
    if (queued) {
      const { target, step } = queued
      queued = null
      go(target, step)
    }
  }
  function settle(end) {
    cancelAnimationFrame(frame)
    const from = offset
    if (minimal() || from === end) return finish(end)
    const duration = 160 + Math.abs(end - from) * 280
    const start = performance.now()
    function tick(now) {
      if (!hero.isConnected) return
      const t = Math.max(0, (now - start) / duration)
      if (t >= 1) return finish(end)
      position(from + (end - from) * (1 - (1 - t) ** 3))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }
  function go(target, step) {
    if (drag || target < 0 || target >= count) return
    if (!neighbor && target === index) return
    hero.dataset.requested = target
    if (neighbor && target !== index && neighbor.index !== target) {
      queued = { target, step }
      return
    }
    queued = null
    if (target === index) return settle(0)
    const side = step || (target > index ? 1 : -1)
    if (!neighbor) place(target, side)
    settle(neighbor.side)
  }
  hero.goToSlide = go
  hero.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    const step = e.key === 'ArrowLeft' ? -1 : 1
    go(wrap(Number(hero.dataset.requested ?? index) + step), step)
  }
  hero.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, width: hero.getBoundingClientRect().width }
    hero.setPointerCapture(e.pointerId)
  }
  hero.onpointermove = e => {
    if (drag?.id !== e.pointerId || minimal()) return
    const dx = e.clientX - drag.x
    if (drag.from == null) {
      if (Math.abs(dx) < 4 || Math.abs(dx) <= Math.abs(e.clientY - drag.y)) return
      cancelAnimationFrame(frame)
      queued = null
      drag.from = offset
    }
    const progress = Math.max(-1, Math.min(1, drag.from - dx / drag.width))
    if (progress) {
      const side = Math.sign(progress)
      place(wrap(index + side), side)
    }
    position(progress)
  }
  function release(e) {
    if (drag?.id !== e.pointerId) return
    const step = e.type === 'pointerup' ? swipeStep(e.clientX - drag.x, e.clientY - drag.y) : 0
    const moved = drag.from != null
    drag = null
    if (step) {
      if (neighbor && neighbor.side !== step && moved) return settle(0)
      go(wrap(index + step), step)
    } else if (moved) settle(0)
  }
  hero.onpointerup = hero.onpointercancel = hero.onlostpointercapture = release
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
