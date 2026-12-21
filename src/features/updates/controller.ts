import { archiveView } from '../../domain/catalog.ts'
import type { Entry, GameEntry } from './archive.ts'
import { requestArticle } from '../news/requests.ts'
import { portalMessage } from '../../domain/portalStatus.ts'
import { runtime, invoke } from '../../core/runtime.ts'
import { newsFeed, setExpanded } from '../news/state.ts'
import { updates, selectUpdateTab, setArchive } from './state.ts'
import { content } from '../../core/dom.ts'
import { navigate, render } from '../../core/navigation.ts'
import { stamp } from '../../core/format.ts'
import { post } from '../../bridge/commands.ts'
import { checkUpdates, releaseErrorNote } from './releases.ts'

export const pageSize = 20

export function gameArticles(): GameEntry[] | null | undefined {
  if (newsFeed.patches === null || newsFeed.patches.length) return newsFeed.patches
  return newsFeed.projectNews?.filter(
    item => !/розыгрыш|ч[её]рная пятница|скидк|распродаж|конкурс/i.test(item.title),
  )
}

export function openLauncherUpdates() {
  selectUpdateTab('launcher')
  navigate('updates')
}

export function openGameUpdate(id: string) {
  const item = gameArticles()?.find(row => row.id === id)
  setArchive('')
  selectUpdateTab('game')
  if (item?.lines) setExpanded(id, true)
  navigate('updates')
}

function caption() {
  if (updates.updatesTab !== 'game') return 'Выпуски лаунчера' + (updates.releaseSource ? ' · ' + updates.releaseSource : '')
  const { patches, blogIssue, cacheBlog } = newsFeed
  const saved = cacheBlog ? ' · копия от ' + stamp(cacheBlog) : ''
  if (blogIssue) return 'Dev Blog · ' + portalMessage(blogIssue) + saved
  if (patches === null) return 'Загружаем Dev Blog…'
  const first = patches[0], last = patches.at(-1)
  if (!first || !last) return 'Dev Blog недоступен · новости проекта' + saved
  return 'Dev Blog GTA5RP · ' + last.date.slice(0, 4) + '–' + first.date.slice(0, 4) + saved
}

export function showUpdates() {
  const game = updates.updatesTab === 'game'
  const archive = game && !!newsFeed.patches?.length
  let items: Entry[] | undefined = (game ? gameArticles() : updates.releases) ?? undefined
  let years: string[] = []
  if (archive && items) {
    const view = archiveView(items, updates.archiveYear, updates.archivePage, pageSize)
    items = view.items
    years = view.years
    setArchive(view.year, view.page)
  }
  const failed = game
    ? !items?.length && newsFeed.blogIssue ? portalMessage(newsFeed.blogIssue) : undefined
    : updates.releaseFailed ? releaseErrorNote() : undefined
  runtime.updatesUi.render(content, {
    tab: updates.updatesTab,
    version: updates.version,
    label: caption(),
    failed,
    checking: updates.checkingRelease,
    check: () => checkUpdates(true),
    items,
    archive,
    years,
    year: updates.archiveYear,
    page: updates.archivePage,
    pageSize,
    select: id => {
      if (id !== 'game' && id !== 'launcher') return
      selectUpdateTab(id)
      render()
      content.scrollTop = 0
      document.getElementById('updates-tab-' + id)?.focus({ preventScroll: true })
    },
    filter: year => {
      if (updates.archiveYear === year) return
      setArchive(year)
      render()
      content.scrollTop = 0
      content.querySelector<HTMLButtonElement>('.archiveBar [aria-pressed=true]')?.focus({ preventScroll: true })
    },
    more: page => setArchive(updates.archiveYear, page),
    isOpen: (key, initial) => newsFeed.expanded.get(key) ?? initial,
    toggle: setExpanded,
    lines: id => newsFeed.excerpts[id],
    request: requestArticle,
    readBody: (id, revision) => invoke('blog_lines', { id, revision }),
    open: command => command === 'history' ? checkUpdates() : post(command),
  })
}
