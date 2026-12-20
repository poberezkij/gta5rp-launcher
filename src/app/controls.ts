import { flushSync, mount } from 'svelte'
import Shell from './Shell.svelte'
import type { Frame, ShellActions } from './frame'
import type { Notices } from '../features/notifications/model'

export function mountShell() {
  const shell = flushSync(() => mount(Shell, { target: document.body }))
  return {
    bootProgress: (step: number, label: string) => flushSync(() => shell.bootProgress(step, label)),
    finishRefresh: () => flushSync(() => shell.finishRefresh()),
    notify: (message: string) => flushSync(() => shell.notify(message)),
    bindShell: (actions: ShellActions) => flushSync(() => shell.bind(actions)),
    frame: (frame: Frame) => flushSync(() => shell.update(frame)),
    notices: (notices: Notices) => flushSync(() => shell.notices(notices)),
  }
}
