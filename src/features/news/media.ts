import { articlePictures, isWideCover, pictureSources } from '../../../ui/domain/feed.js'
import type { Article } from './model'

const cached = (url: string) => 'http://covers.localhost/?src=' + encodeURIComponent(url)
export const hasCover = ({ image, large }: Article) => articlePictures({ image, large }).length > 0
const wide = (image: HTMLImageElement) => isWideCover(image.naturalWidth, image.naturalHeight)

export function loadCover(img: HTMLImageElement, { image, large }: Article, thumbnail = false) {
  const sources: string[] = pictureSources({ image, large }, thumbnail, cached)
  img.className = ''
  img.style.removeProperty('object-position')
  const next = () => {
    const source = sources.shift()
    if (source) img.src = source
    else img.classList.add('failed')
  }
  img.onload = () => {
    img.classList.toggle('compactCover', !wide(img))
    img.classList.add('loaded')
    if (img.naturalWidth === img.naturalHeight) img.style.objectPosition = 'center 25%'
  }
  img.onerror = next
  next()
  return () => { img.onload = null; img.onerror = null }
}

// Remember only the URL of a validated wide poster. Decoded images belong to WebView.
const posters = new Map<string, string>()
function rememberPoster(video: string, url: string) {
  posters.delete(video)
  posters.set(video, url)
  if (posters.size > 16) posters.delete(posters.keys().next().value!)
}

const pending = new Map<string, Promise<HTMLImageElement | undefined>>()
async function decodePoster(video: string) {
  for (const size of ['maxresdefault', 'sddefault', 'mqdefault']) {
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    img.decoding = 'async'
    img.src = cached('https://i.ytimg.com/vi/' + video + '/' + size + '.jpg')
    try {
      await img.decode()
      if (img.naturalWidth >= 320) {
        if (wide(img)) rememberPoster(video, img.src)
        return img
      }
    } catch { /* Continue with a lower resolution. */ }
  }
}

// Share only the pending decode. Never retain a banner across screen changes.
// Skip downloading a second full-size cover when the video has a wide poster.
// If the poster arrives late, a cover already displayed can remain in place.
export function loadArtwork(img: HTMLImageElement, article: Article, video: string | undefined, movie: boolean) {
  if (!video || !/^[A-Za-z0-9_-]{11}$/.test(video)) return loadCover(img, article)
  const known = posters.get(video)
  if (known) {
    let stop: (() => void) | undefined
    const reset = () => { img.onload = null; img.onerror = null }
    const retry = () => {
      reset()
      posters.delete(video)
      stop = loadCover(img, article)
    }
    img.onerror = retry
    img.onload = () => {
      if (!wide(img)) return retry()
      reset()
      img.style.removeProperty('object-position')
      img.className = 'loaded'
    }
    img.src = known
    return () => { reset(); stop?.() }
  }
  let task = pending.get(video)
  if (!task) {
    task = decodePoster(video).finally(() => pending.delete(video))
    pending.set(video, task)
  }
  let alive = true
  let stop: (() => void) | undefined
  const fallback = () => { stop ??= loadCover(img, article) }
  const timer = movie || img.classList.contains('loaded') ? undefined : setTimeout(fallback, 1500)
  void task.then(async poster => {
    clearTimeout(timer)
    if (!alive || !img.isConnected) return
    if (!poster || (!wide(poster) && article.large)) {
      fallback()
      if (!poster) return
      try {
        await img.decode()
        if (wide(img) || (!movie && img.naturalWidth >= poster.naturalWidth)) return
      } catch { /* A smaller poster is still usable. */ }
    }
    if (!alive || !img.isConnected) return
    stop?.()
    img.style.removeProperty('object-position')
    img.className = wide(poster) ? 'loaded' : 'loaded compactCover'
    img.src = poster.src
  })
  return () => { alive = false; clearTimeout(timer); stop?.() }
}
