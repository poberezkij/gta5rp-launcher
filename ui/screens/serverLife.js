import { button, content, dialog, icon, node, popup, segments } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { readRoster, sections } from '../core/roster.js'
import { current } from '../core/select.js'
import { state } from '../core/state.js'
import { categories, divisionOf, divisions, inGroup } from '../domain/factions.js'
import { adminProfile, projectTeam } from '../domain/team.js'
import { factionMark } from './factionMark.js'
import { codeOf, dateText, eventName, matches, observed, ordered, remaining,
  shortName, statuses, worlds } from '../domain/roster.js'

function source(row, label) {
  return button(label + ' ↗', () => post('source:' + row.source_url), 'lifeLink')
}
function field(name, value) {
  const box = node('span', '', 'lifeField')
  box.append(node('small', name), value instanceof HTMLElement ? value : node('strong', value ?? '—'))
  return box
}
function discordName(name, id) {
  if (!id) return node('strong', name)
  const link = button(name, () => post('discordProfile:' + id), 'lifeDiscord')
  link.append(icon('discord'))
  link.title = 'Открыть профиль ' + name + ' в Discord'
  link.setAttribute('aria-label',link.title)
  return link
}
function showTeam() {
  const panel = node('div', '', 'lifeDirectory')
  for (const {title,members} of projectTeam) {
    const section = node('section')
    section.append(node('h3', title))
    for (const [name,id] of members) section.append(discordName(name,id))
    panel.append(section)
  }
  popup('Команда проекта', [panel])
  dialog.scrollTop = 0
}
function picker(options, first, label, onChange) {
  const el = segments(options, first, key => {
    Object.keys(options).forEach((value,i) => el.children[i].classList.toggle('chosen', value === key))
    onChange(key)
  })
  el.setAttribute('aria-label', label)
  return el
}

function timeline(entry, positions, detail = false) {
  const item = node('div', '', 'lifeEvent')
  const body = node('div')
  const announcement = entry.source === 'discord'
  const title = positions.get(entry.position_code)?.title || shortName(entry.position_code)
  const names = [entry.previous_name, entry.nickname].filter((v,i,a) => v && a.indexOf(v) === i)
  const details = [observed(entry.observed_at), names.join(' → ')]
  if (entry.term_number) details.push('Срок №' + entry.term_number)
  body.append(node('b', title + ' · ' + eventName(entry)), node('small', details.filter(Boolean).join(' · ')))
  item.append(detail ? icon(announcement ? 'messages-square' : 'clock') : factionMark(entry.position_code), body,
    source(entry, announcement ? 'Объявление Discord' : 'Список форума'))
  return item
}

function faction(row, view) {
  const box = node('div', '', 'faction')
  const intro = node('div', '', 'lifePerson')
  intro.append(icon('user'), node('strong', row.nickname || statuses[row.status]))
  const facts = node('div', '', 'lifeFacts')
  facts.append(field('Дата назначения', dateText(row.appointed_on)), field('Статус', statuses[row.status]))
  if (row.term_number || row.term_days) {
    facts.append(field('Номер срока', row.term_number))
    const days = remaining(row, Date.now(), view.offline)
    facts.append(field('До конца срока', days === null ? 'Нет прогноза' : '≈ ' + days + ' дн.'))
  }
  if (row.points != null) facts.append(field('Баллы', row.points))
  if (row.ap != null) facts.append(field('AP', row.ap))
  if (row.warnings != null) facts.append(field('Предупреждения', row.warnings + ' из ' + row.warning_limit))
  box.append(intro, facts)
  if (row.term_days && row.status === 'listed') {
    const days = remaining(row, Date.now(), view.offline)
    const reason = view.offline || row.stale ? 'Список требует повторной сверки.' :
      row.term_number !== 1 || !row.appointed_on ? 'Начало текущего срока не подтверждено.' :
        'Дата окончания требует проверки.'
    box.append(node('small', days === null ? reason :
      'Ориентировочно до ' + dateText(row.estimated_boundary) + ' · срок ' + row.term_days + ' дн.'))
  }
  const check = node('div', '', 'lifeFoot')
  check.append(node('small', 'Сверка · ' + observed(row.observed_at)), source(row,'На форуме'))
  box.append(check, node('h2','История должности'))
  const history = node('div')
  box.append(history)
  const render = () => {
    history.replaceChildren()
    const rows = view.history.filter(item => item.position_code === row.position_code)
    if (view.historyNote) history.append(node('small', view.historyNote))
    if (rows.length) for (const item of rows) history.append(timeline(item, view.positions, true))
    else if (!view.historyNote) history.append(node('small','Изменений пока нет'))
    if (view.more) history.append(view.more(render))
  }
  render()
  popup(row.title, [box])
  dialog.querySelector('#title').prepend(factionMark(row.position_code))
  dialog.scrollTop = 0
}

function rosterLine(row, view) {
  const line = button('', () => faction(row, view), 'lifeRow')
  const org = node('span', '', 'lifeOrg')
  org.append(factionMark(row.position_code), node('b', row.title))
  const person = node('span', row.nickname || statuses[row.status], row.nickname ? '' : 'lifeVacancy')
  const metric = row.points
  const days = remaining(row, Date.now(), view.offline)
  line.append(org, person, node('span', dateText(row.appointed_on)),
    node('span', row.term_number ? '№ ' + row.term_number : '—'), node('span', metric ?? '—'),
    node('span', days == null ? '—' : '≈ ' + days + ' дн.'), icon('chevron-right'))
  return line
}

export function mountLife(header, badge, choose) {
  const page = node('section', '', 'serverPage lifePage')
  const head = header(() => load(true))
  const refresh = head.children[2]
  const servers = node('div', '', 'lifeWorlds')
  servers.setAttribute('role','group')
  servers.setAttribute('aria-label','Сервер для просмотра')
  const summary = node('div', '', 'lifeSummary')
  const staff = node('div', '', 'lifeStaff')
  const action = button('', () => {
    const item = target()
    if (item && item !== current()) choose(item)
  }, 'lifeAction')
  const teamButton = button('Команда проекта', showTeam, 'lifeAction')
  teamButton.prepend(icon('users'))
  const actions = node('div', '', 'lifeActions')
  actions.append(teamButton, action)
  summary.append(staff, actions)
  const meta = node('div', '', 'lifeFoot')
  meta.setAttribute('role','status')
  const controls = node('div', '', 'lifeControls')
  const search = node('label', '', 'serverSearch')
  const input = node('input')
  input.type = 'search'
  input.placeholder = 'Фракция или ник'
  input.setAttribute('aria-label', input.placeholder)
  input.oninput = () => draw()
  search.append(icon('search'), input)
  const list = node('div', '', 'lifeResults')
  let mode = 'current', filter = 'all', generation = 0, view, requestTimer, freshnessTimer
  let server = codeOf(current()?.name) || 'mirror'
  const target = () => state.servers.find(s => codeOf(s.name) === server)
  const tabs = picker({current:'Состав',history:'История'},mode,'Данные сервера', v => { mode=v; draw() })
  const subgroups = node('div', '', 'lifeSubgroups')
  function updateSubgroups() {
    const parent = divisions[filter]?.parent || filter
    subgroups.replaceChildren()
    if (parent === 'all') return
    const options = { [parent]: 'Все' }
    for (const [id, group] of Object.entries(divisions)) {
      if (group.parent !== parent) continue
      if (view && !view.failed && !view.rows.some(row => divisionOf(row) === id)
          && !view.history.some(item => divisionOf(item) === id)) continue
      options[id] = group.name
    }
    if (!Object.hasOwn(options, filter)) filter = parent
    if (Object.keys(options).length > 2)
      subgroups.append(picker(options, filter, 'Группа организаций', key => { filter = key; draw() }))
    else filter = parent
  }
  const groups = picker(categories, filter, 'Тип фракции', parent => {
    filter = parent
    updateSubgroups()
    draw()
  })
  groups.classList.add('lifeCategories')
  controls.append(tabs,search,groups,subgroups)
  for (const name of worlds) {
    const id = codeOf(name)
    const option = button(name, () => {
      if (server === id) return
      server = id
      load(false)
    })
    option.dataset.world = id
    option.prepend(badge({name}))
    servers.append(option)
  }
  page.append(head,servers,summary,meta,controls,list)
  content.append(page)
  page.dispose = () => {
    generation++
    clearTimeout(requestTimer)
    clearTimeout(freshnessTimer)
  }
  page.updateSelection = () => {
    const item = target()
    const active = !!item && current()?.id === item.id
    action.disabled = !item || active
    action.replaceChildren(icon(active ? 'check' : 'gamepad-2'),
      node('span', !item ? 'Нет в списке игры' : active ? 'Выбран для игры' : 'Выбрать для игры'))
  }

  function draw() {
    if (!view) return
    const history = mode === 'history'
    const q = input.value.trim().toLowerCase().replaceAll('_',' ')
    const rows = view.rows.filter(row => matches(row,filter,q))
    list.replaceChildren()
    if (history) {
      if (view.historyNote) list.append(node('div', view.historyNote, 'lifeMessage'))
      const events = view.history.filter(item => {
        const row = view.positions.get(item.position_code)
        const names = [item.nickname,item.previous_name,shortName(item.position_code)].join(' ').toLowerCase().replaceAll('_',' ')
        if (!row) return inGroup(item, filter) && names.includes(q)
        return matches(row, filter, q) || (matches(row, filter, '') && names.includes(q))
      })
      const changes = events.filter(item => item.event !== 'baseline')
      const base = events.find(item => item.event === 'baseline')
      for (const item of changes) list.append(timeline(item, view.positions))
      if (base) {
        const line = node('div','','lifeEvent')
        const desc = node('div')
        desc.append(node('b','Первый снимок состава'),node('small',observed(base.observed_at) +
          ' · ' + (changes.length ? 'Начало наблюдений' : 'Новые изменения пока не зафиксированы')))
        line.append(icon('clock'),desc,source(base,'На форуме'))
        list.append(line)
      }
      if (!events.length && !view.historyNote) list.append(node('div','Нет событий по выбранным условиям','lifeMessage'))
      if (view.more) list.append(view.more(draw))
    } else if (rows.length) {
      const header = node('div', '', 'lifeColumns')
      for (const label of ['Организация', 'Руководитель', 'Назначение', 'Срок', 'Баллы', 'Осталось', ''])
        header.append(node('span', label))
      list.append(header)
      const grouped = Map.groupBy(rows, divisionOf)
      for (const [id, members] of grouped) {
        const group = divisions[id]
        const heading = node('h3', '', 'lifeGroup')
        heading.append(node('span', group?.name || 'Другие организации'), node('span', members.length, 'lifeCount'))
        if (group && filter === 'all') heading.append(node('small', categories[group.parent] + ' фракции'))
        list.append(heading)
        for (const row of members) list.append(rosterLine(row, view))
      }
    } else {
      const msg = view.failed ? 'Не удалось получить состав' : view.rows.length ?
        'Нет совпадений. Измените запрос или фильтр.' : 'Список пока не опубликован'
      list.append(node('div',msg,'lifeMessage'))
      if (view.failed) list.append(button('Повторить', () => load(true), 'lifeMore'))
    }
  }

  function showMeta() {
    const row = view.rows[0]
    const stale = view.rows.some(item => item.stale || Date.now()-Date.parse(item.observed_at) >= 7200000)
    meta.replaceChildren()
    if (!row) {
      meta.append(node('span',view.failed ? '5RP Hub недоступен' : 'Нет данных о сверке'))
      return
    }
    const label = view.offline ? 'Локальная копия' : stale ? 'Данные устарели' : 'Сверено'
    const date = node('span', '', 'lifeStamp')
    date.append(icon(stale || view.offline ? 'circle-alert' : 'clock'),node('span', label + ' · ' + observed(row.observed_at)))
    date.classList.toggle('late',stale || view.offline)
    meta.append(date, source(row, 'Список на форуме'))
  }

  async function request(token, id, force) {
    const [leaders, admins, history] = await Promise.all(sections.map(key => readRoster(id, key, 0, force)))
    if (token !== generation || !page.isConnected) return
    refresh.disabled = false
    const rows = ordered(leaders.page?.items || [])
    const snapshot = view = {
      rows, failed: leaders.error, offline: !!leaders.cached,
      positions: new Map(rows.map(row => [row.position_code,row])),
      history: history.page?.items || [],
      historyNote: history.error ? 'История недоступна. Обновите данные сервера.' :
        history.cached ? 'История из локальной копии · ' + observed(history.time) : '',
    }
    let next = history.page?.next_offset
    if (next && !history.cached) view.more = redraw => {
      const more = button('Показать ещё', async () => {
        more.disabled = true
        const batch = await readRoster(id, 'leaders/history', next)
        if (token !== generation || !page.isConnected) return
        if (!batch.page) {
          more.textContent = 'Повторить загрузку'
          more.disabled = false
          return
        }
        const all = [...snapshot.history,...batch.page.items]
        snapshot.history = [...new Map(all.map(row=>[row.id,row])).values()]
        next = batch.page.next_offset
        if (!next || next > 9900) snapshot.more = null
        redraw()
        if (redraw !== draw) draw()
      }, 'lifeMore')
      return more
    }
    const team = admins.page?.items || []
    const admin = (role, missing) => {
      const person = team.find(item => item.role === role)
      return person ? discordName(person.nickname, adminProfile(person)) : missing
    }
    const top = node('div', '', 'lifeTeam')
    top.append(field('Главный администратор',admin('head', 'Нет данных')),
      field('Заместитель ГА',admin('deputy', 'Не указан')))
    const info = team.length ? team[0].source + ' · ' + dateText(team[0].as_of) +
      (admins.cached ? ' · локальная копия' : '') : admins.error ? 'Администрация недоступна' : 'Нет сведений об администрации'
    staff.replaceChildren(top,node('small',info))
    updateSubgroups()
    showMeta()
    draw()
    const expires = Math.min(...rows.map(item => Date.parse(item.observed_at)+7200000))
    if (rows.length && expires > Date.now() && expires - Date.now() < 7500000) {
      freshnessTimer = setTimeout(() => {
        if (token === generation) { showMeta(); draw() }
      }, expires-Date.now()+1)
    }
  }

  function load(force) {
    page.dispose()
    const token = generation, id = server
    for (const el of servers.children) el.setAttribute('aria-pressed',String(el.dataset.world === server))
    page.updateSelection()
    refresh.disabled = true
    if (!force) {
      view = null
      staff.replaceChildren(node('small','Загружаем администрацию…'))
      list.replaceChildren(node('div','Загружаем состав…','lifeMessage'))
    }
    meta.replaceChildren(node('span','Проверяем данные…'))
    requestTimer = setTimeout(() => request(token,id,force),force ? 0 : 120)
  }
  load(false)
}
