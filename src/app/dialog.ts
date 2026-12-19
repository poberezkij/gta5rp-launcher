import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte'

import Failure from '../features/notifications/Failure.svelte'
import Recovery from '../features/notifications/Recovery.svelte'

export const prompts = {
  failure: (props: ComponentProps<typeof Failure>) => mountDialog(Failure, props, 'dialogActions'),
  recovery: (props: ComponentProps<typeof Recovery>) => mountDialog(Recovery, props, 'dialogActions'),
}

const panels = new Map<HTMLElement, ReturnType<typeof mount>>()

/** Keep delegated handlers inside the dialog. Also dispose when an open panel is replaced. */
export function mountDialog<P extends Record<string, unknown>>(component: Component<P>, props: P, className = '') {
  const target = document.createElement('div')
  target.className = className
  panels.set(target, flushSync(() => mount(component, { target, props })))
  return target
}

export function observeDialogs() {
  const body = document.getElementById('body')!
  const dialog = body.closest('dialog')!
  const release = () => {
    for (const [node, view] of panels) {
      if (dialog.open && body.contains(node)) continue
      panels.delete(node)
      void unmount(view)
      node.remove()
    }
  }
  const observer = new MutationObserver(release)
  observer.observe(body, { childList: true })
  dialog.addEventListener('close', release)
  return () => {
    observer.disconnect()
    dialog.removeEventListener('close', release)
    for (const view of panels.values()) void unmount(view)
    panels.clear()
  }
}
