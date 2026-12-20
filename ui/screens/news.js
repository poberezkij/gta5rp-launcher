import { portalMessage } from '../domain/portalStatus.js'
import { content, dialog, popup } from '../core/dom.js'
import { state } from '../core/state.js'
import { runtime } from '../core/runtime.js'
import { post } from '../core/bridge.js'
import { stamp } from '../core/format.js'
import { storedArray, savePreference } from '../core/storage.js'
import { recentNewsIds } from '../domain/feed.js'
import { resumeBanner, stopCoverTimer } from './carousel.js'
import { articles, feedKey, selection, selectStory, storeStory, story } from './newsFeed.js'

export { homepage, resumeBanner, switchSlide, stopCoverTimer, rememberStrip } from './carousel.js'
export { acceptsArticle, invalidateArticles, feedKey, openArticle, requestArticle } from './newsFeed.js'

export function sameReader() {
  const view = content.querySelector('.newsReader')
  return view && view.dataset.issue === state.newsIssue &&
    view.dataset.selected === selection() && view.dataset.feed === feedKey()
}

export function receiveArticle(id, video, cached, lines) {
  storeStory(id, video, cached, lines)
  if (state.page === 'home') resumeBanner()
  if (state.page === 'news' && selection() === id) runtime.newsUi.refresh(id, story(id))
  if (state.page === 'updates' && state.updatesTab === 'game' && !state.patches?.length)
    runtime?.updatesUi.receive(id, state.excerpts[id])
}

export function showNews() {
  const items = articles()
  const issue = state.newsIssue || (!items.length && state.serverIssue)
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
