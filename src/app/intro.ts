const $ = (id: string) => document.getElementById(id)!

export async function opening(skipIntro: boolean) {
  const veil = $('intro'),
    scene = $('introLogo'),
    brand = $('brand') as HTMLImageElement
  if (veil.dataset.active) return
  if (skipIntro || document.body.classList.contains('still')) {
    veil.hidden = true
    return
  }
  const light = document.body.classList.contains('light')
  const curtain = veil.querySelector('.curtain')!
  const animations: Animation[] = []
  let done = false
  function end() {
    if (done) return
    done = true
    veil.hidden = true
    delete veil.dataset.active
    document.removeEventListener('keydown', skip, true)
    veil.onclick = null
    for (const a of animations) a.cancel()
    scene.replaceChildren()
  }
  function skip(e: KeyboardEvent) {
    if (['Escape', 'Enter', ' '].includes(e.key)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      end()
    }
  }
  veil.dataset.active = '1'
  veil.hidden = false
  veil.onclick = end
  document.addEventListener('keydown', skip, true)
  const soft = 'cubic-bezier(.22,.74,.18,1)'
  const glide = 'cubic-bezier(.65,0,.24,1)'
  function run(el: Element, frames: Keyframe[], duration: number, delay = 0, easing = soft) {
    const animation = el.animate(frames, { duration, delay, easing, fill: 'both' })
    animations.push(animation)
    return animation
  }
  function imageLayer(src: string, cls = '') {
    const img = new Image()
    img.className = cls
    img.alt = ''
    img.src = src + '.svg'
    return img
  }
  try {
    const suffix = light ? '-light' : ''
    const star = imageLayer('star', 'sweep star')
    const letters = imageLayer('letters' + suffix, 'sweep')
    const full = imageLayer('logo' + suffix)
    const loaded = await Promise.race([
      Promise.allSettled([star.decode(), letters.decode(), full.decode(), brand.decode()]),
      new Promise((resolve) => setTimeout(resolve, 450)),
    ])
    if (done) return
    const layers = loaded && star.naturalWidth && letters.naturalWidth
    if (layers) {
      scene.append(star, letters)
      // Keep the star centred during its entrance. Its two arcs lead the wordmark.
      run(
        star,
        [
          { opacity: 0, transform: 'translateY(4%) scale(.86)' },
          { opacity: 1, transform: 'none' },
        ],
        410,
        80,
      )
      run(star, [{ maskPosition: '76% 0%' }, { maskPosition: '0% 0%' }], 390, 160, glide)
      run(letters, [{ maskPosition: '90% 0%' }, { maskPosition: '0% 0%' }], 430, 330, glide)
      run(
        letters,
        [
          { opacity: 0, transform: 'translateX(-2%)' },
          { opacity: 1, transform: 'none' },
        ],
        320,
        350,
      )
    } else {
      scene.append(full.naturalWidth ? full : 'GTA5RP')
    }
    const dest = (brand.hidden ? $('fallback') : brand).getBoundingClientRect()
    const src = scene.getBoundingClientRect()
    if (dest.width && src.width) {
      const dx = dest.left + dest.width / 2 - src.left - src.width / 2
      const dy = dest.top + dest.height / 2 - src.top - src.height / 2
      const dock = 'translate(' + dx + 'px,' + dy + 'px) scale(' + dest.width / src.width + ')'
      const center = 'translate(0%,0%) scale(1)'
      if (!layers) run(scene, [{ opacity: 0 }, { opacity: 1 }], 400, 120)
      run(
        scene,
        [
          { offset: 0, transform: layers ? 'translate(33.25%,0%) scale(1)' : center, easing: glide },
          { offset: 0.21, transform: layers ? 'translate(33.25%,0%) scale(1)' : center, easing: glide },
          { offset: 0.56, transform: center },
          { offset: 0.77, transform: center, easing: glide },
          { offset: 1, transform: dock },
        ],
        1320,
        0,
        'linear',
      )
      run(curtain, [{ opacity: 1 }, { opacity: 0 }], 320, 1000, 'ease-in-out')
      await animations.at(-1)!.finished
    } else {
      await run(veil, [{ opacity: 1 }, { opacity: 0 }], 160, 420).finished
    }
  } catch (error) {
    if (!done) console.warn('Intro unavailable', error)
  } finally {
    end()
  }
}
