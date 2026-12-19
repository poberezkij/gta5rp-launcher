import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { navigate } from '../core/navigation.js'

export const videos = new Map()
const saved = new Set()
const loading = new Map()
let selected
let sequence = 0

export function articles() {
  return state.projectNews?.length ? state.projectNews : state.news
}

// IPC replaces the list as a whole. Store only a short revision in data-feed.
const revisions = new WeakMap()
let revision = 0

function feedRevision(items) {
  if (!revisions.has(items)) revisions.set(items, ++revision)
  return revisions.get(items)
}

export function feedKey() {
  return JSON.stringify([feedRevision(articles()), !!state.cacheNews, state.newsIssue, state.serverIssue])
}

export function openArticle(article) {
  selected = article.id
  navigate('news')
}

export function selection() { return selected }

export function requestArticle(id) {
  if (loading.has(id)) return
  const token = String(++sequence)
  loading.set(id, token)
  post('excerpt:' + id + ':' + token)
}

export function acceptsArticle(id, token) {
  return token ? loading.get(id) === token : !loading.has(id)
}

export function invalidateArticles(next = []) {
  const previous = articles()
  const versions = new Map(next.map(row => [row.id, JSON.stringify(row)]))
  let same = previous.length === next.length
  for (const [index, article] of previous.entries()) {
    const { id } = article
    if (next[index]?.id !== id) same = false
    if (versions.get(id) === JSON.stringify(article)) continue
    same = false
    delete state.excerpts[id]
    saved.delete(id)
    videos.delete(id)
    loading.delete(id)
  }
  if (same) revisions.set(next, feedRevision(previous))
  if (!next.length) {
    for (const id of Object.keys(state.excerpts)) if (id.startsWith('article')) delete state.excerpts[id]
    videos.clear()
    saved.clear()
    loading.clear()
  }
}

export function story(id) {
  return { lines: state.excerpts[id], video: videos.get(id), cached: saved.has(id), loading: loading.has(id) }
}

export function selectStory(id, force = false) {
  selected = id
  if (!state.excerpts[id]?.length && !videos.has(id)) delete state.excerpts[id]
  if (force || !state.excerpts[id]) requestArticle(id)
  return story(id)
}

export function storeStory(id, video, cached) {
  if (cached) saved.add(id)
  else saved.delete(id)
  videos.delete(id)
  if (/^[A-Za-z0-9_-]{11}$/.test(video || '')) videos.set(id, video)
  loading.delete(id)
}
