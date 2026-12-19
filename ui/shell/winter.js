import { appStorage as localStorage } from '../core/storage.js'
// Paint each depth once. The compositor scrolls two identical halves, so the loop
// is seamless and idle snowfall needs no JS frame callbacks or layout queries.
const layers = new Map()
let observer
const random = (a, b) => a + Math.random() * (b - a)

function paint(canvas, width, height, count, color, near) {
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

function resize(layer) {
  const width = layer.clientWidth + 32, height = layer.clientHeight
  if (width <= 32 || !height) return
  const density = { soft: 0.55, normal: 1, heavy: 1.75 }[localStorage.snowDensity] || 1
  const color = document.body.classList.contains('light') && layer.parentElement.tagName === 'ASIDE'
    ? '#4b83ad' : '#f1faff'
  const key = [width, height, density, color, devicePixelRatio].join('/')
  if (layer.dataset.paint === key) return
  layer.dataset.paint = key
  const count = Math.min(420, Math.ceil((18 + width * height / 3600) * density))
  const near = Math.ceil(count * 0.31)
  paint(layer.firstChild, width, height, count - near, color, false)
  paint(layer.lastChild, width, height, near, color, true)
}

export function syncSnow() {
  if (!observer) {
    observer = new ResizeObserver(entries => {
      for (const { target } of entries) if (target.isConnected) resize(target)
    })
    new MutationObserver(syncSnow).observe(document.body, { attributes: true, attributeFilter: ['class'] })
    new MutationObserver(syncSnow).observe(document.getElementById('content'), { childList: true })
  }
  // GTA can stay open while the player uses the launcher. Only hidden windows
  // release their textures. CSS pauses the animation when focus moves away.
  const active = document.body.matches('.winter:not(.asleep,.backgrounded)') && !document.hidden
  const hosts = active ? [...document.querySelectorAll('aside,.headline,.settingsPane:not([hidden]) .winterSample:not([hidden])')] : []
  for (const [host, layer] of layers) {
    if (hosts.includes(host)) continue
    observer.unobserve(layer)
    for (const canvas of layer.children) canvas.width = canvas.height = 0
    layer.remove()
    layers.delete(host)
  }
  for (const host of hosts) {
    if (!layers.has(host)) {
      const layer = document.createElement('div')
      layer.className = 'snow'
      layer.setAttribute('aria-hidden', 'true')
      layer.append(document.createElement('canvas'), document.createElement('canvas'))
      host.append(layer)
      layers.set(host, layer)
      observer.observe(layer)
    }
    resize(layers.get(host))
  }
}
