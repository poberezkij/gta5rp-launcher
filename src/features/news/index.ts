import { flushSync, mount, unmount } from 'svelte'
import { mountDialog } from '../../app/dialog'
import News from './News.svelte'
import CoverDialog from './CoverDialog.svelte'
import type { ReaderModel, Story } from './model'

let active: ReturnType<typeof News> | undefined

export const newsUi = {
  render(target: HTMLElement, model: ReaderModel) {
    this.clear()
    active = flushSync(() => mount(News, { target, props: { model } }))
  },
  clear() {
    if (active) void unmount(active)
    active = undefined
  },
  refresh(id: string, value: Story) {
    const retry = document.querySelector('.newsText :is(.uiError, .storyStatus) button:focus')
    flushSync(() => active?.refresh(id, value))
    if (retry && !retry.isConnected) document.getElementById('storyTitle')?.focus()
  },
  stop() { flushSync(() => active?.stop()) },
  cover(src: string, title: string, close: () => void) {
    return mountDialog(CoverDialog, { src, title, close })
  },
}
