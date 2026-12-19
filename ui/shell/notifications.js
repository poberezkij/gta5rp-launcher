import { $, button, dialog, heading, icon, node, popup, toast } from '../core/dom.js'
import { storedArray } from '../core/storage.js'
import { state } from '../core/state.js'
import { openArticle } from '../screens/news.js'
import { clean } from '../core/format.js'
import { post } from '../core/bridge.js'
import { navigate } from '../core/navigation.js'
import { journal, showJournal } from '../screens/diagnostics.js'
import { remedy } from '../domain/remedies.js'
import { recordFailure } from '../domain/feed.js'
import { checkUpdates } from '../screens/releases.js'
import { subscriptionItems, unsubscribe } from '../core/bulletins.js'
import { category, eventKey, eventTitle, highlights, serverName, types } from '../domain/bulletins.js'
import { observed } from '../domain/roster.js'

let unreadOnly = false
let summary
function readyIcons() {
  const names = {
    home: 'house',
    news: 'newspaper',
    changes: 'scroll-text',
    person: 'user',
    gear: 'settings',
    chat: 'users',
    server: 'server',
    refresh: 'refresh-cw',
  }
  for (const el of document.querySelectorAll('[data-icon]'))
    el.replaceWith(icon(names[el.dataset.icon] || el.dataset.icon))
  for (const el of document.querySelectorAll('.links button')) el.append(icon('external-link'))
  for (const [name, id] of [
    ['min', 'minus'],
    ['max', 'square'],
    ['close', 'x'],
  ])
    document.querySelector('[data-go=' + name + ']').replaceChildren(icon(id))
  $('dismiss').replaceChildren(icon('x'))
  const bell = $('notices')
  const tray = node('section', '', 'notices')
  tray.id = 'noticeTray'
  tray.hidden = true
  document.body.append(tray)
  bell.setAttribute('aria-controls', tray.id)
  bell.setAttribute('aria-expanded', 'false')
  function hide() {
    tray.hidden = true
    bell.setAttribute('aria-expanded', 'false')
  }
  bell.onclick = () => {
    if (!tray.hidden) return hide()
    unreadOnly = false
    summary = null
    tray.hidden = false
    bell.setAttribute('aria-expanded', 'true')
    noticeCount()
  }
  document.addEventListener('pointerdown', (e) => {
    if (!tray.contains(e.target) && !bell.contains(e.target)) hide()
  })
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !tray.hidden) {
        e.stopImmediatePropagation()
        hide()
        bell.focus()
      }
    },
    true,
  )
  window.addEventListener('resize', () => {
    if (!tray.hidden) noticeCount()
  })
}
function noticeCount() {
  const tray = $('noticeTray')
  const read = new Set(storedArray('readItems'))
  const entries = (state.projectNews?.length ? state.projectNews : state.news).slice(0, 3).map((a) => ({
    id: a.id,
    title: clean(a.title),
    date: a.date,
    kind: 'newspaper',
    open: () => openArticle(a),
  }))
  if (!localStorage.newsBaselineV1 && entries.length) {
    if (!localStorage.readItems) {
      for (const e of entries) read.add(e.id)
      if (state.version) read.add('installed' + state.version)
      localStorage.readItems = JSON.stringify([...read])
    }
    localStorage.newsBaselineV1 = '1'
  }
  for (const item of subscriptionItems()) {
    entries.push({
      id:'event-' + eventKey(item), date:item.published_at, title:eventTitle(item), item, kind:'bell',
      desc:item.starts_at ? observed(item.starts_at) : item.deadline_at ? 'До ' + observed(item.deadline_at) : '',
      open:() => post('bulletin:' + (item.topic_url || item.source_url)),
    })
  }
  for (const alert of storedArray('slotAlerts'))
    entries.push({ ...alert, kind: 'bell', open: () => navigate('servers') })
  const latest = state.availableVersion || state.version
  if (latest) {
    const release = state.releases?.find((r) => r.tag === 'v' + latest)
    entries.unshift({
      id: (state.availableVersion ? 'new' : 'installed') + latest,
      title: state.availableVersion ? 'Доступна версия ' + latest : 'Установлена версия ' + latest,
      kind: 'download',
      date: release?.date,
      desc: state.availableVersion ? 'Скачать обновление и перезапустить' : release?.body?.split('\n')[0],
      open: () => {
        if (state.availableVersion) $('updateNow').click()
        else {
          state.updatesTab = 'launcher'
          navigate('updates')
        }
      },
    })
  }
  entries.unshift(
    ...storedArray('failures')
      .filter((item) => item?.desc)
      .map((item) => ({
        ...item,
        kind: 'circle-alert',
        open: () => showFailure(item.desc, item.source),
      })),
  )
  function mark(items) {
    for (const entry of items) read.add(entry.id)
    localStorage.readItems = JSON.stringify([...read].slice(-100))
    noticeCount()
  }
  const count = entries.filter((e) => !read.has(e.id)).length
  $('badge').textContent = localStorage.alerts === 'false' ? '' : count || ''
  if (tray.hidden) return
  const bounds = $('notices').getBoundingClientRect()
  tray.style.right = Math.max(8, innerWidth - bounds.right) + 'px'
  tray.style.top = document.querySelector('header').getBoundingClientRect().bottom + 'px'
  const top = heading('Уведомления', 'Прочитать все', () => mark(entries))
  top.querySelector('button').disabled = !count
  const list = node('div', '', 'noticeList')
  const filter = node('div', '', 'noticeFilter')
  const previous = tray.querySelector('.noticeList')?.scrollTop || 0
  const focused = tray.contains(document.activeElement) && document.activeElement.dataset.notice
  for (const [label, unread] of [['Все', false], ['Непрочитанные · ' + count, true]]) {
    const tab = button(label, () => {
      unreadOnly = unread
      list.scrollTop = 0
      noticeCount()
    })
    tab.dataset.notice = unread ? 'unread' : 'all'
    tab.setAttribute('aria-pressed', String(unread === unreadOnly))
    filter.append(tab)
  }
  top.querySelector('button').dataset.notice = 'mark'
  tray.replaceChildren(top, filter, list)
  entries.sort((a,b) => Date.parse(b.date || 0) - Date.parse(a.date || 0))
  if (summary == null) {
    summary = highlights(entries.filter(e => !read.has(e.id)), storedArray('lastNoticeView'))
    localStorage.lastNoticeView = JSON.stringify(entries.map(e => e.id))
  }
  const important = e => !read.has(e.id) && summary.includes(e.id)
  entries.sort((a,b) => Number(important(b)) - Number(important(a)))
  if (!count) list.append(node('p','Вы всё прочитали','noticeEmpty'))
  let group = ''
  for (const entry of entries) {
    if (unreadOnly && read.has(entry.id)) continue
    const date = new Date(entry.date || Date.now())
    const day = important(entry) ? 'Пока вас не было' :
      date.toDateString() === new Date().toDateString()
        ? 'Сегодня'
        : date.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })
    const type =
      entry.item ? serverName(entry.item.server) + ' · ' + types[category(entry.item)] :
      entry.kind === 'bell'
        ? 'Серверы'
        : entry.kind === 'download'
          ? 'Лаунчер'
          : entry.kind === 'newspaper'
            ? 'Новости'
            : 'Ошибки'
    if (day !== group) {
      group = day
      list.append(node('h3', day, 'noticeDay'))
    }
    const row = button(
      '',
      () => {
        mark([entry])
        $('notices').click()
        entry.open()
      },
      'notice ' + (read.has(entry.id) ? '' : 'unread'),
    )
    const text = node('div'),
      label = node('b', entry.title)
    label.dataset.tip = entry.title
    row.dataset.notice = entry.id
    text.append(node('small', entry.count > 1 ? type + ' · ×' + entry.count : type, 'noticeType'), label)
    if (entry.desc) text.append(node('small', entry.desc))
    const time = node('small', '')
    if (entry.date) {
      const date = new Date(entry.date.replace(' ', 'T')),
        mins = Math.max(0, Math.floor((Date.now() - date) / 60000))
      time.textContent =
        mins < 1
          ? 'только что'
          : mins < 60
            ? mins + ' мин назад'
            : mins < 1440
              ? Math.floor(mins / 60) + ' ч назад'
              : date.toLocaleDateString('ru', { day: 'numeric', month: 'short' })
    }
    row.append(icon(entry.kind), text, time)
    if (entry.kind === 'circle-alert') row.classList.add('noticeError')
    list.append(row)
    if (entry.item) {
      const label = 'Отписаться от категории «' + types[category(entry.item)] + '»'
      const off = button(label, () => {
        toast(unsubscribe(entry.item) ? 'Подписка на эту категорию отключена на всех серверах' :
          'Не удалось сохранить подписку')
      },'stopFollowing')
      off.title = 'На всех выбранных серверах'
      list.append(off)
    }
  }
  list.scrollTop = previous
  if (focused) {
    const match = [...tray.querySelectorAll('button:enabled')].find((el) => el.dataset.notice === focused)
    ;(match || filter.querySelector('[aria-pressed=true]')).focus({ preventScroll: true })
  }
}
function failure(message, source = '', eventId) {
  const [code, title] = remedy(message, source)
  journal(code, message, eventId)
  const errors = storedArray('failures')
  const groups = recordFailure(errors, {
    id: 'err-' + crypto.randomUUID(),
    date: new Date().toISOString(),
    title: code + ' · ' + title,
    source,
    desc: message,
    kind: 'circle-alert',
  })
  localStorage.failures = JSON.stringify(groups)
  noticeCount()
  toast(code + ' · ' + message)
  if (!dialog.open && !state.inTray && ['install', 'launch', 'timeout', 'close'].includes(source))
    showFailure(message, source)
}
function showFailure(message, source) {
  const [code, title, advice, label, action] = remedy(message, source)
  const detail = node('div', '', 'pcAdvice')
  detail.append(icon('circle-alert'), node('div', message))
  popup(title, [
    node('small', 'Диагностика · ' + code),
    detail,
    node('p', advice),
    button(label, () => {
      dialog.close()
      if (action === 'settings') navigate('settings')
      else if (action === 'history') checkUpdates(true)
      else if (action !== 'close') post(action)
    }),
    button('Посмотреть и скопировать отчёт', () => {
      dialog.close()
      showJournal()
    }),
  ])
}

export { failure, noticeCount, readyIcons }
