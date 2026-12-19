import { clean } from '../../../ui/core/format.js'
import { changes } from '../../../ui/domain/changelog.js'
import type { Changes } from './release'

export interface GameEntry {
  id: string
  title: string
  date: string
  lines?: string[]
}
export interface ReleaseEntry {
  tag: string
  date: string
  body: string
}
export type Entry = GameEntry | ReleaseEntry

export interface ArchiveModel {
  tab: 'game' | 'launcher'
  version: string
  label: string
  failed?: string
  items?: Entry[]
  archive: boolean
  year: string
  page: number
  pageSize: number
  select: (tab: string) => void
  filter: (year: string) => void
  more: (page: number) => void
  isOpen: (id: string, initial: boolean) => boolean
  toggle: (id: string, value: boolean) => void
  lines: (id: string) => string[] | undefined
  request: (id: string) => void
  open: (id: string) => void
}

export function gameTitle(entry: GameEntry) {
  const categories = entry.lines?.filter(line => !line.startsWith('- ')) ?? []
  return categories.length > 1 ? 'Обновление GTA5RP' : categories[0] || clean(entry.title)
}

export function releaseChanges(body: string) {
  const { intro, groups }: Changes = changes(body)
  const [first, ...rest] = intro.split('. ')
  return { first, rest: rest.join('. '), count: Object.values(groups).flat().length, groups }
}

const glyphs: Record<string, string> = { Добавлено: 'plus', Изменено: 'refresh-cw', Исправлено: 'wrench' }
export const changeIcon = (category: string) => glyphs[category] ?? 'info'

const topicIcons: [RegExp, string][] = [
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
]

interface Topic {
  title: string
  icon: string
  items: string[]
}

export function groupPatch(key: string, raw: string[]) {
  const blog = key.startsWith('p-')
  const lines: string[] = blog ? raw : raw.map(clean).filter(Boolean)
  const topics: Topic[] = []
  const intro: string[] = []
  let active: Topic | undefined
  const bullet = /^[•●▪–—-]\s*/
  for (const [i, line] of lines.entries()) {
    if ((blog && !line.startsWith('- ')) ||
        (!bullet.test(line) && line.length < 100 && bullet.test(lines[i + 1] || ''))) {
      const icon = topicIcons.find(([pattern]) => pattern.test(line))?.[1] ?? 'sparkles'
      active = { title: line, icon, items: [] }
      topics.push(active)
    } else if (active && bullet.test(line)) active.items.push(line.replace(bullet, ''))
    else if (!active) intro.push(line)
  }
  const columns: [Topic[], Topic[]] = [[], []]
  const weights: [number, number] = [0, 0]
  let count = 0
  for (const topic of topics) {
    const side = weights[0] <= weights[1] ? 0 : 1
    columns[side].push(topic)
    weights[side] += 135 + topic.items.reduce((weight, line) => weight + line.length + 35, 0)
    count += topic.items.length
  }
  return {
    blog, topics, columns, count, intro: intro[0],
    rest: lines.length ? lines.slice(1).join(' ') : 'Текст доступен на сайте GTA5RP.',
  }
}

export const splitNumbers = (line: string) => line.split(
  /(\$?\d+(?:[.,:]\d+)*(?:\s\d{3})*(?:%|\s(?:уровней|дней|часов|минут|секунд|главы))?)/gu,
)
