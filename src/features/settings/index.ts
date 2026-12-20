import { flushSync, mount, unmount } from 'svelte'
import { mountDialog } from '../../app/dialog'
import DialogBody from '../diagnostics/DialogBody.svelte'
import Computer from '../diagnostics/Computer.svelte'
import type { DialogModel, Machine } from '../diagnostics/model'
import type { SettingsModel } from './model'
import Settings from './Settings.svelte'
import PaletteLight from './PaletteLight.svelte'

let page: ReturnType<typeof Settings> | undefined
let sample: ReturnType<typeof mount> | undefined
let light: ReturnType<typeof mount> | undefined

function clear() {
  if (page) void unmount(page)
  if (sample) void unmount(sample)
  page = undefined
  sample = undefined
}

export const settingsUi = {
  clear,
  show(target: HTMLElement, model: SettingsModel) {
    if (page) return page.update(model)
    page = flushSync(() => mount(Settings, { target, props: { initial: model } }))
    page.update()
  },
  paletteLight(show: boolean) {
    if (light) void unmount(light)
    light = show ? flushSync(() => mount(PaletteLight, { target: document.body })) : undefined
  },
  dialog(view: DialogModel) {
    return mountDialog(DialogBody, { view }, 'dialogActions')
  },
  // WebView2 preview can display the other edition without changing the saved selection.
  computer(machine: Machine) {
    if (sample) void unmount(sample)
    const target = document.createElement('div')
    target.className = 'diagnostics'
    if (machine.data) target.dataset.level = String(machine.data.tier)
    sample = flushSync(() => mount(Computer, { target, props: { machine } }))
    return target
  },
}
