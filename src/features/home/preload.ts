import { bannerOrder } from '../../domain/feed.ts'

// The automatic rotation is 11 seconds. Prepare just its destination, leaving
// three seconds to load the article and decode the image before the slide.
export function prepareBanners(
  count: number, current: number, request: (slot: number | undefined) => void,
) {
  let timer: ReturnType<typeof setTimeout>
  let observer: MutationObserver | undefined
  let prepared = false
  const paused = () => document.hidden || document.body.matches('.playing,.asleep,.backgrounded,.unfocused')

  function stop() {
    clearTimeout(timer)
    observer?.disconnect()
    observer = undefined
    document.removeEventListener('visibilitychange', update)
  }
  function update() {
    clearTimeout(timer)
    if (paused()) {
      // A game can begin after the preload. Leave the current card intact.
      if (prepared && document.body.matches('.playing')) {
        prepared = false
        request(undefined)
      }
    } else if (!prepared) timer = setTimeout(prepare, 180)
  }
  function prepare() {
    if (paused()) return
    const next = bannerOrder(count, current)[1]
    if (next !== undefined) {
      prepared = true
      request(next)
    }
  }
  timer = setTimeout(() => {
    observer = new MutationObserver(update)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    document.addEventListener('visibilitychange', update)
    prepare()
  }, 8000)
  return stop
}
