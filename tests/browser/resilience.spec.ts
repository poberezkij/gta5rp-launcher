import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, failure = '', firstRun = false) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(({ failure, firstRun }) => {
    if (window !== window.top) return
    const storage = sessionStorage
    const fail = (name: string) => {
      if (storage.retried) return
      if (failure === name + '-reject') throw Error('Test IPC failure')
      if (failure === name + '-timeout') return new Promise<never>(() => {})
      return
    }
    let accepted = !firstRun
    let send: (event: { payload: unknown }) => void
    window.addEventListener('reply', e => send({ payload: (e as CustomEvent).detail }))
    window.__TAURI__ = {
      event: { async listen(_, handler) {
        await fail('listen')
        send = handler
        return () => {}
      } },
      core: { async invoke(name, args) {
        const { message, action, values } = (args ?? {}) as { message?: string; action?: string; values?: object }
        if (name === 'legacy') return false
        if (name === 'agreement') {
          if (action === 'startupError') storage.recovered = '1'
          await fail(String(action))
          if (action === 'accept') accepted = true
          return accepted
        }
        if (name === 'settings_read') return {
          schema: 1, revision: 1, values: { intro: 'false', motion: 'false', check: 'false',
            server: 'server26', favorites: '["server26","server2"]' },
        }
        if (name === 'settings_save') {
          storage.attempts = String(Number(storage.attempts || 0) + 1)
          await fail('save')
          storage.saved = JSON.stringify(values)
          return 2
        }
        if (name === 'dispatch' && message) {
          if (message === 'ready') {
            storage.ready = '1'
            send({ payload: { games: [{ edition: 'Legacy' }], rage: true } })
            send({ payload: { list: [
              { id: 'server26', name: 'Mirror', players: 123, max: 4000, online: true },
              { id: 'server2', name: 'Eclipse', players: 543, max: 3000, online: true },
            ] } })
          }
          if (message.startsWith('excerpt:')) storage.token = message.split(':').at(-1)
          if (message === 'close' || message === 'repair' || message === 'tray') storage.sent = message
        }
        return undefined
      } },
    }
  }, { failure, firstRun })
  await page.goto('/')
  return errors
}

const reply = (page: Page, detail: object) => page.evaluate(payload => {
  window.dispatchEvent(new CustomEvent('reply', { detail: payload }))
}, detail)

for (const stage of ['listen', 'status', 'shown']) {
  for (const reason of ['reject', 'timeout']) {
    test(`startup recovers after ${stage} ${reason} without granting consent`, async ({ page }) => {
      await page.clock.install()
      const errors = await open(page, stage + '-' + reason, stage === 'shown')
      if (reason === 'timeout') await page.clock.fastForward(16_000)
      const alert = page.getByRole('dialog', { name: 'Не удалось открыть лаунчер' })
      await expect(alert).toBeVisible()
      expect(await page.evaluate(() => [sessionStorage.recovered, !!sessionStorage.ready])).toEqual(['1', false])
      await page.evaluate(() => { sessionStorage.retried = '1' })
      await Promise.all([
        page.waitForEvent('domcontentloaded'),
        alert.getByText('Повторить').click(),
      ])
      if (stage === 'shown') {
        await expect(page.getByRole('button', { name: 'Соглашение' })).toBeVisible()
        await expect(alert).toHaveCount(0)
        await page.clock.fastForward(60_000)
        expect(await page.evaluate(() => !!sessionStorage.ready)).toBe(false)
        const link = page.getByRole('button', { name: 'Соглашение' })
        await link.click()
        await expect(page.locator('.legalReader .legalText h3').first()).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(link).toBeFocused()
        await page.getByRole('button', { name: 'Принять и продолжить' }).click()
      }
      await expect(page.locator('#play')).toBeEnabled()
      expect(await page.evaluate(() => sessionStorage.ready)).toBe('1')
      expect(errors).toEqual([])
    })
  }
}

test('tray exit waits for confirmation if the settings write stalls', async ({ page }) => {
  await page.clock.install()
  const errors = await open(page, 'save-timeout')
  await page.locator('#profile').click()
  await page.getByRole('button', { name: 'Опустить Mirror' }).click()
  await reply(page, { exitRequested: true })
  await page.clock.fastForward(16_000)
  const warning = page.getByRole('dialog', { name: 'Настройки не сохранены' })
  await expect(warning).toBeVisible()
  await warning.getByText('Отмена').click()
  expect(await page.evaluate(() => !!sessionStorage.sent)).toBe(false)
  expect(errors).toEqual([])
})

test('failed save gates close and repair until retry or explicit confirmation', async ({ page }) => {
  const errors = await open(page, 'save-reject')
  await page.locator('#profile').click()
  await page.getByRole('button', { name: 'Опустить Mirror' }).click()
  const close = page.locator('header [data-go="close"]')
  await close.click()
  const warning = page.getByRole('dialog', { name: 'Настройки не сохранены' })
  await expect(warning).toBeVisible()
  expect(await page.evaluate(() => !!sessionStorage.sent)).toBe(false)
  await warning.getByText('Отмена').click()
  await page.locator('#settings').click()
  await page.locator('[data-pane=launcher]').click()
  await page.getByRole('button', { name: /^Проверить и восстановить ·/ }).click()
  await page.getByRole('button', { name: 'Проверить и восстановить', exact: true }).click()
  await expect(warning).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(warning).toHaveCount(0)
  expect(await page.evaluate(() => !!sessionStorage.sent)).toBe(false)
  await close.click()
  await warning.getByText('Выйти без сохранения').click()
  await expect.poll(() => page.evaluate(() => sessionStorage.sent)).toBe('close')
  await close.click()
  await expect(warning).toBeVisible()
  await page.evaluate(() => { delete sessionStorage.sent; sessionStorage.retried = '1' })
  await warning.getByText('Повторить').click()
  await expect.poll(() => page.evaluate(() => sessionStorage.sent)).toBe('close')
  expect(await page.evaluate(() => JSON.parse(sessionStorage.saved).favorites)).toBe('["server2","server26"]')
  expect(errors).toEqual([])
})

test('article timeout permits retry, preserves cached text and ignores stale replies', async ({ page }) => {
  await page.clock.install()
  const errors = await open(page)
  await page.locator('#news').click()
  const articleId = 'article1'
  await reply(page, { project: [{ id: articleId, title: 'Публикация', date: '2026-12-19' }] })
  const token = () => page.evaluate(() => sessionStorage.token)
  const first = await token()
  await page.clock.fastForward(31_000)
  await page.locator('.newsText').getByText('Повторить').click()
  const second = await token()
  expect(second).not.toBe(first)
  await reply(page, { articleId, articleRequest: first, lines: ['Устарело'] })
  await expect(page.locator('.newsText')).toContainText('Загружаем публикацию')
  await reply(page, { articleId, articleRequest: second, lines: ['Копия текста'], savedStory: true })
  const retry = page.locator('.storyStatus button')
  await retry.click()
  await page.clock.fastForward(31_000)
  await expect(retry).toBeEnabled()
  await expect(page.locator('.newsText')).toContainText('Копия текста')
  expect(errors).toEqual([])
})

test('settings retain focus, selection and scroll on background events', async ({ page }) => {
  const errors = await open(page)
  await page.locator('#settings').click()
  const pane = page.locator('[data-pane=launcher]')
  await pane.click()
  await pane.focus()
  await reply(page, { desktop: { startup: true } })
  await expect(pane).toBeFocused()
  await expect(page.getByRole('switch', { name: 'Автозапуск с Windows' })).toBeChecked()
  const search = page.getByRole('searchbox', { name: 'Поиск настроек' })
  await search.fill('на')
  const scroll = await search.evaluate((input: HTMLInputElement) => {
    input.setSelectionRange(0, 1)
    const content = document.getElementById('content')!
    content.scrollTop = 90
    return content.scrollTop
  })
  expect(scroll).toBeGreaterThan(0)
  for (const event of [{ desktop: { startup: false } }, { games: [] }, { system: {} }]) {
    await reply(page, event)
    await expect(search).toBeFocused()
    expect(await search.evaluate((input: HTMLInputElement) =>
      [input.selectionStart, input.selectionEnd, document.getElementById('content')!.scrollTop])).toEqual([0, 1, scroll])
  }
  expect(errors).toEqual([])
})
