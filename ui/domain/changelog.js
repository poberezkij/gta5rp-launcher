/** @param {string} body
 * @returns {{ intro: string, groups: Record<string, string[]> }}
 */
export function changes(body) {
  /** @type {Record<string, string[]>} */
  const groups = {}
  const intro = []
  let key = ''
  for (const line of body.split('\n')) {
    const heading = line.match(/^## (Добавлено|Изменено|Исправлено)/)
    if (heading) {
      key = heading[1]
      groups[key] = []
    } else if (key && line.startsWith('- ')) groups[key].push(line.slice(2))
    else if (!key && line.trim()) intro.push(line)
  }
  return { intro: intro.join(' '), groups }
}
