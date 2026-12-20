import { loadCover } from './media'
import type { Article } from './model'

// Native lazy loading may still fetch the entire horizontal strip. Observe
// the scroll container itself and warm a small margin around its viewport.
interface Queue {
  observer: IntersectionObserver
  waiting: Map<Element, () => void>
}
const queues = new WeakMap<Element, Queue>()

function queueFor(list: Element) {
  const existing = queues.get(list)
  if (existing) return existing
  const waiting = new Map<Element, () => void>()
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) waiting.get(entry.target)?.()
    }
  }, { root: list, rootMargin: '160px 320px' })
  const queue = { observer, waiting }
  queues.set(list, queue)
  return queue
}

export function loadThumbnail(img: HTMLImageElement, article: Article) {
  const slot = img.parentElement
  const list = slot?.closest('.newsList,.fresh')
  if (!slot || !list || typeof IntersectionObserver === 'undefined') return loadCover(img, article, true)
  const { observer, waiting } = queueFor(list)
  let stop: (() => void) | undefined
  const leave = () => {
    if (!waiting.delete(slot)) return
    observer.unobserve(slot)
    if (!waiting.size) {
      observer.disconnect()
      queues.delete(list)
    }
  }
  waiting.set(slot, () => {
    leave()
    stop = loadCover(img, article, true)
  })
  observer.observe(slot)
  return () => {
    leave()
    stop?.()
  }
}
