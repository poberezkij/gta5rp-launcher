import { expect, test, type Page } from '@playwright/test'
import { checkAccess } from './accessibility'

async function open(page: Page, skin: string, motion = true) {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(({ skin, motion }) => {
    if (window !== window.top) return
    Object.assign(localStorage, { intro: 'true', motion: String(motion), check: 'false', skin, server: 'server26' })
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
  }, { skin, motion })
  await page.goto('/')
}

test('window dragging uses IPC without native WebView2 drag regions', async ({ page }) => {
  await open(page, 'original', false)
  await expect(page.locator('#intro')).toBeHidden()
  await expect(page.locator('#quickSearch')).toBeVisible()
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
    press('#quickSearch span')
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

async function openForAccess(page: Page, skin: string) {
  // Seasonal snow overlaps the navigation and its gradient prevents axe contrast checks.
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
    await page.keyboard.press('Escape')
    await expect(sidebar.getByRole('button', { name: 'Главная' })).toHaveAttribute('aria-current', 'page')
    await select.press('Tab')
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
    await expect(footer.getByRole('button', { name: 'Игра запущена' })).toBeDisabled()
    await checkAccess(footer)
  })
}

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

test('quick navigation filters pages and servers without starting a game', async ({ page }) => {
  await page.setViewportSize({ width: 850, height: 620 })
  await open(page, 'white', false)
  await expect(page.locator('#intro')).toBeHidden()
  const trigger = page.getByRole('button', { name: 'Раздел или сервер' })
  await trigger.click()
  const finder = page.getByRole('dialog', { name: 'Быстрый переход' })
  const field = finder.getByRole('combobox')
  await expect(field).toBeFocused()
  await checkAccess(finder)
  await field.fill('отсутствует')
  await expect(finder.getByRole('status')).toContainText('Ничего не найдено')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Control+k')
  await expect(finder).toHaveCount(1)
  await field.press('ArrowDown')
  await expect(finder.getByRole('option', { selected: true })).toContainText('Серверы')
  await field.press('Enter')
  await expect(page.locator('.serverTable')).toBeVisible()
  await page.keyboard.press('Control+k')
  await field.fill('miRr')
  await finder.getByRole('option', { name: /Mirror/ }).click()
  await expect(page.locator('#home')).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#name')).toHaveText('Mirror')
  await expect(page.locator('#play')).toHaveText('Играть')
})

test('quick navigation tracks server replies outside the home page', async ({ page }) => {
  await openForAccess(page, 'original')
  await page.locator('#settings').click()
  const update = (name: string) => page.evaluate(name => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: {
      list: [{ id: 'server9', name, players: 90, max: 2000, online: true }],
    } }))
  }, name)
  await update('Eclipse')
  await page.keyboard.press('Control+k')
  const field = page.getByRole('combobox', { name: 'Раздел или сервер' })
  await field.fill('Ecl')
  await expect(page.getByRole('option', { name: /Eclipse/ })).toBeVisible()
  await update('Sunrise')
  await expect(page.getByRole('option', { name: /Eclipse/ })).toHaveCount(0)
  await field.fill('Sun')
  await field.press('Enter')
  await expect(page.locator('#select')).toBeFocused()
  await expect(page.locator('#name')).toHaveText('Sunrise')
  await expect(page.locator('#play')).toHaveText('Играть')
})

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
