import { writable, get } from 'svelte/store'
import { flushSync } from 'svelte'

interface Weather {
  active: boolean
  density: number
  light: boolean
  playing: boolean
  still: boolean
}
export const weather = writable<Weather>({ active: false, density: 1, light: false, playing: false, still: false })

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

export function watchSnow(layer: HTMLDivElement) {
  let current: Weather | undefined
  let width = layer.clientWidth, height = layer.clientHeight
  const redraw = () => {
    if (current && width && height) resize(layer, width, height, current)
  }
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
  return {
    update(next: Weather) {
      if (!next.active) return
      // Only the sidebar has a palette-dependent snow colour.
      if (current && current.still === next.still && current.playing === next.playing &&
          current.density === next.density && layer.parentElement?.tagName !== 'ASIDE') return
      current = next
      clearTimeout(timer)
      redraw()
    },
    destroy() {
      current = undefined
      clearTimeout(timer)
      observer.disconnect()
    },
  }
}

const random = (a: number, b: number) => a + Math.random() * (b - a)

// Resizing even to the same dimensions discards the browser's backing store.
function surface(canvas: HTMLCanvasElement, width: number, height: number, scale: number, speed: number, color: string) {
  const repeats = speed ? 2 : 1
  const w = Math.max(1, Math.floor(width * scale))
  const h = Math.max(1, Math.floor(height * scale)) * repeats
  const reuse = canvas.width === w && canvas.height === h
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  if (reuse) {
    ctx.resetTransform()
    ctx.clearRect(0, 0, w, h)
  }
  const sx = w / width, sy = h / (repeats * height)
  ctx.setTransform(sx, 0, 0, sy, 0, 0)
  ctx.fillStyle = ctx.strokeStyle = color
  canvas.style.animationDuration = speed ? height / speed + 's' : ''
  return { ctx, width, height, sx, sy, repeats }
}

type Surface = NonNullable<ReturnType<typeof surface>>

function paint({ ctx, width, height, sx, sy, repeats }: Surface, count: number, near: boolean) {
  const canvas = ctx.canvas
  for (let i = 0; i < count; i++) {
    // On wide screens fine dots may fall entirely between texels. Give a few
    // distant flakes a bright centre while keeping the rest soft and diffuse.
    const bright = !near && i % 8 === 0
    // Keep at least one highlight inside the opaque part of a static mask,
    // even on the smallest sidebar with light snowfall.
    const span = bright && i === 0 && repeats === 1 ? 0.25 : 1
    const x = bright ? (Math.floor(Math.random() * canvas.width * span) + 0.5) / sx : Math.random() * width
    const y = bright ? (Math.floor(Math.random() * canvas.height * span / repeats) + 0.5) / sy : Math.random() * height
    const size = near ? random(1.6, 2.8) : bright ? Math.max(1.45, 0.75 / Math.min(sx, sy)) : random(0.75, 1.6)
    const crystal = near && Math.random() < 0.26
    const angle = crystal ? Math.random() * Math.PI : 0
    ctx.globalAlpha = near ? random(0.66, 0.92) : bright ? 0.72 : random(0.4, 0.72)
    for (let copy = repeats === 1 ? 0 : -1; copy <= (repeats === 1 ? 0 : 2); copy++) {
      const top = y + copy * height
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

// Match the fixed CSS masks in desktop.css. A static surface needs the fade
// only once, with no separate mask layer composited over the banner.
function mask({ ctx, width, height }: Surface, sidebar: boolean) {
  const angle = (sidebar ? 180 : 165) * Math.PI / 180
  const x = Math.sin(angle), y = -Math.cos(angle)
  const half = (width * x + height * y) / 2
  const gradient = ctx.createLinearGradient(
    width / 2 - x * half, height / 2 - y * half, width / 2 + x * half, height / 2 + y * half,
  )
  gradient.addColorStop(sidebar ? 0.25 : 0.34, '#000')
  gradient.addColorStop(sidebar ? 0.7 : 0.63, sidebar ? '#0007' : '#000a')
  gradient.addColorStop(sidebar ? 1 : 0.89, 'transparent')
  ctx.save()
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}

function resize(layer: HTMLDivElement, available: number, height: number, { density, playing, light, still }: Weather) {
  const width = still ? available : available + 32
  const sidebar = layer.parentElement?.tagName === 'ASIDE'
  const color = light && sidebar ? '#4b83ad' : '#f1faff'
  // Per half of the scrolling texture. Reserve more pixels for the crystal strokes.
  const farScale = Math.min(devicePixelRatio, playing ? 0.5 : 0.7, Math.sqrt((playing ? 64_000 : 96_000) / (width * height)))
  const nearScale = Math.min(devicePixelRatio, playing ? 0.85 : 1.25, Math.sqrt((playing ? 144_000 : 256_000) / (width * height)))
  const count = Math.min(playing ? 220 : 420, Math.ceil((18 + width * height / 3600) * density * (playing ? 0.72 : 1)))
  const near = Math.ceil(count * 0.31)
  const front = surface(layer.lastElementChild as HTMLCanvasElement, width, height, nearScale, still ? 0 : 39, color)
  if (!front) return
  // Only moving layers need independent scroll speeds and two seamless halves.
  const back = still ? front : surface(layer.firstElementChild as HTMLCanvasElement, width, height, farScale, 19, color)
  if (back) paint(back, count - near, false)
  paint(front, near, true)
  if (still && (sidebar || layer.parentElement?.classList.contains('headline'))) mask(front, sidebar)
}
