import { expect, test, type Page } from '@playwright/test'
import type { Snapshot, Values } from '../../src/bridge/ipc'

async function openLauncher(page: Page, width: number) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width, height: 760 })
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort())
  await page.addInitScript(() => {
    // Playwright also runs init scripts inside embedded players with isolated storage.
    if (window !== window.top) return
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
        const input = args as { message?: string; expectedRevision?: number; values?: Values; request?: unknown }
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
        if (name === 'launch_game' || (name === 'dispatch' && input.message && /^(server\d+:|stopWait:|focusRage$|revealLaunch:)/.test(input.message)))
          sessionStorage.launchCommands = JSON.stringify([...JSON.parse(sessionStorage.launchCommands || '[]'), name === 'launch_game' ? input.request : input.message])
        if (name === 'launch_game' && sessionStorage.launchFailure) throw Error(sessionStorage.launchFailure)
        if (name === 'dispatch' && input.message?.startsWith('excerpt:')) {
          const [, id, token] = input.message.split(':')
          if (id && token) sessionStorage.setItem(id, token)
        }
        if (name === 'dispatch' && input.message?.startsWith('checkPaths:'))
          sessionStorage.pathRequest = input.message.slice('checkPaths:'.length)
        if (name === 'dispatch' && input.message?.startsWith('pick')) sessionStorage.picked = input.message
        if (name === 'dispatch' && (input.message === 'projects' || input.message === 'devRefresh'))
          sessionStorage[input.message] = String(Number(sessionStorage[input.message] || 0) + 1)
        if (name === 'dispatch' && input.message === 'refresh')
          sessionStorage.refreshes = String(Number(sessionStorage.refreshes || 0) + 1)
        if (name === 'dispatch' && input.message === 'manualHistory')
          sessionStorage.manualChecks = String(Number(sessionStorage.manualChecks || 0) + 1)
        if (name === 'dispatch' && input.message === 'wiki') sessionStorage.openedWiki = '1'
        if (name === 'dispatch' && input.message?.startsWith('article')) sessionStorage.openedArticle = input.message
        if (name === 'dispatch' && sessionStorage.failCommand && sessionStorage.failCommand === input.message) {
          delete sessionStorage.failCommand
          throw Error('test IPC failure')
        }
        if (name === 'dispatch' && input.message === 'manualHistory' && sessionStorage.retry) {
          send({ payload: { history: [{ tag: 'v0.8.92', body: 'Описание выпуска', date: '2026-12-19' }] } })
        }
        if (name === 'dispatch' && input.message === 'ready') {
          send({ payload: { games: [{ edition: 'Legacy', active: true }], rage: true } })
          send({ payload: { list: [
            { id: 'server26', name: 'Mirror', players: 123, max: 4000, online: true },
            { id: 'server2', name: 'Eclipse', players: 543, max: 3000, online: true },
          ], news: [] } })
        }
        return undefined
      } },
    }
  })
  await page.goto('/')
  return errors
}

test('direct play waits once, leaves external windows alone and stays passive during GTA V', async ({ page }) => {
  const errors = await openLauncher(page, 1100)
  const play = page.locator('#play')
  const stop = page.locator('#stopWait')
  const request = { serverId: 'server26', edition: 'Legacy', installIfMissing: false }
  const commands = () => page.evaluate(() => JSON.parse(sessionStorage.launchCommands || '[]'))
  const send = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  const passive = async (label: string) => {
    await expect(play).toHaveText(label)
    await expect(play).toBeDisabled()
    await expect(page.locator('#launchPanel,#focusRage,#revealLaunch')).toHaveCount(0)
    await play.evaluate(button => {
      if (button instanceof HTMLButtonElement) button.click()
    })
  }
  await expect(play).toHaveText('Играть')
  await play.click()
  await passive('Проверка…')
  await expect(stop).toBeHidden()
  await send({ rageSetupStage: 'confirm' })
  await passive('Запуск…')
  const pending = { game: '', pending: 'Mirror', waitId: 'first' }
  await send({ ...pending, rageInstalling: true })
  await passive('Запуск…')
  await send({ ...pending, rageRunning: true })
  await passive('Запуск…')
  await expect(stop).toHaveText('Не ждать')
  await stop.click()
  await send({ game: '', cancelled: 'first', rageRunning: true })
  await expect(stop).toBeHidden()
  await passive('RAGE MP открыт')
  expect(await commands()).toEqual([request, 'stopWait:first'])
  await send({ game: '' })
  await expect(play).toHaveText('Играть')
  await expect(play).toBeEnabled()
  await play.click()
  await send({ ...pending, waitId: 'second', gameStarting: true })
  await passive('Запуск…')
  await send({ game: 'Legacy', rageRunning: true })
  await passive('В игре')
  await expect(stop).toBeHidden()
  await send({ game: '' })
  await expect(play).toHaveText('Играть')
  await expect(play).toBeEnabled()
  await send({ games: [{ edition: 'Legacy', active: true }], rage: false })
  await send({ ...pending, waitId: 'setup', rageInstalling: true })
  await passive('Установка RAGE MP…')
  expect(await commands()).toEqual([request, 'stopWait:first', request])
  expect(errors).toEqual([])
})

test('cancelling a keyboard wait returns focus unless the user moved it', async ({ page }) => {
  await openLauncher(page, 850)
  const play = page.locator('#play')
  const send = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  for (const waitId of ['first', 'second']) {
    await play.press('Enter')
    await send({ game: '', pending: 'Mirror', waitId })
    await page.locator('#stopWait').press('Enter')
    if (waitId === 'second') await page.locator('#select').focus()
    await send({ game: '', cancelled: waitId })
    await expect(play).toBeEnabled()
    await expect(waitId === 'first' ? play : page.locator('#select')).toBeFocused({ timeout: 1500 })
  }
})

test('cancelled launch, missing IPC reply and game timeout each require a new Play action', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 850)
  const play = page.locator('#play')
  const mode = page.locator('#mode b')
  const send = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  await page.evaluate(() => { sessionStorage.launchFailure = 'Запуск RAGE MP отменён в Windows.' })
  await play.press('Enter')
  await expect(play).toHaveText('Играть')
  await expect(mode).toHaveText('Готово к запуску')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(play).toBeFocused({ timeout: 1500 })
  await page.evaluate(() => { delete sessionStorage.launchFailure })
  await page.keyboard.press('Enter')
  await expect(play).toHaveText('Проверка…')
  await page.clock.fastForward(10_001)
  await expect(play).toHaveText('Играть')
  await expect(mode).toHaveText('Не удалось проверить запуск игры')
  await play.press('Enter')
  await send({ game: '', pending: 'Mirror', waitId: 'late' })
  await expect(play).toHaveText('Запуск…')
  await send({ game: '', timedOut: true })
  await expect(page.getByRole('dialog', { name: 'Время ожидания запуска истекло' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(play).toBeFocused()
  await send({ game: '', pending: 'Mirror', waitId: 'late' })
  await expect(mode).toHaveText('Время ожидания запуска истекло')
  await expect(play).toHaveText('Играть')
  await expect(play).toBeEnabled()
  expect(await page.evaluate(() => JSON.parse(sessionStorage.launchCommands))).toHaveLength(3)
  expect(errors).toEqual([])
})

test('one server poll per two minutes, none while playing on home or in tray', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 1100)
  await expect(page.locator('#status')).toHaveText('666 онлайн')
  const polls = () => page.evaluate(() => Number(sessionStorage.refreshes || 0))
  const update = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  expect(await polls()).toBe(0)
  await page.clock.runFor(120_000)
  expect(await polls()).toBe(1)
  await page.clock.runFor(120_000)
  expect(await polls()).toBe(2)
  await update({ game: 'Legacy', initialGame: true })
  await page.clock.runFor(240_000)
  expect(await polls()).toBe(2)
  await update({ inTray: true })
  await update({ game: '' })
  await page.clock.runFor(240_000)
  expect(await polls()).toBe(2)
  expect(errors).toEqual([])
})

test('active feeds refresh independently and do not poll in the tray', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 1100)
  await expect(page.locator('#status')).toHaveText('666 онлайн')
  const reply = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  const checks = () => page.evaluate(() => [Number(sessionStorage.projects || 0), Number(sessionStorage.devRefresh || 0)])
  const project = [{ id: 'article1', title: 'Проверка', date: '2026-12-19' }]
  await reply({ project })
  await reply({ patches: [{ id: 'p-1', title: 'Проверка', date: '2026-12-19', lines: ['Тест'] }] })
  await page.clock.fastForward(9 * 60_000)
  expect(await checks()).toEqual([0, 0])
  await page.clock.fastForward(91_000)
  expect(await checks()).toEqual([1, 0])
  await reply({ project })
  await reply({ inTray: true })
  await page.clock.fastForward(16 * 60_000)
  expect(await checks()).toEqual([1, 0])
  await reply({ inTray: false })
  await page.locator('#news').click()
  expect(await checks()).toEqual([2, 1])
  expect(errors).toEqual([])
})

test('returning from the tray expires old counts without an offline event and allows a live refresh', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 1100)
  const reply = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  const status = page.locator('#status')
  await expect(status).toHaveText('666 онлайн')
  await page.locator('#servers').click()
  await page.locator('.availableSlots').click()
  await expect(page.locator('.pickServer')).toHaveCount(2)
  await reply({ inTray: true })
  await page.clock.fastForward(180_001)
  await reply({ inTray: false })
  await expect(status).toHaveText(/Устарело.*\d\d:\d\d/)
  await expect(page.locator('.serverEmpty')).toContainText('Без свежих данных')
  await expect(page.locator('#play')).toContainText('Обновить')
  await page.locator('#profile').click()
  await expect(page.locator('.profileServer')).toContainText(/123.*Устарело/)
  await page.locator('#home').click()
  await expect(page.locator('#serverTime')).toContainText('Было')
  await expect(page.locator('#short .quick').first()).toContainText('123')
  await reply({ list: [
    { id: 'server26', name: 'Mirror', players: 231, max: 4000, online: true },
    { id: 'server2', name: 'Eclipse', players: 543, max: 3000, online: false },
  ] })
  await expect(status).toHaveText('231 онлайн')
  await expect(page.locator('#play')).toContainText('Играть')
  expect(errors).toEqual([])
})

for (const width of [1100, 1600]) test('profile migration and navigation at ' + width, async ({ page }) => {
  const errors = await openLauncher(page, width)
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
  await settings.fill('кэш')
  await expect(page.getByText('Кэш новостей', { exact: true })).toBeVisible()
  await expect(settings).toBeFocused()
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
  const search = page.getByRole('searchbox', { name: 'Поиск сервера' })
  await search.fill('Mir')
  const row = page.locator('#content .row:visible')
  await expect(row).toHaveCount(1)
  await row.evaluate(node => node.setAttribute('data-test-original', 'yes'))
  await search.evaluate(node => {
    const input = node as HTMLInputElement
    input.setSelectionRange(1, 3)
    const list = [
      { id: 'server26', name: 'Mirror', players: 321, max: 4000, online: true },
      { id: 'server2', name: 'Eclipse', players: 543, max: 3000, online: true },
    ]
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { list, news: [] } }))
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { ping: 'server26', ms: 99 } }))
  })
  await expect(row).toHaveAttribute('data-test-original', 'yes')
  await expect(row).toContainText('321')
  await expect(search).toBeFocused()
  expect(await search.evaluate(node => {
    const field = node as HTMLInputElement
    return [field.selectionStart, field.selectionEnd]
  })).toEqual([1, 3])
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
  expect(await page.evaluate(() => sessionStorage.manualChecks)).toBe('1')
  await expect(panel.locator('.entry')).toHaveCount(1)
  await offline()
  await expect(panel).toContainText('Показана сохранённая история')
  await expect(panel.locator('.entry')).toHaveCount(1)
  await launcher.press('Home')
  await expect(game).toBeFocused()
  await expect(game).toHaveAttribute('aria-selected', 'true')
  expect(errors).toEqual([])
})

test('community, notices and toast across shell navigation and resize', async ({ page }) => {
  const errors = await openLauncher(page, 850)
  const community = page.getByRole('button', { name: 'Сообщество' })
  const menu = page.getByRole('menu', { name: 'Сообщество' })
  const items = menu.getByRole('menuitem')
  const bell = page.getByRole('button', { name: 'Уведомления' })
  const notices = page.getByRole('region', { name: 'Уведомления' })
  const updated = page.locator('#updates')

  await page.locator('#profile').click()
  await community.press('ArrowUp')
  await expect(menu).toBeInViewport({ ratio: 1 })
  await expect(items.last()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(community).toBeFocused()
  await expect(page.locator('#profile')).toHaveAttribute('aria-current', 'page')
  await community.click()
  await items.filter({ hasText: 'Вики' }).click()
  await expect(menu).toBeHidden()
  expect(await page.evaluate(() => sessionStorage.openedWiki)).toBe('1')

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { version: '0.8.93' } }))
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { diagnosticSaved: true } }))
  })
  const toast = page.locator('output.uiToast')
  await expect(toast).toHaveText('Сводка сохранена')
  await expect(toast).toBeInViewport({ ratio: 1 })
  await community.click()
  await bell.click()
  await expect(menu).toBeHidden()
  await expect(notices.locator('[data-notice=all]')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(notices.locator('[data-notice=unread]')).toBeFocused()
  await expect(notices).toBeInViewport({ ratio: 1 })
  await notices.getByRole('button', { name: /Непрочитанные/ }).click()
  await notices.getByRole('button', { name: /Установлена версия 0\.8\.93/ }).click()
  await expect(notices).toBeHidden()
  await expect(updated).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('tabpanel', { name: 'Лаунчер' })).toBeVisible()
  await bell.click()
  await expect(notices).toContainText('Вы всё прочитали')
  await page.setViewportSize({ width: 1600, height: 900 })
  await expect(notices).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(bell).toBeFocused()
  await expect(updated).toHaveAttribute('aria-current', 'page')

  for (const width of [1600, 850]) {
    await page.setViewportSize({ width, height: 720 })
    for (const id of ['home', 'servers', 'news', 'updates', 'profile', 'settings']) {
      const button = page.locator('#' + id)
      await button.click()
      await expect(button).toHaveAttribute('aria-current', 'page')
      const overflow = await page.locator('header,main,#content,footer').evaluateAll(elements =>
        elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.tagName))
      expect(overflow, id + ' at ' + width).toEqual([])
    }
  }
  expect(errors).toEqual([])
})

test('winter snow follows the rounded news card without covering the carousel gaps', async ({ page }) => {
  const errors = await openLauncher(page, 1320)
  await page.evaluate(() => {
    const project = [1, 2, 3].map(n => ({ id: 'article' + n, title: 'Новость ' + n, date: '2026-12-19' }))
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { project, cached: 'copy' } }))
    document.body.classList.remove('still')
    document.body.classList.add('winter')
  })
  const card = page.locator('.bannerPage:not([inert])')
  const snow = page.locator('.headline .snow')
  await expect(snow).toHaveCount(1)
  const contained = () => snow.evaluateAll(layers => layers.length > 0 && layers.every(layer => {
    const parent = layer.closest('.bannerPage')
    if (!parent || getComputedStyle(parent).clipPath === 'none') return false
    const a = parent.getBoundingClientRect(), b = layer.getBoundingClientRect()
    // The animation ends at the transparent stop. Still snow uses a single
    // full-height canvas with its fade baked into the image.
    const height = a.height * (document.body.classList.contains('still') ? 1 : 0.64)
    return Math.abs(a.x - b.x) < 1 && Math.abs(a.width - b.width) < 1 &&
      Math.abs(a.y - b.y) < 1 && Math.abs(height - b.height) < 1
  }))
  expect(await contained()).toBe(true)
  await expect(page.locator('aside > .snow')).toHaveCount(1)
  const scene = page.locator('.railCity')
  const landscape = () => scene.evaluate(node => getComputedStyle(node, '::before').backgroundImage)
  await expect(scene.locator('.skyline')).toBeHidden()
  expect(await landscape()).toContain('winter-city')
  const rect = (await card.boundingBox())!
  const x = rect.x + rect.width * 0.75
  await page.mouse.move(x, rect.y + 55)
  await page.mouse.down()
  await page.mouse.move(x - rect.width * 0.44, rect.y + 55, { steps: 4 })
  await expect(page.locator('.headline.sliding')).toHaveCount(1)
  expect(await contained()).toBe(true)
  await page.mouse.up()
  await expect(card.locator('h1')).toHaveText('Новость 2')
  await expect(snow).toHaveCount(1)
  expect(await contained()).toBe(true)
  await page.evaluate(() => document.body.classList.add('still'))
  await expect(card.locator('.snow canvas')).toHaveCount(1)
  await card.locator('.read').press('ArrowLeft')
  await expect(card.locator('h1')).toHaveText('Новость 1')
  expect(await contained()).toBe(true)
  await page.evaluate(() => document.body.classList.remove('winter'))
  await expect(page.locator('.snow')).toHaveCount(0)
  expect(await landscape()).toBe('none')
  await expect(page.locator('.railCity .skyline')).toBeVisible()
  expect(errors).toEqual([])
})

test('home keeps only the selected cover and one upcoming slide, and reuses the feed', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 1320)
  await page.locator('#servers').click()
  await page.locator('#home').click()
  const project = [1, 2, 3, 4].map(n => ({
    id: 'article' + n, title: 'Публикация ' + n, date: '2026-12-19',
    image: 'https://storage.gta5rp.com/images/news/thumb' + n + '.jpg',
    large: 'https://storage.gta5rp.com/images/news/cover' + n + '.jpg',
  }))
  const publish = () => page.evaluate(items => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { project: items, cached: 'copy' } }))
    return document.querySelectorAll('.bannerArt img:not([data-preview])').length
  }, project)
  expect(await publish()).toBe(1)
  await expect(page.locator('.bannerArt [data-preview]')).toHaveCount(4)
  const hero = page.locator('.headline')
  await hero.evaluate(element => element.setAttribute('data-test-home', 'mounted'))
  const full = page.locator('.bannerArt img:not([data-preview])')
  await page.clock.fastForward(2500)
  await expect(full).toHaveCount(1)
  await page.clock.fastForward(5600)
  await expect(full).toHaveCount(2)
  expect(await publish()).toBe(2)
  // Starting a game after the warm-up must also release the second large image.
  await page.evaluate(() => document.body.classList.add('playing'))
  await expect(full).toHaveCount(1, { timeout: 1000 })
  await expect(page.locator('.bannerPage:not([inert]) img:not([data-preview])')).toHaveCount(1)
  await page.evaluate(() => document.body.classList.remove('playing'))
  await page.clock.fastForward(250)
  await expect(full).toHaveCount(2)
  await hero.evaluate(el => {
    document.body.classList.remove('still')
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
  })
  await page.clock.runFor(64)
  await hero.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })))
  await page.clock.runFor(650)
  await expect(hero).not.toHaveClass(/sliding/)
  await page.evaluate(() => document.body.classList.add('playing', 'still'))
  await expect(full).toHaveCount(1, { timeout: 1000 })
  await page.evaluate(() => document.body.classList.remove('playing'))
  await page.locator('.dots button').nth(3).click()
  await expect(page.locator('.bannerPage:not([inert]) .bannerArt')).toHaveAttribute('data-article', 'article4')
  await expect(full).toHaveCount(1)
  await expect(page.locator('.bannerPage:not([inert]) img:not([data-preview])')).toHaveCount(1)
  await expect(hero).toHaveAttribute('data-test-home', 'mounted')
  expect(errors).toEqual([])
})

test('a single banner recovers when its reply and deadline arrive during a short minimise', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 1320)
  await page.locator('#servers').click()
  await page.locator('#home').click()
  await page.evaluate(() => {
    const project = [{ id: 'article1', title: 'Новость', date: '2026-12-19',
      image: 'https://storage.gta5rp.com/images/news/thumb.jpg',
      large: 'https://storage.gta5rp.com/images/news/full.jpg' }]
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { project } }))
  })
  await page.clock.fastForward(1100)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    const articleRequest = sessionStorage.article1
    if (!articleRequest) throw Error('Missing cover request')
    window.dispatchEvent(new CustomEvent('test-reply', {
      detail: { articleId: 'article1', articleRequest, lines: ['Обновление'] },
    }))
  })
  await page.clock.fastForward(600)
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.locator('.bannerArt img:not([data-preview])')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('home and article images release their sources in the tray and restore on return', async ({ page }) => {
  const errors = await openLauncher(page, 1600)
  await page.route('http://covers.localhost/**', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect width="100%" height="100%"/></svg>',
  }))
  const send = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  const project = Array.from({ length: 18 }, (_, i) => ({
    id: 'article' + i, title: 'Публикация ' + i, date: '2026-12-19',
    image: 'https://storage.gta5rp.com/images/news/thumb' + i + '.jpg',
    large: 'https://storage.gta5rp.com/images/news/cover' + i + '.jpg',
  }))
  await send({ project, cached: 'copy' })
  const banner = page.locator('.bannerPage:not([inert]) img:not([data-preview])')
  const sources = page.locator('#content img[src]')
  await expect(banner).toHaveJSProperty('naturalWidth', 960)
  await expect(page.locator('.fresh img').first()).toHaveJSProperty('naturalWidth', 960)
  await expect(page.locator('.fresh img').last()).not.toHaveAttribute('src')
  const strip = page.locator('.fresh')
  await strip.evaluate(el => { el.scrollLeft = el.scrollWidth })
  await expect(strip.locator('img').last()).toHaveJSProperty('naturalWidth', 960)
  await expect(strip.locator('img').first()).not.toHaveAttribute('src')
  await strip.evaluate(el => { el.scrollLeft = 0 })
  await expect(strip.locator('img').first()).toHaveJSProperty('naturalWidth', 960)
  await send({ inTray: true })
  await expect(sources).toHaveCount(0)
  await send({ inTray: false })
  await expect(banner).toHaveJSProperty('naturalWidth', 960)
  await page.locator('.bannerPage:not([inert]) .read').click()
  const articleId = await page.locator('.newsColumn').getAttribute('data-id')
  if (!articleId) throw Error('Missing selected article')
  const articleRequest = await page.evaluate(id => sessionStorage.getItem(id), articleId)
  await send({ articleId, articleRequest, lines: Array(50).fill('Обновление') })
  const cover = page.locator('.newsStory .articleCover img')
  await expect(cover).toHaveJSProperty('naturalWidth', 960)
  await expect(cover).toBeVisible()
  const story = page.locator('.newsStory')
  await story.evaluate(el => { el.scrollTop = 650 })
  await send({ inTray: true })
  await expect(sources).toHaveCount(0)
  await send({ inTray: false })
  await expect(cover).toHaveJSProperty('naturalWidth', 960)
  await expect(story).toHaveJSProperty('scrollTop', 650)
  expect(errors).toEqual([])
})

test('release checks recover after a rejected command and after a lost reply', async ({ page }) => {
  const errors = await openLauncher(page, 1320)
  await page.locator('#settings').click()
  await page.locator('[data-pane=launcher]').click()
  const check = page.getByRole('button', { name: /^Проверить · Проверять обновления/ })
  await page.evaluate(() => { sessionStorage.failCommand = 'manualHistory' })
  await check.click()
  await expect(check).toBeEnabled({ timeout: 2000 })
  await expect(page.locator('.settingsPane:visible')).toContainText('Не удалось проверить обновления')
  await page.clock.install()
  await check.click()
  await expect(check).toBeDisabled()
  await page.clock.fastForward(61000)
  await expect(check).toBeEnabled()
  await check.click()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: {
    history: [{ tag: 'v0.8.98', date: '2026-12-01', body: 'Готово' }],
  } })))
  await expect(page.locator('.settingsPane:visible')).toContainText('Установлена актуальная версия')
  expect(errors).toEqual([])
})

test('failed cancellation can be retried without resetting another download', async ({ page }) => {
  const errors = await openLauncher(page, 1320)
  await page.locator('#servers').click()
  await page.evaluate(() => {
    sessionStorage.failCommand = 'cancelDownload:active'
    window.dispatchEvent(new CustomEvent('test-reply', { detail: {
      progress: 10, downloadId: 'active', phase: 'download',
    } }))
  })
  const cancel = page.locator('#cancelDownload')
  await cancel.click()
  await expect(cancel).toBeEnabled({ timeout: 2000 })
  await cancel.click()
  await expect(cancel).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', {
    detail: { error: 'late', command: 'cancelDownload:old' },
  })))
  await expect(cancel).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: { downloadCancelled: true } })))
  await expect(cancel).toBeHidden()
  expect(errors).toEqual([])
})

test('the simulated desktop bridge stays in the launcher window', async ({ page }) => {
  const errors = await openLauncher(page, 1320)
  const nested = await page.evaluate(async () => {
    const frame = document.createElement('iframe')
    frame.srcdoc = '<p>Embedded player</p>'
    const ready = new Promise<void>(resolve => { frame.onload = () => resolve() })
    document.body.append(frame)
    await ready
    const injected = typeof frame.contentWindow?.__TAURI__ !== 'undefined'
    frame.remove()
    return injected
  })
  expect(nested).toBe(false)
  expect(errors).toEqual([])
})

test('portal covers bypass old WebView entries and compact articles keep their full text', async ({ page }) => {
  const errors = await openLauncher(page, 1600)
  const project = [
    { id: 'article135', title: 'Улучшения для организаций', date: '2026-10-14',
      large: 'https://storage.gta5rp.com/images/news/173e4645f911fc28d95f.jpg' },
    { id: 'article138', title: 'Дух Вайс-Сити', date: '2026-11-18',
      large: 'https://storage.gta5rp.com/images/news/625fd87815f9a65c1404.jpg' },
  ] as const
  await page.route('http://covers.localhost/**', route => {
    const url = new URL(route.request().url())
    const [width, height] = url.pathname === '/' ? [1920, 1080] :
      url.searchParams.get('src') === project[0].large ? [1000, 1000] : [348, 185]
    return route.fulfill({ contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>` })
  })
  const send = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  await page.locator('#news').click()
  await send({ project })
  const box = page.locator('.newsStory .articleCover')
  const cover = box.locator('img')
  for (const { id, large } of project) {
    await page.locator(`.newsList [data-id="${id}"]`).click()
    const articleRequest = await page.evaluate(key => sessionStorage.getItem(key), id)
    await send({ articleId: id, articleRequest, lines: ['Начало публикации', 'Последний абзац'] })
    await expect(cover).toHaveClass(/compactCover/)
    await expect(cover).toHaveAttribute('src', 'http://covers.localhost/news?src=' + encodeURIComponent(large))
    await expect(page.locator('.newsText p').last()).toHaveText('Последний абзац')
    await expect(box).toHaveCSS('float', 'right')
    expect(await box.evaluate(node => node.clientHeight)).toBeLessThanOrEqual(260)
  }
  await page.setViewportSize({ width: 1100, height: 760 })
  await expect(box).toHaveCSS('float', 'none')
  await expect(cover).toBeVisible()
  expect(errors).toEqual([])
})

test('long article keeps the first poster, plays only the selected clip and links to the original', async ({ page }) => {
  const errors = await openLauncher(page, 1100)
  const embeds: string[] = []
  await page.route('http://covers.localhost/**', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>',
  }))
  await page.route('https://www.youtube-nocookie.com/embed/**', route => {
    const path = new URL(route.request().url()).pathname
    embeds.push(path)
    return route.fulfill({ contentType: 'text/html', body: '<p>' + path + '</p>' })
  })
  const send = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  await page.locator('#home').click()
  await send({ project: [{ id: 'article1', title: 'Видеоновость', date: '2026-12-19' }] })
  const articleRequest = await page.evaluate(() => sessionStorage.article1)
  const lines = ['Раздел первый', ...Array(350).fill('Абзац'), 'Второй раздел', 'Заключение']
  await send({ articleId: 'article1', articleRequest, lines, video: '0gOSGfqpLfU',
    moreVideos: ['123456789_-'], truncated: true })
  const poster = 'http://covers.localhost/?src=' + encodeURIComponent('https://i.ytimg.com/vi/0gOSGfqpLfU/maxresdefault.jpg')
  await expect(page.locator('.bannerArt img:not([data-preview])')).toHaveAttribute('src', poster)
  await page.locator('.bannerPage .read').click()
  const story = page.locator('.newsStory')
  await expect(story.locator('.newsMovie img')).toHaveAttribute('src', poster)
  await expect(story.locator('.newsText p')).toHaveCount(lines.length)
  await expect(story.locator('.newsText p').first()).toHaveText('Раздел первый')
  await expect(story.locator('.newsText p').nth(351)).toHaveText('Второй раздел')
  await expect(story.locator('iframe')).toHaveCount(0)
  expect(embeds).toEqual([])
  await story.locator('.newsMovie').click()
  const player = story.frameLocator('iframe').locator('p')
  await expect(player).toHaveText('/embed/0gOSGfqpLfU')
  expect(embeds).toEqual(['/embed/0gOSGfqpLfU'])
  const clips = story.locator('.movieList button')
  await expect(clips.first()).toHaveAttribute('aria-pressed', 'true')
  await clips.last().click()
  await expect(player).toHaveText('/embed/123456789_-')
  expect(embeds).toEqual(['/embed/0gOSGfqpLfU', '/embed/123456789_-'])
  await expect(story.locator('iframe')).toHaveCount(1)
  await expect(clips.last()).toHaveAttribute('aria-pressed', 'true')
  await expect(story.locator('.newsText p').last()).toHaveText('Заключение')
  await story.getByRole('button', { name: 'Читать полностью на сайте' }).click()
  expect(await page.evaluate(() => sessionStorage.openedArticle)).toBe('article1')
  await send({ inTray: true })
  await expect(story.locator('iframe')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('article retry rejects late replies, preserves cached text and stops playback', async ({ page }) => {
  const errors = await openLauncher(page, 1320)
  await page.locator('#news').click()
  const send = async (detail: Record<string, unknown>) => {
    await page.evaluate(data => window.dispatchEvent(new CustomEvent('test-reply', { detail: data })), detail)
  }
  await send({ project: [
    { id: 'article1', title: 'Видеоновость', date: '2026-12-19' },
    { id: 'article2', title: 'Вторая статья', date: '2026-12-18' },
  ] })
  const articleId = 'article1'
  const token = () => page.evaluate(() => sessionStorage.getItem('article1'))
  const story = page.locator('.newsStory')
  await expect(story).toContainText('Загружаем публикацию')
  const first = await token()
  expect(first).toBeTruthy()
  await send({ articleId, articleRequest: first, lines: [] })
  await story.getByRole('button', { name: 'Повторить' }).click()
  const second = await token()
  expect(second).not.toBe(first)
  await send({ articleId, articleRequest: first, lines: ['Устаревший текст'] })
  await expect(story).toContainText('Загружаем публикацию')
  await send({ articleId, articleRequest: second, lines: ['Сохранённый текст'], savedStory: true })
  await story.getByRole('button', { name: 'Обновить' }).click()
  await expect(story).toContainText('Сохранённый текст')
  await send({ articleId, articleRequest: await token(), lines: [] })
  await expect(story).toContainText('Сохранённый текст')
  await story.getByRole('button', { name: /Обновить|Повторить/ }).click()
  await send({ articleId, articleRequest: await token(), lines: ['Новая версия'], video: 'test_123456' })
  await expect(story).toContainText('Новая версия')
  await expect(story).not.toContainText('Сохранённый текст')
  await story.locator('.newsMovie').click()
  await expect(story.locator('iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/test_123456/)
  await page.locator('.newsList [data-id="article2"]').click()
  await expect(story.locator('iframe')).toHaveCount(0)
  await expect(story).toContainText('Вторая статья')
  expect(errors).toEqual([])
})

test('damaged notifications are skipped and local paths are masked before storage', async ({ page }) => {
  const errors = await openLauncher(page, 1320)
  await expect(page.locator('#news')).toBeVisible()
  const records = await page.evaluate(() => {
    localStorage.slotAlerts = JSON.stringify([null, 'broken'])
    localStorage.failures = JSON.stringify([null, { desc: 45 },
      { id: 'previous', date: '2026-12-19', title: 'Старый отчёт', desc: 'Ошибка C:\\Private\\old' }])
    const send = (detail: unknown) => window.dispatchEvent(new CustomEvent('test-reply', { detail }))
    send({ list: [{ id: 'server26', name: 'Mirror', players: 123, max: 4000, online: true }] })
    send({ error: 'Ошибка записи D:\\Private\\new' })
    return { failures: localStorage.failures, journal: localStorage.journal }
  })
  for (const log of [records.failures, records.journal]) {
    expect(log).toContain('[локальный путь]')
    expect(log).not.toContain('Private')
  }
  expect(JSON.parse(records.failures)).toHaveLength(2)
  await page.getByRole('button', { name: 'Уведомления' }).click()
  await expect(page.getByText('Старый отчёт')).toBeVisible()
  expect(errors).toEqual([])
})

test('release tab checks on demand and preserves keyboard focus and cached notes', async ({ page }) => {
  const errors = await openLauncher(page, 880)
  await page.locator('#updates').press('Enter')
  await expect(page.locator('#content')).toBeFocused()
  const publish = () => page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: {
    history: [{ tag: 'v0.9.0', date: '2026-12-20', body: 'Стабильный выпуск' }],
  } })))
  await publish()
  await page.locator('#updates-tab-launcher').click()
  const button = page.getByRole('button', { name: 'Проверить обновления лаунчера' })
  await button.press('Enter')
  await expect(button).toBeFocused()
  await expect(button).toBeDisabled()
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => sessionStorage.manualChecks)).toBe('1')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: { releaseError: true } })))
  await expect(button).toBeFocused()
  await expect(button).toBeEnabled()
  await expect(page.locator('#updates-launcher')).toContainText('Показана сохранённая история')
  await expect(page.locator('#updates-launcher')).toContainText('Стабильный выпуск')
  await button.click()
  await publish()
  await expect(page.locator('#updates-launcher')).not.toContainText('Показана сохранённая история')
  expect(errors).toEqual([])
})

test('manual refresh coalesces repeated clicks, handles late replies and retries after a timeout', async ({ page }) => {
  const errors = await openLauncher(page, 1100)
  const refresh = page.locator('#refresh')
  await page.clock.install()
  await refresh.click()
  await refresh.press('Enter')
  await expect(refresh).toBeDisabled()
  expect(await page.evaluate(() => sessionStorage.refreshes)).toBe('1')
  await page.clock.fastForward(31000)
  await expect(refresh).toBeEnabled()
  await refresh.click()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: { offline: true } })))
  await expect(refresh).toBeEnabled()
  await refresh.click()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: { list: [
    { id: 'server26', name: 'Mirror', players: 32, max: 100, online: true },
  ], news: [] } })))
  await expect(refresh).toBeEnabled()
  await expect(page.locator('#status')).toContainText('32 онлайн')
  expect(errors).toEqual([])
})

test('manual refresh follows the visible screen and returns focus after a server choice', async ({ page }) => {
  const errors = await openLauncher(page, 850)
  await page.locator('#servers').click()
  const chart = page.getByRole('button', { name: 'График онлайна · Eclipse' })
  await chart.hover()
  await expect(chart).not.toHaveAttribute('title')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const reload = page.getByRole('button', { name: 'Обновить список серверов' })
  await reload.press('Enter')
  await expect(reload).toBeDisabled()
  await reload.press('Enter')
  expect(await page.evaluate(() => sessionStorage.refreshes)).toBe('1')
  await page.locator('#home').click()
  await expect(page.locator('#refresh')).toHaveAttribute('aria-busy', 'true')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: { list: [
    { id: 'server2', name: 'Eclipse', players: 31, max: 100, online: true },
  ], news: [] } })))
  await page.locator('#servers').press('Enter')
  await expect(reload).toBeEnabled()
  const search = page.getByRole('searchbox', { name: 'Поиск сервера' })
  await search.fill('Ecl')
  await search.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.locator('#select')).toBeFocused()
  await expect(page.locator('#name')).toHaveText('Eclipse')
  expect(await page.evaluate(() => sessionStorage.launchCommands)).toBeUndefined()
  await page.locator('#updates').click()
  const blog = page.getByRole('button', { name: 'Обновить журнал' })
  const before = await page.evaluate(() => Number(sessionStorage.devRefresh || 0))
  await blog.press('Enter')
  await blog.press('Enter')
  await expect(blog).toBeDisabled()
  expect(await page.evaluate(() => Number(sessionStorage.devRefresh))).toBe(before + 1)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: { patches: [] } })))
  await expect(blog).toBeEnabled()
  await expect(blog).toBeFocused()
  expect(errors).toEqual([])
})

test('release notes wait in tray and appear once after returning', async ({ page }) => {
  const errors = await openLauncher(page, 1100)
  await expect(page.locator('#intro')).toBeHidden()
  await page.clock.install()
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { inTray: true } }))
    window.dispatchEvent(new CustomEvent('test-reply', { detail: { version: '0.9.0', releaseNotes: 'Описание выпуска' } }))
  })
  await page.clock.fastForward(5000)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-reply', { detail: { inTray: false } })))
  await expect(page.locator('dialog[open]')).toContainText('Что нового в 0.9.0')
  await page.keyboard.press('Escape')
  await page.clock.fastForward(5000)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('manual game checks isolate retries and show local files separately from running stores', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 880)
  const reply = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  const request = () => page.evaluate(() => String(sessionStorage.pathRequest))
  const diagnostic = {
    checkedPaths: true, games: [{ edition: 'Legacy', active: true, platform: 'steam' }], rage: true,
    stores: { steam: false, egs: false, rgl: true },
    gameDiagnostics: {
      games: [{ edition: 'Legacy', store: 'Steam', status: 'ready' },
        { edition: 'Enhanced', store: 'Unknown', status: 'missing' }],
      stores: [{ name: 'Steam', status: 'ready' }, { name: 'Epic', status: 'missing' },
        { name: 'Rockstar', status: 'ready' }],
      rage: 'ready', updater: 'ready',
    },
  }
  await page.locator('#settings').click()
  const start = page.getByRole('button', { name: 'Проверить · Проверка запуска' })
  await start.press('Enter')
  const first = await request()
  expect(first).toMatch(/^\d+$/)
  const dialog = page.locator('dialog')
  await expect(dialog).toContainText('Проверяем файлы')
  await page.clock.fastForward(20_001)
  await dialog.getByRole('button', { name: 'Повторить' }).click()
  const second = await request()
  expect(second).not.toEqual(first)
  await reply({ ...diagnostic, pathRequest: first, games: [] })
  await expect(dialog).toContainText('Проверяем файлы')
  await reply({ ...diagnostic, pathRequest: second })
  await expect(dialog.locator('.serviceRow')).toHaveCount(7)
  await expect(dialog.locator('#pathChecks p')).toBeFocused()
  await expect(dialog).toContainText('Контрольная сумма совпадает')
  await expect(dialog).toContainText('Для Legacy не требуется')
  await dialog.locator('summary').press('Enter')
  await expect(dialog.locator('.serviceRow').filter({ hasText: 'Steam' }).last()).toContainText('Не запущен')
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await dialog.getByRole('button', { name: 'Проверить ещё раз' }).click()
  await reply({ ...diagnostic, pathRequest: await request(), gameDiagnostics: { rage: 'ready' } })
  await expect(dialog).toContainText('Не удалось проверить компоненты')
  await dialog.getByRole('button', { name: 'Повторить' }).click()
  await reply({ ...diagnostic, pathRequest: await request(), rage: false, rageRepair: true,
    gameDiagnostics: { ...diagnostic.gameDiagnostics, updater: 'incomplete' } })
  await expect(dialog).toContainText('Восстановить')
  await dialog.getByRole('button', { name: 'Указать путь к RAGE MP' }).click()
  await expect(dialog).not.toBeVisible()
  expect(await page.evaluate(() => sessionStorage.picked)).toBe('pickRage')
  await start.click()
  await reply({ ...diagnostic, pathRequest: await request() })
  await dialog.getByRole('button', { name: 'Указать путь к GTA V Enhanced' }).click()
  expect(await page.evaluate(() => sessionStorage.picked)).toBe('pickGame:Enhanced')
  await expect(start).toBeFocused()
  await start.press('Enter')
  const closed = await request()
  await page.keyboard.press('Escape')
  await reply({ ...diagnostic, pathRequest: closed, games: [], rage: false })
  await expect(dialog).not.toBeVisible()
  await expect(page.locator('#settings-game')).not.toContainText('GTA V Legacy не найдена')
  expect(errors).toEqual([])
})

test('release history retry keeps focus across failures and returns it to Check on success', async ({ page }) => {
  const errors = await openLauncher(page, 1320)
  const reply = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  await page.locator('#updates').click()
  await page.locator('#updates-tab-launcher').click()
  await reply({ releaseError: true })
  const retry = page.locator('#updates-launcher').getByRole('button', { name: 'Повторить' })
  await retry.press('Enter')
  await expect(retry).toBeFocused({ timeout: 1200 })
  await expect(retry).toBeDisabled()
  await reply({ releaseError: true })
  await expect(retry).toBeFocused()
  await expect(retry).toBeEnabled()
  await retry.press('Enter')
  await reply({ history: [{ tag: 'v0.9.4', date: '2026-12-20', body: 'Проверка' }] })
  await expect(page.locator('#checkRelease')).toBeFocused()
  expect(errors).toEqual([])
})

test('a stalled update hides stale estimates and a lost cancellation permits a second request', async ({ page }) => {
  await page.clock.install()
  const errors = await openLauncher(page, 1320)
  const send = (detail: object) => page.evaluate(payload => {
    window.dispatchEvent(new CustomEvent('test-reply', { detail: payload }))
  }, detail)
  await page.locator('#updates').click()
  await page.locator('#updates-tab-launcher').click()
  await send({ releaseError: true })
  await page.locator('#updates-launcher').getByRole('button', { name: 'Повторить' }).click()
  expect(await page.evaluate(() => sessionStorage.manualChecks)).toBe('1')
  await send({ history: [{ tag: 'v0.9.4', date: '2026-12-20', body: 'Проверка' }] })
  const check = page.locator('#checkRelease')
  const progress = page.locator('#updateNow')
  const cancel = page.locator('#cancelDownload')
  await send({ progress: 10, downloadId: 'live', phase: 'download', bytes: 1000000, total: 10000000 })
  await expect(progress).toContainText('Докачка 10%')
  await expect(check).toBeDisabled()
  await check.press('Enter')
  expect(await page.evaluate(() => sessionStorage.manualChecks)).toBe('1')
  await send({ progress: 20, phase: 'download', bytes: 2000000, total: 10000000, speed: 500000, eta: 16 })
  await expect(progress).toContainText('~16 с')
  await page.clock.fastForward(16_000)
  await expect(progress).toContainText('Ждём ответ · 20%')
  await expect(progress).not.toContainText('~16 с')
  await send({ progress: 20, phase: 'retry', source: 'GitHub' })
  await expect(progress).toHaveAttribute('title', 'GitHub')
  await send({ progress: 25, phase: 'download', bytes: 2500000, total: 10000000, speed: 500000, eta: 15 })
  await expect(progress).toContainText('~15 с')
  await cancel.click()
  await expect(cancel).toBeDisabled()
  await page.clock.fastForward(16_000)
  await expect(cancel).toBeEnabled()
  await expect(progress).toContainText('Ждём ответ · 25%')
  await expect(progress).not.toContainText('~15 с')
  await expect(check).toBeDisabled()
  await cancel.click()
  await send({ downloadCancelled: true })
  await expect(cancel).toBeHidden()
  await expect(check).toBeEnabled()
  expect(errors).toEqual([])
})
