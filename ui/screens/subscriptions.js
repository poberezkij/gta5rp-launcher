import { button, dialog, node, popup, toast } from '../core/dom.js'
import { preferences, setPreferences } from '../core/bulletins.js'
import { divisions } from '../domain/factions.js'
import { types } from '../domain/bulletins.js'
import { codeOf, shortName, worlds } from '../domain/roster.js'

function chips(entries, selected) {
  const box = node('div','','followOptions')
  for (const [value,name] of entries) {
    const b = button(name, () => {
      if (selected.has(value)) selected.delete(value)
      else selected.add(value)
      b.setAttribute('aria-pressed',String(selected.has(value)))
    })
    b.setAttribute('aria-pressed',String(selected.has(value)))
    box.append(b)
  }
  return box
}
function option(panel, title, checked) {
  const row = node('label','','followOption')
  const box = node('input')
  box.type = 'checkbox'
  box.checked = !!checked
  row.append(box,node('span',title))
  panel.append(row)
  return box
}

export function showSubscriptions(server) {
  const prefs = preferences()
  const active = !!prefs.servers.length
  const servers = new Set(active ? prefs.servers : [server])
  const kinds = new Set(active ? prefs.types : Object.keys(types))
  const factions = new Set(prefs.factions)
  const panel = node('section','','followPanel')
  const advanced = node('details')
  advanced.append(node('summary','Фракции' + (factions.size ? ' · выбрано ' + factions.size : ' · все')),
    node('small','Без выбора вы увидите все фракции. Общие объявления зависят только от сервера и категории.'))
  for (const group of Object.values(divisions)) {
    const offices = {chief_justice:'Председатель ВС',justice_minister:'Министр юстиции',
      prosecutor:'Генпрокурор',judiciary:'Суд',justice_dept:'Минюст'}
    const list = chips(group.codes.map(c => [c,offices[c] || shortName(c)]),factions)
    list.onclick = () => {
      advanced.firstChild.textContent = 'Фракции' + (factions.size ? ' · выбрано ' + factions.size : ' · все')
    }
    advanced.append(node('h4',group.name),list)
  }
  panel.append(node('small','Новые публикации появятся в колокольчике, пока лаунчер запущен, в том числе в трее.'),
    node('h3','Серверы'), chips(worlds.map(name => [codeOf(name),name]),servers),
    node('h3','События'), chips(Object.entries(types),kinds),advanced)
  const native = option(panel,'Показывать уведомления Windows',prefs.windows)
  const quiet = option(panel,'Тихие часы для Windows',prefs.quiet)
  const times = node('div','','followTimes')
  function clock(label,value) {
    const input = node('input')
    input.type = 'time'
    input.value = value
    input.setAttribute('aria-label',label)
    times.append(node('span',label),input)
    return input
  }
  const from = clock('С',prefs.from), to = clock('До',prefs.to)
  times.append(node('small','Местное время'))
  native.onchange = quiet.onchange = () => {
    quiet.parentNode.hidden = !native.checked
    times.hidden = !native.checked || !quiet.checked
  }
  native.onchange()
  const actions = node('div','','followActions')
  const error = node('small','','followError')
  error.setAttribute('role','alert')
  function save(enabled) {
    if (enabled && (!servers.size || !kinds.size)) {
      error.textContent = 'Выберите хотя бы один сервер и один тип событий.'
      return
    }
    if (enabled && native.checked && quiet.checked && (!from.value || !to.value || from.value === to.value)) {
      error.textContent = 'Укажите разное время начала и окончания.'
      return
    }
    if (!setPreferences({servers:enabled ? [...servers] : [], factions:[...factions], types:[...kinds],
        windows:enabled && native.checked, quiet:quiet.checked, from:from.value, to:to.value})) {
      error.textContent = 'Не удалось сохранить подписки на этом ПК.'
      return
    }
    dialog.close()
    toast(enabled ? 'Подписки сохранены' : 'Подписки отключены')
  }
  if (active) actions.append(button('Отписаться от всех',() => save(false)))
  actions.append(button('Сохранить',() => save(true),'followSave'))
  panel.append(times,error,actions)
  popup('Подписки на события',[panel])
}
