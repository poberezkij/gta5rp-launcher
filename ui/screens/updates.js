import { requestArticle } from './news.js'
import { portalMessage } from '../domain/portalStatus.js'
import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { $, button, content, icon, node } from '../core/dom.js'
import { render } from '../core/navigation.js'
import { clean, stamp } from '../core/format.js'
import { post } from '../core/bridge.js'

import { updateNote } from './releases.js'
import { changes } from '../domain/changelog.js'
const pageSize = 20
function archive(items, panel) {
  const years = [...new Set(items.map((item) => item.date.slice(0, 4)))]
  if (!years.includes(state.archiveYear)) state.archiveYear = ''
  const filtered = items.filter((item) => item.date.startsWith(state.archiveYear))
  const controls = node('div', '', 'archiveBar')
  controls.setAttribute('role', 'group')
  controls.setAttribute('aria-label', 'Год публикации')
  for (const year of ['', ...years]) {
    const pick = button(year || 'Все годы', () => {
      if (state.archiveYear === year) return
      state.archiveYear = year
      state.archivePage = 0
      render()
      content.scrollTop = 0
      content.querySelector('.archiveBar [aria-pressed=true]').focus({ preventScroll: true })
    })
    pick.setAttribute('aria-pressed', String(year === state.archiveYear))
    controls.append(pick)
  }
  const counter = node('small')
  counter.setAttribute('aria-live', 'polite')
  controls.append(counter)
  panel.append(controls)
  state.archivePage = Math.min(state.archivePage, Math.ceil(filtered.length / pageSize) - 1)
  let shown = 0
  const more = button(
    '',
    () => {
      state.archivePage++
      append()
    },
    'archiveMore',
  )
  function append() {
    const end = Math.min(filtered.length, (state.archivePage + 1) * pageSize)
    for (; shown < end; shown++) appendEntry(filtered[shown], shown, true, panel)
    counter.textContent = shown + ' из ' + filtered.length
    if (shown === filtered.length) more.remove()
    else {
      more.replaceChildren(
        node('span', 'Показать ещё ' + Math.min(pageSize, filtered.length - shown)),
        icon('chevron-down'),
      )
      panel.append(more)
    }
  }
  append()
}
function showUpdates() {
  const gameTab = state.updatesTab === 'game'
  const top = node('div', '', 'line top')
  const title = node('div')
  title.append(
    node('h2', 'Обновления'),
    node(
      'small',
      gameTab
        ? state.patches === null
          ? 'Загружаем Dev Blog…'
          : state.patches.length
            ? 'Dev Blog GTA5RP · ' +
              state.patches.at(-1).date.slice(0, 4) +
              '–' +
              state.patches[0].date.slice(0, 4)
            : 'Dev Blog недоступен · новости проекта'
        : 'Выпуски лаунчера' + (state.releaseSource ? ' · ' + state.releaseSource : ''),
    ),
  )
  if (gameTab && state.blogIssue) title.lastChild.textContent = 'Dev Blog · ' + portalMessage(state.blogIssue)
  if (gameTab && state.cacheBlog) title.lastChild.textContent += ' · копия от ' + stamp(state.cacheBlog)
  if (gameTab) {
    const tools = node('div', '', 'blogTools')
    const refresh = button('', () => post('devRefresh'))
    refresh.append(icon('refresh-cw'))
    refresh.setAttribute('aria-label', 'Обновить журнал')
    tools.append(
      button('Dev Blog ↗', () => post('devblog')),
      refresh,
    )
    top.append(title, tools)
  } else top.append(title)
  const names = { game: 'Игра', launcher: 'Лаунчер' }
  runtime.controls.choices(top, 'Раздел обновлений', names, state.updatesTab, (id) => {
    state.updatesTab = id
    render()
    content.scrollTop = 0
    document.getElementById('updates-tab-' + id)?.focus({ preventScroll: true })
  }, 'updates')
  content.append(top)
  const panels = Object.keys(names).map(id => {
    const panel = node('div', '', 'updatesPanel')
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', 'updates-tab-' + id)
    panel.id = 'updates-' + id
    panel.tabIndex = 0
    panel.hidden = id !== state.updatesTab
    content.append(panel)
    return panel
  })
  const panel = panels.find(item => !item.hidden)
  if (gameTab && state.patches?.length) return archive(state.patches, panel)
  const data = gameTab ? gameArticles() : state.releases
  const failed = !gameTab && state.releaseFailed
  if (failed && data?.length)
    panel.append(node('p', updateNote() + '. Показана сохранённая история.'))
  if (!data?.length) {
    if (!data && !failed) return runtime.controls.loading(panel, 'Загружаем историю…')
    return runtime.controls.error(panel, failed ? updateNote() : 'Не удалось загрузить список',
      () => post(gameTab ? 'devRefresh' : 'history'))
  }
  data.forEach((item, index) => appendEntry(item, index, gameTab, panel))
}
function appendEntry(item, index, gameTab, panel) {
  const key = item.tag || item.id
  const wrapper = node('div', '', 'entry')
  const date = node('time', stamp(item.date))
  const box = node('details')
  box.open = state.expanded.get(key) ?? index === 0
  const summary = node('summary')
  const flag = node('div', '', 'flags')
  flag.append(node('b', item.tag || item.date.slice(5, 10).split('-').reverse().join('.')))
  if (gameTab) flag.append(node('span', item.lines ? 'Dev Blog' : 'Новость', 'kind'))
  if (item.tag === 'v' + state.version) flag.append(node('span', 'Установлена'))
  const { intro, groups } = changes(item.body || '')
  const count = Object.values(groups).flat().length
  flag.append(node('small', count ? count + ' изм.' : ''), icon('chevron-down'))
  const categories = item.lines?.filter((line) => !line.startsWith('- '))
  const heading = categories?.length > 1 ? 'Обновление GTA5RP' : categories?.[0]
  summary.append(
    flag,
    node('h3', gameTab ? heading || clean(item.title) : 'GTA5RP Launcher ' + item.tag.slice(1)),
  )
  if (item.lines) summary.append(node('small', clean(item.title), 'previewPatch'))
  if (intro) summary.append(node('small', intro.split('. ')[0]))
  box.append(summary)
  if (gameTab) {
    const text = node('div', '', 'patch')
    text.id = 'excerpt' + key
    box.append(text)
    if (box.open && key in state.excerpts) fillGame(text, key)
    else text.textContent = 'Загружаем изменения…'
  } else if (count) {
    const grid = node('div', '', 'changes')
    for (const [label, lines] of Object.entries(groups)) {
      const col = node('div'),
        head = node('b', label)
      const glyph = { Добавлено: 'plus', Изменено: 'refresh-cw', Исправлено: 'wrench' }[label]
      col.dataset.type = glyph
      head.prepend(icon(glyph))
      head.append(node('small', String(lines.length)))
      col.append(head)
      for (const text of lines) col.append(node('p', text))
      grid.append(col)
    }
    box.append(grid)
  } else box.append(node('p', intro.split('. ').slice(1).join('. ') || 'Описание доступно на GitHub.'))
  box.ontoggle = () => {
    state.expanded.set(key, box.open)
    if (box.open && gameTab && box.isConnected) {
      const text = $('excerpt' + key)
      if (!(key in state.excerpts)) requestArticle(key)
      else if (!text.childElementCount) fillGame(text, key)
    }
  }
  wrapper.append(date, box)
  panel.append(wrapper)
}
function gameArticles() {
  if (state.patches === null || state.patches.length) return state.patches
  return state.projectNews?.filter(
    (a) => !/розыгрыш|ч[её]рная пятница|скидк|распродаж|конкурс/i.test(a.title),
  )
}
function topicIcon(title) {
  for (const [pattern, name] of [
    [/зима|сезонный|езонный/i, 'snowflake'],
    [/задани|контракт/i, 'list-checks'],
    [/наград|приз/i, 'gift'],
    [/бонус|преми|эконом/i, 'coins'],
    [/рейтинг|соревн/i, 'trophy'],
    [/кейс|предложени/i, 'package-check'],
    [/оруж|ганпле|войн/i, 'crosshair'],
    [/сем|фракц|перк/i, 'shield'],
    [/мест|точк|карта/i, 'map-pin'],
    [/транспорт|авто/i, 'car-front'],
    [/бизнес/i, 'briefcase-business'],
    [/сервер/i, 'server'],
    [/исправл/i, 'wrench'],
    [/интерфейс/i, 'monitor'],
  ])
    if (pattern.test(title)) return name
  return 'sparkles'
}
function fillGame(root, key) {
  const lines = key.startsWith('p-')
    ? state.excerpts[key]
    : state.excerpts[key].map(clean).filter(Boolean)
  const topics = []
  const intro = []
  let active = null
  const bullet = /^[•●▪–—-]\s*/
  for (const [i, line] of lines.entries()) {
    if (
      (key.startsWith('p-') && !line.startsWith('- ')) ||
      (!bullet.test(line) && line.length < 100 && bullet.test(lines[i + 1] || ''))
    ) {
      active = { title: line, items: [] }
      topics.push(active)
    } else if (active && bullet.test(line)) active.items.push(line.replace(bullet, ''))
    else if (!active) intro.push(line)
  }
  const summary = root.parentElement.querySelector('summary')
  const counts = summary.querySelector('.flags small')
  const total = topics.reduce((s, t) => s + t.items.length, 0)
  counts.textContent = total ? total + ' изм.' : ''
  root.replaceChildren()
  if (intro.length) summary.append(node('small', intro[0]))
  if (topics.length) {
    const tags = node('div', '', 'tags'),
      columns = node('div', '', 'topicGrid')
    const sides = [node('div'), node('div')],
      weights = [0, 0]
    columns.append(...sides)
    for (const topic of topics) {
      const panel = node('div', '', 'topic'),
        head = node('b', topic.title)
      head.prepend(icon(topicIcon(topic.title)))
      head.append(node('small', String(topic.items.length)))
      if (!key.startsWith('p-') || topics.length > 1) panel.append(head)
      const side = weights[0] <= weights[1] ? 0 : 1
      weights[side] += 135
      for (const line of topic.items) {
        const p = node('p')
        weights[side] += line.length + 35
        for (const [i, part] of line
          .split(/(\$?\d+(?:[.,:]\d+)*(?:\s\d{3})*(?:%|\s(?:уровней|дней|часов|минут|секунд|главы))?)/gu)
          .entries())
          p.append(i % 2 ? node('mark', part) : part)
        panel.append(p)
      }
      sides[side].append(panel)
      tags.append(node('span', topic.title))
    }
    if (!key.startsWith('p-')) summary.append(tags)
    if (topics.length === 1) columns.classList.add('single')
    root.append(columns)
  } else if (lines.length > 1) root.append(node('p', lines.slice(1).join(' ')))
  else if (!lines.length) root.append(node('p', 'Текст доступен на сайте GTA5RP.'))
  const source = button(
    key.startsWith('p-') ? 'Открыть в Dev Blog' : 'Открыть на GTA5RP',
    () => post(key),
    'source',
  )
  source.append(icon('external-link'))
  root.append(source)
}

export { fillGame, gameArticles, pageSize, showUpdates }
