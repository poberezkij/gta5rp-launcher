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
  canvas.style.setProperty('--fall-time', speed ? height / speed + 's' : '')
  return { ctx, color, width, height, sx, sy, repeats }
}

type Surface = NonNullable<ReturnType<typeof surface>>

function paint({ ctx, color, sx, sy, repeats }: Surface, count: number, near: boolean) {
  // Reuse two soft brushes for the entire texture. A slightly off-centre
  // highlight follows each flake's tilt. The largest flakes are out of focus.
  const flake = ctx.createRadialGradient(-0.15, -0.08, 0, 0, 0, 1)
  flake.addColorStop(0, color)
  flake.addColorStop(0.25, color + 'd9')
  flake.addColorStop(0.55, color + '54')
  flake.addColorStop(1, color + '00')
  const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  haze.addColorStop(0, color)
  haze.addColorStop(0.42, color + '99')
  haze.addColorStop(0.74, color + '28')
  haze.addColorStop(1, color + '00')
  const width = ctx.canvas.width, height = ctx.canvas.height / repeats
  const texel = 1 / Math.min(sx, sy)
  ctx.save()
  for (let i = 0; i < count; i++) {
    // Align scattered glints to texel centres, even on a downscaled surface.
    // Keep one above the fade on the smallest stationary sidebar.
    const glint = !near && i % 8 === 0
    const span = glint && i === 0 && repeats === 1 ? 0.08 : 1
    const x = glint ? Math.floor(Math.random() * width) + 0.5 : Math.random() * width
    const y = glint ? Math.floor(Math.random() * height * span) + 0.5 : Math.random() * height
    const diffuse = near && Math.random() < 0.24
    const size = diffuse ? random(7, 12) : near ? random(3.2, 5.8) : random(1.8, 3.4)
    const radius = Math.max(size, texel * (glint ? 1.4 : 0.9))
    const aspect = diffuse ? random(0.85, 1) : random(0.62, 1)
    const angle = Math.random() * Math.PI
    const cos = Math.cos(angle) * radius, sin = Math.sin(angle) * radius
    ctx.fillStyle = diffuse ? haze : flake
    ctx.globalAlpha = diffuse ? random(0.26, 0.5) : near || glint ? random(0.78, 1) : random(0.46, 0.83)
    // Shift by whole rows so both halves and the edges match on wrap.
    for (let copy = repeats === 1 ? 0 : -1; copy <= (repeats === 1 ? 0 : 2); copy++) {
      const top = y + copy * height
      if (top < -radius * sy || top > ctx.canvas.height + radius * sy) continue
      ctx.setTransform(cos * sx, sin * sy, -sin * sx * aspect, cos * sy * aspect, x, top)
      ctx.fillRect(-1, -1, 2, 2)
    }
  }
  ctx.restore()
}

// Match the fixed CSS masks in desktop.css. A static surface needs the fade
// only once, with no separate mask layer composited over the banner.
function mask({ ctx, width, height }: Surface, sidebar: boolean) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height)
  gradient.addColorStop(sidebar ? 0.06 : 0.26, '#000')
  gradient.addColorStop(sidebar ? 0.3 : 0.44, sidebar ? '#0004' : '#0009')
  gradient.addColorStop(sidebar ? 0.64 : 0.58, '#0001')
  gradient.addColorStop(sidebar ? 0.76 : 0.68, 'transparent')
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
  // Per half of the scrolling texture. Reserve more detail for the foreground.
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
