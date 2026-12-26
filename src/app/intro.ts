import { launcherName } from '../domain/identity.ts'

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
  let deadline: ReturnType<typeof setTimeout> | undefined
  let done = false
  function end() {
    if (done) return
    done = true
    clearTimeout(deadline)
    veil.hidden = true
    delete veil.dataset.active
    document.removeEventListener('keydown', skip, true)
    veil.onclick = null
    for (const a of animations) a.cancel()
    scene.replaceChildren()
  }
  function skip(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      end()
    } else if (['Escape', 'Enter', ' '].includes(e.key)) {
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
    const numeral = imageLayer('star', 'numeral')
    const initials = imageLayer('letters' + suffix, 'initials')
    const word = imageLayer('letters' + suffix, 'word')
    deadline = setTimeout(end, 850)
    await Promise.allSettled([numeral.decode(), initials.decode(), word.decode(), brand.decode()])
    if (done) return
    const layers = numeral.naturalWidth && initials.naturalWidth && word.naturalWidth
    if (layers) {
      scene.append(numeral, initials, word)
      run(numeral, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'scale(1)' }], 160)
      const reveal = [{ opacity: 0, transform: 'translateX(-1%)' }, { opacity: 1, transform: 'none' }]
      run(initials, reveal, 160, 120)
      run(word, reveal, 160, 220)
    } else {
      const full = imageLayer('logo' + suffix)
      await full.decode().catch(() => {})
      if (done) return
      scene.append(full.naturalWidth ? full : launcherName)
    }
    const dest = (brand.hidden ? $('fallback') : brand).getBoundingClientRect()
    const src = scene.getBoundingClientRect()
    if (dest.width && src.width) {
      const dx = dest.left + dest.width / 2 - src.left - src.width / 2
      const dy = dest.top + dest.height / 2 - src.top - src.height / 2
      const dock = 'translate(' + dx + 'px,' + dy + 'px) scale(' + dest.width / src.width + ')'
      const center = 'translate(0%,0%) scale(1)'
      if (!layers) run(scene, [{ opacity: 0 }, { opacity: 1 }], 260)
      run(curtain, [{ opacity: 1 }, { opacity: 0 }], 210, 460, 'ease-in-out')
      await run(
        scene,
        [
          { offset: 0, transform: layers ? 'translate(42.6%,0%) scale(1)' : center },
          { offset: 0.12, transform: layers ? 'translate(42.6%,0%) scale(1)' : center, easing: glide },
          { offset: 0.54, transform: center },
          { offset: 0.66, transform: center, easing: glide },
          { offset: 1, transform: dock },
        ],
        680,
        0,
        'linear',
      ).finished
    } else {
      await run(veil, [{ opacity: 1 }, { opacity: 0 }], 160, 420).finished
    }
  } catch (error) {
    if (!done) console.warn('Intro unavailable', error)
  } finally {
    end()
  }
}
