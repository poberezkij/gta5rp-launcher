import { expect, test } from '@playwright/test'

test('a late release error after reconnect repeats the catalog request once without installing', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(() => {
    if (window !== window.top) return
    let send: (event: { payload: unknown }) => void
    window.addEventListener('reply', event => send({ payload: (event as CustomEvent).detail }))
    window.__TAURI__ = {
      event: { async listen(_, handler) { send = handler; return () => {} } },
      core: { async invoke(name, args) {
        if (name === 'legacy') return false
        if (name === 'agreement') return true
        if (name === 'settings_read') return {
          schema: 1, revision: 1, values: { intro: 'false', motion: 'false', check: 'true' },
        }
        if (name === 'dispatch') {
          const { message } = args as { message: string }
          if (/^(history$|manualHistory$|install|repair|recover:)/.test(message))
            sessionStorage.commands = (sessionStorage.commands || '') + message + ' '
        }
        return undefined
      } },
    }
  })
  await page.goto('/')
  const commands = () => page.evaluate(() => sessionStorage.commands?.trim())
  await expect.poll(commands).toBe('history')
  const result = await page.evaluate(() => {
    const reply = (detail: object) => window.dispatchEvent(new CustomEvent('reply', { detail }))
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('online'))
    const before = sessionStorage.commands.trim()
    reply({ releaseError: true })
    const after = sessionStorage.commands.trim()
    reply({ history: [{ tag: 'v0.9.24', date: '2026-12-23', body: 'Выпуск' }], available: '0.9.24' })
    return { before, after }
  })
  expect(result).toEqual({ before: 'history', after: 'history history' })
  expect(await commands()).toBe('history history')
  expect(errors).toEqual([])
})
