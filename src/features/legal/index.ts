import { flushSync, mount, unmount } from 'svelte'
import Legal from './Legal.svelte'

export const documents = {
  terms: 'Соглашение', privacy: 'Конфиденциальность',
  rights: 'Права на материалы', licenses: 'Лицензии',
}
export type DocumentId = keyof typeof documents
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

// Read only packaged local documents. Never use an imported setting as a URL.
export async function readDocument(key: DocumentId, signal: AbortSignal) {
  if (!Object.hasOwn(documents, key)) throw Error('Unknown document')
  const response = await fetch('legal/' + key + '.txt', { signal })
  if (!response.ok) throw Error('Missing document')
  return (await response.text()).replaceAll('\r', '').trim()
}
