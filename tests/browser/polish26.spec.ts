import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, skin = 'original') {
  await page.setViewportSize({ width: 850, height: 620 })
  await page.clock.install()
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(skin => {
    const values = { skin, intro: 'false', check: 'false', season: 'off', developerSettings: 'true', favorites: '["server26"]' }
    window.__TAURI__ = {
      event: { async listen(_, receive) {
        const reply = (event: Event) => receive({ payload: (event as CustomEvent<unknown>).detail })
        window.addEventListener('reply', reply)
        return () => window.removeEventListener('reply', reply)
      } },
      core: { async invoke(name, args) {
        if (name === 'agreement') return true
        if (name === 'population') {
          if (sessionStorage.chart) return []
          sessionStorage.chart = 'retry'
          throw Error('Offline')
        }
        if (name === 'legacy') return false
        if (name === 'settings_read') return { schema: 1, revision: 1, values }
        if (name === 'settings_save') return 2
        if (name === 'dispatch') {
          const message = (args as { message: string }).message
          if (message === 'system' && sessionStorage.holdSystem) {
            sessionStorage.systemCalls = String(Number(sessionStorage.systemCalls || 0) + 1)
            await new Promise(resolve => window.addEventListener('releaseSystem', resolve, { once: true }))
          }
          if (message.startsWith('excerpt:')) sessionStorage.token = message.split(':').at(-1)
          if (['projects', 'devRefresh', 'refresh'].includes(message))
            sessionStorage.calls = (sessionStorage.calls || '') + message + ' '
        }
        return undefined
      } },
    }
  }, skin)
  await page.goto('/')
  await expect(page.locator('.headline')).toBeVisible()
  return {
    reply: (detail: object) => page.evaluate(payload => {
      window.dispatchEvent(new CustomEvent('reply', { detail: payload }))
    }, detail),
    calls: () => page.evaluate(() => sessionStorage.calls?.trim()),
  }
}

for (const skin of ['original', 'white', 'oled']) {
  test('news retry stays single and visible across sections and reconnect · ' + skin, async ({ page }) => {
    const { reply, calls } = await open(page, skin)
    await reply({ list: [{ id: 'server26', name: 'Mirror', players: 53, max: 100, online: true }] })
    await reply({ project: [], unavailable: 'project', portalIssue: 'network' })
    const retry = page.locator('.offlineHero button')
    await expect(page.locator('.offlineHero h1')).toContainText('новости', { timeout: 1000 })
    await retry.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    expect(await calls()).toBe('projects')
    await expect(retry).toBeFocused()
    await expect(retry).toHaveAttribute('aria-busy', 'true')
    await page.locator('#news').click()
    const action = page.locator('#content .uiError button')
    await expect(action).toBeDisabled()
    await expect(page.locator('#content [role=status]')).toContainText('Обновляем')
    await action.focus()
    await reply({ error: 'failed', command: 'projects' })
    await expect(action).toBeEnabled()
    await expect(action).toBeFocused({ timeout: 1000 })
    await action.press('Enter')
    await expect(action).toBeFocused()
    await expect(action).toBeDisabled()
    await page.clock.fastForward(31_000)
    await expect(action).toBeEnabled()
    await expect(action).toBeFocused()
    await action.press('Enter')
    await reply({ project: [{ id: 'article1', title: 'Новость', date: '2026-12-19' }] })
    await expect(page.locator('#storyTitle')).toHaveText('Новость')
    await expect(page.locator('.newsList [aria-pressed=true]')).toBeFocused()
  })
}

test('empty server panel identifies pending and offline states and shares refresh with profile', async ({ page }) => {
  const { reply, calls } = await open(page)
  const status = page.locator('#short [role=status]')
  await expect(status).toContainText('Получаем')
  await reply({ offline: true, portalIssue: 'site' })
  await expect(status).toContainText('недоступен')
  await page.locator('#refresh').click()
  await expect(status).toContainText('Обновляем')
  await page.locator('#profile').click()
  const retry = page.locator('#content .uiError button')
  await expect(retry).toBeDisabled()
  await reply({ offline: true, portalIssue: 'site' })
  await retry.press('Enter')
  await expect(retry).toBeFocused()
  await page.locator('#servers').click()
  await expect(page.locator('.serverEmpty [role=status]')).toContainText('Обновляем')
  expect(await calls()).toBe('refresh refresh')
  await reply({ list: [{ id: 'server26', name: 'Mirror', players: 53, max: 100, online: true }] })
  await page.locator('#home').click()
  await expect(status).toHaveCount(0)
  await expect(page.locator('#short .quick')).toContainText('Mirror')
})

test('article retry has a full keyboard target and a live error, cached retry keeps focus', async ({ page }) => {
  const { reply } = await open(page)
  await page.locator('#news').click()
  const articleId = 'article1'
  await reply({ project: [{ id: articleId, title: 'Новость', date: '2026-12-19' }] })
  const token = () => page.evaluate(() => sessionStorage.token)
  await reply({ articleId, articleRequest: await token(), lines: [] })
  const action = page.locator('.newsText button')
  expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(34)
  await expect(page.locator('.newsText [role=status]')).toContainText('недоступно')
  await action.press('Enter')
  await expect(page.locator('.newsText')).toContainText('Загружаем публикацию')
  await expect(action).toBeFocused({ timeout: 1000 })
  await expect(action).toBeDisabled()
  await reply({ articleId, articleRequest: await token(), lines: [] })
  await expect(action).toBeFocused()
  await expect(action).toBeEnabled()
  await action.press('Enter')
  await reply({ articleId, articleRequest: await token(), lines: ['Копия'], savedStory: true })
  await action.press('Enter')
  await expect(action).toBeFocused()
  await expect(action).toBeDisabled()
  await reply({ articleId, articleRequest: await token(), lines: [] })
  await expect(action).toBeFocused()
  await expect(action).toBeEnabled()
  await action.press('Enter')
  await reply({ articleId, articleRequest: await token(), lines: ['Свежая версия'] })
  await expect(page.locator('#storyTitle')).toBeFocused({ timeout: 1200 })
})

for (const section of ['profile', 'servers']) {
  test(section + ' restores a useful target when a list retry succeeds', async ({ page }) => {
    const { reply } = await open(page)
    await reply({ games: [{ edition: 'Legacy' }], rage: true })
    await reply({ offline: true, portalIssue: 'site' })
    await page.locator('#' + section).click()
    const retry = page.locator('#content').getByRole('button', { name: 'Повторить' })
    await retry.press('Enter')
    await expect(retry).toBeFocused()
    await reply({ list: [{ id: 'server26', name: 'Mirror', players: 53, max: 100, online: true }] })
    const target = page.locator(section === 'profile' ? '.favoriteEntry' : '#content .refreshAction')
    await expect(target).toBeFocused({ timeout: 1200 })
    await expect(target).toBeInViewport({ ratio: 1, timeout: 1200 })
  })
}

for (const move of [false, true]) {
  test('successful article retry respects the current keyboard position · ' + move, async ({ page }) => {
    const { reply } = await open(page)
    await page.locator('#news').click()
    const articleId = 'article1'
    await reply({ project: [{ id: articleId, title: 'Новость', date: '2026-12-19' }] })
    const token = () => page.evaluate(() => sessionStorage.token)
    await reply({ articleId, articleRequest: await token(), lines: [] })
    await page.locator('.newsText button').press('Enter')
    const search = page.locator('.newsSearch input')
    if (move) await search.focus()
    await reply({ articleId, articleRequest: await token(), lines: ['Публикация'] })
    await expect(move ? search : page.locator('#storyTitle')).toBeFocused({ timeout: 1200 })
  })
}

test('retrying a chart keeps the selected period reachable', async ({ page }) => {
  const { reply } = await open(page)
  await reply({ list: [{ id: 'server26', name: 'Mirror', players: 53, max: 100, online: true }] })
  await page.locator('#servers').click()
  await page.locator('.serverHistory').first().press('Enter')
  await page.locator('.retryPlot').press('Enter', { timeout: 2500 })
  await expect(page.locator('.populationControls [aria-pressed=true]')).toBeFocused({ timeout: 1200 })
  await expect(page.locator('.retryPlot')).toHaveCount(0)
})

test('a background blog retry joins the focused button after a network error', async ({ page }) => {
  const { reply, calls } = await open(page)
  await reply({ list: [{ id: 'server26', name: 'Mirror', players: 53, max: 100, online: true }] })
  await reply({ patches: [], unavailable: 'patches', portalIssue: 'network' })
  await page.locator('#updates').click()
  const retry = page.locator('#updates-game .uiError button')
  await retry.press('Enter')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  expect(await calls()).toBe('devRefresh')
  await expect(retry).toBeDisabled()
  await expect(retry).toBeFocused()
  await reply({ error: 'failed', command: 'devRefresh' })
  await expect(retry).toBeEnabled()
  await expect(retry).toBeFocused({ timeout: 1000 })
})

test('loading placeholders stop repainting when the user leaves the window or starts playing', async ({ page }) => {
  const { reply } = await open(page)
  const waiting = page.locator('.headline.waiting')
  await expect(waiting).toHaveCSS('animation-name', 'loadingSweep')
  await page.evaluate(() => document.body.classList.add('unfocused'))
  await expect(waiting).toHaveCSS('animation-name', 'none')
  await page.evaluate(() => document.body.classList.remove('unfocused'))
  await reply({ game: 'Legacy', initialGame: true })
  await expect(waiting).toHaveCSS('animation-name', 'none')
  await reply({ game: '' })
  await expect(waiting).toHaveCSS('animation-name', 'loadingSweep')
})

test('computer refresh stays focused and submits once while waiting for system data', async ({ page }) => {
  const { reply } = await open(page)
  await page.locator('#settings').click()
  await page.locator('[data-pane=computer]').click()
  const refresh = page.locator('.pcHead button')
  await expect(refresh).toBeVisible()
  await page.evaluate(() => { sessionStorage.holdSystem = 'yes' })
  await refresh.press('Enter')
  await expect(refresh).toBeDisabled()
  await expect(refresh).toBeFocused({ timeout: 1200 })
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => sessionStorage.systemCalls)).toBe('1')
  await page.evaluate(() => window.dispatchEvent(new Event('releaseSystem')))
  await expect(refresh).toBeEnabled()
  await reply({ system: { volumes: [] } })
  await expect(page.locator('.meters')).toBeVisible({ timeout: 1500 })
  await expect(refresh).toBeFocused({ timeout: 1200 })
})

test('the service dialog can actually dispatch every feed again as soon as retry is enabled', async ({ page }) => {
  const { reply, calls } = await open(page)
  await page.locator('#settings').click()
  await page.locator('[data-pane=developer]').click()
  await page.getByRole('button', { name: /^Проверить · Связь с сервисами/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Связь с сервисами' })
  const retry = dialog.getByRole('button', { name: 'Проверить ещё раз' })
  await expect(retry).toBeDisabled()
  await page.clock.fastForward(21_000)
  await expect(retry).toBeDisabled()
  await page.clock.fastForward(10_000)
  await expect(retry).toBeEnabled()
  await retry.press('Enter')
  await expect(retry).toBeDisabled()
  await expect(retry).toBeFocused({ timeout: 1200 })
  await page.keyboard.press('Enter')
  expect(await calls()).toBe('refresh projects devRefresh refresh projects devRefresh')
  for (const command of ['refresh', 'projects', 'devRefresh', 'history']) await reply({ command, error: 'failed' })
  await expect(dialog.getByText('Нет ответа')).toHaveCount(4)
  await expect(retry).toBeEnabled()
  await expect(retry).toBeFocused()
})
