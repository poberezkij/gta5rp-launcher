import { state } from '../core/state.js'
import { toast } from '../core/dom.js'
import { render } from '../core/navigation.js'
import { portalMessage } from '../domain/portalStatus.js'
import { journal } from '../screens/diagnostics.js'
import { receiveArticle, invalidateArticles, acceptsArticle } from '../screens/news.js'
import { noticeCount } from '../shell/notifications.js'

export function receiveNews(d) {
  if (d.unavailable)
    journal(
      'Сеть',
      (d.unavailable === 'project' ? 'Новости · ' : 'Dev Blog · ') + portalMessage(d.portalIssue),
    )
  if ('patches' in d) {
    state.blogIssue = d.unavailable ? d.portalIssue : ''
    if (d.patches.length) state.cacheBlog = d.cached || ''
    if (d.patches.length || !state.patches?.length) {
      // Drop obsolete blog lines without touching the news reader's excerpts.
      for (const item of state.patches ?? []) delete state.excerpts[item.id]
      state.patches = d.patches
      for (const item of d.patches) state.excerpts[item.id] = item.lines
    } else toast('Не удалось обновить Dev Blog. Показаны предыдущие записи.')
    if (state.page === 'home' || (state.page === 'updates' && state.updatesTab === 'game')) render()
    return true
  }
  if ('project' in d) {
    state.newsIssue = d.unavailable ? d.portalIssue : ''
    if (d.project.length) {
      invalidateArticles(d.project)
      state.cacheNews = d.cached || ''
    }
    if (d.project.length || !state.projectNews?.length) state.projectNews = d.project
    if (
      state.page === 'home' ||
      state.page === 'news' ||
      (state.page === 'updates' && state.updatesTab === 'game' && !state.patches?.length)
    )
      render()
    else noticeCount()
    return true
  }
  if ('articleId' in d) {
    if (!acceptsArticle(d.articleId, d.articleRequest)) return true
    state.excerpts[d.articleId] = d.lines
    receiveArticle(d.articleId, d.video, d.savedStory)
    return true
  }
  return false
}
