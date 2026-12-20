import { flushSync, mount, unmount } from 'svelte'
import Legal from './Legal.svelte'

import type { DocumentId } from './documents'
export { documents, readDocument, type DocumentId } from './documents'
export type Prompt =
  | { kind: 'terms'; exit: () => void; accept: () => Promise<void>; accepted: () => void }
  | { kind: 'documents'; key: DocumentId }
  | { kind: 'direct'; install?: { server: string; edition: string; repair?: boolean }
      pick: () => void; proceed: () => void }

export const legalUi = {
  open(prompt: Prompt) {
    const component = flushSync(() => mount(Legal, { target: document.body, props: { prompt } }))
    const panel = component.element()
    panel.addEventListener('close', () => void unmount(component), { once: true })
    panel.showModal()
    panel.querySelector<HTMLElement>('.legalHeading')?.focus({ preventScroll: true })
    return panel
  },
}
