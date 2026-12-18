import { glyphs } from '../icons.js'

function icon(name) {
  const el = document.createElement('i')
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    glyphs[name] +
    '</svg>'
  return el
}
function segments(values, active, select) {
  const group = node('div', '', 'segments')
  for (const [id, label] of Object.entries(values))
    group.append(button(label, () => select(id), id === active ? 'chosen' : ''))
  return group
}
const $ = (id) => document.getElementById(id)
const dialog = document.querySelector('dialog')
const out = document.querySelector('output')
let timer
function node(tag, text = '', cls = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}
function button(label, fn, cls) {
  const b = node('button', label, cls)
  b.onclick = fn
  return b
}
function toast(text) {
  clearTimeout(timer)
  out.textContent = text
  out.hidden = false
  timer = setTimeout(() => (out.hidden = true), 4500)
}
function popup(title, items) {
  $('title').textContent = title
  $('body').replaceChildren(...items)
  dialog.showModal()
}
const content = $('content')
function heading(title, action, fn) {
  const line = node('div', '', 'line')
  line.append(node('h2', title), button(action, fn))
  return line
}
const brand = $('brand')

export { $, brand, button, content, dialog, heading, icon, node, popup, segments, toast }
