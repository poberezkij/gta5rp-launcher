// The last input timestamp stays in this window. Only a state change goes
// to Rust. Pointer movement never restarts a timer on every frame.
const QUIET_MS = 6000

export function watchActivity(target: EventTarget, notify: (idle: boolean) => void) {
  let last = performance.now()
  let idle = false
  let timeout = setTimeout(check, QUIET_MS)
  const events = ['pointermove', 'pointerdown', 'click', 'keydown', 'wheel', 'input', 'focus']

  function check() {
    const remaining = QUIET_MS - (performance.now() - last)
    if (remaining > 0) {
      timeout = setTimeout(check, remaining)
      return
    }
    idle = true
    notify(true)
  }

  function active() {
    last = performance.now()
    if (!idle) return
    idle = false
    notify(false)
    timeout = setTimeout(check, QUIET_MS)
  }

  const options = { passive: true, capture: true }
  for (const name of events) target.addEventListener(name, active, options)
  return () => {
    clearTimeout(timeout)
    for (const name of events) target.removeEventListener(name, active, options)
  }
}
