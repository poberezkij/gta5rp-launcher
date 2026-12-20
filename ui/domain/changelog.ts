import type { Changes } from '../../src/features/updates/release.ts'

// Collapsed archive rows need the introduction and number of changes, but
// not an array of lines for every release. Only materialize bullets on demand.
function scan(body: string, groups?: Changes['groups']) {
  const intro: string[] = []
  let section: string | undefined
  let count = 0
  let start = 0
  while (start < body.length) {
    const newline = body.indexOf('\n', start)
    const end = newline < 0 ? body.length : newline
    const heading = body.startsWith('## ', start)
      ? body.slice(start, end).match(/^## (Добавлено|Изменено|Исправлено)/)?.[1]
      : undefined
    if (heading) {
      section = heading
      if (groups) groups[section] ??= []
    } else if (section && body.startsWith('- ', start)) {
      count++
      if (groups) groups[section]?.push(body.slice(start + 2, end))
    } else if (!section) {
      const line = body.slice(start, end)
      if (line.trim()) intro.push(line)
    }
    start = end + 1
  }
  return { intro: intro.join(' '), count }
}

export function changePreview(body: string) {
  const { intro, count } = scan(body)
  const separator = intro.indexOf('. ')
  return { first: separator < 0 ? intro : intro.slice(0, separator), count }
}

export function changes(body: string): Changes {
  const groups: Changes['groups'] = {}
  const { intro } = scan(body, groups)
  return { intro, groups }
}
