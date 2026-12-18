// Snow lives only inside decorative regions. Redraw at most 30 times per second.
let frame = 0
let layers = []
let initialized = false
const random = (a, b) => a + Math.random() * (b - a)
function layer(host) {
  const canvas = document.createElement('canvas')
  canvas.className = 'snow'
  canvas.setAttribute('aria-hidden', 'true')
  host.append(canvas)
  const ctx = canvas.getContext('2d')
  let particles = []
  let previous = 0
  function draw(now) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (
      !w ||
      !h ||
      canvas.getBoundingClientRect().top > innerHeight ||
      canvas.getBoundingClientRect().bottom < 0
    )
      return
    const scale = Math.min(devicePixelRatio, 1.5)
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale)
      canvas.height = Math.round(h * scale)
      ctx.scale(scale, scale)
      particles = []
    }
    const density = { soft: 0.55, normal: 1, heavy: 1.75 }[localStorage.snowDensity] || 1
    const count = Math.min(290, Math.ceil((12 + (w * h) / 4600) * density))
    while (particles.length < count) {
      const z = Math.random() ** 2
      particles.push({
        x: random(0, w),
        y: random(0, h),
        phase: random(0, 6.28),
        z,
        speed: random(11, 21) + z * 34,
        r: 0.55 + z * 2.15,
        crystal: Math.random() < 0.065,
      })
    }
    const dt = Math.min((now - previous) / 1000, 0.07)
    previous = now
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = ctx.strokeStyle =
      document.body.classList.contains('light') && host.tagName === 'ASIDE' ? '#4b83ad' : '#f1faff'
    for (let i = 0; i < count; i++) {
      const p = particles[i]
      p.y += p.speed * dt
      p.x += dt * (7 + 11 * Math.sin(now / 2100 + p.phase) + 6 * Math.sin(now / 4100))
      if (p.y > h + 8) {
        p.y = -8
        p.x = random(0, w)
      }
      if (p.x > w + 8) p.x = -8
      if (p.x < -8) p.x = w + 8
      ctx.globalAlpha = 0.25 + 0.52 * p.z + 0.12 * Math.sin(p.phase + now / 1400)
      ctx.beginPath()
      if (p.crystal) {
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.phase + now / 3600)
        ctx.scale(0.65 + p.z * 0.65, 0.65 + p.z * 0.65)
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
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  return { canvas, draw }
}
export function syncSnow() {
  if (!initialized) {
    initialized = true
    document.addEventListener('visibilitychange', syncSnow)
    window.addEventListener('resize', syncSnow)
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', syncSnow)
    new MutationObserver(syncSnow).observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
    })
    new MutationObserver(syncSnow).observe(document.getElementById('content'), { childList: true })
  }
  cancelAnimationFrame(frame)
  const active = document.body.classList.contains('winter')
  const hosts = active ? [...document.querySelectorAll('aside,.headline,.winterSample')] : []
  for (const l of layers) if (!hosts.includes(l.canvas.parentElement)) l.canvas.remove()
  layers = hosts.map((host) => layers.find((l) => l.canvas.parentElement === host) || layer(host))
  if (!active || document.hidden || document.body.classList.contains('asleep')) return
  const pause =
    document.body.classList.contains('playing') ||
    document.body.classList.contains('still') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  let last = -Infinity
  function tick(now) {
    if (now - last >= 32) {
      for (const l of layers) l.draw(now)
      last = now
    }
    if (!pause) frame = requestAnimationFrame(tick)
  }
  tick(performance.now())
}
