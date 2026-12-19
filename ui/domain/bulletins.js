import { codeOf, shortName, worlds } from './roster.js'
import { divisions, divisionOf } from './factions.js'

export const types = {
  news: 'Объявления', applications: 'Заявки', interview: 'Обзвоны', leaders: 'Лидеры',
  elections: 'Выборы и дебаты', activity: 'Мероприятия',
}
const labels = {
  applications: 'Открыт приём заявок', applications_closed: 'Приём заявок закрыт',
  interview: 'Обзвон кандидатов', appointment: 'Лидер назначен', change: 'Смена лидера',
  removal: 'Лидер снят', completion: 'Срок завершён', extension: 'Срок продлён',
  correction: 'Уточнение данных', unlisted: 'Изменение статуса', election: 'Выборы губернатора',
  voting: 'Голосование', election_result: 'Итоги выборов', debate: 'Дебаты', activity: 'Мероприятие',
}
export const positions = Object.values(divisions).flatMap(d => d.codes)
export const serverName = code => worlds.find(w => codeOf(w) === code)
const discord = /^https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+$/
const portal = /^https:\/\/gta5rp\.com\/news\/[a-zA-Z0-9_-]+$/
const forum = /^https:\/\/forum\.gta5rp\.com\/threads\/(?:[a-zA-Z0-9_-]+\.)?\d+\/(?:post-\d+)?$/
const validTime = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s))
const link = (pattern, value) => typeof value === 'string' && value.length <= 300 && pattern.test(value)

export function validEntry(r, section) {
  if (!r || typeof r.id !== 'string' || !validTime(r.published_at)) return false
  if (r.source === 'discord' && !link(discord, r.source_url)) return false
  if (section === 'news') {
    if (typeof r.title !== 'string' || !r.title.trim() || r.title.length > 400 ||
        (r.primary_url != null && !link(portal, r.primary_url))) return false
    const project = r.server === null && r.kind === 'project'
    return r.source === 'portal'
      ? project && /^project:\d+$/.test(r.id) && link(portal, r.source_url)
      : r.source === 'discord' && /^discord:\d+$/.test(r.id) &&
        (project || (r.kind === 'server' && !!serverName(r.server)))
  }
  return section === 'events' && !!serverName(r.server) && Object.hasOwn(labels, r.kind) &&
    (r.source === 'forum' ? /^forum:\d+$/.test(r.id) && link(forum, r.source_url)
      : r.source === 'discord' && /^discord:\d+:\d+$/.test(r.id)) &&
    (r.position_code == null || positions.includes(r.position_code)) &&
    (r.group_code == null || ['mafia','gang'].includes(r.group_code)) &&
    (r.topic_url == null || link(forum,r.topic_url)) &&
    [r.starts_at,r.deadline_at].every(t => t == null || validTime(t))
}

const latest = (a,b) => Date.parse(b.published_at) - Date.parse(a.published_at)
const unique = (rows, key) => {
  const keys = new Set()
  return rows.filter(r => {
    const id = key(r)
    if (keys.has(id)) return false
    keys.add(id)
    return true
  })
}

// Preserve the native article ID, video and full-size cover when Discord links to the same story.
export function projectStories(articles, news) {
  const byId = new Map(articles.map(a => [a.id, a]))
  const linked = new Set(articles.map(a => a.url).filter(Boolean))
  const extra = []
  for (const r of news.filter(r => r.source === 'portal')) {
    if (!byId.has(r.id.replace('project:', 'article')) && !linked.has(r.source_url)) extra.push(r)
    linked.add(r.source_url)
  }
  for (const r of news.filter(r => r.kind === 'project' && r.source === 'discord')) {
    const key = r.primary_url || r.source_url
    if (!linked.has(key)) extra.push(r)
    linked.add(key)
  }
  if (!extra.length) return articles
  return [...articles, ...extra.map(r => ({ id:r.id, title:r.title, date:r.published_at, bulletin:r }))]
    .sort((a,b) => Date.parse(b.date) - Date.parse(a.date))
}

export function subject(r) {
  if (r.position_code) return shortName(r.position_code)
  return divisions[r.group_code]?.name || ''
}
export function eventTitle(r, now = Date.now()) {
  const text = r.kind === 'applications' && Date.parse(r.deadline_at) <= now
    ? 'Срок подачи истёк' : labels[r.kind] || r.title
  return [text, subject(r)].filter(Boolean).join(' · ')
}
export function category(r) {
  if (r.kind === 'server') return 'news'
  if (['applications','applications_closed'].includes(r.kind)) return 'applications'
  if (['election','voting','election_result','debate'].includes(r.kind)) return 'elections'
  if (['activity','interview'].includes(r.kind)) return r.kind
  return 'leaders'
}

export function serverFeed(news, events) {
  const posts = new Map(news.filter(r => r.server).map(r => [r.source_url, r]))
  const rows = events.filter(r => r.source === 'forum' || posts.has(r.source_url))
  const classified = new Set(rows.map(r => r.source_url))
  return unique([...rows,...[...posts.values()].filter(r => !classified.has(r.source_url))].sort(latest),
    r => [r.server,r.source_url,r.kind,r.position_code,r.group_code,r.starts_at,r.source === 'forum' ? r.id : ''].join('|'))
}

export function recruitment(rows) {
  // A new stage supersedes older calls for that position. Unrelated notices never imply a vacancy.
  const relevant = rows.filter(r => ['applications','applications_closed','appointment','interview','change','removal','completion','extension'].includes(r.kind))
  const result = []
  const closed = new Set()
  for (const r of [...relevant].sort(latest)) {
    const scope = r.server + ':'
    const key = scope + (r.position_code || r.group_code || r.topic_url || r.id)
    if (closed.has(key) || (r.position_code && closed.has(scope + divisionOf(r)))) continue
    closed.add(key)
    if (['applications','applications_closed','appointment','interview','change'].includes(r.kind)) result.push(r)
  }
  return result
}
export function agenda(rows, now = Date.now()) {
  return rows.filter(r => ['interview','election','voting','debate','activity'].includes(r.kind) &&
    Date.parse(r.starts_at) >= now).sort((a,b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
}

export function subscribed(r, prefs) {
  if (!prefs.servers.includes(r.server) || !prefs.types.includes(category(r))) return false
  if (!prefs.factions.length || (!r.position_code && !r.group_code)) return true
  return r.position_code ? prefs.factions.includes(r.position_code)
    : prefs.factions.some(code => divisions[r.group_code]?.codes.includes(code))
}
export function quiet(prefs, date) {
  const time = [date.getHours(),date.getMinutes()].map(n => String(n).padStart(2,'0')).join(':')
  const { from, to } = prefs
  return !!prefs.quiet && (from < to ? time >= from && time < to : time >= from || time < to)
}
export const eventKey = r => r.source === 'discord' ? r.id.split(':').slice(0,2).join(':') : r.id

// One alert per source post, including an edited announcement with several signals.
export function advance(rows, prefs, old, baseline = false) {
  const seen = [...new Set(rows.map(eventKey))]
  const known = new Set(old?.seen)
  const relevant = unique(rows.filter(r => subscribed(r,prefs)),eventKey)
  const alerts = new Set(old?.alerts)
  const fresh = baseline || !old ? [] : relevant.filter(r => !known.has(eventKey(r)))
  for (const r of fresh) alerts.add(eventKey(r))
  return { seen, alerts:relevant.map(eventKey).filter(id => alerts.has(id)).slice(0,40), fresh }
}
export function highlights(entries, previous) {
  const seen = new Set(previous)
  return entries.filter(e => !seen.has(e.id)).slice(0,3).map(e => e.id)
}
