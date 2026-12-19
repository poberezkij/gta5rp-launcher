import { retiredNewsPreference, validPreference } from './preferences.js'

// Intentionally exclude paths, consent, update checks, local activity and credentials.
export const fields = {
  skin: 'Тема', scale: 'Масштаб', motion: 'Анимации', glass: 'Прозрачность',
  season: 'Зимнее оформление', snowDensity: 'Плотность снега', intro: 'Заставка',
  alerts: 'Счётчик уведомлений',
  ping: 'Пинг', edition: 'Издание GTA V',
}
const server = id => typeof id === 'string' && /^server[0-9]{1,6}$/.test(id)
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function validate(data) {
  if (!record(data) || Object.keys(data).length !== 5 ||
      !['version','server','favorites','editions','settings'].every(key => Object.hasOwn(data,key)) || data.version !== 1 ||
      !(data.server === null || server(data.server)) ||
      !Array.isArray(data.favorites) || data.favorites.length > 64 ||
      !data.favorites.every(server) || new Set(data.favorites).size !== data.favorites.length ||
      !record(data.editions) || Object.keys(data.editions).length > 64 ||
      !Object.entries(data.editions).every(([k,v]) => server(k) && validPreference('edition', v)) ||
      !record(data.settings) || !Object.entries(data.settings)
        .every(([k,v]) => (Object.hasOwn(fields,k) && validPreference(k,v)) || retiredNewsPreference(k,v)))
    throw Error('invalid')
  const settings = Object.fromEntries(Object.entries(data.settings).filter(([k]) => Object.hasOwn(fields,k)))
  return { ...data, settings }
}

export function snapshot(storage) {
  const settings = {}, editions = {}
  for (const key of Object.keys(fields)) {
    const value = storage.getItem(key)
    if (value !== null) settings[key] = value
  }
  for (let i=0; i<storage.length; i++) {
    const key = storage.key(i)
    if (key?.startsWith('gameFor.') && server(key.slice(8))) editions[key.slice(8)] = storage.getItem(key)
  }
  return validate({
    version: 1, settings, editions, server: storage.getItem('server'),
    favorites: JSON.parse(storage.getItem('favorites') ?? '[]'),
  })
}

function values(data) {
  const map = new Map(Object.entries(data.settings))
  for (const [id, edition] of Object.entries(data.editions)) map.set('gameFor.' + id, edition)
  map.set('server', data.server)
  map.set('favorites', JSON.stringify(data.favorites))
  return map
}

export function changes(storage, data) {
  const before = values(snapshot(storage)), after = values(validate(data))
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
    const old = before.get(key) ?? null, value = after.get(key) ?? null
    return old === value ? [] : [{ key, old, value }]
  })
}

export function restore(storage, data, preview) {
  const plan = changes(storage, data)
  if (JSON.stringify(plan) !== JSON.stringify(preview)) throw Error('conflict')
  const done = []
  function set(key, value) {
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, value)
  }
  try {
    // A leftover migration key must not restore a choice cleared by the backup.
    const legacy = storage.getItem('lastServer')
    if (legacy !== null) {
      storage.removeItem('lastServer')
      done.push({key:'lastServer', old:legacy})
    }
    for (const item of plan) {
      done.push({key:item.key, old:storage.getItem(item.key)})
      set(item.key, item.value)
    }
  } catch {
    let incomplete = false
    for (const {key, old} of done.reverse()) {
      try {
        if (storage.getItem(key) !== old) set(key, old)
      } catch { incomplete = true }
    }
    throw Error(incomplete ? 'partial' : 'storage')
  }
}
