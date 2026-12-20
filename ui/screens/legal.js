import { invoke as send, runtime } from '../core/runtime.js'
import { post } from '../core/bridge.js'
import { appStorage as localStorage, savePreference } from '../core/storage.js'

const invoke = action => send('agreement', { action })

export function showDocuments(key = 'terms') {
  runtime.legalUi.open({ kind: 'documents', key })
}

export async function welcome(preview) {
  document.body.classList.add('choosingTerms')
  try {
    if (await invoke('status')) return
    let accepted
    const result = new Promise(resolve => { accepted = resolve })
    const panel = runtime.legalUi.open({
      kind: 'terms', exit: () => post('close'), accepted,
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
/**
 * @param {() => void} proceed
 * @param {{server: string, edition: import('../domain/gameStatus').Edition, repair?: boolean} | null} [install]
 */
export function confirmDirect(proceed, install = null) {
  if (!install && localStorage.directNoticeV1 === 'updater') return proceed()
  runtime.legalUi.open({
    kind: 'direct', install,
    pick: () => post('pickRage'),
    proceed: () => {
      savePreference('directNoticeV1', 'updater')
      proceed()
    },
  })
}
