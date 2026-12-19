import { rosterPage, post } from './bridge.js'
import { advance, category, eventKey, positions, quiet, serverFeed, serverName,
  subscribed, types, validEntry } from '../domain/bulletins.js'

const empty = () => ({ news:[], events:[], saved:0, seen:[], alerts:[] })
const clock = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
const safeArray = (values, check) => Array.isArray(values) ? [...new Set(values.filter(check))] : []
function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
}
function write(key, data) {
  try { localStorage.setItem(key,JSON.stringify(data)); return true } catch { return false }
}
export function preferences() {
  const p = read('newsSubscriptions') || {}
  return {
    servers:safeArray(p.servers, serverName), factions:safeArray(p.factions, f => positions.includes(f)),
    types:safeArray(p.types, t => Object.hasOwn(types,t)), windows:p.windows === true, quiet:p.quiet === true,
    from:clock(p.from) ? p.from : '23:00', to:clock(p.to) ? p.to : '08:00',
  }
}
function initial() {
  const data = read('newsHubV1')
  if (!Number.isFinite(data?.saved) || data.saved > Date.now() ||
      !['seen','alerts'].every(k => Array.isArray(data[k])) ||
      !['news','events'].every(k => Array.isArray(data[k]) && data[k].length <= 1000 &&
        data[k].every(r => validEntry(r,k)))) return empty()
  return data
}
let cache, pending, lastAttempt = 0, error = false
const snapshot = () => cache ??= initial()
export function bulletins() {
  const data = snapshot()
  return { ...data, rows:serverFeed(data.news,data.events), error, loading:!!pending }
}

async function download(section) {
  const rows = new Map()
  for (let offset=0; offset<=800; offset+=200) {
    const page = await rosterPage('all', section, offset)
    if (!Array.isArray(page?.items) || page.items.length > 200 || page.count !== page.items.length ||
        !page.items.every(r => validEntry(r,section))) throw Error('Bad feed')
    for (const r of page.items) if (!rows.has(r.id)) rows.set(r.id,r)
    if (page.next_offset === null) break
    if (page.items.length !== 200 || page.next_offset !== offset + 200) throw Error('Bad cursor')
  }
  return [...rows.values()]
}

function notify() {
  window.dispatchEvent(new Event('bulletins-changed'))
}
export function refreshBulletins(force = false) {
  if (pending) return pending
  if (!force && Date.now() - lastAttempt < 60000) return Promise.resolve()
  lastAttempt = Date.now()
  pending = Promise.all([download('news'),download('events')]).then(([news, events]) => {
    const prefs = preferences()
    const rows = serverFeed(news,events)
    const old = snapshot()
    const {seen,alerts,fresh} = advance(rows,prefs,old,!old.saved || old.baseline)
    cache = {news, events, saved:Date.now(), seen, alerts}
    error = false
    write('newsHubV1',cache)
    if (fresh.length && prefs.windows && !quiet(prefs,new Date())) post('eventNotice')
  }).catch(() => { error = true }).finally(() => {
    pending = null
    notify()
  })
  return pending
}
export function pollSubscriptions() {
  if (preferences().servers.length) return refreshBulletins()
}
export function subscriptionItems() {
  const { rows, alerts } = bulletins()
  if (!alerts.length) return []
  const prefs = preferences()
  const matches = rows.filter(r => subscribed(r,prefs))
  return alerts.map(key => matches.find(r => eventKey(r) === key)).filter(Boolean)
}
export function setPreferences(next, baseline = true) {
  if (!write('newsSubscriptions',next)) return false
  const {rows} = bulletins()
  const data = snapshot()
  const {alerts} = advance(rows,next,data,true)
  cache = {...data, alerts, baseline:data.baseline || (baseline && Date.now()-data.saved > 60000)}
  write('newsHubV1',cache)
  notify()
  if (baseline && next.servers.length) refreshBulletins()
  return true
}
export function unsubscribe(item) {
  const prefs = preferences()
  prefs.types = prefs.types.filter(t => t !== category(item))
  if (!prefs.types.length) prefs.servers = []
  return setPreferences(prefs,false)
}
