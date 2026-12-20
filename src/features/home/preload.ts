import { bannerOrder } from '../../../ui/domain/feed.ts'

// Start the active banner immediately. Stagger the rest so a quick visit doesn't
// compete with the first image or start several full-size decodes at once.
export function prepareBanners(
  count: number, current: () => number, prepared: Set<number>, request?: (index: number) => void,
) {
  let timer: ReturnType<typeof setTimeout>
  const observer = new MutationObserver(resume)
  const paused = () => document.hidden || document.body.matches('.playing,.asleep,.backgrounded,.unfocused')

  function stop() {
    clearTimeout(timer)
    observer.disconnect()
    document.removeEventListener('visibilitychange', resume)
  }
  function resume() {
    if (paused()) return
    stop()
    timer = setTimeout(prepare, 180)
  }
  function prepare() {
    if (paused()) {
      observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
      document.addEventListener('visibilitychange', resume)
      return
    }
    const selected = current()
    const pending = bannerOrder(count, selected).filter(i => i !== selected && !prepared.has(i))
    if (pending[0] !== undefined) {
      prepared.add(pending[0])
      request?.(pending[0])
    }
    if (pending.length > 1) timer = setTimeout(prepare, 180)
  }
  timer = setTimeout(prepare, 1200)
  return stop
}
