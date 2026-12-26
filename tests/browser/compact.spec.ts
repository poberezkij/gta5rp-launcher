import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, width: number, skin = 'original') {
  await page.setViewportSize({ width, height: width <= 390 ? 680 : 740 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await page.addInitScript(skin => {
    const values = { skin, intro: 'false', check: 'false', season: 'off', server: 'server26',
      favorites: '["server26","server25","server24"]' }
    window.__TAURI__ = {
      event: { async listen(_, receive) {
        const reply = (event: Event) => receive({ payload: (event as CustomEvent<unknown>).detail })
        window.addEventListener('reply', reply)
        return () => window.removeEventListener('reply', reply)
      } },
      core: { async invoke(name, args) {
        if (name === 'agreement') return true
        if (name === 'legacy') return false
        if (name === 'settings_read') return { schema: 1, revision: 1, values }
        if (name === 'settings_save') return (args as { expectedRevision: number }).expectedRevision + 1
        if (name === 'dispatch' && (args as { message: string }).message === 'max')
          sessionStorage.fullscreen = (sessionStorage.fullscreen || '') + 'x'
        if (name === 'launch_game') throw Error('unexpected launch')
        return undefined
      } },
    }
  }, skin)
  await page.goto('/')
  await expect(page.locator('.headline')).toBeVisible()
  return (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('reply', { detail: payload }))
  }, detail)
}

const list = ['Mirror', 'Downtown', 'Chiliad'].map((name, i) => ({
  id: 'server' + (26 - i), name, players: 1234, max: 2000, online: true,
}))

test('a moved favorite stays above the launch bar', async ({ page }) => {
  const reply = await open(page, 320, 'white')
  await reply({ games: [{ edition: 'Legacy', active: true }], rage: true })
  await reply({ list })
  await page.getByRole('button', { name: 'Меню разделов' }).click()
  await page.locator('#profile').click()
  await page.getByRole('button', { name: 'Опустить Mirror' }).press('Enter')
  await expect(page.locator('.favoriteEntry:focus')).toContainText('Mirror')
  await expect(page.locator('.favoriteEntry:focus')).toBeInViewport({ ratio: 1 })
})

test('the mobile picker selects a server and resizing dismisses the menu', async ({ page }) => {
  const reply = await open(page, 390)
  await reply({ games: [{ edition: 'Legacy', active: true }], rage: true })
  await reply({ list })
  await page.locator('#select').click()
  await page.locator('.pickServer').filter({ hasText: 'Downtown' }).click()
  await expect(page.locator('#name')).toHaveText('Downtown')
  await expect(page.locator('#play')).toHaveText('Играть')
  const menu = page.getByRole('button', { name: 'Меню разделов' })
  await menu.click()
  await page.setViewportSize({ width: 1320, height: 820 })
  await expect(menu).toBeHidden()
  await expect(page.locator('#navigationRail')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#navigationRail')).toBeHidden()
})

test('menu keyboard navigation restores the opener and cover fills the track', async ({ page }) => {
  const reply = await open(page, 819)
  await reply({ list })
  await reply({ project: ['Главная', 'Вторая'].map((title, i) =>
    ({ id: 'article' + (i + 1), title, date: '2026-12-19', image: 'https://storage.gta5rp.com/test.jpg' })) })
  const cover = page.locator('.bannerPage:not([inert]) .bannerArt')
  await expect(cover).toBeVisible()
  for (const [width, height] of [[1920, 820], [3440, 1440], [819, 790]] as const) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => cover.evaluate(node => Math.abs(node.parentElement!.clientWidth - node.clientWidth)))
      .toBeLessThanOrEqual(1)
  }
  const menu = page.getByRole('button', { name: 'Меню разделов' })
  await menu.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('searchbox', { name: 'Поиск сервера' })).toBeFocused({ timeout: 1200 })
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
})

test('the frameless window always offers minimize, fullscreen and close', async ({ page }) => {
  await open(page, 1320)
  for (const [width, height] of [[759, 400], [390, 844], [320, 680]] as const) {
    await page.setViewportSize({ width, height })
    for (const action of ['min', 'max', 'close']) {
      const button = page.locator(`header button[data-go="${action}"]`)
      await expect(button).toBeInViewport({ ratio: 1, timeout: 1200 })
      await button.click({ trial: true })
    }
    await page.locator('header button[data-go=max]').click()
    await expect(page.locator('#play')).toBeInViewport({ ratio: 1 })
  }
  expect(await page.evaluate(() => sessionStorage.fullscreen)).toBe('xxx')
})

test('the window button, title double click and F11 use one native action each', async ({ page }) => {
  await open(page, 1320)
  const calls = () => page.evaluate(() => sessionStorage.fullscreen)
  await page.getByRole('button', { name: /Полноэкранный режим/ }).click({ timeout: 1500 })
  expect(await calls()).toBe('x')
  await page.locator('header').dblclick({ position: { x: 400, y: 20 } })
  expect(await calls()).toBe('xx')
  await page.keyboard.down('F11')
  await page.keyboard.down('F11')
  await page.keyboard.up('F11')
  expect(await calls()).toBe('xxx')
})

test('the compact cover leaves room for more news and a separate server picker', async ({ page }) => {
  const reply = await open(page, 390)
  await reply({ games: [{ edition: 'Legacy', active: true }, { edition: 'Enhanced' }], rage: true })
  await reply({ list })
  await reply({ project: ['Главная новость', 'Следующая публикация', 'Ещё одна новость'].map((title, i) =>
    ({ id: 'article' + (i + 1), title, date: '2026-12-19' })) })
  const hero = page.locator('.headline')
  await expect(hero.locator('.bannerPage:not([inert]) h1')).toHaveText('Главная новость')
  const fresh = page.locator('.fresh button').first()
  await expect(fresh).toContainText('Следующая публикация', { timeout: 1200 })
  await expect(hero.locator('.bannerPage:not([inert]) .read')).toBeInViewport({ ratio: 1 })
  const top = await page.locator('.summary').boundingBox()
  const strip = await fresh.boundingBox()
  expect(top!.y).toBeGreaterThanOrEqual(strip!.y + strip!.height)
  await expect(page.locator('#play')).toBeInViewport({ ratio: 1 })
  await page.locator('#notices').press('Enter')
  const panel = page.getByRole('region', { name: 'Уведомления' })
  await expect(panel).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(page.locator('#notices')).toBeFocused()
})

for (const [width, skin] of [[320, 'oled'], [390, 'original'], [819, 'white']] as const) {
  test('compact navigation, failure and game state at ' + width, async ({ page }) => {
    const reply = await open(page, width, skin)
    const play = page.locator('#play')
    const menu = page.getByRole('button', { name: 'Меню разделов' })
    await reply({ offline: true, portalIssue: 'site' })
    await reply({ portalIssue: 'site', project: [], unavailable: 'project' })
    await expect(play).toBeInViewport({ ratio: 1 })
    await expect(page.locator('#retryHome')).toBeInViewport({ ratio: 1 })
    await reply({ games: [{ edition: 'Legacy', active: true }], rage: true })
    await reply({ list })
    await expect(play).toHaveText('Играть')
    await menu.press('Enter')
    await expect(page.locator('#home')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('#servers')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(page.locator('#home')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()
    for (const id of ['servers', 'news', 'updates', 'profile', 'settings', 'home']) {
      await menu.click()
      await page.locator('#' + id).click()
      await expect(page.locator('#content')).toHaveAttribute('aria-labelledby', id)
      await expect(menu).toHaveAttribute('aria-expanded', 'false')
      await expect(play).toBeInViewport({ ratio: 1 })
      await expect(page.locator('#select')).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await expect.poll(() => page.locator('#content').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    }
    await page.locator('#short [data-id="server25"]').click()
    await expect(page.locator('#name')).toHaveText('Downtown')
    await reply({ game: 'Legacy', initialGame: true })
    await expect(play).toBeDisabled()
    await expect(play).toHaveText('В игре')
    await expect(play).toBeInViewport({ ratio: 1 })
    await reply({ game: '' })
    await expect(play).toHaveText('Играть')
  })
}
