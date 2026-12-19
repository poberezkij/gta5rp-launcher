import { byFavorite, occupancy } from '../domain/population.js'
import { $, button, icon, node } from '../core/dom.js'
import { state } from '../core/state.js'
import { clean, num, stamp } from '../core/format.js'
import { navigate } from '../core/navigation.js'
import { choose, counter, serverBadge } from './servers.js'
import { gameArticles } from './updates.js'

function quickButton(id) {
  const quick = button('', () => {
    const current = state.servers.find(s => s.id === id)
    if (current) choose(current)
  }, 'quick')
  quick.dataset.id = id
  const track = node('div', '', 'track')
  track.append(node('i'))
  quick.append(node('b'), node('span'), track)
  return quick
}

function updateQuick(quick, item, active) {
  const [label, number, track] = quick.children
  const favorite = state.favorites.has(item.id)
  const key = JSON.stringify([item.name,item.icon,favorite])
  if (label.dataset.key !== key) {
    label.dataset.key = key
    label.textContent = item.name
    if (favorite) label.prepend(icon('star'))
    label.prepend(serverBadge(item))
  }
  quick.classList.toggle('selected', active)
  quick.setAttribute('aria-pressed', String(active))
  const load = state.offline ? null : occupancy(item)
  if (load) {
    if (number.dataset.count !== String(item.players) || number.dataset.max !== String(item.max)) {
      number.dataset.max = item.max
      const suffix = ' / ' + num(item.max)
      number.textContent = num(item.players) + suffix
      counter(number, item.players, suffix)
    }
  } else {
    delete number.dataset.count
    number.textContent = '—'
  }
  const bar = track.firstChild
  const width = (load?.percent ?? 0) + '%'
  track.classList.toggle('high', !!load && load.level !== 'good')
  const from = bar.style.width
  if (from === width) return
  bar.style.width = width
  if (from && !document.body.classList.contains('still') && !document.hidden)
    bar.animate([{ width: from }, { width }], { duration: 380, easing: 'ease-out' })
}

// Reconcile by server ID. A population refresh should not replace a focused button.
export function updateSidebar(selected) {
  const list = $('short')
  const old = new Map([...list.children].map(el => [el.dataset.id,el]))
  const sorted = [...state.servers].sort(byFavorite(state.favorites))
  const focused = list.contains(document.activeElement) ? document.activeElement : null
  sorted.forEach((item,index) => {
    const quick = old.get(String(item.id)) || quickButton(item.id)
    old.delete(String(item.id))
    updateQuick(quick, item, item.id === selected?.id)
    if (list.children[index] !== quick) list.insertBefore(quick,list.children[index] || null)
  })
  for (const obsolete of old.values()) obsolete.remove()
  if (focused?.isConnected && focused !== document.activeElement) focused.focus({preventScroll:true})
  updateDevBlog()
}

let blogKey
function updateDevBlog() {
  const latest = $('latest')
  const item = gameArticles()?.[0]
  const key = item && JSON.stringify([item.id,item.title,item.date,item.count,!!item.lines])
  latest.hidden = !item
  if (key === blogKey) return
  blogKey = key
  latest.onclick = null
  if (item) {
    latest.replaceChildren(
      node('small', (item.lines ? 'Dev Blog · ' : 'Новости · ') + stamp(item.date)),
      node('b', clean(item.title), 'lastPatch'),
      node('small', item.count ? item.count + ' изм.' : 'История обновлений'),
    )
    latest.lastChild.append(icon('arrow-up-right'))
    latest.onclick = () => {
      state.archiveYear = ''
      state.archivePage = 0
      state.updatesTab = 'game'
      if (item.lines) state.expanded.set(item.id, true)
      navigate('updates')
    }
  }
}
