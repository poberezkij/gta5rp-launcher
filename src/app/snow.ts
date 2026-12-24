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
const highContrast = matchMedia('(forced-colors: active)')

function visibility() { refresh() }

function refresh(nextDensity?: number) {
  const active = !document.hidden && !highContrast.matches &&
    document.body.matches('.winter:not(.asleep,.backgrounded,.playing.unfocused)')
  const light = document.body.classList.contains('light')
  const last = get(weather)
  const playing = document.body.classList.contains('playing')
  // Keep the winter scene when the launcher has focus during a game, but
  // leave the GPU to GTA V. Behind the game no snow surfaces are retained.
  const still = playing || document.body.classList.contains('still')
  const density = nextDensity ?? last.density
  if (active !== last.active || light !== last.light || playing !== last.playing || still !== last.still || density !== last.density)
    flushSync(() => weather.set({ active, light, density, playing, still }))
}

export function observeWeather() {
  const observer = new MutationObserver(visibility)
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  document.addEventListener('visibilitychange', visibility)
  highContrast.addEventListener('change', visibility)
  return () => {
    observer.disconnect()
    document.removeEventListener('visibilitychange', visibility)
    highContrast.removeEventListener('change', visibility)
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
      // Only the moving mask is cropped. Switching to a still scene changes
      // the layer height before ResizeObserver delivers the next frame.
      if (current && current.still !== next.still) {
        width = layer.clientWidth
        height = layer.clientHeight
      }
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
  // Offset the lit edge on small flakes. The closest ones are out of focus,
  // with a broad, faint rim like a lens catching light.
  const flake = ctx.createRadialGradient(-0.15, -0.08, 0, 0, 0, 1)
  flake.addColorStop(0, color)
  flake.addColorStop(0.32, color + 'f2')
  flake.addColorStop(0.56, color + '86')
  flake.addColorStop(1, color + '00')
  const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  haze.addColorStop(0, color)
  haze.addColorStop(0.32, color + 'b0')
  haze.addColorStop(0.52, color + '8a')
  haze.addColorStop(0.60, color + '99')
  haze.addColorStop(0.76, color + '30')
  haze.addColorStop(1, color + '00')
  const width = ctx.canvas.width, height = ctx.canvas.height / repeats
  const texel = 1 / Math.min(sx, sy)
  ctx.save()
  if (repeats === 2) {
    ctx.resetTransform()
    ctx.beginPath()
    ctx.rect(0, 0, width, height)
    ctx.clip()
  }
  for (let i = 0; i < count; i++) {
    // Align scattered glints to texel centres, even on a downscaled surface.
    // Keep one above the fade on the smallest stationary sidebar.
    const glint = !near && i % 8 === 0
    const span = glint && i === 0 && repeats === 1 ? 0.08 : 1
    const x = glint ? Math.floor(Math.random() * width) + 0.5 : Math.random() * width
    const y = glint ? Math.floor(Math.random() * height * span) + 0.5 : Math.random() * height
    const diffuse = near && i % 5 === 1
    const sparkle = near && i % 7 === 0 && !diffuse
    const size = diffuse ? random(9, 21) : near ? random(3.4, 6.4) : random(1.6, 3.3)
    const radius = Math.max(size, texel * (glint ? 1.4 : 0.9))
    const aspect = diffuse ? random(0.85, 1) : random(0.62, 1)
    const angle = sparkle ? random(-0.45, 0.45) : Math.random() * Math.PI
    const cos = Math.cos(angle) * radius, sin = Math.sin(angle) * radius
    ctx.fillStyle = diffuse ? haze : flake
    ctx.globalAlpha = diffuse ? random(0.17, 0.38) : near || glint ? random(0.8, 1) : random(0.53, 0.94)
    // Include the longest ray when drawing across the wrap seam.
    const extent = radius * sy * (sparkle ? 3 : 1)
    for (let copy = 1 - repeats; copy < repeats; copy++) {
      const top = y + copy * height
      if (top < -extent || top > height + extent) continue
      ctx.setTransform(cos * sx, sin * sy, -sin * sx * aspect, cos * sy * aspect, x, top)
      ctx.fillRect(-1, -1, 2, 2)
      if (sparkle) {
        ctx.save()
        ctx.globalAlpha *= 0.7
        ctx.scale(0.22, 3)
        ctx.fillRect(-1, -1, 2, 2)
        ctx.restore()
        ctx.scale(2.4, 0.22)
        ctx.fillRect(-1, -1, 2, 2)
      }
    }
  }
  ctx.restore()
  if (repeats === 2) {
    // Rasterizing subpixel flakes twice can change their opacity on wrap.
    ctx.save()
    ctx.resetTransform()
    ctx.drawImage(ctx.canvas, 0, 0, width, height, 0, height, width, height)
    ctx.restore()
  }
}

// Stops are relative to the full card, before cropping the moving layer
// in desktop.css. A static surface needs the fade
// only once, with no separate mask layer composited over the banner.
function mask({ ctx, width, height }: Surface, sidebar: boolean) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height)
  gradient.addColorStop(sidebar ? 0.06 : 0.30, '#000')
  gradient.addColorStop(sidebar ? 0.3 : 0.43, sidebar ? '#0004' : '#000b')
  gradient.addColorStop(sidebar ? 0.64 : 0.57, '#0001')
  gradient.addColorStop(sidebar ? 0.76 : 0.64, 'transparent')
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
  const farScale = Math.min(devicePixelRatio, 0.7, Math.sqrt(96_000 / (width * height)))
  const nearScale = Math.min(devicePixelRatio, playing ? 0.85 : 1.25, Math.sqrt((playing ? 144_000 : 256_000) / (width * height)))
  const count = Math.min(playing ? 220 : 420, Math.ceil((22 + width * height / 1880) * density * (playing ? 0.48 : 1)))
  const near = Math.ceil(count * 0.31)
  const [first, second] = layer.querySelectorAll('canvas')
  if (!first || (!still && !second)) return
  const front = surface(second ?? first, width, height, nearScale, still ? 0 : 42, color)
  if (!front) return
  layer.style.setProperty('--flight', (height + 24) / 58 + 's')
  // Only moving layers need independent scroll speeds and two seamless halves.
  const back = still ? front : surface(first, width, height, farScale, 17, color)
  if (back) paint(back, count - near, false)
  paint(front, near, true)
  if (still && (sidebar || layer.parentElement?.classList.contains('bannerPage'))) mask(front, sidebar)
}
