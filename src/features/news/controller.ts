import { portalMessage } from '../../domain/portalStatus.ts'
import { content, dialog, popup } from '../../core/dom.ts'
import { windowState } from '../../core/windowState.ts'
import { serverState } from '../servers/state.ts'
import { newsFeed } from './state.ts'
import { runtime } from '../../core/runtime.ts'
import { post } from '../../bridge/commands.ts'
import { stamp } from '../../core/format.ts'
import { storedArray, savePreference } from '../../core/storage.ts'
import { recentNewsIds } from '../../domain/feed.ts'
import { resumeBanner, stopCoverTimer } from '../home/carousel.ts'
import { articles, feedKey, selection, selectStory, storeStory, refreshStory } from './requests.ts'
import type { Story } from './model.ts'

export { homepage, resumeBanner, switchSlide, stopCoverTimer, rememberStrip } from '../home/carousel.ts'
export { acceptsArticle, invalidateArticles, feedKey, openArticle, requestArticle } from './requests.ts'

export function sameReader() {
  const view = content.querySelector<HTMLElement>('.newsReader')
  return !!view && view.dataset.issue === newsFeed.newsIssue &&
    view.dataset.selected === selection() && view.dataset.feed === feedKey()
}

export function receiveArticle(id: string, video: string | null | undefined, cached: boolean, lines: string[],
  details?: Pick<Story, 'moreVideos' | 'truncated'>) {
  storeStory(id, video, cached, lines, details)
  if (windowState.page === 'home') resumeBanner()
  refreshStory(id)
}

export function showNews() {
  const items = articles()
  const issue = newsFeed.newsIssue || (items.length ? '' : serverState.serverIssue)
  const saved = newsFeed.cacheNews ? ' · копия от ' + stamp(newsFeed.cacheNews) : ''
  runtime.newsUi.render(content, {
    feed: feedKey(),
    title: 'Новости проекта' + (issue ? ' · ' + portalMessage(issue) : '') + saved,
    issue: newsFeed.newsIssue,
    unavailable: !!(issue || serverState.offline),
    items,
    selected: selection(),
    read: storedArray('readArticles'),
    preview: !!window.orbitPreview,
    select: selectStory,
    retry: id => selectStory(id, true),
    markRead: id => savePreference('readArticles', JSON.stringify(recentNewsIds(storedArray('readArticles'), id))),
    open: post,
    zoom: (image, title) => popup(title, [runtime.newsUi.cover(image.src, title, () => dialog.close())]),
  })
}

export function stopPlayback() {
  stopCoverTimer()
  runtime?.newsUi.stop()
}
