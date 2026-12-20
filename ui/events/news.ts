import type { OrbitEvent } from '../../src/bridge/ipc.ts'
import { state } from '../core/state.ts'
import { toast } from '../core/dom.ts'
import { render } from '../core/navigation.ts'
import { portalMessage } from '../domain/portalStatus.ts'
import { journal } from '../screens/diagnostics.ts'
import { receiveArticle, invalidateArticles, acceptsArticle } from '../screens/news.ts'
import { noticeCount } from '../shell/notifications.ts'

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
    state.blogIssue = issue
    // A disk fallback may predate the last successful response in this session.
    if (!state.patches?.length || (!issue && d.patches.length)) {
      state.cacheBlog = d.cached || ''
      // Drop obsolete blog lines without touching the news reader's excerpts.
      for (const item of state.patches ?? []) delete state.excerpts[item.id]
      state.patches = d.patches
      for (const item of d.patches) state.excerpts[item.id] = item.lines
    } else toast('Не удалось обновить Dev Blog. Показаны предыдущие записи.')
    if (state.page === 'home' || (state.page === 'updates' && state.updatesTab === 'game')) render()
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
    receiveArticle(d.articleId, d.video, !!d.savedStory, d.lines ?? [])
    return true
  }
  return false
}
