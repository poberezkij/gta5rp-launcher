import { button, content, icon, node, segments } from '../core/dom.js'
import { current } from '../core/select.js'
import { post } from '../core/bridge.js'
import { render } from '../core/navigation.js'
import { bulletins, preferences, refreshBulletins } from '../core/bulletins.js'
import { agenda, category, eventTitle, recruitment, serverName, types } from '../domain/bulletins.js'
import { codeOf, observed, worlds } from '../domain/roster.js'
import { factionMark } from './factionMark.js'
import { showSubscriptions } from './subscriptions.js'

const tabs = {project:'Проект', server:'Мой сервер', applications:'Заявки', agenda:'Календарь'}
const selected = () => codeOf(current()?.name) || 'mirror'
let tab = 'project', filter = ''
const scope = () => filter || (tab === 'server' ? selected() : 'all')
const local = value => new Date(value).toLocaleString('ru-RU',{
  day:'numeric', month:'long', hour:'2-digit', minute:'2-digit',
})
export function projectTab() { tab = 'project' }
export function activeNewsTab() { return tab }
export function sameBulletins() {
  const panel = content.querySelector('.bulletinPanel')
  return panel && panel.dataset.tab === tab && panel.dataset.scope === scope()
}
function switchTab(id) {
  if (tab === id) return
  tab = id
  filter = ''
  render()
  content.scrollTop = 0
  content.querySelector('.newsBar [aria-pressed=true]')?.focus({preventScroll:true})
}
function source(url, title) {
  return button(title + ' ↗', () => post('bulletin:' + url),'lifeAction')
}
export function newsBar() {
  const bar = node('nav','','newsBar')
  bar.setAttribute('aria-label','Разделы новостей')
  const follow = button('Подписки',() => showSubscriptions(selected()),'lifeAction followOpen')
  follow.prepend(icon('bell'))
  follow.classList.toggle('hasSubscriptions',!!preferences().servers.length)
  bar.append(segments(tabs,tab,switchTab))
  if (tab === 'project') bar.append(button('Сайт ↗',() => post('news'),'lifeLink newsSite'))
  else {
    const retry = button('',() => {
      retry.disabled = true
      refreshBulletins(true).finally(() => { retry.disabled = false })
    },'lifeAction')
    retry.setAttribute('aria-label','Обновить события')
    retry.title = 'Обновить события'
    retry.append(icon('refresh-cw'))
    bar.append(retry)
  }
  bar.append(follow)
  content.append(bar)
  refreshBulletins()
}
function card(row) {
  const section = node('article','','bulletinCard')
  const text = node('div','','bulletinCopy')
  const time = tab === 'agenda' ? row.starts_at : row.published_at
  const head = [serverName(row.server),types[category(row)]]
  if (tab !== 'agenda') head.push('Опубликовано ' + local(time))
  text.append(node('small',head.join('  ·  ')),node('h3',eventTitle(row)))
  if (row.starts_at || row.deadline_at) {
    const value = row.starts_at || row.deadline_at
    const sameZone = new Date(value).getTimezoneOffset() === -180
    const when = sameZone ? local(value) + ' (местное время, МСК)' :
      local(value) + ' по местному времени  ·  ' + observed(value)
    text.append(node('span',tab === 'agenda' ? observed(value) :
      (row.starts_at ? 'Начало' : 'Срок подачи') + ' · ' + when))
  } else if (row.kind === 'applications') text.append(node('span','Срок не указан. Проверьте условия в источнике.'))
  else if (row.kind === 'interview') text.append(node('span','Время уточняйте в объявлении'))
  if (tab === 'agenda') {
    const clock = node('time','','bulletinClock')
    clock.dateTime = time
    const date = new Date(time)
    clock.append(node('small',date.toLocaleDateString('ru',{weekday:'short',day:'numeric',month:'short'})),
      node('b',date.toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})),node('small','Местное'))
    section.append(clock)
  } else if (row.position_code) section.append(factionMark(row.position_code))
  else {
    const mark = node('span','','lifeMark')
    mark.append(icon(row.source === 'discord' ? 'discord' : 'newspaper'))
    section.append(mark)
  }
  section.append(text)
  const links = node('div','','bulletinLinks')
  if (row.topic_url) links.append(source(row.topic_url,'Тема на форуме'))
  links.append(source(row.source_url,row.source === 'forum' ? 'Форум' : 'Discord'))
  section.append(links)
  return section
}
const headings = { server:'Объявления сервера', applications:'Набор лидеров', agenda:'Ближайшие события' }
const placeholders = {
  server:'Здесь появятся объявления из Discord и изменения в составе фракций.',
  applications:'Здесь появятся объявления о приёме заявок, обзвонах и назначениях.',
  agenda:'В календарь попадают обзвоны, выборы, дебаты и мероприятия с известным временем.',
}
function draw(panel) {
  const data = bulletins()
  const scopeCode = scope()
  const allRows = tab === 'agenda' ? agenda(data.rows) :
    tab === 'applications' ? recruitment(data.rows) : data.rows
  const rows = allRows.filter(r => scopeCode === 'all' || r.server === scopeCode)
  const stamp = data.saved ? (data.error ? 'Сохранено · ' : 'Обновлено · ') +
    new Date(data.saved).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}) : ''
  const head = node('div','','bulletinHead')
  head.append(node('h2',headings[tab]),node('small',stamp))
  if (data.error) head.append(node('small','Нет связи с 5RP Hub','followError'))
  const list = node('div','','bulletinRows')
  if (rows.length) {
    for (const row of rows) list.append(card(row))
  } else {
    const empty = node('div','','bulletinEmpty')
    empty.append(icon(tab === 'agenda' ? 'clock' : tab === 'applications' ? 'list-checks' : 'newspaper'))
    empty.append(node('h3',!data.saved ? (data.error ? 'События недоступны' : 'Загружаем события…') :
      tab === 'agenda' ? 'Ближайших событий нет' : 'Публикаций пока нет'))
    if (data.saved) empty.append(node('p',placeholders[tab]))
    if (data.error) empty.append(button('Повторить',() => refreshBulletins(true),'lifeAction'))
    else if (allRows.length) empty.append(button('Все серверы · ' + allRows.length,() => selectWorld('all'),'lifeAction'))
    list.append(empty)
  }
  panel.querySelector('.bulletinBody').replaceChildren(head,list)
}
function selectWorld(code) {
  filter = code
  render()
  content.querySelector('.bulletinFilters [aria-pressed=true]')?.focus({preventScroll:true})
}
export function showBulletins() {
  const panel = node('div','','bulletinPanel')
  panel.dataset.tab = tab
  panel.dataset.scope = scope()
  const worldsBar = node('div','','lifeWorlds bulletinFilters')
  for (const [id,label] of [['all','Все'],...worlds.map(w => [codeOf(w),w])]) {
    const b = button(label,() => selectWorld(id))
    b.setAttribute('aria-pressed',String(scope() === id))
    worldsBar.append(b)
  }
  panel.append(worldsBar,node('section','','bulletinBody'))
  content.append(panel)
  draw(panel)
}
export function redrawBulletins() {
  const panel = content.querySelector('.bulletinPanel')
  if (panel && sameBulletins()) draw(panel)
  content.querySelector('.followOpen')?.classList.toggle('hasSubscriptions',!!preferences().servers.length)
}
