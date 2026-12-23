import { expect, test, type Page } from '@playwright/test'

async function open(page: Page) {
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
  return { errors, commands }
}

for (const periodic of [false, true]) {
  test(`reconnect during a ${periodic ? 'periodic' : 'startup'} check retries once without installing`, async ({ page }) => {
    const { errors, commands } = await open(page)
    const result = await page.evaluate(periodic => {
      const reply = (detail: object) => window.dispatchEvent(new CustomEvent('reply', { detail }))
      if (periodic) {
        reply({ history: [] })
        reply({ releaseCheckDue: true })
      }
      window.dispatchEvent(new Event('online'))
      window.dispatchEvent(new Event('online'))
      const before = sessionStorage.commands.trim()
      reply({ releaseError: true })
      const after = sessionStorage.commands.trim()
      reply({ history: [{ tag: 'v0.9.24', date: '2026-12-23', body: 'Выпуск' }], available: '0.9.24' })
      return { before, after }
    }, periodic)
    const before = periodic ? 'history history' : 'history'
    expect(result).toEqual({ before, after: before + ' history' })
    expect(await commands()).toBe(before + ' history')
    expect(errors).toEqual([])
  })
}

test('a periodic tick does not queue a second check during a manual request or in the tray', async ({ page }) => {
  const { errors, commands } = await open(page)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('reply', { detail: { history: [] } })))
  await page.locator('#updates').click()
  await page.locator('#updates-tab-launcher').click()
  await page.locator('#checkRelease').click()
  await page.evaluate(() => {
    const reply = (detail: object) => window.dispatchEvent(new CustomEvent('reply', { detail }))
    reply({ releaseCheckDue: true })
    reply({ releaseError: true })
    reply({ inTray: true })
    reply({ releaseCheckDue: true })
  })
  expect(await commands()).toBe('history manualHistory')
  expect(errors).toEqual([])
})
