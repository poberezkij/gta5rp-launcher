import { post } from '../core/bridge.js'
import { $, button, icon, node, popup } from '../core/dom.js'

export function bindCommunity() {
  for (const link of document.querySelectorAll('.social button')) {
    link.prepend(icon(link.dataset.go))
    link.append(icon('arrow-up-right'))
  }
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
        row.append(
          icon({ forum: 'messages-square', wiki: 'globe' }[key] || key),
          node('span', label),
          icon('external-link'),
        )
        return row
      }),
    )
}
