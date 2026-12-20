import { flushSync, mount, unmount } from 'svelte'
import Home from './Home.svelte'
import type { Article } from '../news/model'
import { sidebar, type Sidebar } from './sidebar'

export interface HomeModel {
  items: Article[]
  feed: string
  saved: boolean
  error: string
  initial: number
  left: number
  open: (article: Article) => void
  all: () => void
  retry: () => void
  changed: (index: number) => void
  prepare: (index: number) => void
  suspend: () => void
}

let page: ReturnType<typeof Home> | undefined
export const homeUi = {
  sidebar(data: Sidebar) {
    const focused = document.activeElement
    const restore = focused instanceof HTMLElement && focused.matches('#short button')
    flushSync(() => sidebar.set(data))
    if (restore && focused.isConnected && document.activeElement !== focused)
      focused.focus({ preventScroll: true })
  },
  show(target: HTMLElement, model: HomeModel) {
    page = flushSync(() => mount(Home, { target, props: { model } }))
  },
  covers(ready: Map<string, string | undefined>) {
    if (page) flushSync(() => page?.covers(ready))
  },
  slide(index: number, step?: number) { page?.slide(index, step) },
  clear() {
    if (page) void unmount(page)
    page = undefined
  },
}
