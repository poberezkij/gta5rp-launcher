import { clean, stamp } from '../../core/format.ts'
import { launcherName } from '../../domain/identity.ts'
import { changes, changePreview } from '../../domain/changelog.ts'

export interface GameEntry {
  id: string
  title: string
  date: string
  lines?: string[]
  bodyRevision?: string
  count?: number
}

export type Patch = GameEntry & { lines: string[] }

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
  checking: boolean
  check: () => void
  items?: Entry[]
  archive: boolean
  years: string[]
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
  readBody: (id: string, revision: string) => Promise<string[]>
  open: (id: string) => void
}

// The feed can wrap a Markdown heading in a list item. Keep issue numbers intact.
export const blogHeading = (text: string) => text.replace(/^#{1,6}\s+/u, '')

export function gameTitle(entry: GameEntry) {
  let category: string | undefined
  for (const line of entry.lines ?? []) {
    if (line.startsWith('- ')) continue
    if (category !== undefined) return 'Обновление GTA5RP'
    category = line
  }
  return blogHeading(category || clean(entry.title))
}

export function releaseChanges(body: string) {
  const { intro, groups } = changes(body)
  const [first, ...rest] = intro.split('. ')
  const count = Object.values(groups).reduce((sum, rows) => sum + rows.length, 0)
  return { first, rest: rest.join('. '), count, groups }
}

function summarize(item: Entry) {
  return {
    date: stamp(item.date),
    title: 'tag' in item ? launcherName + ' ' + item.tag.slice(1) : gameTitle(item),
    preview: 'id' in item && item.lines ? blogHeading(clean(item.title)) : undefined,
    notes: 'tag' in item ? changePreview(item.body) : undefined,
  }
}

// Changed entries get a new identity, even when a version tag or article ID is reused.
// Keep computed data across visits, never a component, action or DOM reference.
const summaries = new WeakMap<Entry, ReturnType<typeof summarize>>()
export function entrySummary(item: Entry) {
  const cached = summaries.get(item)
  if (cached) return cached
  const summary = summarize(item)
  summaries.set(item, summary)
  return summary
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
      active = { title: blog ? blogHeading(line) : line, icon, items: [] }
      topics.push(active)
    } else if (!active) intro.push(line)
    else if (bullet.test(line)) {
      const item = line.replace(bullet, '')
      active.items.push(blog ? blogHeading(item) : item)
    } else if (active.items.length) active.items[active.items.length - 1] += ' ' + line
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
    rest: lines.length ? intro.slice(1).join(' ') : 'Текст доступен на сайте GTA5RP.',
  }
}

export const splitNumbers = (line: string) => line.split(
  /(\$?\d+(?:[.,:]\d+)*(?:\s\d{3})*(?:%|\s(?:уровней|дней|часов|минут|секунд|главы))?)/gu,
)
