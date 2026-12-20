import { flushSync, mount, unmount } from 'svelte'
import Legal from './Legal.svelte'

import type { DocumentId, Prompt } from './documents'
export { documents, readDocument, type DocumentId } from './documents'
export type { Prompt }

export const legalUi = {
  open(prompt: Prompt): HTMLDialogElement {
    const openDocument = (key: DocumentId) => legalUi.open({ kind: 'documents', key })
    const component = flushSync(() => mount(Legal, { target: document.body, props: { prompt, openDocument } }))
    const panel = component.element()
    panel.addEventListener('close', () => void unmount(component), { once: true })
    panel.showModal()
    panel.querySelector<HTMLElement>('.legalHeading')?.focus({ preventScroll: true })
    return panel
  },
}
