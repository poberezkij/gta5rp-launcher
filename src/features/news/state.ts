import { blogSnapshot } from '../../domain/catalog.ts'
import type { Patch } from '../updates/archive.ts'
import type { Article } from './model.ts'

interface Feed {
  news: Article[]
  projectNews: Article[] | null
  cacheNews: string
  newsIssue: string
  patches: Patch[] | null
  cacheBlog: string
  blogIssue: string
}

const feed: Feed & { excerpts: Record<string, string[]>; expanded: Map<string, boolean> } = {
  news: [],
  projectNews: null,
  cacheNews: '',
  newsIssue: '',
  patches: null,
  cacheBlog: '',
  blogIssue: '',
  excerpts: {},
  expanded: new Map(),
}

export const newsFeed: Readonly<Feed & {
  excerpts: Readonly<Record<string, string[]>>
  expanded: ReadonlyMap<string, boolean>
}> = feed

export function setNews(news: Article[]) {
  feed.news = news
}

export function setProjectNews(rows: Article[], issue = '', cached = '') {
  feed.newsIssue = issue
  if (feed.projectNews?.length && (issue || !rows.length)) return false
  feed.cacheNews = cached
  feed.projectNews = rows
  return true
}

export function setExpanded(id: string, value: boolean) {
  feed.expanded.set(id, value)
}

export function setExcerpt(id: string, lines: string[]) {
  feed.excerpts[id] = lines
}

export function clearExcerpt(id: string) {
  delete feed.excerpts[id]
}

export function forgetEntry(id: string) {
  clearExcerpt(id)
  feed.expanded.delete(id)
}

export function setPatches(rows: Patch[], issue = '', cached = '') {
  const { patches: previous, blogIssue, cacheBlog } = feed
  feed.blogIssue = issue
  // A disk fallback may predate the last successful response in this session.
  const kept = !!previous?.length && (!!issue || !rows.length)
  if (!kept) {
    feed.cacheBlog = cached
    const next = blogSnapshot(previous, rows)
    if (next !== previous) {
      const removed = new Set(previous?.map(item => item.id))
      for (const { id, lines, bodyRevision } of next) {
        removed.delete(id)
        if (bodyRevision) clearExcerpt(id)
        else if (feed.excerpts[id] !== lines) setExcerpt(id, lines)
      }
      for (const id of removed) forgetEntry(id)
      feed.patches = next
    }
  }
  const changed = previous !== feed.patches || blogIssue !== issue || cacheBlog !== feed.cacheBlog
  return { kept, changed }
}
