const types = {
  bell: 'Серверы', download: 'Лаунчер', newspaper: 'Новости', 'circle-alert': 'Ошибки',
}
export type Entry = {
  id: string
  kind: keyof typeof types
  title: string
  date?: string
  count?: number
  desc?: string
  open: () => void
}

export interface Notices {
  entries: Entry[]
  read: Set<string>
  count: number
  badge: number
  missed: () => Set<string>
  mark: (entries: Entry[]) => void
}

function timestamp(entry: Entry) {
  const ms = Date.parse(entry.date?.replace(' ', 'T') || '')
  return Number.isFinite(ms) ? ms : 0
}

export function recent(model: Notices) {
  const seen = model.missed()
  return new Set(model.entries.filter(item => !model.read.has(item.id) && !seen.has(item.id))
    .sort((a,b) => timestamp(b) - timestamp(a)).slice(0,3).map(item => item.id))
}

export function grouped(model: Notices, summary: Set<string>, unreadOnly: boolean, now = Date.now()) {
  const today = new Date(now).toDateString()
  const important = (item: Entry) => !model.read.has(item.id) && summary.has(item.id)
  let last = ''
  return model.entries.filter(item => !unreadOnly || !model.read.has(item.id))
    .sort((a,b) => Number(important(b)) - Number(important(a)) || timestamp(b) - timestamp(a))
    .map(item => {
      const ms = timestamp(item)
      const date = new Date(ms || now)
      const day = important(item) ? 'Пока вас не было' : date.toDateString() === today ? 'Сегодня'
        : date.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })
      const heading = day !== last ? day : ''
      last = day
      const type = types[item.kind] + (item.count && item.count > 1 ? ' · ×' + item.count : '')
      const minutes = Math.floor((now - ms) / 60000)
      const ago = !ms ? '' : minutes < 1 ? 'только что' : minutes < 60 ? minutes + ' мин назад'
        : minutes < 1440 ? Math.floor(minutes / 60) + ' ч назад'
        : date.toLocaleDateString('ru', { day:'numeric', month:'short' })
      return { item, heading, type, ago, unread: !model.read.has(item.id) }
    })
}
