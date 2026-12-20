import { runtime } from './runtime.js'
const $ = (id) => document.getElementById(id)
/** @type {HTMLDialogElement} */
let dialog
/** @type {HTMLElement} */
let content
/** @type {HTMLImageElement} */
let brand
// Shell components can be imported before Svelte mounts the window.
export function bindDom() {
  dialog = document.querySelector('dialog')
  content = $('content')
  brand = $('brand')
}
function toast(text) {
  runtime?.notify(text)
}
// Opening animation, tray and modal state are observable. Do not poll every
// half second while the launcher is hidden or the user is reading a dialog.
export function whenWindowReady(show) {
  function ready() {
    return $('intro').hidden && !dialog.open && !document.body.classList.contains('asleep')
  }
  if (ready()) return show()
  const observer = new MutationObserver(() => {
    if (!ready()) return
    observer.disconnect()
    show()
  })
  observer.observe($('intro'), { attributes: true, attributeFilter: ['hidden'] })
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
}

function popup(title, items) {
  $('title').textContent = title
  $('body').replaceChildren(...items)
  dialog.showModal()
}

export { $, brand, content, dialog, popup, toast }
