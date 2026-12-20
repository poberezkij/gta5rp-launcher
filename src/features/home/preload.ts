import { bannerOrder } from '../../domain/feed.ts'

// The automatic rotation is 11 seconds. Prepare just its destination, leaving
// three seconds to load the article and decode the image before the slide.
export function prepareBanners(
  count: number, current: number, request: (slot: number) => void,
) {
  let timer: ReturnType<typeof setTimeout>
  let observer: MutationObserver | undefined
  const paused = () => document.hidden || document.body.matches('.playing,.asleep,.backgrounded,.unfocused')

  function stop() {
    clearTimeout(timer)
    observer?.disconnect()
    observer = undefined
    document.removeEventListener('visibilitychange', resume)
  }
  function resume() {
    if (paused()) return
    stop()
    timer = setTimeout(prepare, 180)
  }
  function prepare() {
    if (paused()) {
      observer ??= new MutationObserver(resume)
      observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
      document.addEventListener('visibilitychange', resume)
      return
    }
    const next = bannerOrder(count, current)[1]
    if (next !== undefined) request(next)
  }
  timer = setTimeout(prepare, 8000)
  return stop
}
