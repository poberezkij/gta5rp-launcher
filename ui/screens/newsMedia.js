import { button, dialog, node, popup } from '../core/dom.js'

const enabled = () => localStorage.covers !== 'false'
const cache = url => 'http://covers.localhost/?src=' + encodeURIComponent(url)

function picture() {
  const img = node('img')
  img.alt = ''
  img.decoding = 'async'
  img.referrerPolicy = 'no-referrer'
  return img
}

const bundled = { article138: 'media/vice-city-138.png' }

export function hasCover(article) {
  return Object.hasOwn(bundled, article.id) || !!(article.large || article.image)
}

function loadPicture(img, article, small = false) {
  const local = Object.hasOwn(bundled, article.id) && bundled[article.id]
  const url = small ? article.image || article.large : article.large || article.image
  if (!enabled() || (!local && !/^https:\/\/storage\.gta5rp\.com\/images\/news\//.test(url))) {
    img.classList.add('failed')
    return
  }
  img.onload = () => {
    img.classList.toggle('lowRes', img.naturalWidth < 720)
    img.classList.add('loaded')
    if (img.naturalWidth === img.naturalHeight) img.style.objectPosition = 'center 25%'
  }
  img.onerror = () => {
    if (!local && enabled() && img.src !== url) img.src = url
    else img.classList.add('failed')
  }
  if (local) img.classList.add('bundledCover')
  img.src = local || cache(url)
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
    if (!enabled()) return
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
  if (!/^[A-Za-z0-9_-]{11}$/.test(video || '') || !enabled()) return
  if (!pending.has(video))
    pending.set(video, resolvePoster(video).finally(() => pending.delete(video)))
  return pending.get(video)
}

async function loadPoster(slot, article, video) {
  if (Object.hasOwn(bundled, article.id)) {
    if (enabled() && !slot.querySelector('img')) slot.append(cover(article))
    return
  }
  const posterImage = await poster(video)
  if (!slot.isConnected || !enabled()) return
  // Never expand a list thumbnail to fill the desktop banner.
  if (!posterImage || (posterImage.naturalWidth < 720 && article.large)) {
    const photo = slot.querySelector('img') || cover(article)
    if (!photo.parentNode) slot.append(photo)
    if (!posterImage) return
    try {
      await photo.decode()
      if (photo.naturalWidth >= posterImage.naturalWidth) return
    } catch { /* The smaller video poster is still usable. */ }
  }
  if (!slot.isConnected || !enabled()) return
  const previous = slot.querySelector('img')
  const img = posterImage.parentNode ? posterImage.cloneNode() : posterImage
  img.classList.toggle('lowRes', posterImage.naturalWidth < 720)
  img.classList.add('loaded')
  slot.append(img)
  if (previous) setTimeout(() => previous.remove(), 260)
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
