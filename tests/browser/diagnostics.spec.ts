import { test, expect, type Page } from '@playwright/test'
import { checkAccess } from './accessibility'

async function open(page: Page, isolated: boolean, skin = 'original', fragment = '') {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(({ isolated, skin }) => {
    if (window !== window.top) return
    Object.assign(window, { safeMode: isolated, isolatedMode: isolated })
    Object.assign(localStorage, { intro: 'false', motion: 'false', check: 'false', skin })
    let send: (event: { payload: unknown }) => void
    const restoreId = crypto.randomUUID()
    let reportId = ''
    const calls: string[] = []
    let restored = false
    let checks = 0
    window.__TAURI__ = {
      event: { async listen(_, receive) { send = receive; return () => {} } },
      core: { async invoke(name, args) {
        const input = args as { message?: string; token?: string; id?: string } | undefined
        calls.push(input?.message ?? name)
        sessionStorage.calls = JSON.stringify(calls)
        if (name === 'agreement') return true
        if (name === 'legacy') return false
        if (name === 'settings_read' && sessionStorage.damaged) throw Error('private settings path')
        if (name === 'settings_read') return null
        if (name === 'settings_save') return 1
        if (input?.message === 'ready') send({ payload: { shellReady: true } })
        const health = { schema: 1, primary: restored || !isolated ? 'valid' : 'invalid', backup: 'valid' }
        if (name === 'settings_recovery') return { ...health, token: restoreId }
        if (name === 'settings_restore') {
          if (input?.token !== restoreId) throw Error('unexpected token')
          restored = true
        }
        if (name === 'diagnostic_report') {
          const text = JSON.stringify({
            schema: 1, version: '0.9.19', safeMode: isolated, settings: health,
            clients: { legacy: 'ready', enhanced: 'missing', updater: 'ready', rage: 'ready',
              steam: 'ready', epic: 'unknown', rockstar: 'incomplete' },
            network: { portal: null, ageSeconds: null, servers: null, lastPingMs: null },
            update: null, performance: { shellReadyMs: 880, checkMs: ++checks },
          }, null, 2)
          sessionStorage.preview = text
          reportId = crypto.randomUUID()
          return { id: reportId, text }
        }
        if (name === 'diagnostic_save') {
          if (input?.id !== reportId || Object.keys(args ?? {}).length !== 1) throw Error('unexpected data')
          if (sessionStorage.deny) throw Error('Bearer SECRET')
          return !!sessionStorage.allow
        }
        return undefined
      } },
    }
  }, { isolated, skin })
  await page.goto('/' + fragment)
}

for (const fresh of [true, false]) {
  test('startup checks legacy storage only for an existing profile, fresh=' + fresh, async ({ page }) => {
    if (fresh) await page.addInitScript(() => Object.assign(window, { freshProfile: true }))
    await open(page, false)
    await expect.poll(() => page.evaluate(() => sessionStorage.calls)).toContain('ready')
    const calls = await page.evaluate(() => JSON.parse(sessionStorage.calls) as string[])
    expect(calls.includes('legacy')).toBe(!fresh)
    expect(await page.evaluate(() => localStorage.getItem('orbitImported'))).toBe(fresh ? '1' : null)
  })
}

test('a fresh profile retries import after a failed settings read', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.retry) return
    Object.assign(window, { freshProfile: true })
    sessionStorage.damaged = '1'
  })
  await open(page, false)
  await expect.poll(() => page.evaluate(() => sessionStorage.calls)).toContain('ready')
  expect(await page.evaluate(() => sessionStorage.calls)).not.toContain('legacy')
  expect(await page.evaluate(() => localStorage.getItem('orbitImported'))).toBeNull()
  await page.evaluate(() => {
    sessionStorage.clear()
    sessionStorage.retry = '1'
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => sessionStorage.calls)).toContain('legacy')
})

for (const damaged of [true, false]) {
  test('legacy transfer waits for native profile health, damaged=' + damaged, async ({ page }) => {
    if (damaged) await page.addInitScript(() => { sessionStorage.damaged = '1' })
    const data = encodeURIComponent(JSON.stringify({ scale: '110', motion: 'true' }))
    await open(page, false, 'original', '#settings=' + data)
    await expect.poll(() => page.evaluate(() => sessionStorage.calls)).toContain('ready')
    expect(await page.evaluate(() => location.hash)).toBe('')
    expect(await page.evaluate(() => [localStorage.getItem('scale'), localStorage.getItem('orbitImported'), localStorage.motion]))
      .toEqual(damaged ? [null, null, 'false'] : ['110', '1', 'false'])
  })
}

test('failed native settings read opens diagnostics without modifying the compatibility profile', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.damaged = '1'
    localStorage.launchMode = 'official'
    localStorage.directNoticeV1 = 'keep'
  })
  await open(page, false, 'white')
  await expect(page.locator('.center textarea')).toHaveCount(1, { timeout: 10000 })
  await expect(page.getByRole('alert').filter({ hasText: 'не сохранятся' })).toBeVisible()
  expect(await page.evaluate(() => [localStorage.launchMode, localStorage.directNoticeV1, localStorage.skin]))
    .toEqual(['official', 'keep', 'white'])
  expect(await page.evaluate(() => sessionStorage.calls)).not.toContain('settings_save')
  await expect(page.locator('.center')).not.toContainText('private settings path')
})

for (const skin of ['original', 'white', 'oled']) {
  test('private report preview, keyboard, cancel and retry on ' + skin, async ({ page }, info) => {
    await page.setViewportSize({ width: 960, height: 620 })
    await open(page, false, skin)
    await page.locator('#settings').click()
    await page.locator('[data-pane="launcher"]').click()
    const button = page.getByRole('button', { name: 'Открыть диагностику' })
    await button.press('Enter')
    const center = page.locator('.center')
    const save = center.getByRole('button', { name: /Сохранить отчёт/ })
    await expect(save).toBeEnabled()
    await expect(center).toBeInViewport()
    await checkAccess(center)
    await expect(center).toHaveScreenshot('center-' + skin + '.png', { animations: 'disabled', scale: 'css' })
    await info.attach('diagnostics', { body: await center.screenshot(), contentType: 'image/png' })
    await center.getByText('Содержимое файла JSON').press('Enter')
    await expect(center.locator('textarea')).toHaveValue(await page.evaluate(() => sessionStorage.preview))
    await save.click()
    await expect(center).toContainText('Сохранение отменено')
    await page.evaluate(() => { sessionStorage.deny = 'true' })
    await save.click()
    await expect(center).toContainText('Не удалось сохранить')
    await expect(center).not.toContainText('SECRET')
    await page.evaluate(() => { delete sessionStorage.deny; sessionStorage.allow = 'true' })
    await center.getByRole('button', { name: 'Обновить' }).click()
    await save.click()
    await expect(center).toContainText('Отчёт сохранён')
    await page.keyboard.press('Escape')
    await expect(center).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.calls).filter((s: string) => s === 'diagnostic_close').length)).toBe(2)
  })
}

for (const scale of [1.25, 1.5, 2]) {
  test.describe('isolated diagnostics at ' + scale, () => {
    test.use({ deviceScaleFactor: scale, viewport: { width: 850, height: 620 }, reducedMotion: 'reduce' })
    test('actions remain visible and content fits the viewport', async ({ page }) => {
      await open(page, true)
      const save = page.getByRole('button', { name: /Сохранить отчёт/ })
      await expect(save).toBeEnabled()
      await page.evaluate(async () => { await document.fonts.ready })
      await expect(save).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('button', { name: 'Закрыть лаунчер' })).toBeInViewport({ ratio: 1 })
      await page.getByText('Содержимое файла JSON').press('Enter')
      await page.getByRole('textbox').focus()
      await expect(page.getByRole('textbox')).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await save.focus()
      await expect(save).toBeInViewport({ ratio: 1 })
    })
  })
}

test('isolated mode prevents migration, polls, launch and restore before confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 620 })
  await open(page, true)
  await expect(page.getByRole('heading', { name: 'Безопасный запуск' })).toBeVisible()
  await expect(page.locator('#play')).toBeHidden()
  const offer = page.getByRole('button', { name: 'Восстановить из копии…' })
  const save = page.getByRole('button', { name: /Сохранить отчёт/ })
  await expect(save).toBeInViewport({ ratio: 1 })
  await checkAccess(page.locator('.center'))
  await page.getByText('Игры и клиенты', { exact: true }).click()
  await expect(page.locator('.center')).toContainText('GTA V Enhanced')
  await save.focus()
  await expect(save).toBeInViewport({ ratio: 1 })
  await page.getByText('Игры и клиенты', { exact: true }).click()
  await offer.click()
  await page.getByRole('button', { name: 'Отмена' }).click()
  await expect(offer).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.calls)).not.toContain('settings_restore')
  await offer.click()
  await page.getByRole('button', { name: 'Подтвердить восстановление' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Копия восстановлена' })).toBeVisible()
  const calls: string[] = await page.evaluate(() => JSON.parse(sessionStorage.calls))
  expect(calls.filter(name => !['agreement', 'ready', 'rendered', 'scale:100', 'diagnostic_report',
    'diagnostic_close', 'settings_recovery', 'settings_restore'].includes(name))).toEqual([])
  expect(calls.filter(name => name === 'settings_restore')).toHaveLength(1)
})
