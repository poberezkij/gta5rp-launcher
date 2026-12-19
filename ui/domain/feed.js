export function swipeStep(dx, dy) {
  return Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5 ? -Math.sign(dx) : 0
}

// Keep the nearest copy of each card on the track. A card changes ends only offscreen.
export function bannerSlot(card, center, size) {
  const delta = card - center
  return delta - Math.floor((delta + size / 2) / size) * size
}

export function recordFailure(previous, entry) {
  const match = previous.find((item) => {
    const age = Date.parse(entry.date) - Date.parse(item?.date)
    return age >= 0 && age < 1800000 &&
      item.source === entry.source && item.title === entry.title && item.desc === entry.desc
  })
  const count = match && Number.isSafeInteger(match.count) ? match.count : match ? 1 : 0
  return [{ ...entry, count: count + 1 }, ...previous.filter((e) => e && e !== match)].slice(0, 5)
}

// Full-width artwork needs both enough detail and a landscape composition.
export function isWideCover(width, height) {
  const ratio = width / height
  return width >= 720 && height >= 400 && ratio >= 1.5 && ratio <= 2.2
}

export function articlePictures({ image, large }, small = false) {
  const urls = small ? [image, large] : [large, image]
  return [...new Set(urls)].filter(url => {
    if (typeof url !== 'string' || url.length >= 1024 || !url.startsWith('https://storage.gta5rp.com/images/news/')) return false
    try { return new URL(url).pathname.startsWith('/images/news/') } catch { return false }
  })
}

// The native cache can supply a wide edition or a previously viewed cover.
// If it fails, WebView2 can still request the original directly.
export function pictureSources(article, small, cache) {
  return articlePictures(article, small).flatMap(url => [cache(url), url])
}

export function newsMatches(title, query) {
  const fold = value => value.toLocaleLowerCase('ru').replaceAll('ё', 'е')
  const text = fold(title)
  return fold(query).trim().split(/\s+/).every(word => text.includes(word))
}

export function recentNewsIds(ids, id) {
  return [id, ...ids.filter(key => typeof key === 'string' && key !== id)].slice(0, 250)
}

export function bannerOrder(count, current) {
  if (!count) return []
  const all = Array.from({ length: count }, (_, i) => i)
  return [...new Set([current, (current + 1) % count, (current + count - 1) % count, ...all])]
}
