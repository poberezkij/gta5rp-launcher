import { post } from '../core/bridge.js'
import { $, button, icon, node } from '../core/dom.js'

export function bindCommunity() {
  for (const link of document.querySelectorAll('.social button')) {
    link.prepend(icon(link.dataset.go))
    link.append(icon('arrow-up-right'))
  }
  const trigger = $('community')
  const menu = node('div')
  menu.id = 'communityMenu'
  menu.hidden = true
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-labelledby', trigger.id)
  document.body.append(menu)
  trigger.setAttribute('aria-controls', menu.id)
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.setAttribute('aria-expanded', 'false')
  trigger.append(icon('chevron-up'))

  function position() {
    if (menu.hidden) return
    const box = trigger.getBoundingClientRect()
    menu.style.left = box.left + 'px'
    menu.style.bottom = innerHeight - box.top + 7 + 'px'
    menu.style.maxHeight = Math.max(0, box.top - 16) + 'px'
    menu.style.width = Math.max(202, box.width) + 'px'
  }
  function close(restore = false) {
    menu.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
    if (restore) trigger.focus({ preventScroll: true })
  }
  function open(last = false) {
    menu.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    position()
    const item = last ? menu.lastElementChild : menu.firstElementChild
    item.focus()
  }
  for (const [label, key] of [
    ['Форум', 'forum'],
    ['Вики', 'wiki'],
    ['Discord', 'discord'],
    ['Telegram', 'telegram'],
    ['ВКонтакте', 'vk'],
    ['YouTube', 'youtube'],
  ]) {
    const row = button(
      '',
      () => {
        close(true)
        post(key)
      },
      'communityLink',
    )
    row.setAttribute('role', 'menuitem')
    row.tabIndex = -1
    row.append(
      icon({ forum: 'messages-square', wiki: 'globe' }[key] || key),
      node('span', label),
      icon('arrow-up-right'),
    )
    menu.append(row)
  }
  trigger.onclick = () => (menu.hidden ? open() : close(true))
  trigger.onkeydown = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    open(e.key === 'ArrowUp')
  }
  menu.onkeydown = (e) => {
    const items = [...menu.children]
    const i = items.indexOf(document.activeElement)
    const index = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key]
    if (e.key === 'Tab') return close(true)
    if (typeof index !== 'number') return
    e.preventDefault()
    items[(index + items.length) % items.length].focus()
  }
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || menu.hidden) return
      e.preventDefault()
      e.stopImmediatePropagation()
      close(true)
    },
    true,
  )
  function outside(e) {
    if (!menu.hidden && !menu.contains(e.target) && !trigger.contains(e.target)) close()
  }
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
  window.addEventListener('blur', () => close())
  window.addEventListener('resize', position)
  trigger.closest('aside').addEventListener('scroll', position)
}
