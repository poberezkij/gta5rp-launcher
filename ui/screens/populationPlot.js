import { node } from '../core/dom.js'
import { num } from '../core/format.js'
import { chartHint, chartStep, periods } from '../domain/populationChart.js'

const left = 47, right = 18, top = 14, bottom = 28
const ratio = (value, start, end) => (value - start) / (end - start)
function paint(canvas, width, height, scale, series, colors, hint) {
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale)
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  ctx.reset()
  ctx.scale(scale, scale)
  const { start, end, ticks, lines } = series
  const peak = Math.max(...lines.map(line => line.peak || 0))
  const w = width - left - right, h = height - top - bottom
  const step = chartStep(peak)
  const x = t => left + w * ratio(t, start, end)
  const y = n => top + h * (1 - n / (step * 4))
  ctx.font = '500 11px Inter, sans-serif'
  ctx.fillStyle = ctx.strokeStyle = colors.hint
  ctx.setLineDash([3, 5])
  ctx.textAlign = 'right'
  for (let i = 0; i <= 4; i++) {
    const row = y(i * step)
    if (series.points.length) ctx.fillText(num(i * step), left - 11, row + 4)
    ctx.globalAlpha = .19
    ctx.beginPath()
    ctx.moveTo(left, row)
    ctx.lineTo(width - right, row)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  ctx.textAlign = 'center'
  for (const tick of ticks) ctx.fillText(tick.label, x(tick.time), height - 4)
  for (const [index, line] of lines.entries()) {
    if (!line.points.length) continue
    const focused = hint ? chartHint(line, hint.cursor) : null
    paintLine(ctx, line, x, y, h, line.color, focused, index, lines.length)
  }
}

function paintLine(ctx, series, x, y, h, color, hint, index, count) {
  const { points, interval } = series
  ctx.globalAlpha = 1
  const gradient = ctx.createLinearGradient(0, top, 0, top + h)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, 'transparent')
  ctx.setLineDash([[], [8, 4], [2, 4]][index])
  ctx.strokeStyle = color
  ctx.lineWidth = 2.5
  ctx.lineJoin = ctx.lineCap = 'round'
  // Limit tangents to the shallower slope. Flatten peaks without rounding off the readings.
  function tangent(i, direction) {
    const p = points[i], a = points[i - 1], b = points[i + 1]
    if (!a || !b || b.time - a.time > 2.6 * interval) return 0
    const before = (p.players - a.players) / (p.time - a.time)
    const after = (b.players - p.players) / (b.time - p.time)
    if (before * after <= 0) return 0
    return Math.sign(before) * Math.min(Math.abs(before), Math.abs(after)) * direction / 3
  }
  for (let i = 0; i < points.length; i++) {
    const first = points[i]
    const path = new Path2D()
    path.moveTo(x(first.time), y(first.players))
    while (i + 1 < points.length && points[i + 1].time - points[i].time <= 1.6 * interval) {
      const a = points[i], b = points[++i]
      const dt = b.time - a.time
      path.bezierCurveTo(x(a.time + dt / 3), y(a.players + tangent(i - 1, dt)),
        x(b.time - dt / 3), y(b.players + tangent(i, -dt)), x(b.time), y(b.players))
    }
    const last = points[i]
    if (first === last) path.lineTo(x(last.time) + .1, y(last.players))
    ctx.stroke(path)
    path.lineTo(x(last.time), top + h)
    path.lineTo(x(first.time), top + h)
    ctx.fillStyle = gradient
    ctx.globalAlpha = count === 1 ? .32 : .08
    ctx.fill(path)
    ctx.globalAlpha = 1
  }
  const point = hint ? hint.point : points.at(-1)
  if (!point) return
  const px = x(point.time), py = y(point.players)
  if (hint && !index) {
    ctx.beginPath()
    ctx.lineWidth = 1
    ctx.setLineDash([3, 4])
    ctx.moveTo(px, top)
    ctx.lineTo(px, top + h)
    ctx.stroke()
  }
  ctx.fillStyle = color
  for (const radius of [10, 4]) {
    ctx.globalAlpha = radius === 10 ? .2 : 1
    ctx.beginPath()
    ctx.arc(px, py, radius, 0, Math.PI * 2)
    ctx.fill()
  }
}

export function populationPlot(caption) {
  const canvas = node('canvas', '', 'populationPlot')
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'slider')
  canvas.setAttribute('aria-label', 'Онлайн по времени. Листайте замеры стрелками')
  let series, cursor, colors, frame = 0
  function draw() {
    if (!series || !canvas.clientWidth) return
    const hint = cursor == null ? null : { ...chartHint(series, cursor), cursor }
    const value = hint?.point ? num(hint.point.players) + ' онлайн' : hint?.note
    caption.replaceChildren()
    if (hint) {
      caption.append(node('b', hint.label))
      if (series.lines.length === 1) caption.append(node('span', [hint.time, value].filter(Boolean).join(' · ')))
      else for (const line of series.lines) {
        const sample = chartHint(line, cursor)
        const label = node('span', line.name + ' · ' + (sample.point ? num(sample.point.players) : '—'))
        label.style.borderLeft = '3px solid ' + line.color
        caption.append(label)
      }
    } else if (series.points.length) {
      caption.append(node('b', 'Онлайн'), node('span', 'Наведите на график или используйте стрелки'))
    }
    const index = hint?.point ? series.points.indexOf(hint.point) : series.points.length - 1
    canvas.setAttribute('aria-valuenow', Math.max(0, index))
    canvas.setAttribute('aria-valuetext', [...caption.children].map(c => c.textContent).join(' · '))
    paint(canvas, canvas.clientWidth, canvas.clientHeight, Math.max(2, devicePixelRatio), series, colors, hint)
  }
  const observer = new ResizeObserver(draw)
  observer.observe(canvas)
  canvas.onpointermove = canvas.onpointerdown = e => {
    if (!series) return
    const rect = canvas.getBoundingClientRect()
    const offset = (e.clientX - rect.left) * canvas.clientWidth / rect.width
    const t = Math.max(0, Math.min(1, ratio(offset, left, canvas.clientWidth - right)))
    cursor = series.start + t * (series.end - series.start)
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw() })
  }
  canvas.onpointerleave = canvas.onblur = () => { cursor = null; draw() }
  canvas.onkeydown = e => {
    const points = series.points
    if (!points.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const i = cursor == null ? points.length - 1 : points.findLastIndex(p => p.time <= cursor)
    const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: points.length - 1 }[e.key]
    cursor = points[Math.max(0, Math.min(points.length - 1, next))].time
    draw()
  }
  function update(lines) {
    const data = { ...lines[0], lines, points: lines.find(line => line.points.length)?.points || [] }
    if (series?.period !== data.period || cursor < data.start || cursor > data.end) cursor = null
    series = data
    canvas.tabIndex = data.points.length ? 0 : -1
    canvas.setAttribute('aria-valuemax', Math.max(0, data.points.length - 1))
    const style = getComputedStyle(canvas)
    colors = Object.fromEntries(['accent', 'hint', 'surface', 'text'].map(k => [k, style.getPropertyValue('--' + k).trim()]))
    draw()
  }
  function save(name, source) {
    const image = node('canvas')
    image.width = 1600
    image.height = 760
    const ctx = image.getContext('2d')
    ctx.fillStyle = colors.surface
    ctx.fillRect(0, 0, image.width, image.height)
    ctx.fillStyle = colors.text
    ctx.font = 'bold 34px Inter, sans-serif'
    ctx.fillText(name + ' · ' + periods[series.period], 54, 72)
    ctx.fillStyle = colors.hint
    ctx.font = '24px Inter, sans-serif'
    ctx.fillText(source + '   ·   ' + new Date(series.now).toLocaleString('ru'), 54, 710)
    ctx.font = 'bold 20px Inter, sans-serif'
    series.lines.forEach((line, i) => {
      ctx.fillStyle = line.color
      ctx.fillRect(54 + i * 410, 97, 30, 5)
      ctx.fillStyle = colors.text
      ctx.fillText(line.name, 94 + i * 410, 106)
    })
    const chart = node('canvas')
    paint(chart, 746, 260, 2, series, colors)
    ctx.drawImage(chart, 54, 118)
    const link = node('a')
    link.download = 'GTA5RP-' + name + '-' + series.period + '.png'
    link.href = image.toDataURL()
    link.click()
  }
  return { canvas, update, save, dispose: () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
  } }
}
