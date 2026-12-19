import { runtime } from './runtime.js'
const $ = (id) => document.getElementById(id)
let dialog, content, brand
// Shell components can be imported before Svelte mounts the window.
export function bindDom() {
  dialog = document.querySelector('dialog')
  content = $('content')
  brand = $('brand')
}
bindDom()
function toast(text) {
  runtime?.notify(text)
}
function popup(title, items) {
  $('title').textContent = title
  $('body').replaceChildren(...items)
  dialog.showModal()
}

export { $, brand, content, dialog, popup, toast }
