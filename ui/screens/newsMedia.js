import { button, dialog, node, popup } from '../core/dom.js'
import { articlePictures, isWideCover } from '../domain/feed.js'

const wide = img => isWideCover(img.naturalWidth, img.naturalHeight)
const cache = url => 'http://covers.localhost/?src=' + encodeURIComponent(url)

function picture() {
  const img = node('img')
  img.alt = ''
  img.decoding = 'async'
  img.referrerPolicy = 'no-referrer'
  return img
}

const bundled = {
  article135: 'media/organizations-135.png',
  article138: 'media/vice-city-138.png',
}

export function hasCover(article) {
  return Object.hasOwn(bundled, article.id) || articlePictures(article).length > 0
}

function loadPicture(img, article, small = false) {
  const local = Object.hasOwn(bundled, article.id) && bundled[article.id]
  const sources = articlePictures(article, small).flatMap(url => [cache(url), url])
  if (local) sources.unshift(local)
  function next() {
    const src = sources.shift()
    if (!src) {
      img.classList.add('failed')
      return
    }
    img.classList.toggle('bundledCover', src === local)
    img.src = src
  }
  img.onload = () => {
    img.classList.toggle('compactCover', !wide(img))
    img.classList.add('loaded')
    if (img.naturalWidth === img.naturalHeight) img.style.objectPosition = 'center 25%'
  }
  img.onerror = next
  next()
}

export function cover(article) {
  const img = picture()
  loadPicture(img, article)
  return img
}

export function thumbnail(article) {
  const slot = node('span', '', 'newsThumb')
  const img = picture()
  img.loading = 'lazy'
  loadPicture(img, article, true)
  slot.append(img)
  return slot
}

// Share the pending decode, not the DOM element or a permanent copy of the image.
const pending = new Map()

async function resolvePoster(video) {
  const sizes = ['maxresdefault', 'sddefault', 'mqdefault']
  for (const size of sizes) {
    const img = picture()
    img.src = cache('https://i.ytimg.com/vi/' + video + '/' + size + '.jpg')
    try {
      await img.decode()
      if (img.naturalWidth >= 320) {
        return img
      }
    } catch { /* Try the next resolution. */ }
  }
}

async function poster(video) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(video || '')) return
  if (!pending.has(video))
    pending.set(video, resolvePoster(video).finally(() => pending.delete(video)))
  return pending.get(video)
}

async function loadPoster(slot, article, video) {
  if (Object.hasOwn(bundled, article.id)) {
    if (!slot.querySelector('img')) slot.append(cover(article))
    return
  }
  const posterImage = await poster(video)
  if (!slot.isConnected) return
  // Never expand a list thumbnail to fill the desktop banner.
  if (!posterImage || (!wide(posterImage) && article.large)) {
    const photo = slot.querySelector('img') || cover(article)
    if (!photo.parentNode) slot.append(photo)
    if (!posterImage) return
    try {
      await photo.decode()
      if (wide(photo) || (!slot.classList.contains('movieCover') && photo.naturalWidth >= posterImage.naturalWidth)) return
    } catch { /* The smaller video poster is still usable. */ }
  }
  if (!slot.isConnected) return
  const previous = slot.querySelector('img')
  const img = posterImage.parentNode ? posterImage.cloneNode() : posterImage
  img.classList.toggle('compactCover', !wide(posterImage))
  img.classList.add('loaded')
  if (slot.classList.contains('movieCover')) slot.replaceChildren(img)
  else {
    slot.append(img)
    if (previous) setTimeout(() => previous.remove(), 260)
  }
}

export function showBannerArt(slot, article, video) {
  slot.setAttribute('aria-busy', 'true')
  loadPoster(slot, article, video).finally(() => slot.removeAttribute('aria-busy'))
}

export function videoPoster(video, article) {
  const slot = node('div', '', 'movieCover')
  showBannerArt(slot, article, video)
  return slot
}

export function zoomCover(column) {
  const zoom = button('Увеличить', () => {
    const img = column.querySelector('img.loaded')
    if (!img) return
    const full = img.cloneNode()
    full.className = 'fullCover'
    full.alt = column.querySelector('h1').textContent
    full.onclick = () => dialog.close()
    popup(full.alt, [full])
  }, 'zoomCover')
  zoom.setAttribute('aria-label', 'Открыть обложку во весь экран')
  column.querySelector('.line h2').after(zoom)
  return zoom
}
