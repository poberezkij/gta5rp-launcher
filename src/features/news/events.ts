import type { OrbitEvent } from '../../bridge/ipc.ts'
import { blogSnapshot } from '../../domain/catalog.ts'
import { state } from '../../core/state.ts'
import { toast } from '../../core/dom.ts'
import { render } from '../../core/navigation.ts'
import { portalMessage } from '../../domain/portalStatus.ts'
import { journal } from '../diagnostics/controller.ts'
import { receiveArticle, invalidateArticles, acceptsArticle } from './controller.ts'
import { noticeCount } from '../notifications/controller.ts'

export function receiveNews(d: OrbitEvent) {
  // A rejected IPC command has no feed payload. Use the same terminal state as a failed fetch.
  if (d.error && (d.command === 'projects' || d.command === 'devRefresh')) {
    d = d.command === 'projects'
      ? { project: [], unavailable: 'project', portalIssue: 'request' }
      : { patches: [], unavailable: 'patches', portalIssue: 'request' }
  }
  const issue = d.unavailable ? d.portalIssue || 'request' : ''
  if (issue)
    journal(
      'Сеть',
      (d.unavailable === 'project' ? 'Новости · ' : 'Dev Blog · ') + portalMessage(issue),
    )
  if (d.patches) {
    const previous = state.patches
    const previousIssue = state.blogIssue
    const previousCache = state.cacheBlog
    state.blogIssue = issue
    // A disk fallback may predate the last successful response in this session.
    if (!state.patches?.length || (!issue && d.patches.length)) {
      state.cacheBlog = d.cached || ''
      const next = blogSnapshot(previous, d.patches)
      if (next !== previous) {
        const removed = new Set(previous?.map(item => item.id))
        for (const { id, lines, bodyRevision } of next) {
          removed.delete(id)
          if (bodyRevision) delete state.excerpts[id]
          else if (state.excerpts[id] !== lines) state.excerpts[id] = lines
        }
        // Only evict entries from this blog, never the reader's news excerpts.
        for (const id of removed) {
          delete state.excerpts[id]
          state.expanded.delete(id)
        }
        state.patches = next
      }
    } else toast('Не удалось обновить Dev Blog. Показаны предыдущие записи.')
    const changed = previous !== state.patches || previousIssue !== issue || previousCache !== state.cacheBlog
    if (changed && (state.page === 'home' || (state.page === 'updates' && state.updatesTab === 'game'))) render()
    return true
  }
  if (d.project) {
    state.newsIssue = issue
    if (!state.projectNews?.length || (!issue && d.project.length)) {
      if (d.project.length) invalidateArticles(d.project)
      state.cacheNews = d.cached || ''
      state.projectNews = d.project
    }
    if (
      state.page === 'home' ||
      state.page === 'news' ||
      (state.page === 'updates' && state.updatesTab === 'game' && !state.patches?.length)
    )
      render()
    else noticeCount()
    return true
  }
  if (d.articleId !== undefined) {
    if (!acceptsArticle(d.articleId, d.articleRequest)) return true
    receiveArticle(d.articleId, d.video, !!d.savedStory, d.lines ?? [], d)
    return true
  }
  return false
}
