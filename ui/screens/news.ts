import { portalMessage } from '../domain/portalStatus.ts'
import { content, dialog, popup } from '../core/dom.ts'
import { state } from '../core/state.ts'
import { runtime } from '../core/runtime.ts'
import { post } from '../core/bridge.ts'
import { stamp } from '../core/format.ts'
import { storedArray, savePreference } from '../core/storage.ts'
import { recentNewsIds } from '../domain/feed.ts'
import { resumeBanner, stopCoverTimer } from './carousel.ts'
import { articles, feedKey, selection, selectStory, storeStory, story } from './newsFeed.ts'
import type { Story } from '../../src/features/news/model.ts'

export { homepage, resumeBanner, switchSlide, stopCoverTimer, rememberStrip } from './carousel.ts'
export { acceptsArticle, invalidateArticles, feedKey, openArticle, requestArticle } from './newsFeed.ts'

export function sameReader() {
  const view = content.querySelector<HTMLElement>('.newsReader')
  return !!view && view.dataset.issue === state.newsIssue &&
    view.dataset.selected === selection() && view.dataset.feed === feedKey()
}

export function receiveArticle(id: string, video: string | null | undefined, cached: boolean, lines: string[],
  details?: Pick<Story, 'moreVideos' | 'truncated'>) {
  storeStory(id, video, cached, lines, details)
  if (state.page === 'home') resumeBanner()
  if (state.page === 'news' && selection() === id) runtime.newsUi.refresh(id, story(id))
  if (state.page === 'updates' && state.updatesTab === 'game' && !state.patches?.length)
    runtime?.updatesUi.receive(id, state.excerpts[id] ?? [])
}

export function showNews() {
  const items = articles()
  const issue = state.newsIssue || (items.length ? '' : state.serverIssue)
  const saved = state.cacheNews ? ' · копия от ' + stamp(state.cacheNews) : ''
  runtime.newsUi.render(content, {
    feed: feedKey(),
    title: 'Новости проекта' + (issue ? ' · ' + portalMessage(issue) : '') + saved,
    issue: state.newsIssue,
    unavailable: !!(issue || state.offline),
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
