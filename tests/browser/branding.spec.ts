import { expect, test, type Page } from '@playwright/test'
import { checkAccess } from './accessibility'

async function open(page: Page, skin: string, motion = true, server = 'server26') {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(({ skin, motion, server }) => {
    if (window !== window.top) return
    Object.assign(localStorage, { intro: 'true', motion: String(motion), check: 'false', skin, server })
    let send: (event: { payload: unknown }) => void
    window.__TAURI__ = {
      event: { async listen(_, receive) {
        send = receive
        const reply = (event: Event) => receive({ payload: (event as CustomEvent<unknown>).detail })
        window.addEventListener('test-reply', reply)
        return () => window.removeEventListener('test-reply', reply)
      } },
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
  }, { skin, motion, server })
  await page.goto('/')
}

test('window dragging uses IPC without native WebView2 drag regions', async ({ page }) => {
  await open(page, 'original', false)
  await expect(page.locator('#intro')).toBeHidden()
  await expect(page.locator('#notices')).toBeVisible()
  const result = await page.evaluate(() => {
    const sent: string[] = []
    const core = window.__TAURI__.core
    const invoke = core.invoke
    core.invoke = async (name, args) => {
      const message = (args as { message?: string })?.message
      if (name === 'dispatch' && (message === 'drag' || message === 'max')) {
        sent.push(message)
        return
      }
      return invoke(name, args)
    }
    const press = (selector: string, detail = 1, button = 0) =>
      document.querySelector(selector)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, detail, button }))
    press('header')
    press('header', 2)
    press('aside')
    press('aside', 2)
    press('header', 1, 2)
    press('#notices svg')
    press('aside button')
    press('main')
    press('#noticeTray')
    press('#communityMenu')
    const region = [...document.querySelectorAll('header, aside, header *, aside *')]
      .find(el => ['drag', 'no-drag'].includes(getComputedStyle(el).getPropertyValue('-webkit-app-region')))
    return { region: region?.tagName, sent }
  })
  expect(result.sent).toEqual(['drag', 'max', 'drag', 'max'])
  expect(result.region).toBeUndefined()
})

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
    const overflow = await page.locator('h1:visible,h2:visible,h3:visible,#play').evaluateAll(nodes =>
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

test('the opening does not cover a ready launcher for a full second', async ({ page }) => {
  await open(page, 'original')
  const intro = page.locator('#introLogo')
  await expect(intro.locator('img')).toHaveCount(3)
  const duration = await intro.evaluate(scene =>
    scene.getAnimations({ subtree: true }).map(a => Number(a.effect?.getComputedTiming().endTime) / a.playbackRate))
  expect(duration.length).toBeGreaterThan(0)
  expect(Math.max(...duration)).toBeLessThanOrEqual(700)
  await expect(page.locator('#intro')).toBeHidden()
  await expect(intro.locator('img')).toHaveCount(0)
  await expect(page.locator('#play')).toBeEnabled()
})

async function openForAccess(page: Page, skin: string) {
  // Keep the decorative canvas out of axe contrast sampling.
  await page.addInitScript(() => { localStorage.season = 'off' })
  await open(page, skin, false)
  await expect(page.locator('#intro')).toBeHidden()
  await expect(page.locator('#play')).toHaveText('Играть')
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
}

for (const skin of ['original', 'white', 'oled']) {
  test('keyboard focus and stable navigation on ' + skin, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openForAccess(page, skin)
    const nav = page.getByRole('navigation', { name: 'Разделы лаунчера' })
    const first = nav.getByRole('button').first()
    const second = nav.getByRole('button').nth(1)
    await first.focus()
    await page.keyboard.press('Tab')
    await expect(second).toBeFocused()
    await expect(second).toHaveAccessibleName(/\S/)
    await expect(second).toHaveCSS('outline-style', 'solid')
    await expect(second).toHaveCSS('outline-width', '2px')
    const capture = async () => {
      const frame = () => nav.screenshot({ animations: 'disabled' })
      let current = await frame()
      await expect.poll(async () => {
        const previous = current
        current = await frame()
        return current.equals(previous)
      }).toBe(true)
      return current
    }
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
    await first.press('Enter')
    await expect(panel).toBeFocused()
    await expect(panel).toHaveCSS('outline-offset', '2px')
  })

  test('sidebar and launch actions on ' + skin, async ({ page }) => {
    await page.setViewportSize({ width: 850, height: 620 })
    await openForAccess(page, skin)
    const sidebar = page.getByRole('complementary')
    const footer = page.getByRole('contentinfo')
    const select = footer.getByRole('button', { name: 'Сервер Mirror' })
    const mode = footer.getByRole('button', { name: /Готово к запуску/ })
    const play = footer.getByRole('button', { name: 'Играть' })
    await expect(play).toBeEnabled()
    const hint = await select.locator('small').evaluate(label => getComputedStyle(label).color)
    await expect(select.locator('[data-glyph="chevron-up"]')).toHaveCSS('color', hint)
    await sidebar.getByRole('button', { name: 'Форум' }).hover()
    await checkAccess(sidebar)
    for (const control of [select, mode, play]) {
      await expect(control).toBeInViewport({ ratio: 1 })
      await control.hover()
      await checkAccess(footer)
    }
    await select.press('Enter')
    await expect(sidebar.getByRole('button', { name: 'Серверы' })).toHaveAttribute('aria-current', 'page')
    const search = page.getByRole('searchbox', { name: 'Поиск сервера' })
    await expect(search).toBeFocused()
    await page.keyboard.type('Mir')
    await page.keyboard.press('Escape')
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
    await page.keyboard.type('Mir')
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.pickServer')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(sidebar.getByRole('button', { name: 'Главная' })).toHaveAttribute('aria-current', 'page')
    await expect(select).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(mode).toBeFocused()
    await expect(mode).toHaveAccessibleDescription('Открыть настройки игры')
    await page.keyboard.press('Tab')
    await expect(play).toBeFocused()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Прямой запуск' })
    await expect(dialog).toBeVisible()
    await checkAccess(dialog)
    await page.keyboard.press('Escape')
    await expect(play).toBeFocused()
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', {
      detail: { game: 'Legacy', initialGame: true },
    })))
    await expect(footer.getByRole('button', { name: 'В игре' })).toBeDisabled()
    await expect(footer.locator('#mode b')).toHaveText('Игра запущена')
    await expect(footer.locator('#mode small')).toHaveText('GTA V Legacy')
    await checkAccess(footer)
  })

  test('launch recovery keeps Play stable and exposes the cause on ' + skin, async ({ page }) => {
    await page.setViewportSize({ width: 850, height: 620 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => { localStorage.directNoticeV1 = 'updater' })
    await openForAccess(page, skin)
    const send = (detail: object) => page.evaluate(payload => {
      window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
    }, detail)
    const footer = page.getByRole('contentinfo')
    const play = footer.locator('#play')
    const mode = footer.locator('#mode')
    const bounds = await play.boundingBox()
    const stable = async (label: string) => {
      await expect(play).toHaveAccessibleName(label)
      expect(await play.boundingBox()).toEqual(bounds)
      expect(await footer.locator('#mode b, #mode small, #play').evaluateAll(nodes =>
        nodes.filter(node => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight)
          .map(node => node.textContent))).toEqual([])
    }
    await expect(footer.locator('#editions')).toBeHidden()
    await expect(mode.locator('small')).toHaveText('GTA V Legacy · RAGE MP')
    await mode.focus()
    await page.keyboard.press('Tab')
    await expect(play).toBeFocused()
    await expect(play).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('Enter')
    await stable('Проверка…')
    await expect(play).toBeDisabled()
    await expect(play.locator('i')).toHaveCSS('animation-name', 'none')
    const error = 'Windows не запустила установщик RAGE MP'
    await send({ command: 'server', error })
    const failure = page.getByRole('dialog', { name: 'Не удалось открыть RAGE MP' })
    await expect(failure).toBeVisible()
    await page.keyboard.press('Escape')
    expect(await page.locator('output').isVisible()).toBe(false)
    await expect(play).toBeFocused()
    await expect(mode).toHaveAccessibleDescription('Открыть подробности ошибки')
    await expect(mode.locator('b')).toHaveText('Не удалось открыть RAGE MP')
    await stable('Играть')
    await expect(play).toBeEnabled()
    await checkAccess(footer)
    await page.keyboard.press('Shift+Tab')
    await expect(mode).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(failure).toContainText(error)
    await expect(failure.getByRole('button', { name: 'Открыть настройки' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(mode).toBeFocused()
    await expect(page.locator('#body .dialogActions')).toHaveCount(0)
    await send({ games: [{ edition: 'Legacy', active: true }, { edition: 'Enhanced' }], rage: true })
    const editions = footer.getByRole('group', { name: 'Версия GTA V для следующего запуска' })
    await editions.getByRole('button', { name: 'Enhanced' }).press('Enter')
    await expect(mode).toHaveAccessibleDescription('Открыть настройки игры')
    await expect(mode.locator('small')).toHaveText('GTA V Enhanced · RAGE MP')
    await play.press('Enter')
    await send({ game: '', pending: 'Mirror', waitId: 'w1', rageRunning: true })
    await stable('Запуск…')
    await expect(editions).toBeHidden()
    await send({ game: 'Enhanced', rageRunning: true })
    await stable('В игре')
    await expect(play).toBeDisabled()
    await expect(editions).toBeVisible()
    await editions.getByRole('button', { name: 'Legacy' }).press('Enter')
    await expect(mode.locator('small')).toHaveText('GTA V Enhanced')
    await send({ game: '' })
    await stable('Играть')
    await expect(mode.locator('small')).toHaveText('GTA V Legacy · RAGE MP')
  })

  test('social and dialog controls respond to hover on ' + skin, async ({ page }) => {
    await openForAccess(page, skin)
    const hover = async (selector: string) => {
      const button = page.locator(selector)
      await expect(button).toBeVisible()
      const before = await button.boundingBox()
      const background = await button.evaluate(node => getComputedStyle(node).backgroundColor)
      await button.hover()
      await expect(button).not.toHaveCSS('background-color', background)
      expect(await button.boundingBox()).toEqual(before)
    }
    await hover('.social [data-go=discord]')
    await hover('.social [data-go=telegram]')
    await page.locator('#servers').click()
    await page.locator('.watchServer').first().click()
    await hover('#dismiss')
  })
}

for (const change of ['edition', 'server']) {
  test('automatic ' + change + ' change does not inherit a launch failure', async ({ page }) => {
    await page.addInitScript(() => { localStorage.directNoticeV1 = 'updater' })
    await open(page, 'original', false, '')
    const send = (detail: object) => page.evaluate(payload => {
      window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
    }, detail)
    await page.locator('#play').click()
    await send({ command: 'server', error: 'Windows не запустила установщик RAGE MP' })
    await expect(page.getByRole('dialog', { name: 'Не удалось открыть RAGE MP' })).toBeVisible()
    await page.keyboard.press('Escape')
    const mode = page.locator('#mode')
    await expect(mode).toHaveAccessibleDescription('Открыть подробности ошибки')
    if (change === 'edition') await send({ games: [{ edition: 'Enhanced', active: true }], rage: true })
    else await send({ list: [{ id: 'server1', name: 'Downtown', players: 22, max: 2000, online: true }] })
    await expect(page.locator('#play')).toHaveAccessibleName('Играть')
    await expect(mode).toHaveAccessibleDescription('Открыть настройки игры', { timeout: 1500 })
  })
}

test('server search returns focus to the keyboard opener on cancellation', async ({ page }) => {
  await openForAccess(page, 'original')
  const search = page.getByRole('searchbox', { name: 'Поиск сервера' })
  for (const opener of ['.openServers', '#servers', '.profileServer', '.favoritePanel .uiCardHead button']) {
    if (opener === '.profileServer') await page.locator('#profile').press('Enter')
    const control = page.locator(opener)
    await control.press('Enter')
    await expect(search).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.pickServer')).toBeFocused()
    if (opener === '.profileServer') await page.keyboard.press('Escape')
    else await page.locator('.serverHead button').last().press('Enter')
    await expect(control).toBeFocused()
  }
})

test('high contrast keeps server, slide and article selection distinct from keyboard focus', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'light', reducedMotion: 'reduce' })
  await page.addInitScript(() => { localStorage.readArticles = JSON.stringify(['article0', 'article1']) })
  await openForAccess(page, 'original')
  await page.evaluate(() => {
    const send = (detail: object) => window.dispatchEvent(new CustomEvent('test-reply', { detail }))
    send({ project: Array.from({ length: 4 }, (_, i) => ({
      id: 'article' + i, title: 'Публикация ' + i, date: '2026-12-19',
    })) })
    send({ list: ['Mirror', 'Eclipse'].map((name, i) => ({
      id: i ? 'server2' : 'server26', name, players: 123, max: 4000, online: true,
    })) })
  })
  const marker = (selector: string) => page.locator(selector).evaluate(node => {
    const bar = getComputedStyle(node, '::before')
    return bar.content !== 'none' && bar.display !== 'none' && parseFloat(bar.borderInlineStartWidth) >= 3
  })
  const carousel = page.locator('.headline[tabindex]')
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ forcedColors: 'active', colorScheme, reducedMotion: 'reduce' })
    await page.locator('#content').focus()
    await page.keyboard.press('Tab')
    await expect(carousel).toBeFocused()
    expect(await carousel.evaluate(node => {
      const style = getComputedStyle(node, '::after')
      return [style.outlineStyle, style.outlineWidth, style.pointerEvents]
    }), colorScheme).toEqual(['solid', '2px', 'none'])
  }
  await page.locator('.quick:not(.selected)').focus()
  await expect(page.locator('#brand')).toHaveCSS('content', /logo-light.*\.svg/)
  expect(await marker('.quick.selected')).toBe(true)
  const dots = await page.locator('.dots button').evaluateAll(nodes =>
    nodes.map(button => getComputedStyle(button, '::before').borderTopWidth))
  expect(new Set(dots).size).toBe(2)
  await page.locator('#servers').press('Enter')
  await page.locator('.row:not(.selected) .pickServer').focus()
  expect(await marker('.row.selected')).toBe(true)
  await page.locator('#news').press('Enter')
  const active = page.locator('.newsList [aria-pressed=true]')
  await expect(active).toBeVisible()
  expect(await marker('.newsList [aria-pressed=true]')).toBe(true)
  await page.emulateMedia({ forcedColors: 'none' })
  const mark = active.locator('.readMark')
  await expect(mark).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  expect(await mark.evaluate(node => {
    const box = node.getBoundingClientRect()
    const row = node.closest('button')!.getBoundingClientRect()
    return Math.abs(box.top + box.height / 2 - row.top - row.height / 2)
  })).toBeLessThan(1)
})

test('high contrast keeps the selected filters visible after moving focus', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await openForAccess(page, 'original')
  const check = async (choice: string, next: string) => {
    const active = page.locator(choice)
    const inactive = page.locator(next)
    await active.press('Enter')
    await inactive.focus()
    await expect(inactive).toBeFocused()
    await expect(active).toHaveAttribute('aria-pressed', 'true')
    await expect(inactive).toHaveAttribute('aria-pressed', 'false')
    await expect(active).toHaveCSS('text-decoration-line', 'underline')
    await expect(inactive).toHaveCSS('text-decoration-line', 'none')
  }
  await page.locator('#notices').press('Enter')
  await check('[data-notice=unread]', '[data-notice=all]')
  await check('[data-notice=all]', '[data-notice=unread]')
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const send = (detail: object) => window.dispatchEvent(new CustomEvent('test-reply', { detail }))
    send({ list: ['Downtown', 'Eclipse', 'Rockford'].map((name, i) => ({
      id: 'server' + (i + 1), name, players: 123, max: 4000, online: true,
    })) })
    send({ patches: [{ id: 'p-0', title: 'Публикация', date: '2026-12-19', lines: ['Тема'] }] })
  })
  await page.locator('#servers').press('Enter')
  await page.locator('.serverHistory').first().press('Enter')
  await check('.compareServers button:nth-child(2)', '.compareServers button:last-child')
  await page.keyboard.press('Escape')
  await check('.availableSlots', '#favorites')
  await page.locator('.availableSlots').press('Enter')
  await check('#favorites', '.availableSlots')
  await page.locator('#updates').press('Enter')
  await check('.archiveBar button:last-of-type', '.archiveBar button:first-of-type')
  await check('.archiveBar button:first-of-type', '.archiveBar button:last-of-type')
  await page.locator('#profile').press('Enter')
  await page.locator('.legalLink').press('Enter')
  await check('.legalTabs [data-key=terms]', '.legalTabs [data-key=privacy]')
})

test('headings and community landmarks survive navigation', async ({ page }) => {
  await page.setViewportSize({ width: 850, height: 620 })
  await openForAccess(page, 'white')
  const document = page.locator('html')
  await page.locator('#community').press('Enter')
  await expect(page.getByRole('menu')).toBeVisible()
  await checkAccess(document)
  await page.keyboard.press('Escape')
  for (const id of ['servers', 'news', 'profile', 'updates', 'settings', 'home']) {
    await page.locator('#' + id).press('Enter')
    await expect(page.locator('#' + id)).toHaveAttribute('aria-current', 'page')
    await checkAccess(document)
  }
})

test('settings search highlights the matching group heading', async ({ page }) => {
  await openForAccess(page, 'original')
  await page.locator('#settings').press('Enter')
  await page.getByRole('searchbox', { name: 'Поиск настроек' }).fill('оформление')
  const heading = page.locator('#settings-appearance .paneTitle h2')
  await expect(heading).toBeVisible()
  expect(await heading.evaluate(el => Array.from(CSS.highlights.get('match') ?? [])
    .some(range => el.contains(range.startContainer) && range.toString() === 'Оформление'))).toBe(true)
})

test('a long server name and stale timestamp fit the compact window', async ({ page }) => {
  await page.setViewportSize({ width: 850, height: 620 })
  await openForAccess(page, 'white')
  const name = 'ОченьДлинноеНазваниеСервера'
  await page.evaluate(name => {
    const send = (detail: object) => window.dispatchEvent(new CustomEvent('test-reply', { detail }))
    send({ list: [{ id: 'server26', name, players: 123, max: 4000, online: true }] })
    send({ offline: true, portalIssue: 'request' })
  }, name)
  await expect(page.locator('#play')).toHaveText('Обновить')
  await expect(page.locator('#select')).toHaveAccessibleName('Сервер ' + name)
  await expect(page.locator('#name')).toHaveAttribute('title', name)
  await expect(page.locator('#serverTime')).toContainText('Было')
  await page.evaluate(async () => { await document.fonts.ready })
  const overflow = await page.locator('#select,.summary h2,#serverTime').evaluateAll(elements =>
    elements.filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .map(el => el.id || el.tagName))
  expect(overflow).toEqual([])
})

test('the header has no global search or Ctrl+K shortcut', async ({ page }) => {
  await openForAccess(page, 'original')
  const bell = page.locator('#notices')
  await bell.focus()
  await page.keyboard.press('Control+k')
  expect(await page.locator('#quickSearch, [aria-keyshortcuts="Control+k"], dialog[open]').count()).toBe(0)
  await expect(bell).toBeFocused()
})

for (const skin of ['original', 'white', 'oled']) {
  test('square toolbar buttons stay centred on ' + skin, async ({ page }) => {
    await openForAccess(page, skin)
    const bell = page.locator('#notices')
    for (const [width, height] of [[850, 620], [960, 720], [1320, 820]] as const) {
      await page.setViewportSize({ width, height })
      const geometry = await page.locator('header button:visible, #refresh').evaluateAll(buttons =>
        buttons.flatMap(button => {
          const box = button.getBoundingClientRect()
          const icon = button.querySelector('svg')!.getBoundingClientRect()
          const centred = Math.abs(icon.x + icon.width / 2 - box.x - box.width / 2) <= .5 &&
            Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2) <= .5
          return centred && box.width === box.height && box.width >= 28 ? [] :
            [{ id: button.id || button.getAttribute('data-go'), w: box.width, h: box.height, centred }]
        }))
      expect(geometry).toEqual([])
    }
    await bell.press('Enter')
    await expect(bell).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('#noticeTray')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(bell).toBeFocused()
    await page.locator('header [data-go=close]').hover()
    await expect(page.locator('header [data-go=close]')).toHaveCSS('color', 'rgb(255, 255, 255)')
  })
}

test('unread badge clears without resizing or obscuring the bell', async ({ page }) => {
  await page.setViewportSize({ width: 850, height: 620 })
  await page.addInitScript(() => {
    for (const kind of ['slotAlerts', 'failures']) {
      localStorage[kind] = JSON.stringify(Array.from({ length: 5 }, (_, i) =>
        ({ id: kind + i, title: 'Сообщение', desc: 'Событие', date: new Date().toISOString() })))
    }
  })
  await openForAccess(page, 'white')
  const bell = page.locator('#notices')
  await expect(bell).toHaveAccessibleName('Уведомления, непрочитанных 10')
  await expect(page.locator('#badge')).toHaveText('10')
  const before = await bell.boundingBox()
  expect(await page.evaluate(() => {
    const badge = document.querySelector('#badge')!.getBoundingClientRect()
    const next = document.querySelector('header [data-go=min]')!.getBoundingClientRect()
    return badge.top >= 2 && badge.right + 2 < next.left
  })).toBe(true)
  await bell.click()
  await page.locator('[data-notice=mark]').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#badge')).toBeHidden()
  await expect(bell).toHaveAccessibleName('Уведомления')
  expect(await bell.boundingBox()).toEqual(before)
})

for (const skin of ['original', 'white', 'oled']) {
  test('dialog text and primary actions are legible on solid ' + skin, async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(localStorage, { glass: 'false', 'gameFor.server26': 'Enhanced' })
    })
    await open(page, skin, false)
    await expect(page.locator('#intro')).toBeHidden()
    await expect(page.locator('#play')).toHaveText('Выбрать версию')
    await expect(page.locator('body')).toHaveClass(/solid/)
    const checkAction = async (selector: string) => {
      const button = page.locator(selector)
      await expect(button).toBeVisible()
      const accent = await button.evaluate(node => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--accent)'
        node.append(probe)
        const value = getComputedStyle(probe).color
        probe.remove()
        return value
      })
      await expect(button).toHaveCSS('background-color', accent)
      await checkAccess(page.locator('dialog[open]'))
      await button.hover()
      await checkAccess(page.locator('dialog[open]'))
      await page.keyboard.press('Escape')
    }
    await page.locator('#play').click()
    await checkAction('.editionFallback .installRelease')
    await page.locator('#servers').click()
    await page.locator('.watchServer').first().click()
    await checkAction('.slotSave')
    await page.locator('#settings').click()
    await page.locator('[data-pane=launcher]').click()
    await page.getByRole('button', { name: /^Проверить и восстановить ·/ }).click()
    await checkAction('#body .installRelease')
  })
}

test('light theme keeps the reading button and full-size viewer legible', async ({ page }) => {
  await openForAccess(page, 'white')
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: {
      project: Array.from({ length: 4 }, (_, i) => ({
        id: 'article' + i, title: 'Публикация ' + i, date: '2026-12-19',
      })),
    } }))
  })
  const read = page.locator('.headline .bannerPage:not([inert]) .read')
  await expect(read).toBeVisible()
  await page.locator('#content').focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('.headline')).toBeFocused()
  expect(await page.locator('.bannerPage:not([inert])').evaluate(node =>
    getComputedStyle(node, '::before').boxShadow)).not.toBe('none')
  await expect(read).toHaveCSS('color', 'rgb(19, 21, 26)', { timeout: 1000 })
  await page.setViewportSize({ width: 1320, height: 820 })
  await checkAccess(page.locator('header'))
  await checkAccess(page.locator('#content'))
  const targets = await page.locator('.dots button').evaluateAll(nodes =>
    nodes.filter(e => e.clientWidth >= 24 && e.clientHeight >= 24).length)
  expect(targets).toBe(4)
  const dialog = page.locator('dialog.uiModal')
  // Exercise the same viewer chrome without loading an external cover.
  await dialog.evaluate(element => {
    const cover = document.createElement('img')
    cover.className = 'fullCover'
    element.querySelector('#body')!.append(cover)
    element.querySelector('#title')!.textContent = 'Обложка'
    ;(element as HTMLDialogElement).showModal()
  })
  for (const solid of [true, false]) {
    await page.evaluate(solid => document.body.classList.toggle('solid', solid), solid)
    await expect(dialog).toHaveCSS('background-color', 'rgb(9, 10, 13)', { timeout: 1000 })
    await expect(page.locator('#dismiss')).toHaveCSS('color', 'rgb(255, 255, 255)')
  }
})

test('sidebar actions stay inside the rail at intermediate scales', async ({ page }) => {
  await openForAccess(page, 'original')
  for (const width of [1466, 1320, 1200, 1121, 1120, 1100, 1056, 981, 980, 901, 900, 880, 850]) {
    await page.setViewportSize({ width, height: Math.max(620, Math.round(width * 820 / 1320)) })
    const overflow = await page.locator('aside button').evaluateAll(nodes =>
      nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent))
    expect(overflow, 'sidebar at ' + width).toEqual([])
  }
})

test('Windows high contrast releases snow surfaces and restores the winter preference', async ({ page }) => {
  await page.addInitScript(() => { localStorage.season = 'on' })
  await open(page, 'original')
  await page.keyboard.press('Escape')
  const crystals = page.locator('aside .snow .crystal')
  await expect(crystals.first()).toBeVisible()
  const texture = await page.locator('aside .snow canvas').first().elementHandle()
  await page.emulateMedia({ forcedColors: 'active' })
  await expect(page.locator('.snow')).toHaveCount(0)
  expect(await texture.evaluate(node => (node as HTMLCanvasElement).width)).toBe(0)
  await page.emulateMedia({ forcedColors: 'none' })
  await expect(crystals.first()).toBeVisible()
})

test('Windows high contrast keeps switch position and state distinct without motion', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark', reducedMotion: 'reduce' })
  await openForAccess(page, 'white')
  await expect(page.locator('#brand')).toHaveCSS('content', 'normal')
  await page.locator('#settings').click()
  const toggle = page.getByRole('switch', { name: 'Пинг сервера' })
  const paint = () => toggle.evaluate(node => {
    const knob = getComputedStyle(node, '::before')
    return { track: getComputedStyle(node).backgroundColor, knob: knob.backgroundColor, position: knob.transform }
  })
  const before = await paint()
  await toggle.press('Space')
  const after = await paint()
  expect(before.position).not.toBe(after.position)
  expect(before.knob).not.toBe(before.track)
  expect(after.knob).not.toBe(after.track)
  await expect(toggle).toHaveCSS('outline-style', 'solid')
})

test('transparency switch affects the tray and dialogs without changing settings panels', async ({ page }) => {
  await openForAccess(page, 'original')
  await page.locator('#settings').click()
  await page.locator('[data-pane="appearance"]').click()
  const toggle = page.getByRole('switch', { name: 'Прозрачность' })
  const colors = () => page.evaluate(() => ['#noticeTray', 'dialog.uiModal', '.prefs .block'].map(selector => {
    const style = getComputedStyle(document.querySelector(selector)!)
    return { color: style.backgroundColor, filter: style.backdropFilter }
  }))
  await toggle.check()
  const translucent = await colors()
  await toggle.uncheck()
  const opaque = await colors()
  for (const index of [0, 1]) {
    expect(opaque[index]?.filter).toBe('none')
    expect(translucent[index]?.filter).not.toBe('none')
    expect(opaque[index]?.color).not.toEqual(translucent[index]?.color)
  }
  expect(opaque[2]).toEqual(translucent[2])
  await toggle.check()
  expect(await colors()).toEqual(translucent)
})
