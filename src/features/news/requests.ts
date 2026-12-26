import type { Article, Story } from './model.ts'
import { windowState } from '../../core/windowState.ts'
import { serverState } from '../servers/state.ts'
import { updates } from '../updates/state.ts'
import { clearExcerpt, forgetEntry, newsFeed, setExcerpt, setProjectNews } from './state.ts'
import { post } from '../../bridge/commands.ts'
import { navigate } from '../../core/navigation.ts'
import { runtime } from '../../core/runtime.ts'

type Details = Pick<Story, 'video' | 'moreVideos' | 'truncated'>
const details = new Map<string, Details>()
export const bannerVideo = (id: string) => details.get(id)?.video
const saved = new Set<string>()
const loading = new Map<string, { token: string; timer: ReturnType<typeof setTimeout> }>()
let selected: string | undefined
let sequence = 0

export function articles(): Article[] {
  return newsFeed.projectNews?.length ? newsFeed.projectNews : newsFeed.news
}

export function receiveProject(rows: Article[], issue = '', cached = '') {
  const previous = articles()
  if (setProjectNews(rows, issue, cached) && rows.length) invalidateArticles(rows, previous)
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
  const emptyIssue = items.length ? '' : serverState.serverIssue || (serverState.offline ? 'offline' : '')
  return JSON.stringify([feedRevision(items), newsFeed.cacheNews, newsFeed.newsIssue, emptyIssue])
}

export function openArticle(article: Article) {
  selected = article.id
  navigate('news')
}

export function selection() { return selected }

export function requestArticle(id: string) {
  if (loading.has(id)) return
  const token = String(++sequence)
  const timer = setTimeout(() => {
    if (!acceptsArticle(id, token)) return
    storeStory(id, undefined, false, [])
    refreshStory(id)
  }, 30_000)
  loading.set(id, { token, timer })
  void post('excerpt:' + id + ':' + token)
}

function stopLoading(id: string) {
  clearTimeout(loading.get(id)?.timer)
  loading.delete(id)
}

export function acceptsArticle(id: string, token?: string) {
  return typeof token === 'string' && !!token && loading.get(id)?.token === token
}

function sameArticle(left: Article, right?: Article) {
  return right && left.id === right.id && left.title === right.title && left.date === right.date &&
    left.image === right.image && left.large === right.large && left.video === right.video
}

export function invalidateArticles(next: Article[] = [], previous = articles()) {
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
    forgetEntry(id)
    saved.delete(id)
    details.delete(id)
    stopLoading(id)
  }
  if (!next.length) {
    for (const id of Object.keys(newsFeed.excerpts)) if (id.startsWith('article')) clearExcerpt(id)
    details.clear()
    saved.clear()
    for (const id of loading.keys()) stopLoading(id)
  }
}

export function story(id: string): Story {
  return { lines: newsFeed.excerpts[id], video: undefined, ...details.get(id), cached: saved.has(id), loading: loading.has(id) }
}

export function refreshStory(id: string) {
  if (windowState.page === 'news' && selected === id) runtime.newsUi.refresh(id, story(id))
  if (windowState.page === 'updates' && updates.updatesTab === 'game' && !newsFeed.patches?.length)
    runtime?.updatesUi.receive(id, newsFeed.excerpts[id] ?? [])
}

export function selectStory(id: string, force = false) {
  selected = id
  // An explicit retry keeps the existing error and its keyboard target mounted.
  if (!force && !newsFeed.excerpts[id]?.length && !bannerVideo(id)) clearExcerpt(id)
  if (force || !newsFeed.excerpts[id]) requestArticle(id)
  return story(id)
}

export function storeStory(id: string, video: string | null | undefined, cached: boolean,
  lines = newsFeed.excerpts[id] ?? [], extra?: Pick<Story, 'moreVideos' | 'truncated'>) {
  stopLoading(id)
  const validVideo = typeof video === 'string' && /^[A-Za-z0-9_-]{11}$/.test(video)
  const text = Array.isArray(lines) && lines.every(line => typeof line === 'string') ? lines : []
  // The native reader returns empty lines without a video on failure. Keep the last readable copy.
  if (!text.length && !validVideo && (newsFeed.excerpts[id]?.length || bannerVideo(id))) {
    saved.add(id)
    return
  }
  setExcerpt(id, text)
  if (cached && (text.length || validVideo)) saved.add(id)
  else saved.delete(id)
  const media: Details = { video: validVideo ? video : undefined }
  if (validVideo && extra?.moreVideos?.length) media.moreVideos = extra.moreVideos
  if (extra?.truncated) media.truncated = true
  details.set(id, media)
}
