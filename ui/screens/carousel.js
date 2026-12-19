import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { content } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { navigate } from '../core/navigation.js'
import { portalMessage } from '../domain/portalStatus.js'
import { bannerOrder } from '../domain/feed.js'
import { articles, openArticle, feedKey, requestArticle, videos } from './newsFeed.js'

let stripLeft = 0
let selectedSlide
let coverTimer
let fallback = false
export function rememberStrip() {
  const strip = content.querySelector('.fresh')
  if (strip) stripLeft = strip.scrollLeft
}

export function stopCoverTimer() {
  clearTimeout(coverTimer)
  coverTimer = undefined
}

// One fallback for the whole track. Resume only on the current page.
export function resumeBanner() {
  if (state.inTray || state.page !== 'home') return
  const items = articles().slice(0, 4)
  const ready = new Map()
  for (const index of bannerOrder(items.length, state.slide)) {
    const item = items[index]
    if (!item) continue
    const video = videos.get(item.id) || item.video
    if (!video && !state.cacheNews && !state.excerpts[item.id]) {
      requestArticle(item.id)
      if (!fallback) continue
    }
    ready.set(item.id, video)
  }
  runtime.homeUi.covers(ready)
  if (ready.size === items.length) stopCoverTimer()
  else if (!coverTimer && !fallback) {
    coverTimer = setTimeout(() => {
      coverTimer = undefined
      fallback = true
      resumeBanner()
    }, 1500)
  }
}

export function homepage() {
  const items = articles()
  const slides = items.slice(0, 4)
  const previous = slides.findIndex(item => item.id === selectedSlide)
  const changed = index => {
    state.slide = index
    selectedSlide = slides[index].id
  }
  if (slides.length) changed(previous < 0 ? state.slide % slides.length : previous)
  const issue = state.newsIssue || state.serverIssue
  fallback = false
  runtime.homeUi.show(content, {
    items, feed: feedKey(), initial: state.slide, changed, left: stripLeft,
    saved: !!state.cacheNews, error: issue || state.offline ? portalMessage(issue) : '',
    open: openArticle, all: () => navigate('news'), retry: () => post('projects'),
  })
  if (items.length) resumeBanner()
}

export function switchSlide(i, step) {
  if (!state.inTray && !document.hidden) runtime.homeUi.slide(i, step)
}
