import { readable } from 'svelte/store'

// One observer per visible screen, regardless of the number of images. Hiding
// to the tray releases sources immediately. A quick Alt+Tab should not restart
// every request, so allow a short grace period for ordinary minimisation.
export const mediaVisible = readable(false, set => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = false
  function hide() {
    timer = undefined
    active = false
    set(false)
  }
  function update() {
    const tray = document.body.classList.contains('asleep')
    if (!tray && !document.hidden && !document.body.classList.contains('backgrounded')) {
      clearTimeout(timer)
      timer = undefined
      active = true
      set(true)
    } else if (tray || !active) {
      clearTimeout(timer)
      hide()
    } else timer ??= setTimeout(hide, 1500)
  }
  const observer = new MutationObserver(update)
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  document.addEventListener('visibilitychange', update)
  update()
  return () => {
    clearTimeout(timer)
    observer.disconnect()
    document.removeEventListener('visibilitychange', update)
  }
})
