import { expect, test } from '@playwright/test'
import type { Snapshot, Values } from '../../src/bridge/ipc'

for (const width of [1100, 1600]) test('profile migration and navigation at ' + width, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width, height: 760 })
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(() => {
    let send: (event: { payload: unknown }) => void
    window.addEventListener('test-reply', event => send({ payload: (event as CustomEvent).detail }))
    if (!sessionStorage.snapshot) {
      Object.assign(localStorage, { intro: 'false', motion: 'false', check: 'false',
        server: 'server26', 'gameFor.server26': 'Legacy', skin: 'oled',
        favorites: '["server26","server2","server2","bad"]', directNoticeV1: 'updater' })
    }
    window.__TAURI__ = {
      event: { async listen(_, receive) { send = receive; return () => {} } },
      core: { async invoke(name, args) {
        const input = args as { message?: string; expectedRevision?: number; values?: Values }
        const snapshot: Snapshot | null = JSON.parse(sessionStorage.snapshot || 'null')
        if (name === 'legacy') return false
        if (name === 'agreement') return true
        if (name === 'settings_read') return snapshot
        if (name === 'settings_save') {
          if (input.expectedRevision !== (snapshot?.revision ?? 0)) throw Error('revision')
          const revision = input.expectedRevision + 1
          sessionStorage.snapshot = JSON.stringify({ schema: 1, revision, values: input.values })
          return revision
        }
        if (name === 'dispatch' && input.message === 'history' && sessionStorage.retry) {
          send({ payload: { history: [{ tag: 'v0.8.92', body: 'Описание выпуска', date: '2026-12-19' }] } })
        }
        if (name === 'dispatch' && input.message === 'ready') {
          send({ payload: { games: [{ edition: 'Legacy', active: true }], rage: true } })
          send({ payload: { list: [
            { id: 'server26', name: 'Mirror', players: 123, max: 4000, online: true },
            { id: 'server2', name: 'Eclipse', players: 543, max: 3000, online: true },
          ], news: [] } })
        }
      } },
    }
  })
  await page.goto('/')
  const profile = page.locator('#profile')
  await profile.click()
  const favorites = page.locator('.favoriteEntry b')
  await expect(favorites).toHaveText(['Mirror', 'Eclipse'])
  await expect(page.locator('.profileServer b')).toHaveText('Mirror')
  const move = page.getByRole('button', { name: 'Опустить Mirror' })
  await move.focus()
  await expect(move.locator('.uiTooltip')).toBeVisible()
  await move.press('Escape')
  await expect(move.locator('.uiTooltip')).toHaveCount(0)
  await expect(move).toBeFocused()
  await move.press('Enter')
  await expect(favorites).toHaveText(['Eclipse', 'Mirror'])
  await expect(page.locator('.favoriteEntry').last()).toBeFocused()
  await page.locator('.favoriteEntry').first().click()
  await expect(page.locator('#name')).toHaveText('Eclipse')
  await page.evaluate(() => { localStorage.clear() })
  await page.reload()
  await profile.click()
  await expect(page.locator('.profileServer b')).toHaveText('Eclipse')
  await expect(favorites).toHaveText(['Eclipse', 'Mirror'])
  const data: Snapshot = await page.evaluate(() => JSON.parse(sessionStorage.snapshot))
  expect(data.values['gameFor.server26']).toBe('Legacy')
  expect(data.values.skin).toBe('oled')
  expect(data.values).not.toHaveProperty('directNoticeV1')
  expect(await page.locator('.playerProfile').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.locator('.playerProfile .legalLink').click()
  await expect(page.locator('.legalReader .legalText h3').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.legalReader')).toHaveCount(0)
  await expect(profile).toHaveAttribute('aria-current', 'page')
  await page.locator('.gamePanel').getByRole('button', { name: 'Настройки' }).click()
  await expect(page.locator('.settingsPane:visible').first()).toBeVisible()
  const settings = page.getByRole('searchbox', { name: 'Поиск настроек' })
  await settings.fill('несуществующий параметр')
  await expect(page.locator('.settingsEmpty')).toBeVisible()
  await settings.fill('Заставка')
  const intro = page.getByRole('switch', { name: 'Заставка' })
  await expect(intro).not.toBeChecked()
  await intro.press('Space')
  await expect(intro).toBeChecked()
  await settings.clear()
  await page.locator('[data-pane=launcher]').click()
  await page.locator('#launcherData summary').click()
  await page.getByRole('button', { name: /^Перенести/ }).click()
  const modal = page.getByRole('dialog', { name: 'Перенос настроек' })
  await expect(modal).toBeVisible()
  await modal.getByRole('button', { name: 'Закрыть окно' }).click()
  await expect(modal).toBeHidden()

  await page.locator('[data-pane=interface]').click()
  if (width === 1100) {
    await page.setViewportSize({ width: 850, height: 720 })
    const scale = page.getByRole('combobox', { name: 'Масштаб' })
    await scale.focus()
    await scale.selectOption('110')
    await expect(scale).toHaveValue('110')
    await expect(scale).toBeFocused()
    await page.setViewportSize({ width: 1600, height: 760 })
    await expect(scale).toBeHidden()
    await expect(page.getByRole('button', { name: '110%' })).toHaveAttribute('aria-pressed', 'true')
  }
  await page.locator('#servers').click()
  await page.getByRole('searchbox', { name: 'Поиск сервера' }).fill('Mir')
  await expect(page.locator('#content .row:visible')).toHaveCount(1)
  await page.locator('#updates').click()
  const game = page.getByRole('tab', { name: 'Игра' })
  await game.press('End')
  const launcher = page.getByRole('tab', { name: 'Лаунчер' })
  await expect(launcher).toBeFocused()
  await expect(page.getByRole('tabpanel', { name: 'Лаунчер' })).toBeVisible()
  const panel = page.getByRole('tabpanel', { name: 'Лаунчер' })
  await expect(panel.getByRole('status')).toContainText('Загружаем')
  const offline = () => page.evaluate(() => {
    sessionStorage.retry = '1'
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { releaseError: true } }))
  })
  await offline()
  await panel.getByRole('button', { name: 'Повторить' }).click()
  await expect(panel.locator('.entry')).toHaveCount(1)
  await offline()
  await expect(panel).toContainText('Показана сохранённая история')
  await expect(panel.locator('.entry')).toHaveCount(1)
  await launcher.press('Home')
  await expect(game).toBeFocused()
  await expect(game).toHaveAttribute('aria-selected', 'true')
  expect(errors).toEqual([])
})
