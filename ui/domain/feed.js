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
  return [...new Set(urls)].filter(url => typeof url === 'string' &&
    url.startsWith('https://storage.gta5rp.com/images/news/'))
}

// Use a real thumbnail before falling back to an embedded full-resolution file.
export function pictureSources(article, small, bundled, cache) {
  const sources = []
  const urls = articlePictures(article, small)
  if (small && urls[0] && urls[0] === article.image) {
    const thumb = urls.shift()
    sources.push(cache(thumb), thumb)
  }
  if (bundled) sources.push(bundled)
  for (const url of urls) sources.push(cache(url), url)
  return sources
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
