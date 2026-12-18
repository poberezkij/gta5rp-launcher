import { node } from '../core/dom.js'

function picture() {
  const image = node('img')
  image.alt = ''
  image.decoding = 'async'
  image.referrerPolicy = 'no-referrer'
  return image
}

function loadPicture(img, url) {
  if (localStorage.covers === 'false' || !/^https:\/\/storage\.gta5rp\.com\/images\/news\//.test(url))
    return
  img.onerror = () => {
    img.onerror = () => img.remove()
    img.src = url
  }
  img.src = 'http://covers.localhost/?src=' + encodeURIComponent(url)
}

export function cover(article) {
  const img = picture()
  loadPicture(img, article.image)
  return img
}

export function thumbnail(article) {
  const slot = node('span', '', 'newsThumb')
  const img = picture()
  img.loading = 'lazy'
  loadPicture(img, article.image || article.large)
  slot.append(img)
  return slot
}

function posterUrl(video, size) {
  return 'https://i.ytimg.com/vi/' + video + '/' + size + '.jpg'
}

// The site uses article.image in its wide news cards. article.large is square.
export async function showBannerArt(art, article, video) {
  if (art.hasAttribute('aria-busy')) return
  art.setAttribute('aria-busy', 'true')
  const active = () => art.isConnected && localStorage.covers !== 'false'
  try {
    if (/^[A-Za-z0-9_-]{11}$/.test(video || '')) {
      for (const size of ['maxresdefault', 'sddefault', 'mqdefault']) {
        if (!active()) return
        const image = picture()
        image.src = 'http://covers.localhost/?src=' + encodeURIComponent(posterUrl(video, size))
        try {
          await image.decode()
        } catch {
          continue
        }
        if (image.naturalWidth < 320) continue
        if (active()) art.replaceChildren(image)
        return
      }
    }
    if (active() && !art.childElementCount) art.append(cover(article))
  } finally {
    art.removeAttribute('aria-busy')
  }
}

export function videoPoster(video, article) {
  const image = picture()
  const sizes = ['maxresdefault', 'sddefault', 'hqdefault']
  function next() {
    const size = sizes.shift()
    if (size) image.src = posterUrl(video, size)
    else {
      image.onload = image.onerror = null
      loadPicture(image, article.image || article.large)
    }
  }
  image.onerror = next
  image.onload = () => {
    if (image.naturalWidth <= 120) next()
    else image.classList.add('loaded')
  }
  next()
  return image
}
