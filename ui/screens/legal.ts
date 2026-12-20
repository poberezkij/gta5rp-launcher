import type { DocumentId } from '../../src/features/legal/documents.ts'
import type { Edition } from '../domain/gameStatus.ts'
import { invoke as send, runtime } from '../core/runtime.ts'
import { post, startupStep } from '../core/bridge.ts'
import { appStorage as localStorage, savePreference } from '../core/storage.ts'

const invoke = (action: 'accept' | 'shown' | 'status') => startupStep(send('agreement', { action }))

export function showDocuments(key: DocumentId = 'terms') {
  runtime.legalUi.open({ kind: 'documents', key })
}

export async function welcome(preview?: { checkWelcome: (panel: HTMLDialogElement) => Promise<void> } | null) {
  document.body.classList.add('choosingTerms')
  try {
    if (await invoke('status')) return
    let accepted: (() => void) | undefined
    const result = new Promise<void>(resolve => { accepted = resolve })
    const panel = runtime.legalUi.open({
      kind: 'terms', exit: () => post('close'), accepted: () => accepted?.(),
      async accept() {
        if (!await invoke('accept')) throw Error('Consent was not saved')
      },
    })
    await invoke('shown')
    if (preview) await preview.checkWelcome(panel)
    await result
  } finally {
    document.body.classList.remove('choosingTerms')
  }
}

// Acknowledgement of the local registry change stays on this device.
export function confirmDirect(
  proceed: () => void,
  install?: { server: string; edition: Edition; repair?: boolean } | null,
) {
  if (!install && localStorage.directNoticeV1 === 'updater') return proceed()
  runtime.legalUi.open({
    kind: 'direct', install: install ?? undefined,
    pick: () => post('pickRage'),
    proceed: () => {
      savePreference('directNoticeV1', 'updater')
      proceed()
    },
  })
}
