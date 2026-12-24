import { expect, test, type Page } from '@playwright/test'

async function session(page: Page, watching = false) {
  await page.clock.install()
  await page.route('**/*', request => new URL(request.request().url()).hostname === '127.0.0.1'
    ? request.continue() : request.abort())
  await page.addInitScript(watch => {
    if (window !== window.top) return
    const values = { intro: 'false', check: 'true', ping: 'true', motion: 'false',
      server: 'server26', watchSlots: watch ? '["server26"]' : '[]' }
    window.__TAURI__ = {
      event: { async listen(_, send) {
        const reply = (event: Event) => send({ payload: (event as CustomEvent<unknown>).detail })
        window.addEventListener('game-test', reply)
        return () => window.removeEventListener('game-test', reply)
      } },
      core: { async invoke(name, args) {
        if (name === 'agreement') return true
        if (name === 'legacy') return false
        if (name === 'settings_read') return { schema: 1, revision: 1, values }
        if (name === 'settings_save') return Number((args as { expectedRevision: number }).expectedRevision) + 1
        if (name === 'dispatch') {
          const message = (args as { message: string }).message
          if (/^(refresh$|history$|projects$|devRefresh$|slotsFree:|watchSlots$|stopSlots$|ping:)/.test(message))
            sessionStorage.sent = (sessionStorage.sent || '') + message + ' '
        }
        return undefined
      } },
    }
  }, watching)
  await page.goto('/')
  const reply = (detail: object) => page.evaluate(data => {
    window.dispatchEvent(new CustomEvent('game-test', { detail: data }))
  }, detail)
  const commands = () => page.evaluate(() => ((sessionStorage.sent || '') as string).trim().split(' ').filter(Boolean))
  await expect.poll(commands).toContain('history')
  const servers = (players: number) => reply({ list: [
    { id: 'server26', name: 'Mirror', players, max: 2000, online: true },
  ] })
  await reply({ history: [] })
  await reply({ games: [{ edition: 'Legacy', active: true }], rage: true })
  await servers(2000)
  await reply({ game: 'Legacy', initialGame: true })
  await expect(page.locator('#play')).toBeDisabled()
  await page.evaluate(() => { sessionStorage.sent = '' })
  return { commands, reply, servers }
}

test('game defers automatic catalog and failed content reads until exit and refreshes stale servers once', async ({ page }) => {
  const { reply, commands, servers } = await session(page)
  await reply({ project: [], unavailable: 'project', portalIssue: 'network' })
  await reply({ releaseCheckDue: true })
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.clock.fastForward(190_000)
  expect(await commands()).toEqual([])
  await reply({ game: '' })
  await reply({ game: '' })
  const sent = (await commands()).sort()
  expect(sent).toEqual(['devRefresh', 'history', 'projects', 'refresh'])
  await servers(123)
  await expect(page.locator('#play')).toBeEnabled()
  await expect(page.locator('#status')).toHaveText('123 онлайн')
})

test('restoring a hidden game after exit requests one server list while a watched slot still notifies exactly once', async ({ page }) => {
  const { reply, commands, servers } = await session(page, true)
  await reply({ inTray: true })
  await page.clock.fastForward(125_000)
  expect(await commands()).toEqual(['refresh'])
  await servers(1999)
  await servers(1998)
  await expect.poll(commands).toEqual(['refresh', 'slotsFree:server26', 'stopSlots'])
  await page.clock.fastForward(240_000)
  await reply({ game: '' })
  expect(await commands()).toHaveLength(3)
  await reply({ inTray: false })
  await reply({ inTray: false })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect((await commands()).filter(s => s === 'refresh')).toHaveLength(2)
  await servers(111)
  await expect(page.locator('#play')).toBeEnabled()
})

test('leaving the game with fresh data does not force a network request', async ({ page }) => {
  const { reply, commands } = await session(page)
  await reply({ game: '' })
  await expect(page.locator('#play')).toBeEnabled()
  expect(await commands()).toEqual([])
})

test('a partial server list without a blog keeps controls at usable sizes', async ({ page }) => {
  await page.setViewportSize({ width: 1320, height: 820 })
  await session(page)
  await expect(page.locator('#latest')).toBeHidden()
  const row = page.locator('#short .quick')
  await expect(row).toHaveCount(1)
  expect.soft(await row.evaluate(el => el.clientHeight)).toBeLessThanOrEqual(72)
  expect(await page.locator('.social button').first().evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(32)
})

test('manual refresh joins a pending background read and shows its result', async ({ page }) => {
  const { reply, commands, servers } = await session(page)
  await page.clock.fastForward(190_000)
  await reply({ game: '' })
  const refresh = page.locator('#refresh')
  await refresh.click()
  expect(await refresh.getAttribute('aria-busy')).toBe('true')
  expect((await commands()).filter(command => command === 'refresh')).toEqual(['refresh'])
  await servers(142)
  await expect(refresh).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('#status')).toHaveText('142 онлайн')
})

test('the footer joins auto-refresh if the selected server has expired', async ({ page }) => {
  const { reply, commands, servers } = await session(page)
  await page.clock.fastForward(190_000)
  await reply({ game: '' })
  await page.setViewportSize({ width: 850, height: 620 })
  const play = page.locator('#play')
  await expect(play).toHaveAccessibleName('Обновить')
  await play.press('Enter')
  await expect(play).toHaveAccessibleName('Обновляем…')
  await expect(play).toHaveAttribute('aria-busy', 'true')
  await expect(play).toBeFocused()
  expect(await play.evaluate(el => getComputedStyle(el).outlineColor === getComputedStyle(el).color)).toBe(true)
  expect(await play.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false)
  await page.keyboard.press('Enter')
  expect((await commands()).filter(command => command === 'refresh')).toEqual(['refresh'])
  await expect(page.locator('#refresh')).toHaveAttribute('aria-busy', 'true')
  await servers(142)
  await expect(page.locator('#play')).toHaveAccessibleName('Играть')
})

test('first tray restore during play defers initial content and catalog until exit', async ({ page }) => {
  const { reply, commands } = await session(page)
  await reply({ inTray: true })
  await page.evaluate(() => { window.startInTray = true })
  await reply({ inTray: false })
  expect(await commands()).toEqual([])
  await reply({ game: '' })
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  expect((await commands()).sort()).toEqual(['devRefresh', 'history', 'projects'])
})

test('reconnection retries a pending manual check that fails after leaving the game', async ({ page, context }) => {
  const { reply, commands } = await session(page)
  await reply({ releaseCheckDue: true })
  await page.locator('#updates').click()
  await page.locator('#updates-tab-launcher').click()
  await page.locator('#checkRelease').click()
  await context.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  await reply({ game: '' })
  await page.evaluate(() => window.addEventListener('online', () => { sessionStorage.online = 'true' }, { once: true }))
  await context.setOffline(false)
  await page.waitForFunction(() => sessionStorage.online === 'true')
  await reply({ releaseError: true })
  expect((await commands()).filter(command => command === 'history')).toEqual(['history'])
  await reply({ history: [] })
  expect((await commands()).filter(command => command === 'history')).toEqual(['history'])
})

test('a manual check while playing satisfies a deferred automatic check', async ({ page }) => {
  const { reply, commands } = await session(page)
  await reply({ releaseCheckDue: true })
  await page.locator('#updates').click()
  await page.locator('#updates-tab-launcher').click()
  await page.locator('#checkRelease').click()
  await reply({ history: [] })
  await reply({ game: '' })
  expect((await commands()).filter(s => s === 'history')).toEqual([])
})
