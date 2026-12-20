import { loadCover } from './media'
import type { Article } from './model'

// Native lazy loading may still fetch the entire horizontal strip. Observe
// the scroll container itself and warm a small margin around its viewport.
interface Queue {
  observer: IntersectionObserver
  slots: Map<Element, (nearby: boolean) => void>
}
const queues = new WeakMap<Element, Queue>()

function queueFor(list: Element) {
  const existing = queues.get(list)
  if (existing) return existing
  const slots = new Map<Element, (nearby: boolean) => void>()
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      slots.get(entry.target)?.(entry.isIntersecting)
    }
  }, { root: list, rootMargin: '160px 320px' })
  const queue = { observer, slots }
  queues.set(list, queue)
  return queue
}

export function loadThumbnail(img: HTMLImageElement, article: Article) {
  const slot = img.parentElement
  const list = slot?.closest('.newsList,.fresh')
  if (!slot || !list || typeof IntersectionObserver === 'undefined') return loadCover(img, article, true)
  const { observer, slots } = queueFor(list)
  let stop: (() => void) | undefined
  const leave = () => {
    if (!slots.delete(slot)) return
    observer.unobserve(slot)
    if (!slots.size) {
      observer.disconnect()
      queues.delete(list)
    }
  }
  // A "thumbnail" can resolve to a multi-megapixel archive cover. Keep
  // small or direct-network images in place and reclaim only large cached
  // sources (roughly 1 MiB or more decoded) well outside the viewport.
  let nearby = false
  let cached: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function unloadLater() {
    timer ??= setTimeout(() => {
      timer = undefined
      stop?.()
      stop = undefined
      img.className = ''
    }, 1500)
  }
  function settled() {
    if (img.naturalWidth * img.naturalHeight < 512 * 512 || !img.src.startsWith('http://covers.localhost/'))
      return leave()
    cached = img.src
    if (!nearby) unloadLater()
  }
  slots.set(slot, visible => {
    if (nearby === visible) return
    nearby = visible
    if (visible) {
      clearTimeout(timer)
      timer = undefined
      stop ??= loadCover(img, article, true, settled, cached)
    } else if (cached) unloadLater()
  })
  observer.observe(slot)
  return () => {
    clearTimeout(timer)
    leave()
    stop?.()
  }
}
