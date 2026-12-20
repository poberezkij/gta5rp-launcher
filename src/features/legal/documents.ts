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

// Read only packaged local documents. Never use an imported setting as a URL.
export async function readDocument(key: DocumentId, signal: AbortSignal) {
  if (!Object.hasOwn(documents, key)) throw Error('Unknown document')
  const response = await fetch('legal/' + key + '.txt', { signal })
  if (!response.ok) throw Error('Missing document')
  const text = (await response.text()).replaceAll('\r', '').trim()
  if (!text || /^\s*<(?:!doctype\s+html|html)\b/i.test(text)) throw Error('Invalid document')
  return text
}
