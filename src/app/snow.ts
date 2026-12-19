import { writable, get } from 'svelte/store'
import { flushSync } from 'svelte'

export const weather = writable({ active: false, density: 1, light: false })

function visibility() {
  const active = document.body.matches('.winter:not(.asleep,.backgrounded)') && !document.hidden
  const light = document.body.classList.contains('light')
  const last = get(weather)
  if (active !== last.active || light !== last.light)
    flushSync(() => weather.set({ ...last, active, light }))
}

export function observeWeather() {
  const observer = new MutationObserver(visibility)
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  document.addEventListener('visibilitychange', visibility)
  return () => {
    observer.disconnect()
    document.removeEventListener('visibilitychange', visibility)
  }
}

export function syncSnow(mode: string) {
  const density = mode === 'soft' ? 0.55 : mode === 'heavy' ? 1.75 : 1
  if (get(weather).density !== density)
    weather.update(last => ({ ...last, density }))
  visibility()
}

export function watchSnow(layer: HTMLDivElement, density: number) {
  const redraw = () => resize(layer, density)
  const observer = new ResizeObserver(redraw)
  observer.observe(layer)
  redraw()
  return () => {
    observer.disconnect()
    delete layer.dataset.paint
    for (const canvas of layer.querySelectorAll('canvas')) canvas.width = canvas.height = 0
  }
}

// Paint each depth once. The compositor scrolls two identical halves, so the loop
// is seamless and idle snowfall needs no JS frame callbacks or layout queries.
const random = (a: number, b: number) => a + Math.random() * (b - a)

function paint(canvas: HTMLCanvasElement, width: number, height: number, count: number, color: string, near: boolean) {
  // Bound both textures together to ~8 MiB even on high-DPI monitors.
  const scale = Math.min(devicePixelRatio, 1.25, Math.sqrt(500000 / (width * height)))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale)) * 2
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.scale(canvas.width / width, canvas.height / (2 * height))
  ctx.fillStyle = ctx.strokeStyle = color
  const speed = near ? 39 : 19
  canvas.style.animationDuration = height / speed + 's'
  for (let i = 0; i < count; i++) {
    const x = Math.random() * width
    const y = Math.random() * height
    const size = near ? random(1.6, 2.8) : random(0.75, 1.6)
    const crystal = near && Math.random() < 0.26
    const angle = Math.random() * Math.PI
    ctx.globalAlpha = near ? random(0.66, 0.92) : random(0.4, 0.72)
    for (const top of [y - height, y, y + height, y + 2 * height]) {
      if (top < -8 || top > 2 * height + 8) continue
      ctx.beginPath()
      if (crystal) {
        ctx.save()
        ctx.translate(x, top)
        ctx.rotate(angle)
        ctx.scale(size / 2.2, size / 2.2)
        for (let arm = 0; arm < 6; arm++) {
          ctx.moveTo(0, 0)
          ctx.lineTo(0, 5)
          ctx.moveTo(-1.5, 3.8)
          ctx.lineTo(0, 2.4)
          ctx.lineTo(1.5, 3.8)
          ctx.rotate(Math.PI / 3)
        }
        ctx.stroke()
        ctx.restore()
      } else {
        ctx.arc(x, top, size, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
}

function resize(layer: HTMLDivElement, density: number) {
  const width = layer.clientWidth + 32, height = layer.clientHeight
  if (width <= 32 || !height) return
  const color = document.body.classList.contains('light') && layer.parentElement?.tagName === 'ASIDE'
    ? '#4b83ad' : '#f1faff'
  const key = [width, height, density, color, devicePixelRatio].join('/')
  if (layer.dataset.paint === key) return
  layer.dataset.paint = key
  const count = Math.min(420, Math.ceil((18 + width * height / 3600) * density))
  const near = Math.ceil(count * 0.31)
  paint(layer.firstElementChild as HTMLCanvasElement, width, height, count - near, color, false)
  paint(layer.lastElementChild as HTMLCanvasElement, width, height, near, color, true)
}
