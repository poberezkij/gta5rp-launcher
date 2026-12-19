import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import { writable, type Writable } from 'svelte/store'
import { mountDialog } from '../../app/dialog'
import { rows, type Model, type Row, type Latency, type Actions } from './model'
import HistoryPanel from './HistoryPanel.svelte'
import { openHistory, refreshHistory } from './history'
import Servers from './Servers.svelte'
import SlotEditor from './SlotEditor.svelte'

let active: { view: ReturnType<typeof mount>; list: Writable<Row[]> } | undefined

function patch(id: string, change: Partial<Pick<Row, 'latency' | 'threshold'>>) {
  active?.list.update(items => items.map(row => row.server.id === id ? { ...row, ...change } : row))
}

export const serversUi = {
  clear() {
    if (!active) return
    void unmount(active.view)
    active = undefined
  },
  show(target: HTMLElement, model: Model, actions: Actions) {
    const list = writable(rows(model))
    const { query, slotsOnly, favoritesOnly } = model
    const filters = writable({ query, slotsOnly, favoritesOnly })
    const filter: Actions['filter'] = (query, slotsOnly, favoritesOnly) => {
      filters.set({ query, slotsOnly, favoritesOnly })
      actions.filter(query, slotsOnly, favoritesOnly)
    }
    const props = { model, list, filters, actions: { ...actions, filter } }
    const view = flushSync(() => mount(Servers, { target, props }))
    active = { view, list }
  },
  refreshHistory,
  history(source: Parameters<typeof openHistory>[0]) {
    const history = openHistory(source)
    return mountDialog(HistoryPanel, { history, model: history.model })
  },
  slotEditor(props: ComponentProps<typeof SlotEditor>) { return mountDialog(SlotEditor, props) },
  latency(id: string, latency: Latency) { patch(id, { latency }) },
  threshold(id: string, threshold?: number) { patch(id, { threshold }) },
}
