import { runtime } from './runtime.ts'
// Persistent shell nodes are mounted before bindDom. A page-specific
// lookup can be absent while the corresponding screen is unmounted.
function $(id: 'intro' | 'title' | 'body' | 'status' | 'refresh' | 'updateNow' | 'content'): HTMLElement
function $(id: string): HTMLElement | null
function $(id: string) {
  return document.getElementById(id)
}
let dialog: HTMLDialogElement
let content: HTMLElement
let brand: HTMLImageElement
// Shell components can be imported before Svelte mounts the window.
export function bindDom() {
  const modal = document.querySelector('dialog')
  const logo = $('brand')
  if (!modal || !logo) throw Error('Не удалось подготовить окно лаунчера')
  dialog = modal
  content = $('content')
  brand = logo as HTMLImageElement
}
function toast(text: string) {
  runtime?.notify(text)
}
// Opening animation, tray and modal state are observable. Do not poll every
// half second while the launcher is hidden or the user is reading a dialog.
export function whenWindowReady(show: () => void) {
  function ready() {
    return $('intro').hidden && !document.querySelector('dialog[open]') && !document.body.classList.contains('asleep')
  }
  if (ready()) return show()
  function check() {
    if (!ready()) return
    observer.disconnect()
    document.removeEventListener('close', check, true)
    show()
  }
  const observer = new MutationObserver(check)
  document.addEventListener('close', check, true)
  observer.observe($('intro'), { attributes: true, attributeFilter: ['hidden'] })
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
}

function popup(title: string, items: (Node | string)[]) {
  $('title').textContent = title
  $('body').replaceChildren(...items)
  dialog.showModal()
}

export { $, brand, content, dialog, popup, toast }
