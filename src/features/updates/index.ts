import { flushSync, mount, unmount } from 'svelte'
import { mountDialog } from '../../app/dialog'
import { releaseBar, type ReleaseBar, type ReleasePrompt } from './release'
import type { ArchiveModel } from './archive'
import Prompt from './Prompt.svelte'
import Updates from './Updates.svelte'

let active: ReturnType<typeof Updates> | undefined

export const updatesUi = {
  render(target: HTMLElement, model: ArchiveModel) {
    this.clear()
    active = flushSync(() => mount(Updates, { target, props: { model } }))
  },
  receive(key: string, lines: string[]) {
    flushSync(() => active?.receive(key, lines))
  },
  clear() {
    if (active) void unmount(active)
    active = undefined
  },
  bar(model: ReleaseBar) { flushSync(() => releaseBar.set(model)) },
  prompt(model: ReleasePrompt) {
    return mountDialog(Prompt, { model }, 'releasePrompt')
  },
}
