import { flushSync, mount, unmount, type Component } from 'svelte'
import { ErrorState, Input, Progress, Skeleton, Switch, Tabs } from '../components/ui'
import Shell from './Shell.svelte'

export function mountShell() {
  const shell = flushSync(() => {
    const boot = document.querySelector<HTMLElement>('.boot')!
    mount(Progress, { target: boot, anchor: document.getElementById('bootLabel')!,
      props: { id: 'bootProgress', label: 'Загрузка', max: 4, value: 0 } })
    return mount(Shell, { target: document.body })
  })
  return (message: string) => flushSync(() => shell.notify(message))
}

// During the migration each JS page owns its Svelte mounts until the next full page render.
// Mount on the actual parent so that delegated keyboard and pointer handlers stay attached.
const widgets: ReturnType<typeof mount>[] = []
function add<P extends Record<string, unknown>>(target: HTMLElement, component: Component<P>, props: P) {
  widgets.push(flushSync(() => mount(component, { target, props })))
}

export const controls = {
  clear() {
    for (const widget of widgets.splice(0)) void unmount(widget)
  },
  search(target: HTMLElement, label: string, value: string) {
    add(target, Input, { type: 'search', label, placeholder: label, value })
    return target.querySelector('input')!
  },
  toggle(target: HTMLElement, label: string, checked: boolean, change: (checked: boolean) => void) {
    add(target, Switch, { label, checked, change })
  },
  choices(target: HTMLElement, label: string, values: Record<string, string>, value: string,
    change: (id: string) => void, panelPrefix?: string) {
    const options = Object.entries(values).map(([id, label]) => ({ id, label }))
    add(target, Tabs, { label, options, value, change, panelPrefix,
      compact: !panelPrefix && options.length >= 3 })
  },
  loading(target: HTMLElement, label: string) { add(target, Skeleton, { label }) },
  error(target: HTMLElement, text: string, retry: () => void) { add(target, ErrorState, { text, retry }) },
}
