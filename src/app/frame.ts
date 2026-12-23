// Popovers sit outside scrolling/clipped regions but stay inside the shell mount.
export function popover(node: HTMLElement) {
  document.body.append(node)
  return () => node.remove()
}

export const pages = [
  ['home', 'house', 'Главная'],
  ['servers', 'server', 'Серверы'],
  ['news', 'newspaper', 'Новости'],
  ['updates', 'scroll-text', 'Обновления'],
  ['profile', 'user', 'Профиль'],
] as const
export const links = [
  ['forum', 'messages-square', 'Форум'],
  ['donate', 'wallet', 'Пополнение'],
  ['music', 'boom-box', 'Бумбокс'],
  ['support', 'headset', 'Поддержка'],
] as const
export const community = [
  ['wiki', 'Вики'], ['discord', 'Discord'], ['telegram', 'Telegram'],
  ['vk', 'ВКонтакте'], ['youtube', 'YouTube'],
] as const
export const buttons = [
  ['min', 'minus', 'Свернуть'], ['max', 'square', 'Размер окна'], ['close', 'x', 'Закрыть'],
] as const
export type Page = typeof pages[number][0] | 'settings'
type Command = typeof links[number][0] | typeof community[number][0] | typeof buttons[number][0]
export interface ShellActions {
  navigate: (id: Page) => void
  post: (command: Command) => void
  chooseServer: (id: string) => void
  select: () => void
  refresh: () => void
  noticeCount: () => void
  escape: () => void
  altF4: (e: KeyboardEvent) => void
}
export interface Frame {
  page: Page
  server?: { id: string; name: string; icon?: string | null }
  servers: readonly { id: string; name: string; icon?: string | null }[]
  serverName: string
  hasData: boolean
  total?: number
  status: string
  title: string
  checkedAt: string
  lastSuccess: string
  offline: boolean
}

export function slideMarker(id: Page, previousTop: number) {
  document.querySelectorAll('.movingMark').forEach(el => el.remove())
  const target = document.getElementById(id)
  if (!target || document.body.classList.contains('still')) return
  const delta = previousTop - target.getBoundingClientRect().top
  if (delta === 0) return
  const marker = document.createElement('span')
  marker.className = 'movingMark'
  target.append(marker)
  const animation = marker.animate([{ transform: 'translateY(' + delta + 'px)' }, { transform: 'translateY(0)' }],
    { duration: 210, easing: 'ease-out' })
  animation.onfinish = animation.oncancel = () => marker.remove()
}
