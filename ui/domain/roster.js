import { divisionOf, divisions, inGroup } from './factions.js'

// Public Hub codes only. No addresses from the Hub are used to launch the game.
export const worlds = ['Downtown', 'Eclipse', 'Rockford', 'Redwood', 'Murrieta', 'Chiliad', 'Mirror', 'Blaine']
export const statuses = { listed: 'Назначен', unlisted: 'Не указан', recruiting: 'Открыт набор', frozen: 'Заморожено' }
const events = {
  baseline: 'Первый снимок', appointment: 'Назначение', extension: 'Продление срока',
  change: 'Смена лидера', correction: 'Уточнение данных', unlisted: 'Изменение статуса',
  removal: 'Снятие', completion: 'Завершение срока',
}
const labels = {
  esb: 'ESB', fam: 'FAM', mg: 'MG', bsg: 'BSG', lsv: 'LSV', chief_justice: 'ВС',
  justice_minister: 'МЮ', prosecutor: 'ГП', judiciary: 'Суд', justice_dept: 'МЮ',
}
export const codeOf = name => worlds.find(item => item.toLowerCase() === name?.toLowerCase())?.toLowerCase()
export const shortName = code => labels[code] || code.toUpperCase()
export const eventName = item => item.event === 'unlisted' ? statuses[item.status] : events[item.event]
export const dateText = value => value ? value.split('-').reverse().join('.') : '—'
export const observed = value => new Date(value).toLocaleString('ru-RU', {
  timeZone: 'Europe/Moscow', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit',
}) + ' МСК'

const text = s => typeof s === 'string' && s.trim() && s.length <= 160 && !/[\u0000-\u001f]/.test(s)
const day = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d))
  && new Date(d).toISOString().slice(0, 10) === d
const forum = /^https:\/\/forum\.gta5rp\.com\/threads\/spisok-liderov(?:-fraktsii)?\.\d+\/post-\d+$/
const discord = /^https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+$/
const validCode = s => text(s) && /^[a-z_]{2,24}$/.test(s) && !Object.hasOwn(Object.prototype, s)
const optional = (v, fn) => v == null || fn(v)
const integer = n => Number.isInteger(n) && Math.abs(n) < 2147483648

// The local cache must pass the same checks as a fresh response.
export function validPage(page, server, section, offset = 0) {
  const rows = page?.items
  if (!codeOf(server) || !Array.isArray(rows) || rows.length > 100 || page.count !== rows.length) return false
  if (page.next_offset !== null && !(section === 'leaders/history' && rows.length === 100 &&
    page.next_offset === offset + 100)) return false
  const seen = new Set()
  return rows.every(row => {
    if (row?.server !== server || !optional(row.nickname, text)) return false
    const key = section === 'leaders' ? row.position_code : section === 'administration' ? row.role : row.id
    if (seen.has(key)) return false
    seen.add(key)
    if (section === 'administration') return ['head','deputy'].includes(row.role) && text(row.nickname)
      && day(row.as_of) && text(row.source)
    if (!validCode(row.position_code) || !text(row.source_url) || !text(row.observed_at) ||
        !Number.isFinite(Date.parse(row.observed_at)) || !optional(row.appointed_on, day) ||
        !optional(row.term_number, n => integer(n) && n > 0)) return false
    if (section === 'leaders/history') {
      const announcement = row.source === 'discord' && row.status === 'announcement' && discord.test(row.source_url)
      const fact = row.source === 'forum' && Object.hasOwn(statuses, row.status) && forum.test(row.source_url)
      return (announcement || fact) && text(row.id) && Object.hasOwn(events, row.event) && optional(row.previous_name, text)
    }
    return section === 'leaders' && forum.test(row.source_url) && text(row.title) &&
      Object.hasOwn(statuses, row.status) && (row.status !== 'listed' || text(row.nickname)) &&
      ['state','governor','office','mafia','gang'].includes(row.kind) &&
      typeof row.stale === 'boolean' && typeof row.needs_review === 'boolean' &&
      optional(row.estimated_boundary, day) &&
      ['points','ap','warnings','warning_limit','term_days'].every(k => optional(row[k], integer))
  })
}

const normalized = s => s.toLowerCase().replace(/[_-]/g, ' ').replace(/\s+/g, ' ').trim()
export function matches(row, filter, search) {
  const group = divisionOf(row)
  return inGroup(row, filter) && normalized([
    row.title, shortName(row.position_code), row.nickname, statuses[row.status],
    divisions[group]?.name, group === 'gang' ? 'банды' : '', row.position_code === 'gov' ? 'правительство' : '',
  ].join(' ')).includes(normalized(search))
}

export function remaining(row, now, cached) {
  if (cached || row.stale || row.needs_review || row.status !== 'listed' || row.term_number !== 1 ||
      row.kind === 'office' || !row.estimated_boundary || !row.appointed_on || !(row.term_days > 0)) return null
  const elapsed = now - Date.parse(row.observed_at)
  if (!(elapsed >= 0 && elapsed < 7200000)) return null
  const end = Date.parse(row.estimated_boundary)
  if (end !== Date.parse(row.appointed_on) + row.term_days * 86400000) return null
  const left = end / 86400000 - Math.floor((now + 10800000) / 86400000)
  return left > 0 && left <= row.term_days ? left : null
}

export function ordered(rows) {
  const groups = Object.keys(divisions)
  return [...rows].sort((a,b) => groups.indexOf(divisionOf(a)) - groups.indexOf(divisionOf(b)) ||
    Number(b.kind === 'governor') - Number(a.kind === 'governor') ||
    a.title.localeCompare(b.title, 'ru'))
}
