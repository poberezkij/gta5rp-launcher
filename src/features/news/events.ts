import type { OrbitEvent } from '../../bridge/ipc.ts'
import { windowState } from '../../core/windowState.ts'
import { updates } from '../updates/state.ts'
import { receiveProject } from './requests.ts'
import { newsFeed, setPatches } from './state.ts'
import { toast } from '../../core/dom.ts'
import { render } from '../../core/navigation.ts'
import { portalMessage } from '../../domain/portalStatus.ts'
import { journal } from '../diagnostics/controller.ts'
import { receiveArticle, acceptsArticle } from './controller.ts'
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
    const { kept, changed } = setPatches(d.patches, issue, d.cached)
    if (kept) toast('Не удалось обновить Dev Blog. Показаны предыдущие записи.')
    if (changed && (windowState.page === 'home' || (windowState.page === 'updates' && updates.updatesTab === 'game'))) render()
    return true
  }
  if (d.project) {
    receiveProject(d.project, issue, d.cached)
    if (
      windowState.page === 'home' ||
      windowState.page === 'news' ||
      (windowState.page === 'updates' && updates.updatesTab === 'game' && !newsFeed.patches?.length)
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
