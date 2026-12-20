import { runtime } from '../../core/runtime.ts'
import { state } from '../../core/state.ts'
import { content } from '../../core/dom.ts'
import { post } from '../../bridge/commands.ts'
import { navigate } from '../../core/navigation.ts'
import { portalMessage } from '../../domain/portalStatus.ts'
import { articles, openArticle, feedKey, requestArticle, bannerVideo } from '../news/requests.ts'

let stripLeft = 0
let selectedSlide: string | undefined
const fallbacks = new Map<string, ReturnType<typeof setTimeout> | null>()
export function rememberStrip() {
  const strip = content.querySelector('.fresh')
  if (strip) stripLeft = strip.scrollLeft
}

export function stopCoverTimer() {
  for (const timer of fallbacks.values()) if (timer != null) clearTimeout(timer)
  fallbacks.clear()
}

// Request a story only for the selected or explicitly preloaded slide. Each
// story gets its own deadline so late neighbours don't trigger a second cover.
export function resumeBanner(index = state.slide) {
  if (state.inTray || state.page !== 'home' || globalThis.document?.hidden) return
  const items = articles().slice(0, 4)
  const ready = new Map<string, string | undefined>()
  let request: string | undefined
  for (const [position, item] of items.entries()) {
    const { id } = item
    const video = bannerVideo(id) || item.video || undefined
    const timer = fallbacks.get(id)
    if (!video && !state.cacheNews && !state.excerpts[id]) {
      if (position === index) {
        request = id
        if (timer === undefined) {
          fallbacks.set(id, setTimeout(() => {
            fallbacks.set(id, null)
            resumeBanner()
          }, 1500))
        }
      }
      if (timer !== null) continue
    } else {
      if (timer != null) clearTimeout(timer)
      fallbacks.delete(id)
    }
    ready.set(id, video)
  }
  runtime.homeUi.covers(ready)
  if (request) requestArticle(request)
}

export function homepage() {
  const items = articles()
  const slides = items.slice(0, 4)
  const previous = slides.findIndex(item => item.id === selectedSlide)
  const changed = (index: number) => {
    state.slide = index
    selectedSlide = slides[index]?.id
  }
  if (slides.length) changed(previous < 0 ? state.slide % slides.length : previous)
  const issue = state.newsIssue || state.serverIssue
  stopCoverTimer()
  runtime.homeUi.show(content, {
    items, feed: feedKey(), initial: state.slide, changed, left: stripLeft,
    prepare: resumeBanner, suspend: stopCoverTimer,
    saved: !!state.cacheNews, error: issue || state.offline ? portalMessage(issue) : '',
    open: openArticle, all: () => navigate('news'), retry: () => post('projects'),
  })
  if (items.length) resumeBanner()
}

export function switchSlide(i: number, step?: number) {
  if (!state.inTray && !document.hidden) runtime.homeUi.slide(i, step)
}
