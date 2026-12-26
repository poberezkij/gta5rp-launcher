import { runtime } from '../../core/runtime.ts'
import { windowState } from '../../core/windowState.ts'
import { serverState } from '../servers/state.ts'
import { newsFeed } from '../news/state.ts'
import { content } from '../../core/dom.ts'
import { projectRefresh } from '../../app/manualRefresh.ts'
import { navigate } from '../../core/navigation.ts'
import { portalMessage } from '../../domain/portalStatus.ts'
import { articles, openArticle, feedKey, requestArticle, bannerVideo } from '../news/requests.ts'

export let slide = 0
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
export function resumeBanner(index = slide) {
  if (windowState.inTray || windowState.page !== 'home' || globalThis.document?.hidden) return
  const items = articles().slice(0, 4)
  const ready = new Map<string, string | undefined>()
  let request: string | undefined
  for (const [position, item] of items.entries()) {
    const { id } = item
    const video = bannerVideo(id) || item.video || undefined
    const timer = fallbacks.get(id)
    if (!video && !newsFeed.cacheNews && !newsFeed.excerpts[id]) {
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
    slide = index
    selectedSlide = slides[index]?.id
  }
  if (slides.length) changed(previous < 0 ? slide % slides.length : previous)
  const issue = newsFeed.newsIssue || serverState.serverIssue
  stopCoverTimer()
  runtime.homeUi.show(content, {
    items, feed: feedKey(), initial: slide, changed, left: stripLeft,
    prepare: resumeBanner, suspend: stopCoverTimer,
    saved: !!newsFeed.cacheNews, error: issue || serverState.offline ? portalMessage(issue) : '',
    open: openArticle, all: () => navigate('news'), retry: projectRefresh.start,
  })
  if (items.length) resumeBanner()
}

export function switchSlide(i: number, step?: number) {
  if (!windowState.inTray && !document.hidden) runtime.homeUi.slide(i, step)
}
