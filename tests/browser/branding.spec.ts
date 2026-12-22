import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, skin: string, motion = true) {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(({ skin, motion }) => {
    if (window !== window.top) return
    Object.assign(localStorage, { intro: 'true', motion: String(motion), check: 'false', skin, server: 'server26' })
    let send: (event: { payload: unknown }) => void
    window.__TAURI__ = {
      event: { async listen(_, receive) { send = receive; return () => {} } },
      core: { async invoke(name, args) {
        if (name === 'agreement') return true
        if (name === 'settings_read') return null
        if (name === 'settings_save') return 1
        if (name === 'dispatch' && (args as { message?: string })?.message === 'ready') {
          sessionStorage.readyDuringIntro = String(document.querySelector('#intro')?.hasAttribute('data-active'))
          send({ payload: { games: [{ edition: 'Legacy', active: true }], rage: true } })
          send({ payload: { list: [{ id: 'server26', name: 'Mirror', players: 123, max: 4000, online: true }], news: [] } })
        }
        return undefined
      } },
    }
  }, { skin, motion })
  await page.goto('/')
}

for (const [skin, width, height] of [['original', 1320, 820], ['white', 850, 620], ['oled', 960, 720]] as const) {
  test('5RP branding and local fonts on ' + skin, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, skin, skin !== 'oled')
    await expect(page).toHaveTitle('5RP Launcher · Неофициальный')
    await expect(page.locator('#intro')).toBeHidden()
    expect(await page.evaluate(() => sessionStorage.readyDuringIntro)).toBe(String(skin !== 'oled'))
    await expect(page.locator('#introLogo img')).toHaveCount(0)
    const logo = page.locator('#brand')
    await expect(logo).toBeVisible()
    await expect(logo).toHaveAttribute('alt', '5RP Launcher · Неофициальный')
    await expect(page.getByText('Неофициальный', { exact: true }).filter({ visible: true })).toHaveCount(1)
    if (skin === 'white') await expect(logo).toHaveCSS('content', /logo-light.*\.svg/)
    expect(await logo.evaluate(img => {
      const bounds = img.getBoundingClientRect()
      return bounds.width >= 112 && bounds.right <= img.closest('aside')!.getBoundingClientRect().right
    })).toBe(true)
    await expect(page.locator('#play')).toHaveText('Играть')
    await expect(page.locator('#play')).toHaveCSS('font-family', /Montserrat/)
    expect(await page.locator('.summary h2').evaluate(title =>
      title.clientHeight <= parseFloat(getComputedStyle(title).lineHeight) + 1)).toBe(true)
    const counts = await page.evaluate(() => Promise.all([500, 700, 900].map(async weight =>
      (await document.fonts.load(weight + ' 20px Montserrat', '5RP Играть')).length)))
    expect(counts).toEqual([2, 2, 2])
    await page.locator('#settings').click()
    await page.locator('button[data-pane="about"]').click()
    await expect(page.locator('#settings-about')).toContainText('5RP Launcher')
    await expect(page.locator('#settings-about')).toContainText('Неофициальный')
    const overflow = await page.locator('h2:visible,h3:visible,#play').evaluateAll(nodes =>
      nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent))
    expect(overflow).toEqual([])
  })
}

test('Escape dismisses all three logo layers and releases the keyboard', async ({ page }) => {
  await open(page, 'original')
  await expect(page.locator('#introLogo img')).toHaveCount(3)
  await page.keyboard.press('Escape')
  await expect(page.locator('#intro')).toBeHidden()
  await expect(page.locator('#introLogo img')).toHaveCount(0)
  await page.locator('#settings').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.prefs')).toBeVisible()
})

for (const skin of ['original', 'white', 'oled']) {
  test('keyboard focus and stable navigation on ' + skin, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, skin, false)
    await expect(page.locator('#play')).toHaveText('Играть')
    const nav = page.getByRole('navigation', { name: 'Разделы лаунчера' })
    const first = nav.getByRole('button').first()
    const second = nav.getByRole('button').nth(1)
    await page.evaluate(async () => { await document.fonts.ready })
    await first.focus()
    await page.keyboard.press('Tab')
    await expect(second).toBeFocused()
    await expect(second).toHaveAccessibleName(/\S/)
    await expect(second).toHaveCSS('outline-style', 'solid')
    await expect(second).toHaveCSS('outline-width', '2px')
    const capture = () => nav.screenshot({ animations: 'disabled' })
    const focused = await capture()
    await testInfo.attach('navigation-' + skin, { body: focused, contentType: 'image/png' })
    await page.keyboard.press('Shift+Tab')
    await expect(first).toBeFocused()
    expect((await capture()).equals(focused)).toBe(false)
    await page.keyboard.press('Tab')
    await expect(second).toBeFocused()
    expect((await capture()).equals(focused)).toBe(true)
    const settings = page.locator('#settings')
    await settings.press('Enter')
    await expect(settings).toHaveAttribute('aria-current', 'page')
    const panel = page.locator('#content')
    await expect(panel).toBeFocused()
    await expect(panel).toHaveCSS('outline-offset', '2px')
  })
}
