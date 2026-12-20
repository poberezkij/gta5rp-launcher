export type Choice = { id: string; label: string; disabled?: boolean }

export function nextChoice(options: Choice[], current: number, key: string) {
  const available = options.map((_, i) => i).filter(i => !options[i]?.disabled)
  const position = available.indexOf(current)
  if (position === -1) return
  switch (key) {
    case 'Home': return available[0]
    case 'End': return available.at(-1)
    case 'ArrowLeft': return available.at(position - 1)
    case 'ArrowRight': return available[(position + 1) % available.length]
    default: return undefined
  }
}
