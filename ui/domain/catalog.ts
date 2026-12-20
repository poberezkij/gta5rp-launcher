import type { Entry, Patch, ReleaseEntry } from '../../src/features/updates/archive.ts'

// IPC snapshots are immutable. Reuse unchanged entries even when a new one
// is prepended, so cached summaries and excerpt arrays remain valid.
function reconcile<T>(
  previous: T[] | null,
  incoming: T[],
  key: (entry: T) => string,
  equal: (a: T, b: T) => boolean,
): T[] {
  if (!previous || previous === incoming) return incoming
  if (previous.length === incoming.length && previous.every((item, i) => equal(item, incoming[i]!))) {
    return previous
  }
  if (!previous.length || !incoming.length) return incoming
  const byId = new Map(previous.map(item => [key(item), item]))
  return incoming.map(item => {
    const old = byId.get(key(item))
    return old && equal(old, item) ? old : item
  })
}

export function blogSnapshot(previous: Patch[] | null, incoming: Patch[]) {
  return reconcile(previous, incoming, row => row.id, (a, b) =>
    a.id === b.id && a.title === b.title && a.date === b.date && a.count === b.count && a.bodyRevision === b.bodyRevision &&
    a.lines.length === b.lines.length && a.lines.every((line, i) => line === b.lines[i]),
  )
}

export function releaseSnapshot(previous: ReleaseEntry[] | null, incoming: ReleaseEntry[]) {
  return reconcile(previous, incoming, row => row.tag, (a, b) =>
    a.tag === b.tag && a.date === b.date && a.body === b.body,
  )
}

function indexYears(items: Entry[]) {
  const groups = new Map<string, Entry[]>()
  for (const item of items) {
    const year = item.date.slice(0, 4)
    if (!year) continue
    const entries = groups.get(year)
    if (entries) entries.push(item)
    else groups.set(year, [item])
  }
  return { groups, years: ['', ...groups.keys()] }
}

// The index contains references only and expires with the feed.
const indexes = new WeakMap<Entry[], ReturnType<typeof indexYears>>()
export function archiveView(items: Entry[], requestedYear: string, page: number, pageSize: number) {
  let index = indexes.get(items)
  if (!index) {
    index = indexYears(items)
    indexes.set(items, index)
  }
  const group = index.groups.get(requestedYear)
  const rows = group ?? items
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1)
  return {
    items: rows,
    years: index.years,
    year: group ? requestedYear : '',
    page: Math.max(0, Math.min(last, page)),
  }
}
