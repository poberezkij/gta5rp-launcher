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
function popup(title, items) {
  $('title').textContent = title
  $('body').replaceChildren(...items)
  dialog.showModal()
}

export { $, brand, content, dialog, popup, toast }
