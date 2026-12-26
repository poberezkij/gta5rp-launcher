import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import { mountDialog } from '../../app/dialog'
import { type Model, type Latency, type Actions } from './model'
import HistoryPanel from './HistoryPanel.svelte'
import { openHistory, refreshHistory } from './history'
import Servers from './Servers.svelte'
import SlotEditor from './SlotEditor.svelte'

function create(target: HTMLElement, initial: Model, handlers: Actions) {
  const view = flushSync(() => mount(Servers, { target, props: { initial, handlers } }))
  return { target, view }
}

let active: ReturnType<typeof create> | undefined

export const serversUi = {
  clear() {
    if (!active) return
    void unmount(active.view)
    active = undefined
  },
  show(target: HTMLElement, model: Model, actions: Actions) {
    if (active?.target === target) {
      const { view } = active
      const retry = target.querySelector('.serverEmpty button[aria-disabled]:focus')
      flushSync(() => view.update(model, actions))
      if (retry && !retry.isConnected) target.querySelector<HTMLButtonElement>('.refreshAction')?.focus({ preventScroll: true })
      return
    }
    serversUi.clear()
    active = create(target, model, actions)
  },
  refreshHistory,
  history(source: Parameters<typeof openHistory>[0]) {
    const history = openHistory(source)
    return mountDialog(HistoryPanel, { history, model: history.model })
  },
  slotEditor(props: ComponentProps<typeof SlotEditor>) { return mountDialog(SlotEditor, props) },
  latency(id: string, latency: Latency) { active?.view.latency(id, latency) },
  threshold(id: string, threshold?: number) { active?.view.threshold(id, threshold) },
}
