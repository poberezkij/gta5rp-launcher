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
  const items = articles()
  // The server poll affects only the empty placeholder. Keep focus, playback and scroll otherwise.
  const emptyIssue = items.length ? '' : state.serverIssue || (state.offline ? 'offline' : '')
  return JSON.stringify([feedRevision(items), state.cacheNews, state.newsIssue, emptyIssue])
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
  return typeof token === 'string' && !!token && loading.get(id) === token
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

export function storeStory(id, video, cached, lines = state.excerpts[id]) {
  loading.delete(id)
  const validVideo = typeof video === 'string' && /^[A-Za-z0-9_-]{11}$/.test(video)
  const text = Array.isArray(lines) && lines.every(line => typeof line === 'string') ? lines : []
  // The native reader returns empty lines without a video on failure. Keep the last readable copy.
  if (!text.length && !validVideo && (state.excerpts[id]?.length || videos.has(id))) {
    saved.add(id)
    return
  }
  state.excerpts[id] = text
  if (cached && (text.length || validVideo)) saved.add(id)
  else saved.delete(id)
  if (validVideo) videos.set(id, video)
  else videos.delete(id)
}
