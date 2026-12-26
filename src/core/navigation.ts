import type { Page } from '../app/frame.ts'
import { runtime } from './runtime.ts'
import { windowState } from './windowState.ts'
function settings() {
  navigate('settings')
}
const pages: Page[] = ['home', 'servers', 'news', 'profile', 'updates', 'settings']
// A profile button is remounted on return. Remember its selector only for the
// lifetime of this server picker, even when the user leaves via the sidebar.
const serverOpener = new WeakMap<Element, { page: Page; selector: string }>()
const serverButtons = ['#select', '#servers', '.navToggle', '.openServers', '.profileServer', '.favoritePanel .uiCardHead button']
function toggle(value: boolean) {
  const search = () => document.querySelector<HTMLInputElement>('.serverSearch input')
  if (value) {
    const page = windowState.page
    const active = document.activeElement
    const selector = serverButtons.find(button => active?.matches(button + ':focus-visible'))
    navigate('servers')
    const field = search()
    if (selector && field && page !== 'servers') {
      serverOpener.set(field, { page, selector })
      field.focus()
    }
    return
  }
  const field = search()
  const opener = field && serverOpener.get(field)
  navigate(opener?.page ?? 'home')
  if (field) {
    const target = document.querySelector<HTMLElement>(opener?.selector ?? '#select')
    const visible = target?.getClientRects().length ? target : document.querySelector<HTMLElement>('#select')
    visible?.focus({ preventScroll: true })
  }
}
const navigate = (value: Page) => runtime.navigate(value)
const render = (chromeOnly = false) => runtime.render(chromeOnly)
export { navigate, pages, render, settings, toggle }
