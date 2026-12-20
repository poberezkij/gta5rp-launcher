import type { Article, Story } from '../../src/features/news/model.ts'
import { state } from '../core/state.ts'
import { post } from '../core/bridge.ts'
import { navigate } from '../core/navigation.ts'

type Details = Pick<Story, 'video' | 'moreVideos' | 'truncated'>
const details = new Map<string, Details>()
export const bannerVideo = (id: string) => details.get(id)?.video
const saved = new Set<string>()
const loading = new Map<string, string>()
let selected: string | undefined
let sequence = 0

export function articles(): Article[] {
  return state.projectNews?.length ? state.projectNews : state.news
}

// IPC replaces the list as a whole. Store only a short revision in data-feed.
const revisions = new WeakMap<Article[], number>()
let revision = 0

function feedRevision(items: Article[]) {
  const known = revisions.get(items)
  if (known !== undefined) return known
  revisions.set(items, ++revision)
  return revision
}

export function feedKey() {
  const items = articles()
  // The server poll affects only the empty placeholder. Keep focus, playback and scroll otherwise.
  const emptyIssue = items.length ? '' : state.serverIssue || (state.offline ? 'offline' : '')
  return JSON.stringify([feedRevision(items), state.cacheNews, state.newsIssue, emptyIssue])
}

export function openArticle(article: Article) {
  selected = article.id
  navigate('news')
}

export function selection() { return selected }

export function requestArticle(id: string) {
  if (loading.has(id)) return
  const token = String(++sequence)
  loading.set(id, token)
  void post('excerpt:' + id + ':' + token)
}

export function acceptsArticle(id: string, token?: string) {
  return typeof token === 'string' && !!token && loading.get(id) === token
}

function sameArticle(left: Article, right?: Article) {
  return right && left.id === right.id && left.title === right.title && left.date === right.date &&
    left.image === right.image && left.large === right.large && left.video === right.video
}

export function invalidateArticles(next: Article[] = []) {
  const previous = articles()
  // The common case is a periodic copy of the same feed. Compare its visible
  // fields without serializing every row or depending on JSON key order.
  if (previous.length === next.length && previous.every((row, i) => sameArticle(row, next[i]))) {
    revisions.set(next, feedRevision(previous))
    if (next.length) return
  }
  const byId = new Map(next.map(row => [row.id, row]))
  for (const article of previous) {
    const { id } = article
    if (sameArticle(article, byId.get(id))) continue
    state.expanded.delete(id)
    delete state.excerpts[id]
    saved.delete(id)
    details.delete(id)
    loading.delete(id)
  }
  if (!next.length) {
    for (const id of Object.keys(state.excerpts)) if (id.startsWith('article')) delete state.excerpts[id]
    details.clear()
    saved.clear()
    loading.clear()
  }
}

export function story(id: string): Story {
  return { lines: state.excerpts[id], video: undefined, ...details.get(id), cached: saved.has(id), loading: loading.has(id) }
}

export function selectStory(id: string, force = false) {
  selected = id
  if (!state.excerpts[id]?.length && !bannerVideo(id)) delete state.excerpts[id]
  if (force || !state.excerpts[id]) requestArticle(id)
  return story(id)
}

export function storeStory(id: string, video: string | null | undefined, cached: boolean,
  lines = state.excerpts[id] ?? [], extra?: Pick<Story, 'moreVideos' | 'truncated'>) {
  loading.delete(id)
  const validVideo = typeof video === 'string' && /^[A-Za-z0-9_-]{11}$/.test(video)
  const text = Array.isArray(lines) && lines.every(line => typeof line === 'string') ? lines : []
  // The native reader returns empty lines without a video on failure. Keep the last readable copy.
  if (!text.length && !validVideo && (state.excerpts[id]?.length || bannerVideo(id))) {
    saved.add(id)
    return
  }
  state.excerpts[id] = text
  if (cached && (text.length || validVideo)) saved.add(id)
  else saved.delete(id)
  const media: Details = { video: validVideo ? video : undefined }
  if (validVideo && extra?.moreVideos?.length) media.moreVideos = extra.moreVideos
  if (extra?.truncated) media.truncated = true
  details.set(id, media)
}
