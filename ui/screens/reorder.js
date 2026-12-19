import { state } from '../core/state.js'
import { savePreference } from '../core/storage.js'
import { button, icon } from '../core/dom.js'
import { reorder } from '../domain/population.js'
import { render } from '../core/navigation.js'

export function grip(item, row, list) {
  const handle = button('', null, 'dragFavorite')
  handle.append(icon('grip'))
  handle.setAttribute('aria-label', 'Переместить ' + item.name + ' · перетащите или используйте стрелки')
  row.dataset.favorite = item.id
  function move(target) {
    if (!target || target === row) return
    const next = reorder(state.favorites, item.id, target.dataset.favorite)
    if (next === state.favorites) return
    savePreference('favorites', JSON.stringify([...next]))
    state.favorites = next
    render()
    const active = [...document.querySelectorAll('.row[data-favorite]')].find(el => el.dataset.favorite === item.id)
    active?.querySelector('.dragFavorite')?.focus({ preventScroll:true })
    active?.scrollIntoView({ block:'nearest' })
  }
  handle.onkeydown = e => {
    if (!['ArrowUp','ArrowDown'].includes(e.key)) return
    e.preventDefault()
    move(e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling)
  }
  let target
  function clear() {
    row.classList.remove('dragging')
    target?.classList.remove('dropAbove','dropBelow')
    target = null
  }
  handle.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return
    handle.setPointerCapture(e.pointerId)
    row.classList.add('dragging')
  }
  handle.onpointermove = e => {
    if (!handle.hasPointerCapture(e.pointerId)) return
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.row[data-favorite]')
    target?.classList.remove('dropAbove','dropBelow')
    target = hit && hit !== row && list.contains(hit) ? hit : null
    if (target) target.classList.add(target.offsetTop < row.offsetTop ? 'dropAbove' : 'dropBelow')
  }
  handle.onpointerup = e => {
    if (!handle.hasPointerCapture(e.pointerId)) return
    const destination = target
    clear()
    move(destination)
  }
  handle.onpointercancel = handle.onlostpointercapture = clear
  return handle
}
