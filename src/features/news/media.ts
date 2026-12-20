import { articlePictures, isWideCover, pictureSources } from '../../../ui/domain/feed.ts'
import type { Article } from './model'

const cached = (url: string, path: 'news' | '' = '') => 'http://covers.localhost/' + path + '?src=' + encodeURIComponent(url)
export const hasCover = ({ image, large }: Article) => articlePictures({ image, large }).length > 0
const wide = (image: HTMLImageElement) => isWideCover(image.naturalWidth, image.naturalHeight)

function release(img: HTMLImageElement) {
  img.onload = null
  img.onerror = null
  // Preserve the article's aspect ratio and scroll position across tray visits.
  if (img.naturalWidth && img.naturalHeight && img.classList.contains('loaded') && img.closest('.newsStory')) {
    img.width = img.naturalWidth
    img.height = img.naturalHeight
  }
  img.removeAttribute('src')
}

export function loadCover(img: HTMLImageElement, { image, large }: Article, thumbnail = false,
  settled?: () => void, resume?: string) {
  let active = true
  const sources: string[] = pictureSources({ image, large }, thumbnail, url => cached(url, 'news'))
  // Restore a previously successful fallback first. Never request an
  // arbitrary saved URL or retry failed thumbnails on every scroll.
  const index = resume ? sources.indexOf(resume) : -1
  if (index > 0) sources.unshift(...sources.splice(index, 1))
  if (!img.classList.contains('loaded')) img.className = ''
  img.style.removeProperty('object-position')
  const next = () => {
    if (!active) return
    const source = sources.shift()
    if (source) img.src = source
    else {
      img.className = 'failed'
      settled?.()
    }
  }
  const reveal = () => {
    if (!active) return
    img.classList.toggle('compactCover', !wide(img))
    img.classList.add('loaded')
    if (img.naturalWidth === img.naturalHeight) img.style.objectPosition = 'center 25%'
    settled?.()
  }
  // The full-size fade should start only once the decoded pixels can be painted.
  img.onload = thumbnail ? reveal : () => { void img.decode().then(reveal, next) }
  img.onerror = next
  next()
  return () => { active = false; release(img) }
}

// Remember only the URL of a validated wide poster. Decoded images belong to WebView.
const posters = new Map<string, string>()
function rememberPoster(video: string, url: string) {
  posters.delete(video)
  posters.set(video, url)
  if (posters.size > 16) posters.delete(posters.keys().next().value!)
}

interface Poster {
  url: string
  width: number
  wide: boolean
}

interface Interest {
  viewers: number
  image?: HTMLImageElement
}

interface PosterJob {
  interest: Interest
  result: Promise<Poster | undefined>
}
const pending = new Map<string, PosterJob>()
async function decodePoster(video: string, interest: Interest) {
  for (const size of ['maxresdefault', 'sddefault', 'mqdefault']) {
    const img = new Image()
    interest.image = img
    img.referrerPolicy = 'no-referrer'
    img.decoding = 'async'
    img.src = cached('https://i.ytimg.com/vi/' + video + '/' + size + '.jpg')
    try {
      await img.decode()
      if (!interest.viewers) return
      if (img.naturalWidth >= 320) {
        const poster = { url: img.src, width: img.naturalWidth, wide: wide(img) }
        if (poster.wide) rememberPoster(video, poster.url)
        return poster
      }
    } catch { /* Continue with a lower resolution. */ }
    if (!interest.viewers) return
  }
  return undefined
}

function acquire(video: string) {
  const running = pending.get(video)
  if (running) {
    running.interest.viewers++
    return running
  }
  const interest: Interest = { viewers: 1 }
  const result = decodePoster(video, interest).finally(() => {
    interest.image = undefined
    // A quick reopen may have started a replacement while the cancelled decode settled.
    if (pending.get(video)?.interest === interest) pending.delete(video)
  })
  const job = { interest, result }
  pending.set(video, job)
  return job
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
    return () => { if (stop) stop(); else release(img) }
  }
  const { interest, result } = acquire(video)
  let alive = true
  let stop: (() => void) | undefined
  let compact: Poster | undefined
  function display(poster: Poster) {
    if (!alive || !img.isConnected) return
    stop?.()
    img.style.removeProperty('object-position')
    img.className = poster.wide ? 'loaded' : 'loaded compactCover'
    img.src = poster.url
  }
  // Let the entire cover chain finish. A rejected decode of the cached URL
  // doesn't mean that a direct full-resolution image is also unavailable.
  let settled = false
  function choose() {
    settled = true
    if (compact && !wide(img) && (movie || img.naturalWidth < compact.width)) display(compact)
    compact = undefined
  }
  const fallback = () => { stop ??= loadCover(img, article, false, choose) }
  const timer = movie || img.classList.contains('loaded') ? undefined : setTimeout(fallback, 1500)
  void result.then(poster => {
    clearTimeout(timer)
    if (!alive || !img.isConnected) return
    if (!poster) return fallback()
    if (!poster.wide && article.large) {
      compact = poster
      if (settled) choose()
      else fallback()
      return
    }
    if (!settled || !wide(img)) display(poster)
  })
  return () => {
    alive = false
    clearTimeout(timer)
    if (stop) stop()
    else release(img)
    if (--interest.viewers === 0 && pending.get(video)?.interest === interest) {
      pending.delete(video)
      interest.image?.removeAttribute('src')
    }
  }
}
