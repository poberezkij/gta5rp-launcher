import { num } from '../../../ui/core/format.js'
import { state } from '../../../ui/core/state.js'

export function paintCount(node: HTMLElement, value: number | undefined, suffix: string, unavailable = '—') {
  const from = Number(node.dataset.count)
  if (value === undefined) {
    if (node.dataset.count !== undefined) delete node.dataset.count
    if (node.textContent !== unavailable) node.textContent = unavailable
    return
  }
  const format = (count: number) => num(count) + suffix
  const text = format(value)
  if (from === value && node.textContent === text) return
  node.dataset.count = String(value)
  node.textContent = text
  if (!Number.isFinite(from) || from === value || state.inTray || state.runningEdition ||
      document.hidden || document.body.classList.contains('still')) return
  const start = performance.now()
  let handle = requestAnimationFrame(frame)
  function frame(time: number) {
    if (!node.isConnected || value === undefined) return
    const t = Math.min(1, Math.max(0, (time - start) / 320))
    node.textContent = format(Math.round(value + (from - value) * (1 - t) ** 3))
    if (t < 1) handle = requestAnimationFrame(frame)
  }
  return () => cancelAnimationFrame(handle)
}
