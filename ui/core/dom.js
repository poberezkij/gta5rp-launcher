import { icon } from './glyph.js'
import { runtime } from './runtime.js'
function segments(values, active, select) {
  const group = node('div', '', 'segments')
  group.setAttribute('role', 'group')
  group.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const buttons = [...group.querySelectorAll('button:enabled')]
    const i = buttons.indexOf(e.target)
    if (i < 0) return
    const next = { ArrowRight: (i + 1) % buttons.length, ArrowLeft: (i + buttons.length - 1) % buttons.length,
      Home: 0, End: buttons.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    buttons[next].focus()
  }
  for (const [id, label] of Object.entries(values)) {
    const option = button(label, () => {
      select(id)
      for (const el of group.children) el.setAttribute('aria-pressed',String(el.classList.contains('chosen')))
    }, id === active ? 'chosen' : '')
    option.setAttribute('aria-pressed',String(id === active))
    group.append(option)
  }
  return group
}
const $ = (id) => document.getElementById(id)
const dialog = document.querySelector('dialog')
function node(tag, text = '', cls = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}
function button(label, fn, cls) {
  const arrow = typeof label === 'string' && label.match(/\s+([↗›])$/)
  const b = node('button', arrow ? label.slice(0, arrow.index) : label, cls)
  if (arrow) b.append(icon(arrow[1] === '↗' ? 'arrow-up-right' : 'chevron-right'))
  b.onclick = fn
  return b
}
function toast(text) {
  runtime?.notify(text)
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
