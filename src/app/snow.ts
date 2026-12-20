import { writable, get } from 'svelte/store'
import { flushSync } from 'svelte'

export const weather = writable({ active: false, density: 1, light: false, playing: false, still: false })

function visibility() { refresh() }

function refresh(nextDensity?: number) {
  const active = !document.hidden && document.body.matches('.winter:not(.asleep,.backgrounded,.playing.unfocused)')
  const light = document.body.classList.contains('light')
  const last = get(weather)
  const playing = document.body.classList.contains('playing')
  const still = document.body.classList.contains('still')
  const density = nextDensity ?? last.density
  if (active !== last.active || light !== last.light || playing !== last.playing || still !== last.still || density !== last.density)
    flushSync(() => weather.set({ active, light, density, playing, still }))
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
  refresh(density)
}

export function watchSnow(layer: HTMLDivElement, density: number) {
  const { playing, light, still } = get(weather)
  const canvases = layer.querySelectorAll('canvas')
  let width = layer.clientWidth, height = layer.clientHeight
  const redraw = () => resize(layer, width + 32, height, density, playing, light, still)
  let timer: ReturnType<typeof setTimeout>
  // CSS stretches the previous texture while dragging the window. Allocate
  // once the size settles, not twice per animation frame and per layer.
  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return
    const nextWidth = Math.round(entry.contentRect.width), nextHeight = Math.round(entry.contentRect.height)
    if (width === nextWidth && height === nextHeight) return
    const first = !width || !height
    width = nextWidth
    height = nextHeight
    clearTimeout(timer)
    if (first) redraw()
    else timer = setTimeout(redraw, 100)
  })
  observer.observe(layer)
  redraw()
  return () => {
    clearTimeout(timer)
    observer.disconnect()
    for (const canvas of canvases) canvas.width = canvas.height = 0
  }
}

// Paint each depth once. The compositor scrolls two identical halves, so the loop
// is seamless and idle snowfall needs no JS frame callbacks or layout queries.
const random = (a: number, b: number) => a + Math.random() * (b - a)

function paint(canvas: HTMLCanvasElement, width: number, height: number, count: number, color: string, near: boolean, scale: number, still: boolean) {
  const repeats = still ? 1 : 2
  canvas.width = Math.max(1, Math.floor(width * scale))
  canvas.height = Math.max(1, Math.floor(height * scale)) * repeats
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const sx = canvas.width / width, sy = canvas.height / (repeats * height)
  ctx.scale(sx, sy)
  ctx.fillStyle = ctx.strokeStyle = color
  const speed = near ? 39 : 19
  canvas.style.animationDuration = height / speed + 's'
  for (let i = 0; i < count; i++) {
    // On wide screens fine dots may fall entirely between texels. Give a few
    // distant flakes a bright centre while keeping the rest soft and diffuse.
    const bright = !near && i % 8 === 0
    const x = bright ? (Math.floor(Math.random() * canvas.width) + 0.5) / sx : Math.random() * width
    const y = bright ? (Math.floor(Math.random() * canvas.height / repeats) + 0.5) / sy : Math.random() * height
    const size = near ? random(1.6, 2.8) : bright ? Math.max(1.45, 0.75 / Math.min(sx, sy)) : random(0.75, 1.6)
    const crystal = near && Math.random() < 0.26
    const angle = Math.random() * Math.PI
    ctx.globalAlpha = near ? random(0.66, 0.92) : bright ? 0.72 : random(0.4, 0.72)
    for (const top of [y - height, y, y + height, y + 2 * height]) {
      if (top < -8 || top > repeats * height + 8) continue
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

function resize(layer: HTMLDivElement, width: number, height: number, density: number, playing: boolean, light: boolean, still: boolean) {
  if (width <= 32 || !height) return
  const color = light && layer.parentElement?.tagName === 'ASIDE'
    ? '#4b83ad' : '#f1faff'
  // Per half of the scrolling texture. Reserve more pixels for the crystal strokes.
  const farScale = Math.min(devicePixelRatio, playing ? 0.5 : 0.7, Math.sqrt((playing ? 64_000 : 96_000) / (width * height)))
  const nearScale = Math.min(devicePixelRatio, playing ? 0.85 : 1.25, Math.sqrt((playing ? 144_000 : 256_000) / (width * height)))
  const count = Math.min(playing ? 220 : 420, Math.ceil((18 + width * height / 3600) * density * (playing ? 0.72 : 1)))
  const near = Math.ceil(count * 0.31)
  paint(layer.firstElementChild as HTMLCanvasElement, width, height, count - near, color, false, farScale, still)
  paint(layer.lastElementChild as HTMLCanvasElement, width, height, near, color, true, nearScale, still)
}
