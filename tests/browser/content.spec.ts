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
        return undefined
      } },
    }
  })
  await page.goto('/')
  await expect(page.locator('#short [data-glyph=star]')).toHaveCount(8)
  for (const width of [850, 900, 1320]) {
    await page.setViewportSize({ width, height: 520 })
    const arrows = await page.locator('.bannerEdge i').evaluateAll(icons => icons.map(icon => {
      const box = icon.getBoundingClientRect()
      const svg = icon.querySelector('svg')!.getBoundingClientRect()
      return [box.width, box.height, svg.width, svg.height]
    }))
    expect(arrows).toHaveLength(2)
    expect(arrows[0]).toEqual(arrows[1])
    const collisions = await page.locator('#short .quick').evaluateAll(rows => rows.filter(row => {
      const name = row.querySelector('.quickName')!
      const count = row.querySelector(':scope > span')!
      return name.scrollWidth > name.clientWidth ||
        count.getBoundingClientRect().left - name.getBoundingClientRect().right < 5
    }).map(row => row.textContent))
    expect(collisions, 'server names at ' + width).toEqual([])
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  const snow = await page.evaluate(async () => {
    const body = document.body
    const saved = body.className
    const canvases = () => [...document.querySelectorAll<HTMLCanvasElement>('.headline .snow canvas')]
    const pixels = () => canvases().map(canvas => canvas.width * canvas.height)
    const seamless = () => canvases().every(canvas => {
      const { width, height } = canvas
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
      // The scrolling tile must repeat with exactly the same opacity.
      const half = data.length / 2
      for (let i = 3; i < half; i += 4) {
        if (data[i] !== data[i + half]) return false
      }
      return true
    })
    const bright = (repeats = 2) => {
      const far = canvases()[0]!
      return far.getContext('2d')!.getImageData(0, 0, far.width, far.height / repeats)
        .data.some((value, i) => i % 4 === 3 && value > 120)
    }
    try {
      // A resize keeps the old textures until the debounce fires. Mount the
      // idle and playing layers at the same final viewport, even in December.
      body.classList.remove('still', 'winter', 'playing', 'unfocused')
      await Promise.resolve()
      body.classList.add('winter')
      await Promise.resolve()
      const idle = pixels()
      const idleLoop = seamless()
      const [far, front] = canvases()
      const crystals = () => [...document.querySelectorAll<HTMLElement>('.headline .snow .crystal')]
      const flights = crystals().map(node => getComputedStyle(node).animationDuration.split(',')[0])
      const independent = new Set(flights).size > 2 && crystals().every(node => {
        const style = getComputedStyle(node)
        return style.pointerEvents === 'none' && node.getAnimations().length > 0
      })
      const speeds = canvases().map(canvas => getComputedStyle(canvas).animationDuration)
      const idleBright = bright()
      body.classList.add('unfocused')
      await Promise.resolve()
      const paused = getComputedStyle(canvases()[0]!).animationPlayState
      const frozen = crystals().length === flights.length &&
        crystals().every(node => getComputedStyle(node).animationPlayState === 'paused')
      body.classList.remove('unfocused')
      body.classList.add('still')
      await Promise.resolve()
      const still = pixels()
      const stillCrystals = crystals().length
      const staticBright = bright(1)
      const merged = canvases()[0] === front && !far!.isConnected && !far!.width && !far!.height
      const staticAnimation = getComputedStyle(front!).animationName
      const staticMask = getComputedStyle(front!.parentElement!).maskImage
      body.classList.add('playing')
      await Promise.resolve()
      const stillPlaying = pixels()
      body.classList.remove('still')
      await Promise.resolve()
      const playing = pixels()
      const playingCrystals = crystals().length
      const playingAnimation = getComputedStyle(canvases()[0]!).animationName
      const playingBright = bright(1)
      const previous = [...document.querySelectorAll<HTMLCanvasElement>('.snow canvas')]
      body.classList.add('unfocused')
      await Promise.resolve()
      const behindGame = document.querySelectorAll('.snow').length
      const released = previous.every(canvas => !canvas.width && !canvas.height)
      body.classList.remove('unfocused')
      await Promise.resolve()
      const restored = pixels()
      const refocused = getComputedStyle(canvases()[0]!).animationName
      body.classList.remove('playing')
      await Promise.resolve()
      const resumed = canvases().length === 2 && seamless() &&
        canvases().every(node => getComputedStyle(node).animationPlayState === 'running')
      body.classList.add('asleep')
      await Promise.resolve()
      return { independent, frozen, stillCrystals, playingCrystals,
        idle, idleBright, idleLoop, playingAnimation, paused, speeds, still, staticBright, merged, staticAnimation, staticMask,
        stillPlaying, playing, playingBright, behindGame, released, restored, refocused, resumed, tray: pixels() }
    } finally { body.className = saved }
  })
  expect(snow.idle).toHaveLength(2)
  expect(snow.independent).toBe(true)
  expect(snow.frozen).toBe(true)
  expect(snow.stillCrystals).toBe(0)
  expect(snow.playingCrystals).toBe(0)
  expect(snow.playing).toHaveLength(1)
  expect(snow.idleLoop).toBe(true)
  expect(snow.playingAnimation).toBe('none')
  expect(snow.speeds[0]).not.toBe(snow.speeds[1])
  expect(snow.still).toHaveLength(1)
  expect(snow.stillPlaying).toHaveLength(1)
  expect(snow.still[0]).toBeGreaterThan(0)
  expect(snow.still[0]).toBeLessThanOrEqual(256_000)
  expect(snow.stillPlaying[0]).toBeGreaterThan(0)
  expect(snow.stillPlaying[0]).toBeLessThanOrEqual(144_000)
  expect(snow.staticBright).toBe(true)
  expect(snow.staticAnimation).toBe('none')
  expect(snow.staticMask).toBe('none')
  expect(snow.merged).toBe(true)
  expect(snow.idle[0]).toBeLessThanOrEqual(192_000)
  expect(snow.idle[1]).toBeLessThanOrEqual(512_000)
  expect(snow.playing).toEqual(snow.stillPlaying)
  expect(snow.playing[0]).toBeLessThan(snow.idle[1]!)
  expect(snow.idleBright && snow.playingBright).toBe(true)
  expect(snow.paused).toBe('paused')
  expect(snow.behindGame).toBe(0)
  expect(snow.released).toBe(true)
  expect(snow.restored).toEqual(snow.playing)
  expect(snow.refocused).toBe('none')
  expect(snow.resumed).toBe(true)
  expect(snow.tray).toEqual([])
  await page.setViewportSize({ width: 850, height: 620 })
  const active = page.locator('.bannerPage:not([inert])')
  // The animation can advance during the resize and snow checks on a slow host.
  await page.locator('.dots button').first().click()
  await expect(active.locator('h1')).toContainText('Публикация')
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
  await expect(entries.nth(20)).toBeFocused({ timeout: 1200 })
  await entries.nth(20).press('Enter')
  await expect(detail).not.toContainText('Полное описание')
  await entries.nth(20).press('Enter')
  await expect(detail).toContainText('Полное описание')
  expect(await page.evaluate(() => sessionStorage.readCount)).toBe('3')
  expect(errors).toEqual([])
})
