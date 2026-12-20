import type { Changes } from '../../src/features/updates/release.ts'

export function changes(body: string): Changes {
  const groups: Changes['groups'] = {}
  const intro: string[] = []
  let current: string[] | undefined
  for (const line of body.split('\n')) {
    const heading = line.match(/^## (Добавлено|Изменено|Исправлено)/)?.[1]
    if (heading) {
      current = groups[heading] ??= []
    } else if (current && line.startsWith('- ')) current.push(line.slice(2))
    else if (!current && line.trim()) intro.push(line)
  }
  return { intro: intro.join(' '), groups }
}
