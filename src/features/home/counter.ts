import { num } from '../../../ui/core/format.js'
import { state } from '../../../ui/core/state.js'

export function animateCounts() {
  return !state.inTray && !state.runningEdition && !document.hidden &&
    !document.body.matches('.still,.unfocused,.playing,.asleep,.backgrounded')
}

export function paintCount(node: HTMLElement, value: number | undefined, suffix: string, unavailable = '—') {
  const from = Number(node.dataset.count)
  if (value === undefined) {
    if (node.dataset.count !== undefined) delete node.dataset.count
    if (node.textContent !== unavailable) node.textContent = unavailable
    return
  }
  const format = (count: number) => num(count) + suffix
  if (from === value && node.textContent === format(value)) return
  function show(count: number) {
    node.dataset.count = String(count)
    node.textContent = format(count)
  }
  if (!Number.isFinite(from) || from === value || !animateCounts()) return show(value)
  let painted = from
  const start = performance.now()
  let handle = requestAnimationFrame(frame)
  function frame(time: number) {
    if (!node.isConnected || value === undefined) return
    const t = Math.min(1, Math.max(0, (time - start) / 320))
    const next = Math.round(value + (from - value) * (1 - t) ** 3)
    if (painted !== next) {
      show(next)
      painted = next
    }
    if (next === value) return
    if (t < 1) handle = requestAnimationFrame(frame)
  }
  return () => cancelAnimationFrame(handle)
}
