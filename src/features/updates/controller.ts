import { archiveView } from '../../domain/catalog.ts'
import type { Entry, GameEntry } from './archive.ts'
import { requestArticle } from '../news/requests.ts'
import { portalMessage } from '../../domain/portalStatus.ts'
import { runtime, invoke } from '../../core/runtime.ts'
import { state } from '../../core/state.ts'
import { content } from '../../core/dom.ts'
import { navigate, render } from '../../core/navigation.ts'
import { stamp } from '../../core/format.ts'
import { post } from '../../bridge/commands.ts'
import { checkUpdates, releaseErrorNote } from './releases.ts'

export const pageSize = 20

export function gameArticles(): GameEntry[] | null | undefined {
  if (state.patches === null || state.patches.length) return state.patches
  return state.projectNews?.filter(
    item => !/розыгрыш|ч[её]рная пятница|скидк|распродаж|конкурс/i.test(item.title),
  )
}

export function openLauncherUpdates() {
  state.updatesTab = 'launcher'
  navigate('updates')
}

export function openGameUpdate(id: string) {
  const item = gameArticles()?.find(row => row.id === id)
  state.archiveYear = ''
  state.archivePage = 0
  state.updatesTab = 'game'
  if (item?.lines) state.expanded.set(id, true)
  navigate('updates')
}

function caption() {
  if (state.updatesTab !== 'game') return 'Выпуски лаунчера' + (state.releaseSource ? ' · ' + state.releaseSource : '')
  const { patches, blogIssue, cacheBlog } = state
  const saved = cacheBlog ? ' · копия от ' + stamp(cacheBlog) : ''
  if (blogIssue) return 'Dev Blog · ' + portalMessage(blogIssue) + saved
  if (patches === null) return 'Загружаем Dev Blog…'
  const first = patches[0], last = patches.at(-1)
  if (!first || !last) return 'Dev Blog недоступен · новости проекта' + saved
  return 'Dev Blog GTA5RP · ' + last.date.slice(0, 4) + '–' + first.date.slice(0, 4) + saved
}

export function showUpdates() {
  const game = state.updatesTab === 'game'
  const archive = game && !!state.patches?.length
  let items: Entry[] | undefined = (game ? gameArticles() : state.releases) ?? undefined
  let years: string[] = []
  if (archive && items) {
    const view = archiveView(items, state.archiveYear, state.archivePage, pageSize)
    items = view.items
    years = view.years
    state.archiveYear = view.year
    state.archivePage = view.page
  }
  const failed = game
    ? !items?.length && state.blogIssue ? portalMessage(state.blogIssue) : undefined
    : state.releaseFailed ? releaseErrorNote() : undefined
  runtime.updatesUi.render(content, {
    tab: state.updatesTab,
    version: state.version,
    label: caption(),
    failed,
    checking: state.checkingRelease,
    check: () => checkUpdates(true),
    items,
    archive,
    years,
    year: state.archiveYear,
    page: state.archivePage,
    pageSize,
    select: id => {
      if (id !== 'game' && id !== 'launcher') return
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
      content.querySelector<HTMLButtonElement>('.archiveBar [aria-pressed=true]')?.focus({ preventScroll: true })
    },
    more: page => { state.archivePage = page },
    isOpen: (key, initial) => state.expanded.get(key) ?? initial,
    toggle: (key, value) => state.expanded.set(key, value),
    lines: id => state.excerpts[id],
    request: requestArticle,
    readBody: (id, revision) => invoke('blog_lines', { id, revision }),
    open: command => command === 'history' ? checkUpdates() : post(command),
  })
}
