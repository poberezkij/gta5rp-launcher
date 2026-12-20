import type { Article } from '../../src/features/news/model.ts'
import type { SavedNotice } from '../core/storage.ts'

type Picture = Pick<Article, 'image' | 'large'>
type FailureEntry = SavedNotice & { kind?: string }

export function swipeStep(dx: number, dy: number) {
  return Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5 ? -Math.sign(dx) : 0
}

// Keep the nearest copy of each card on the track. A card changes ends only offscreen.
export function bannerSlot(card: number, center: number, size: number) {
  const delta = card - center
  return delta - Math.floor((delta + size / 2) / size) * size
}

export function recordFailure(previous: readonly FailureEntry[], entry: FailureEntry): FailureEntry[] {
  const match = previous.find((item) => {
    const age = Date.parse(entry.date) - Date.parse(item?.date)
    return age >= 0 && age < 1800000 &&
      item.source === entry.source && item.title === entry.title && item.desc === entry.desc
  })
  const count = match?.count !== undefined && Number.isSafeInteger(match.count) ? match.count : match ? 1 : 0
  return [{ ...entry, count: count + 1 }, ...previous.filter((e) => e && e !== match)].slice(0, 5)
}

// Full-width artwork needs both enough detail and a landscape composition.
export function isWideCover(width: number, height: number) {
  const ratio = width / height
  return width >= 720 && height >= 400 && ratio >= 1.5 && ratio <= 2.2
}

export function articlePictures({ image, large }: Picture, small = false) {
  const urls = small ? [image, large] : [large, image]
  return [...new Set(urls)].filter((url): url is string => {
    if (typeof url !== 'string' || url.length >= 1024 || !url.startsWith('https://storage.gta5rp.com/images/news/')) return false
    try { return new URL(url).pathname.startsWith('/images/news/') } catch { return false }
  })
}

// The native cache can supply a wide edition or a previously viewed cover.
// If it fails, WebView2 can still request the original directly.
export function pictureSources(article: Picture, small: boolean, cache: (url: string) => string) {
  return articlePictures(article, small).flatMap(url => [cache(url), url])
}

export function newsMatches(title: string, query: string) {
  const fold = (value: string) => value.toLocaleLowerCase('ru').replaceAll('ё', 'е')
  const text = fold(title)
  return fold(query).trim().split(/\s+/).every(word => text.includes(word))
}

export function recentNewsIds(ids: readonly unknown[], id: string) {
  return [id, ...ids.filter((key): key is string => typeof key === 'string' && key !== id)].slice(0, 250)
}

export function bannerOrder(count: number, current: number) {
  if (!count) return []
  const all = Array.from({ length: count }, (_, i) => i)
  return [...new Set([current, (current + 1) % count, (current + count - 1) % count, ...all])]
}
