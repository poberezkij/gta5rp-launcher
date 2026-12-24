// After a discrete action the new view can settle quickly. While typing,
// scrolling or moving the pointer retain the longer idle timeout. Keep
// one timer and bound how often WebView2 can evict recently used pages.
const FIRST_IDLE_MS = 2000
const QUIET_MS = 6000
const SETTLED_MS = 550
const MIN_INTERVAL_MS = 4000

export function watchActivity(target: EventTarget, notify: (idle: boolean) => void) {
  let deadline = performance.now() + FIRST_IDLE_MS
  let nextAllowed = 0
  let idle = false
  let timeout = setTimeout(check, FIRST_IDLE_MS)
  const events = ['pointermove', 'pointerdown', 'click', 'keydown', 'wheel', 'input', 'focus']

  function check() {
    const now = performance.now()
    if (deadline > now) {
      timeout = setTimeout(check, deadline - now)
      return
    }
    idle = true
    nextAllowed = now + MIN_INTERVAL_MS
    notify(true)
  }

  function active(event: Event) {
    const now = performance.now()
    const next = event.type === 'click' ? Math.max(nextAllowed, now + SETTLED_MS) : now + QUIET_MS
    if (idle || next < deadline) {
      clearTimeout(timeout)
      timeout = setTimeout(check, next - now)
    }
    deadline = next
    if (idle) {
      idle = false
      notify(false)
    }
  }

  const options = { passive: true, capture: true }
  for (const name of events) target.addEventListener(name, active, options)
  return () => {
    clearTimeout(timeout)
    for (const name of events) target.removeEventListener(name, active, options)
  }
}
