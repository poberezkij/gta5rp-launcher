import { num } from '../../core/format.ts'
import { windowState } from '../../core/windowState.ts'
import { launch } from '../launch/session.ts'

export function animateCounts() {
  return !windowState.inTray && !launch.runningEdition && !document.hidden &&
    !document.body.matches('.still,.unfocused,.playing,.asleep,.backgrounded')
}

type Paint = (now: number, animated: boolean) => boolean
const counts = new Set<Paint>()
let frameId: number | undefined

function paintFrame(now: number) {
  frameId = undefined
  const animated = animateCounts()
  for (const paint of counts) if (!paint(now, animated)) counts.delete(paint)
  if (counts.size) frameId = requestAnimationFrame(paintFrame)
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
  const frame: Paint = (time, animated) => {
    if (!node.isConnected) return false
    const t = animated ? Math.min(1, Math.max(0, (time - start) / 320)) : 1
    const next = Math.round(value + (from - value) * (1 - t) ** 3)
    if (painted !== next) {
      show(next)
      painted = next
    }
    return next !== value && t < 1
  }
  counts.add(frame)
  frameId ??= requestAnimationFrame(paintFrame)
  return () => {
    counts.delete(frame)
    if (!counts.size && frameId !== undefined) {
      cancelAnimationFrame(frameId)
      frameId = undefined
    }
  }
}
