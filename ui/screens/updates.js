import { requestArticle } from './newsFeed.js'
import { portalMessage } from '../domain/portalStatus.js'
import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { content } from '../core/dom.js'
import { render } from '../core/navigation.js'
import { stamp } from '../core/format.js'
import { post } from '../core/bridge.js'
import { checkUpdates, updateNote } from './releases.js'

export const pageSize = 20

export function gameArticles() {
  if (state.patches === null || state.patches.length) return state.patches
  return state.projectNews?.filter(
    item => !/розыгрыш|ч[её]рная пятница|скидк|распродаж|конкурс/i.test(item.title),
  )
}

function caption() {
  if (state.updatesTab !== 'game') return 'Выпуски лаунчера' + (state.releaseSource ? ' · ' + state.releaseSource : '')
  const { patches, blogIssue, cacheBlog } = state
  const saved = cacheBlog ? ' · копия от ' + stamp(cacheBlog) : ''
  if (blogIssue) return 'Dev Blog · ' + portalMessage(blogIssue) + saved
  if (patches === null) return 'Загружаем Dev Blog…'
  if (!patches.length) return 'Dev Blog недоступен · новости проекта' + saved
  return 'Dev Blog GTA5RP · ' + patches.at(-1).date.slice(0, 4) + '–' + patches[0].date.slice(0, 4) + saved
}

export function showUpdates() {
  const game = state.updatesTab === 'game'
  const archive = game && !!state.patches?.length
  const items = game ? gameArticles() : state.releases
  if (archive) {
    let total = items.length
    if (state.archiveYear) {
      const count = items.reduce((n, item) => n + Number(item.date.startsWith(state.archiveYear)), 0)
      if (count) total = count
      else state.archiveYear = ''
    }
    state.archivePage = Math.min(state.archivePage, Math.ceil(total / pageSize) - 1)
  }
  const failed = game
    ? !items?.length && state.blogIssue ? portalMessage(state.blogIssue) : undefined
    : state.releaseFailed ? updateNote() : undefined
  runtime.updatesUi.render(content, {
    tab: state.updatesTab,
    version: state.version,
    label: caption(),
    failed,
    checking: state.checkingRelease,
    check: () => checkUpdates(true),
    items,
    archive,
    year: state.archiveYear,
    page: state.archivePage,
    pageSize,
    select: id => {
      state.updatesTab = id
      render()
      content.scrollTop = 0
      document.getElementById('updates-tab-' + id)?.focus({ preventScroll: true })
    },
    filter: year => {
      if (state.archiveYear === year) return
      state.archiveYear = year
      state.archivePage = 0
      render()
      content.scrollTop = 0
      content.querySelector('.archiveBar [aria-pressed=true]')?.focus({ preventScroll: true })
    },
    more: page => { state.archivePage = page },
    isOpen: (key, initial) => state.expanded.get(key) ?? initial,
    toggle: (key, value) => state.expanded.set(key, value),
    lines: id => state.excerpts[id],
    request: requestArticle,
    open: command => command === 'history' ? checkUpdates() : post(command),
  })
}
