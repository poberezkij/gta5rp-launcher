import { post } from '../core/bridge.js'
import { $, button, icon, node, popup } from '../core/dom.js'

const socialIcons = new Map()
async function loadIcons() {
  const res = await fetch('sprite.svg')
  if (!res.ok) return
  const sprite = new DOMParser().parseFromString(await res.text(), 'image/svg+xml')
  function icon(name) {
    if (!name || !sprite.getElementById(name)) return null
    const el = node('i')
    el.innerHTML = '<svg><use href="sprite.svg#' + name + '"/></svg>'
    return el
  }
  for (const [key, name] of [
    ['discord', 'social-discord'],
    ['telegram', 'social-tg'],
    ['vk', 'social-vk'],
    ['youtube', 'social-yt'],
  ]) {
    const el = icon(name)
    if (el) {
      socialIcons.set(key, el)
      document.querySelector('[data-go=' + key + ']')?.prepend(el)
    }
  }
}

export function bindCommunity() {
  $('community').onclick = () =>
    popup(
      'Сообщество',
      [
        ['Форум', 'forum'],
        ['Вики', 'wiki'],
        ['Discord', 'discord'],
        ['Telegram', 'telegram'],
        ['ВКонтакте', 'vk'],
        ['YouTube', 'youtube'],
      ].map(([label, key]) => {
        const row = button('', () => post(key), 'communityLink')
        const fallback = {
          forum: 'messages-square',
          wiki: 'globe',
          discord: 'users',
          telegram: 'send',
          vk: 'users',
          youtube: 'play',
        }
        row.append(
          socialIcons.get(key)?.cloneNode(true) || icon(fallback[key]),
          node('span', label),
          icon('external-link'),
        )
        return row
      }),
    )
}
export { loadIcons }
