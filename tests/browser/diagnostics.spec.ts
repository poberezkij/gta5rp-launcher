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
        const input = args as { message?: string; token?: string; id?: string; measure?: boolean } | undefined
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
          if (typeof input?.measure !== 'boolean') throw Error('missing measurement request flag')
          if (input.measure) {
            sessionStorage.samples = String(Number(sessionStorage.samples ?? 0) + 1)
            if (sessionStorage.busy) throw 'Дождитесь текущей проверки.'
            if (sessionStorage.slow) {
              sessionStorage.busy = '1'
              await new Promise(resolve => window.addEventListener('finishSample', resolve, { once: true }))
              delete sessionStorage.busy
            }
          }
          const resources = !input.measure ? { status: 'notRequested' } : sessionStorage.unavailable
            ? { status: 'unavailable' } : { status: 'measured', processes: 6, privateMiB: 212, cpuPercent: 1.5, intervalMs: 508 }
          const text = JSON.stringify({
            schema: 1, version: '0.9.19', safeMode: isolated, settings: health,
            clients: { legacy: 'ready', enhanced: 'missing', updater: 'ready', rage: 'ready',
              steam: 'ready', epic: 'unknown', rockstar: 'incomplete' },
            network: { portal: sessionStorage.offline ? false : null, ageSeconds: null, servers: null, lastPingMs: null },
            update: sessionStorage.offline ? 'installError' : null,
            operations: [{ event: sessionStorage.offline ? 'launchTimeout' : 'checked', at: 1 }],
            environment: { architecture: 'x86_64', windowsBuild: 22631, ramGiB: '9-16', logicalProcessors: '5-8' },
            cacheBytes: 512,
            performance: { shellReadyMs: 880, checkMs: (input.measure ? 540 : 25) + ++checks,
              startup: { coreReadyMs: 85, windowStartMs: 85, windowReadyMs: 501, frontendReadyMs: 875 }, resources },
          }, null, 2)
          sessionStorage.preview = text
          reportId = crypto.randomUUID()
          return { id: reportId, text: sessionStorage.badReport ? text.replace('"checkMs":', '"token":"PRIVATE", "checkMs":') : text }
        }
        if (name === 'diagnostic_save') {
          if (input?.id !== reportId || Object.keys(args ?? {}).length !== 1) throw Error('unexpected data')
          if (sessionStorage.waitForSave) await new Promise(resolve =>
            window.addEventListener('finishSave', resolve, { once: true }))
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
    // Edge software rendering changes one antialiased pixel on the refresh icon.
    await expect(center).toHaveScreenshot('center-' + skin + '.png', {
      animations: 'disabled', scale: 'css', maxDiffPixels: 1,
    })
    await info.attach('diagnostics', { body: await center.screenshot(), contentType: 'image/png' })
    await center.getByText('Содержимое файла JSON').press('Enter')
    await expect(center.locator('textarea')).toHaveValue(await page.evaluate(() => sessionStorage.preview))
    await page.evaluate(() => { sessionStorage.waitForSave = '1' })
    await save.press('Enter')
    await expect(save).toBeDisabled()
    await expect(save).toBeFocused({ timeout: 1200 })
    await page.keyboard.press('Enter')
    expect(await page.evaluate(() => JSON.parse(sessionStorage.calls).filter((s: string) => s === 'diagnostic_save').length)).toBe(1)
    await page.evaluate(() => { delete sessionStorage.waitForSave; window.dispatchEvent(new Event('finishSave')) })
    await expect(center).toContainText('Сохранение отменено')
    await expect(save).toBeFocused()
    await page.evaluate(() => { sessionStorage.deny = 'true' })
    await save.click()
    await expect(center).toContainText('Не удалось сохранить')
    await expect(center).not.toContainText('SECRET')
    await page.evaluate(() => { delete sessionStorage.deny; sessionStorage.allow = 'true' })
    const refresh = center.getByRole('button', { name: 'Обновить' })
    expect(await page.evaluate(() => sessionStorage.samples)).toBe('1')
    await refresh.press('Enter')
    await expect(center.getByRole('status')).toContainText('ЦП 1,5 % · 212 МиБ')
    await expect(refresh).toBeFocused()
    expect(await page.evaluate(() => sessionStorage.samples)).toBe('2')
    await save.click()
    await expect(center).toContainText('Отчёт сохранён')
    await page.keyboard.press('Escape')
    await expect(center).toHaveCount(0)
    await expect(button).toBeFocused()
    await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.calls).filter((s: string) => s === 'diagnostic_close').length)).toBe(2)
  })
}

for (const skin of ['original', 'white', 'oled']) {
  test('startup, recommendations and measured resources at 850 on ' + skin, async ({ page }, info) => {
    await page.setViewportSize({ width: 850, height: 620 })
    await page.addInitScript(() => { sessionStorage.offline = '1' })
    await open(page, false, skin)
    await page.locator('#settings').click()
    await page.locator('[data-pane="launcher"]').click()
    await page.getByRole('button', { name: 'Открыть диагностику' }).press('Enter')
    const center = page.locator('.center')
    const refresh = center.getByRole('button', { name: 'Обновить' })
    await expect(refresh).toBeInViewport({ ratio: 1 })
    const advice = center.locator('summary').filter({ hasText: 'Что проверить' })
    await advice.press('Enter')
    await expect(center.getByText(/Не удалось получить список серверов/)).toBeVisible()
    await expect(center.getByText(/Обновление не установлено/)).toBeVisible()
    await expect(center.getByText(/Окно игры не появилось/)).toBeVisible()
    await advice.press('Enter')
    await page.keyboard.press('Tab')
    const performance = center.locator('summary').filter({ hasText: 'Запуск и ресурсы' })
    await expect(performance).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(center.getByText('ЦП за 508 мс')).toBeVisible()
    await expect(center.getByText('WebView2', { exact: true })).toBeVisible()
    await expect(center.getByText('416 мс', { exact: true })).toBeVisible()
    await refresh.press('Enter')
    await expect(center.getByText('ЦП за 508 мс')).toBeVisible()
    await expect(center.getByText('212 МиБ', { exact: true })).toBeVisible()
    await checkAccess(center)
    await performance.focus()
    await expect(performance).toBeInViewport({ ratio: 1 })
    const path = info.outputPath('resources-' + skin + '.png')
    await page.screenshot({ path })
    await info.attach('resources-' + skin, { path, contentType: 'image/png' })
    await page.keyboard.press('Shift+Tab')
    await expect(advice).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(center).toHaveCount(0)
  })
}

test('invalid diagnostic payload cannot be previewed or saved, retry works', async ({ page }) => {
  await page.addInitScript(() => { sessionStorage.badReport = '1' })
  await open(page, false)
  await page.locator('#settings').click()
  await page.locator('[data-pane="launcher"]').click()
  await page.getByRole('button', { name: 'Открыть диагностику' }).press('Enter')
  const center = page.locator('.center')
  await expect(center.getByRole('status')).toContainText('Не удалось прочитать отчёт')
  await expect(center.getByRole('button', { name: /Сохранить отчёт/ })).toBeDisabled()
  await expect(center.getByRole('button', { name: 'Скопировать сводку' })).toBeDisabled()
  await expect(center.locator('textarea')).toHaveCount(0)
  await expect(center).not.toContainText('PRIVATE')
  await page.evaluate(() => { delete sessionStorage.badReport })
  await center.getByRole('button', { name: 'Обновить' }).press('Enter')
  await expect(center.getByRole('button', { name: /Сохранить отчёт/ })).toBeEnabled()
})

test('copies a limited summary by keyboard, handles denial without exposing errors or raw data', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text: string) {
      if (sessionStorage.deny) throw Error('PRIVATE')
      sessionStorage.copied = text
    } } })
    sessionStorage.offline = '1'
  })
  await open(page, false)
  await page.locator('#settings').click()
  await page.locator('[data-pane="launcher"]').click()
  const openButton = page.getByRole('button', { name: 'Открыть диагностику' })
  await openButton.press('Enter')
  const center = page.locator('.center')
  const copy = center.getByRole('button', { name: 'Скопировать сводку' })
  await expect(copy).toBeEnabled({ timeout: 3500 })
  await copy.press('Enter')
  await expect(copy).toBeFocused()
  await expect(center.getByRole('status')).toContainText('Сводка скопирована')
  const copied = await page.evaluate(() => sessionStorage.copied)
  expect(copied).toContain('Нет связи')
  expect(copied).toContain('ЦП 1,5 %')
  expect(copied).toContain('Окно игры не появилось')
  expect(copied).not.toMatch(/22631|cacheBytes|operations|launchTimeout|x86_64|Steam/)
  await page.evaluate(() => { sessionStorage.deny = 'true' })
  await copy.press('Enter')
  await expect(center.getByRole('status')).toContainText('Ctrl+C')
  const fallback = center.getByRole('textbox', { name: 'Сводка для копирования' })
  await expect(fallback).toBeFocused()
  await expect(fallback).toHaveValue(copied)
  expect(await fallback.evaluate((node: HTMLTextAreaElement) => node.selectionEnd - node.selectionStart)).toBe(copied.length)
  await expect(center).not.toContainText('PRIVATE')
  await page.keyboard.press('Escape')
  await expect(openButton).toBeFocused()
})

test('slow or unavailable resource check allows one request and releases late previews', async ({ page }) => {
  await page.addInitScript(() => { sessionStorage.slow = sessionStorage.unavailable = '1' })
  await open(page, false)
  await page.locator('#settings').click()
  await page.locator('[data-pane="launcher"]').click()
  await page.getByRole('button', { name: 'Открыть диагностику' }).press('Enter')
  const center = page.locator('.center')
  const refresh = center.getByRole('button', { name: 'Обновить' })
  await expect(refresh).toBeDisabled()
  await refresh.press('Enter')
  await expect(center.getByRole('button', { name: /Сохранить отчёт/ })).toBeDisabled()
  await expect(center.getByRole('button', { name: 'Скопировать сводку' })).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('finishSample')))
  await expect(center.getByRole('status')).toContainText('Замер ресурсов недоступен')
  expect(await page.evaluate(() => sessionStorage.samples)).toBe('1')
  await center.locator('summary').filter({ hasText: 'Запуск и ресурсы' }).press('Enter')
  await expect(center.getByText(/Windows ограничила доступ/)).toBeVisible()
  await refresh.press('Enter')
  await expect(refresh).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(center).toHaveCount(0)
  await page.getByRole('button', { name: 'Открыть диагностику' }).press('Enter')
  await expect(center).toBeVisible()
  await page.evaluate(() => { delete sessionStorage.slow })
  await page.evaluate(() => window.dispatchEvent(new Event('finishSample')))
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.calls).filter((s: string) => s === 'diagnostic_close').length)).toBe(2)
  await expect(center.getByRole('status')).toContainText('Замер ресурсов недоступен', { timeout: 1500 })
  await expect(center.getByRole('button', { name: 'Скопировать сводку' })).toBeEnabled()
})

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
  await offer.press('Enter')
  const cancel = page.getByRole('button', { name: 'Отмена' })
  await expect(cancel).toBeFocused({ timeout: 1200 })
  await cancel.press('Enter')
  await expect(offer).toBeFocused({ timeout: 1200 })
  expect(await page.evaluate(() => sessionStorage.calls)).not.toContain('settings_restore')
  await offer.click()
  await page.getByRole('button', { name: 'Подтвердить восстановление' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Копия восстановлена' })).toBeVisible()
  await expect(page.locator('#diagnosticStatus')).toBeFocused({ timeout: 1200 })
  const calls: string[] = await page.evaluate(() => JSON.parse(sessionStorage.calls))
  expect(calls.filter(name => !['agreement', 'ready', 'rendered', 'scale:100', 'diagnostic_report',
    'diagnostic_close', 'settings_recovery', 'settings_restore'].includes(name))).toEqual([])
  expect(calls.filter(name => name === 'settings_restore')).toHaveLength(1)
})
