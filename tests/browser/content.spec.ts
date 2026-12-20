import { expect, test } from '@playwright/test'

test('long headlines, filtered keyboard navigation and archive pagination at compact width', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 850, height: 620 })
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(() => {
    // Playwright also runs init scripts inside embedded players with isolated storage.
    if (window !== window.top) return
    const list = ['Mirror', 'Eclipse', 'Rockford', 'Blaine', 'Downtown', 'Chiliad', 'Redwood', 'Murrieta']
      .map((name, i) => ({ id: 'server' + (i + 1), name, players: 2943 + i, max: 3500, online: true }))
    Object.assign(localStorage, { intro: 'false', motion: 'false', check: 'false',
      favorites: JSON.stringify(list.map(row => row.id)), server: 'server5' })
    let send: (event: { payload: unknown }) => void
    window.__TAURI__ = {
      event: { async listen(_, receive) { send = receive; return () => {} } },
      core: { async invoke(name, args) {
        if (name === 'agreement') return true
        if (name === 'blog_lines') {
          const { id, revision } = args as { id: string; revision: string }
          if (id !== 'p-20' || revision !== 'a'.repeat(64)) throw Error('Wrong blog request')
          sessionStorage.readCount = String(1 + Number(sessionStorage.readCount || 0))
          if (sessionStorage.readCount === '1') return [null]
          return ['Тема', '- Полное описание']
        }
        if (name === 'settings_read') return null
        if (name === 'settings_save') return 1
        const command = (args as { message?: string })?.message
        if (name === 'dispatch' && command === 'ready') {
          const project = Array.from({ length: 15 }, (_, i) => ({
            id: 'article' + i, title: i === 0 ? 'Публикация '.repeat(20) : i === 1 ? 'А'.repeat(200) : 'Заголовок ' + i,
            date: '2026-12-19',
          }))
          const patches = Array.from({ length: 24 }, (_, i) => ({
            ...project[i % project.length], id: 'p-' + i, lines: ['Тема', '- Исправлено ' + 'Б'.repeat(140)],
            ...(i === 20 && { lines: ['Тема'], bodyRevision: 'a'.repeat(64) }),
          }))
          send({ payload: { games: [{ edition: 'Legacy' }], rage: true } })
          send({ payload: { list, news: [] } })
          send({ payload: { project, cached: '2026-12-19' } })
          send({ payload: { patches } })
        }
        if (command?.startsWith('excerpt:')) {
          const [, articleId, articleRequest] = command.split(':')
          send({ payload: { articleId, articleRequest, lines: ['Текст'] } })
        }
      } },
    }
  })
  await page.goto('/')
  await expect(page.locator('#short [data-glyph=star]')).toHaveCount(8)
  for (const width of [850, 900, 1320]) {
    await page.setViewportSize({ width, height: 520 })
    const collisions = await page.locator('#short .quick').evaluateAll(rows => rows.filter(row => {
      const name = row.querySelector('.quickName')!
      const count = row.querySelector(':scope > span')!
      return name.scrollWidth > name.clientWidth ||
        count.getBoundingClientRect().left - name.getBoundingClientRect().right < 5
    }).map(row => row.textContent))
    expect(collisions, 'server names at ' + width).toEqual([])
  }
  const snow = await page.evaluate(async () => {
    const body = document.body
    const saved = body.className
    const pixels = () => Array.from(document.querySelectorAll<HTMLCanvasElement>('.headline .snow canvas'))
      .reduce((sum, canvas) => sum + canvas.width * canvas.height, 0)
    try {
      // A resize keeps the old textures until the debounce fires. Mount the
      // idle and playing layers at the same final viewport, even in December.
      body.classList.remove('still', 'winter')
      await Promise.resolve()
      body.classList.add('winter')
      await Promise.resolve()
      const idle = pixels()
      body.classList.add('still')
      await Promise.resolve()
      const still = pixels()
      body.classList.remove('still')
      await Promise.resolve()
      body.classList.add('playing')
      await Promise.resolve()
      const playing = pixels()
      const canvas = document.querySelector('.headline .snow canvas')!
      body.classList.add('unfocused')
      const behindGame = getComputedStyle(canvas).animationPlayState
      body.classList.add('asleep')
      await Promise.resolve()
      return { idle, still, playing, behindGame, tray: pixels() }
    } finally { body.className = saved }
  })
  expect(snow.still * 2).toBe(snow.idle)
  expect(snow.playing).toBeGreaterThan(0)
  expect(snow.playing).toBeLessThan(snow.idle)
  expect(snow.behindGame).toBe('paused')
  expect(snow.tray).toBe(0)
  await page.setViewportSize({ width: 850, height: 620 })
  const active = page.locator('.bannerPage:not([inert])')
  await expect(active.locator('b')).toBeInViewport()
  await active.locator('.read').press('ArrowRight')
  await expect(active.locator('.read')).toBeFocused()
  await expect(active.locator('h1')).toContainText('ААА')
  await page.locator('#news').click()
  const search = page.getByRole('searchbox', { name: 'Поиск по заголовку' })
  const results = page.locator('.newsList button:visible')
  await expect(results).toHaveCount(15)
  expect(await page.locator('.newsList').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await search.fill('Заголовок 1')
  await search.press('ArrowDown')
  await expect(results.first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(results.last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.newsStory h1')).toHaveText('Заголовок 14')
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
  await expect(results).toHaveCount(15)
  await page.locator('#updates').click()
  const entries = page.locator('.entry summary')
  await expect(entries).toHaveCount(20)
  expect(await page.locator('#content').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await page.locator('.archiveMore').press('Enter')
  await expect(entries).toHaveCount(24)
  await expect(entries.nth(20)).toBeFocused()
  await expect(entries.nth(20)).toBeInViewport()
  const detail = page.locator('#excerptp-20')
  expect(await page.evaluate(() => sessionStorage.readCount)).toBeUndefined()
  await entries.nth(20).press('Enter')
  await detail.getByRole('button', { name: 'Повторить' }).click()
  await expect(detail).toContainText('Полное описание')
  await entries.nth(20).press('Enter')
  await expect(detail).not.toContainText('Полное описание')
  await entries.nth(20).press('Enter')
  await expect(detail).toContainText('Полное описание')
  expect(await page.evaluate(() => sessionStorage.readCount)).toBe('3')
  expect(errors).toEqual([])
})
