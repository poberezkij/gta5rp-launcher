import { checkPaths, confirmRepair, previousResult } from './screens/maintenance.js'
import { askReporting, confirmDirect } from './screens/legal.js'
import { glyphs } from './icons.js'
import { brands } from './brands.js'
import { presets } from './domain/themes.js'
import { appearance, themeTransition } from './screens/appearance.js'
import { checkUpdates, showRelease, updateBar } from './screens/releases.js'
import { startupSteps } from './shell/intro.js'
import { state } from './core/state.js'
import { $, brand, content, icon, dialog } from './core/dom.js'
import { navigate, pages, render } from './core/navigation.js'
import { pageSize } from './screens/updates.js'
import { receiveArticle, switchSlide, stopPlayback } from './screens/news.js'
import { diagnostics, showJournal, showServices, observeService } from './screens/diagnostics.js'

function snowPixels(selector) {
  const layers = document.querySelectorAll(selector)
  const canvas = layers[0]?.querySelector('canvas')
  if (layers.length !== 1 || layers[0].children.length !== 2 || !canvas?.clientWidth || !canvas.clientHeight ||
      getComputedStyle(canvas).pointerEvents !== 'none') throw Error('Snow layer: ' + selector)
  const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
  if (!pixels.some((v,i) => i % 4 === 3 && v > 100)) throw Error('Empty snow: ' + selector)
  return getComputedStyle(canvas).transform
}

async function checkRotation(hero, count) {
  const current = hero.querySelector('.dots .current')
  const timer = current.getAnimations({subtree:true}).find(a => a.animationName === 'bannerTime')
  if (timer?.effect.getTiming().duration !== 11000) throw Error('Missing 11s banner timer')
  const expected = (state.slide + 1) % count
  timer.finish()
  for (let n = 0; n < 30 && state.slide !== expected; n++)
    await new Promise(resolve => setTimeout(resolve, 40))
  if (state.slide !== expected || current.classList.contains('current'))
    throw Error('Timer did not advance the carousel')
}

function checkThumbnails() {
  const thumbs = [...content.querySelectorAll('.newsThumb img')].filter(img => img.naturalWidth && img.clientWidth)
  for (const img of thumbs) {
    const slot = img.parentElement
    if (Math.abs(slot.clientWidth * 9 / 16 - slot.clientHeight) > 1 ||
        Math.abs(img.clientWidth * img.naturalHeight / img.naturalWidth - img.clientHeight) > 1 ||
        img.clientWidth > slot.clientWidth + 1 || img.clientHeight > slot.clientHeight + 1 ||
        getComputedStyle(img).objectFit !== 'contain')
      throw Error('News thumbnail does not fit its rounded frame')
  }
  return thumbs
}

async function capturePreview(name) {
  if (window.uiSmoke) return
  await new Promise((resolve) => setTimeout(resolve, 290))
  await window.__TAURI__.core.invoke('capture', { name })
  await new Promise((resolve) => setTimeout(resolve, 150))
}

function consentCheckbox(panel) {
  const input = panel.querySelector('.legalChoice input[type=checkbox]')
  const box = input.getBoundingClientRect()
  if (input.hasAttribute('role') || box.width !== box.height ||
      box.right >= input.nextElementSibling.getBoundingClientRect().left)
    throw Error('Consent must use a square checkbox before its label')
  return input
}

export async function checkWelcome(panel) {
  window.agreementReadyMs = Date.now() - Number(window.previewStarted)
  const check = consentCheckbox(panel)
  const go = panel.querySelector('.legalPrimary')
  if (!check.checked || go.disabled || !panel.open) throw Error('Default agreement controls')
  const invoke = window.__TAURI__.core.invoke
  if (await invoke('agreement', { action: 'status' })) throw Error('Unexpected agreement on preview')
  const refused = await invoke('dispatch', { message: 'watchReleases' }).then(() => false, () => true)
  if (!refused) throw Error('Release monitor started before acceptance')
  await capturePreview('welcome')
  check.click()
  if (!go.disabled || panel.querySelector('.legalPlain').disabled) throw Error('Cannot decline terms')
  go.click()
  if (await invoke('agreement', { action: 'status' })) throw Error('Unchecked agreement was accepted')
  panel.querySelector('.legalLinks button').click()
  const reader = document.querySelector('.legalReader')
  for (const tab of reader.querySelectorAll('.legalTabs button')) {
    tab.click()
    const page = reader.querySelector('.legalText')
    for (let n = 0; n < 60 && !page.children.length; n++)
      await new Promise((resolve) => setTimeout(resolve, 50))
    if (page.textContent.length < 500) throw Error('Document unavailable: ' + tab.dataset.key)
    if (tab.dataset.key === 'terms') await capturePreview('legal')
    if (tab.dataset.key === 'licenses' && !page.textContent.includes('WebView2Loader'))
      throw Error('Missing licence notices')
  }
  reader.querySelector('.legalPlain').click()
  if (!panel.open || !go.disabled) throw Error('Viewing documents accepted them')
  check.click()
  if (go.disabled) throw Error('Missing agreement action')
  go.click()
}

export async function checkReportOffer(panel) {
  const confirm = panel.querySelector('.legalPrimary')
  const decline = panel.querySelector('.legalPlain')
  const toggle = consentCheckbox(panel)
  if (!toggle || toggle.checked || !confirm.disabled || decline.disabled || !panel.open ||
      document.querySelector('.legalWelcome[open]')) throw Error('Invalid reporting step')
  await capturePreview('reports')
  toggle.click()
  if (confirm.disabled) throw Error('Reporting opt-in unavailable')
  toggle.click()
  if (!confirm.disabled || decline.disabled) throw Error('Reporting opt-out unavailable')
  decline.click()
}

// Force a scrollbar transition at narrow and wide reading widths.
function checkStoryLayout() {
  const pane = document.createElement('article')
  pane.className = 'newsStory'
  pane.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;height:240px'
  pane.innerHTML =
    '<div class="newsColumn"><h1>Заголовок</h1><div class="newsText"><p>Загрузка…</p></div></div>'
  content.append(pane)
  try {
    const shifts = []
    const title = pane.querySelector('h1')
    const paragraph = pane.querySelector('p')
    const movie = document.createElement('button')
    movie.className = 'newsMovie'
    movie.innerHTML = '<div class="movieCover"><img class="failed"></div><span><b>Смотреть видео</b></span>'
    title.after(movie)
    pane.style.width = '620px'
    if (movie.clientHeight > 64 || !movie.querySelector('b').clientWidth)
      throw Error('Missing compact video action without poster at ' + movie.clientWidth + '×' + movie.clientHeight)
    const poster = movie.querySelector('img')
    poster.className = 'loaded compactCover'
    poster.style.cssText = 'width:348px;height:185px'
    for (const width of [620, 1260]) {
      pane.style.width = width + 'px'
      const wide = width === 1260
      if (getComputedStyle(movie).float !== (wide ? 'right' : 'none') ||
          movie.clientHeight !== 185 || movie.clientWidth !== 348 || movie.querySelector('b').clientWidth)
        throw Error('Unexpected compact poster layout at ' + width + ' · ' + movie.clientWidth + '×' + movie.clientHeight)
      paragraph.style.height = 'auto'
      const start = title.getBoundingClientRect().left
      paragraph.style.height = '1000px'
      const end = title.getBoundingClientRect().left
      if (start !== end || paragraph.getBoundingClientRect().left !== end)
        throw Error('News layout shifted at ' + width)
      shifts.push(end - start)
    }
    return shifts
  } finally {
    pane.remove()
  }
}

// A short, repeatable WebView2 run for CI. Never starts the game or an update.
export async function smoke(receive) {
  const report = data => window.__TAURI__.core.invoke('report', {data})
  try {
    const screens = {}
    const server = {id:'server26', name:'Mirror', players:321, max:2000, online:true}
    Object.assign(state, {games:[{edition:'Legacy',active:true}], rage:true, releases:[], patches:[]})
    receive({offline:true, portalIssue:'format', snapshot:{time:Date.now()-60000, rows:[server]}})
    if (!$('status').textContent.includes('Формат') || !$('play').textContent.includes('Обновить'))
      throw Error('Stale address offered for play')
    for (const page of pages) {
      navigate(page)
      const start = performance.now()
      const first = content.firstElementChild
      $(page).click()
      if (!first || first !== content.firstElementChild || state.page !== page || !content.clientWidth)
        throw Error('Unstable page ' + page)
      if (page === 'servers' && !content.querySelector('.serverCount')?.textContent.includes('копия'))
        throw Error('Missing saved count')
      screens[page] = Math.round(performance.now()-start)
    }
    navigate('home')
    receive({list:[server],news:[]})
    if (state.offline || state.savedAt || !$('play').textContent.includes('Играть'))
      throw Error('Refresh did not restore play')
    for (const local of [true,false]) {
      const lookup = document.createElement('p')
      lookup.id = 'previousLookup'
      $('body').replaceChildren(lookup)
      dialog.showModal()
      previousResult('0.8.70', null, local)
      if (!dialog.textContent.includes(local ? 'Восстановить с компьютера' : 'Скачать и восстановить'))
        throw Error('Recovery source not shown')
      dialog.close()
    }
    const start = performance.now()
    await new Promise(resolve => setTimeout(resolve, 0))
    await report({screens, readyMs:window.agreementReadyMs, eventMs:Math.round(performance.now()-start),
      offlineRecovery:true, staleServers:true})
  } catch (error) {
    await report({error:String(error)})
  }
}

function runPreview() {
  window.addEventListener('unhandledrejection', (e) =>
    window.__TAURI__.core.invoke('report', { data: { error: String(e.reason) } }),
  )
  const readyMs = Date.now() - Number(window.previewStarted)
  if (localStorage.check === 'false') checkUpdates()
  if (window.soak) {
    const start = performance.now(),
      samples = []
    const report = (data) => window.__TAURI__.core.invoke('report', { data })
    window.addEventListener('error', e => report({ error: e.message || 'Unhandled error' }))
    window.__TAURI__.event.listen('preview-tick', () => {
      const elapsed = Math.floor((performance.now() - start) / 1000)
      const page = ['home', 'profile', 'servers', 'updates'][samples.length % 4]
      navigate(page)
      const existing = content.firstElementChild
      $(page).click()
      if (state.page !== page || !existing || content.firstElementChild !== existing) {
        return report({ error: 'Repeated navigation to ' + page, elapsed })
      }
      samples.push([elapsed, document.querySelectorAll('*').length, performance.memory?.usedJSHeapSize])
      if (elapsed >= (window.quickSoak ? 50 : window.shortSoak ? 300 : 3600)) {
        report({ samples, version: state.version, readyMs })
      }
    })
    return
  }
  setTimeout(
    () =>
      window.__TAURI__.core.invoke('report', {
        data: { error: 'preview timeout', steps: [...startupSteps] },
      }),
    75000,
  )
  const timer = setInterval(async () => {
    if (startupSteps.size < 4 || !state.releases || !$('intro').hidden) return
    if (state.previewUpdate && !document.querySelector('dialog[open]')) return
    clearInterval(timer)
    if (brand.hidden || !brand.naturalWidth) throw Error('Missing bundled logo')
    for (const file of ['logo-light', 'star', 'letters', 'letters-light']) {
      const image = new Image()
      image.src = file + '.svg'
      await image.decode()
      if (image.naturalWidth !== brand.naturalWidth) throw Error('Brand asset size ' + file)
    }
    const headingFont = getComputedStyle($('play')).fontFamily.split(',')[0].trim()
    for (const weight of [500, 700, 900]) {
      const faces = await document.fonts.load(weight + ' 20px ' + headingFont, 'GTA5RP')
      if (!faces.length) throw Error('Missing bundled font ' + weight)
    }
    if (state.previewUpdate) {
      if (
        !$('title').textContent.includes(state.version) ||
        !document.querySelector('.releasePrompt li')
      )
        throw Error('Missing update notes')
      document.querySelector('.releaseActions button').click()
    }
    askReporting()
    const reports = document.querySelector('.legalReports')
    if (consentCheckbox(reports).checked || state.reporting !== false)
      throw Error('Sentry changed before confirmation')
    reports.querySelector('.legalPlain').click()
    delete localStorage.directNoticeV1
    confirmDirect(() => { throw Error('Unexpected game launch') })
    await capturePreview('direct')
    document.querySelector('.legalDirect .legalPlain').click()
    if (localStorage.directNoticeV1) throw Error('Cancelled launch remembered')
    localStorage.directNoticeV1 = 'updater'
    confirmDirect(() => { throw Error('Unexpected installation') }, { server: 'Mirror', edition: 'Legacy' })
    const setupDialog = document.querySelector('.legalDirect[open]')
    if (setupDialog?.querySelector('.legalPrimary')?.textContent !== 'Установить и играть' ||
        !setupDialog.textContent.includes('Mirror · GTA V Legacy') ||
        setupDialog.scrollWidth > setupDialog.clientWidth + 1)
      throw Error('RAGE MP installation prompt missing or overflowing')
    await capturePreview('rageSetup')
    setupDialog.querySelector('.legalPlain').click()
    confirmDirect(() => { throw Error('Unexpected repair') }, { server: 'Mirror', edition: 'Legacy', repair: true })
    const repair = document.querySelector('.legalDirect[open]')
    if (repair?.querySelector('.legalPrimary')?.textContent !== 'Восстановить и играть' ||
        !repair.textContent.includes('Выбрать другую папку') || repair.scrollWidth > repair.clientWidth + 1)
      throw Error('RAGE MP recovery prompt missing or overflowing')
    await capturePreview('rageRepair')
    repair.querySelector('.legalPlain').click()
    delete localStorage.directNoticeV1
    navigate('servers')
    const historyButtons = content.querySelectorAll('.serverHistory')
    if (historyButtons.length !== state.servers.length || $('short').getClientRects().length)
      throw Error('Server list layout')
    if (historyButtons.length) {
      const page = content.querySelector('.serverPage')
      const searchBox = page.querySelector('.serverSearch input')
      const searchIcon = page.querySelector('.serverSearch i')
      const textLeft = searchBox.getBoundingClientRect().left + parseFloat(getComputedStyle(searchBox).paddingLeft)
      if (searchIcon.getBoundingClientRect().right >= textLeft)
        throw Error('Search icon overlaps text')
      for (const width of ['100%', '616px']) {
        page.style.width = width
        const columns = [...page.querySelectorAll('.serverColumns span')]
        for (const pick of page.querySelectorAll('.pickServer')) {
          for (const [index, cell] of [...pick.children].entries()) {
            const offset = cell.getBoundingClientRect().left - columns[index].getBoundingClientRect().left
            if (Math.abs(offset) > 1 || cell.scrollWidth > cell.clientWidth + 1)
              throw Error('Server column ' + index + ' at ' + width)
          }
        }
      }
      page.style.width = ''
      const openChart = historyButtons[0]
      openChart.focus({ preventScroll: true })
      openChart.dispatchEvent(new PointerEvent('pointerenter'))
      openChart.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 350))
      if (document.querySelector('.hintBubble:not([hidden])') || dialog.open || !openChart.getAttribute('aria-label'))
        throw Error('Graph button should stay quiet until activated')
      openChart.click()
      const plot = document.querySelector('dialog[open] canvas.populationPlot')
      if (!plot?.width || !plot.height || !document.querySelector('.populationMetrics') ||
          document.querySelectorAll('.populationControls .segments button').length !== 4)
        throw Error('Server history')
      const periods = document.querySelectorAll('.populationControls .segments button')
      periods[1].click()
      if (!periods[1].matches('.chosen[aria-pressed=true]') || periods[0].matches('.chosen'))
        throw Error('Incorrect chart period')
      const chips = document.querySelectorAll('.compareServers button')
      if (chips.length !== state.servers.length) throw Error('Compare choices')
      if (chips.length >= 3) {
        chips[1].click()
        chips[2].click()
        if (document.querySelectorAll('.compareServers button[aria-pressed=true]').length !== 3 ||
            (chips[3] && !chips[3].disabled)) throw Error('Comparison limit')
        periods[2].click()
        if (state.servers[0].max && document.querySelectorAll('.weekdaySummary>div').length !== 7)
          throw Error('Weekday stats')
        chips[1].click()
        chips[2].click()
      }
      periods[0].click()
      const rect = plot.getBoundingClientRect()
      plot.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.right - 19 }))
      await new Promise(resolve => requestAnimationFrame(resolve))
      if (!document.querySelector('.populationCaption').textContent.startsWith('23:00 – 00:00'))
        throw Error('Last hour of the day')
      plot.dispatchEvent(new PointerEvent('pointerleave'))
      await capturePreview('daily')
      document.querySelector('dialog').close()
    }
    const slots = content.querySelector('.availableSlots')
    slots.click()
    const expected = state.offline ? 0 : state.servers.filter((s) => s.online && s.players < s.max).length
    if (content.querySelectorAll('.row').length !== expected) throw Error('Free slot filter')
    slots.click()
    const field = content.querySelector('.tools input')
    field.value = 'xxxxx'
    field.dispatchEvent(new Event('input'))
    if (state.servers.length) {
      field.focus()
      field.setSelectionRange(1, 3)
      render()
      const current = content.querySelector('.tools input')
      if (current.value !== 'xxxxx' || current.selectionStart !== 1 || current.selectionEnd !== 3)
        throw Error('Search selection lost on refresh')
      content.querySelector('.serverEmpty button').click()
      if (state.serverFilter || state.slotsOnly || state.favoritesOnly) throw Error('Filter reset')
    }
    content.querySelector('.tools .segments button:nth-child(2)').click()
    const online = [...content.querySelectorAll('.row .serverCount strong')]
      .map((el) => Number(el.textContent.replace(/\s/g, '')))
      .filter(Number.isFinite)
    if (online.some((n, i) => i && online[i - 1] < n)) throw Error('Server sort')
    content.querySelector('.tools .segments button').click()
    navigate('settings')
    const openSettingsPane = id => content.querySelector('[data-pane="' + id + '"]').click()
    const activeSettingsPane = () => content.querySelector('.settingsPane:not([hidden])')
    const search = content.querySelector('.subnav input')
    search.value = 'Предпросмотр заставки'
    search.dispatchEvent(new Event('input'))
    if (activeSettingsPane() || content.querySelector('#settings-developer'))
      throw Error('Developer tools exposed in normal settings')
    search.value = 'кэш'
    search.dispatchEvent(new Event('input'))
    if (!content.querySelector('.pref:not([hidden])') || !CSS.highlights.get('match')?.size)
      throw Error('Search highlight')
    search.value = ''
    search.dispatchEvent(new Event('input'))
    if (activeSettingsPane()?.id !== 'settings-game' || content.querySelector('#launcherData').open)
      throw Error('Settings search did not restore the current pane')
    if (activeSettingsPane().textContent.includes('Способ запуска')) throw Error('Obsolete launch mode')
    openSettingsPane('launcher')
    const method = activeSettingsPane().querySelector('.segments button')
    method.focus()
    method.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    if (document.activeElement !== method.nextElementSibling) throw Error('Segment keyboard focus')
    openSettingsPane('game')
    const pathRows = activeSettingsPane().querySelectorAll('#gamePaths .pref')
    if (pathRows.length !== state.games.length + Number(!!state.rage)) throw Error('Unexpected game paths')
    checkPaths()
    for (let i=0; i<40 && !dialog.querySelector('.pathChecks .serviceRow'); i++)
      await new Promise(resolve => setTimeout(resolve, 75))
    const checkedFiles = [...dialog.querySelectorAll('.pathChecks .serviceRow b')].map(el => el.textContent)
    if (checkedFiles.join(',') !== 'GTA V,RAGE MP' ||
        dialog.scrollWidth > dialog.clientWidth + 2) throw Error('Path check layout')
    await capturePreview('paths')
    dialog.close()
    confirmRepair()
    if (!dialog.querySelector('.installRelease') || !dialog.textContent.includes(state.version))
      throw Error('Repair confirmation')
    dialog.close()
    openSettingsPane('about')
    if (activeSettingsPane().querySelectorAll('.pref').length !== 2 ||
        !activeSettingsPane().textContent.includes('Документы и права'))
      throw Error('Unexpected About items')
    openSettingsPane('launcher')
    if (!activeSettingsPane().querySelector('[aria-label*="Sentry"]'))
      throw Error('Reporting preferences missing')
    document.querySelector('output').hidden = true
    await capturePreview('launcher')
    for (let i = 0; i < 4; i++) $('settings').click()
    if (content.querySelector('#settings-developer')) throw Error('Developer tools opened too early')
    $('settings').click()
    if (activeSettingsPane()?.id !== 'settings-developer') throw Error('Developer shortcut')
    render()
    if (!activeSettingsPane().textContent.includes('Предпросмотр заставки')) throw Error('Developer tab lost')
    document.querySelector('output').hidden = true
    await capturePreview('developer')
    activeSettingsPane().querySelector('.paneTitle button').click()
    document.querySelector('output').hidden = true
    if (content.querySelector('#settings-developer') || localStorage.developerSettings)
      throw Error('Developer tab still visible')
    window.safeMode = true
    navigate('settings')
    openSettingsPane('appearance')
    const restore = [...content.querySelectorAll('button')].find(
      (el) => el.textContent === 'Вернуть сохранённое оформление',
    )
    if (!restore) throw Error('Missing recovery action')
    restore.click()
    if (window.safeMode || !content.querySelector('.themeEditor'))
      throw Error('Failed to exit safe mode')
    const iconsToTest = [...Object.keys(glyphs), ...Object.keys(brands)].map(icon)
    const tray = document.createElement('div')
    tray.style.cssText = 'visibility:hidden;position:fixed;inset:0;pointer-events:none'
    tray.append(...iconsToTest)
    document.body.append(tray)
    for (const el of iconsToTest) {
      const box = el.firstChild.getBBox()
      if (
        !(box.width || box.height) ||
        box.x < -0.1 ||
        box.y < -0.1 ||
        box.x + box.width > 24.1 ||
        box.y + box.height > 24.1
      )
        throw Error('SVG outside viewBox: ' + el.dataset.glyph)
    }
    tray.remove()
    const screens = {}
    const originalFavorites = state.favorites
    const sampleFavorites = state.servers.slice(0, 3).map(server => server.id)
    for (const name of pages) {
      if (name === 'profile') state.favorites = new Set(sampleFavorites)
      navigate(name)
      screens[name] = content.children.length
      const first = content.firstElementChild
      const position = content.scrollTop
      const animation = content.getAnimations()[0]
      const marker = document.querySelector('.movingMark')
      for (let i = 0; i < 4; i++) $(name).click()
      if (first !== content.firstElementChild || content.scrollTop !== position ||
          content.getAnimations()[0] !== animation || marker !== document.querySelector('.movingMark'))
        throw Error('Repeated sidebar click changed ' + name)
      if (['home', 'settings', 'updates', 'servers', 'profile'].includes(name)) {
        await new Promise((resolve) => setTimeout(resolve, 450))
        await window.__TAURI__.core.invoke('capture', { name })
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    }
    navigate('profile')
    if (!content.querySelector('.hubAccount') || !content.querySelector('.gamePanel') ||
        !content.querySelector('.favoritePanel') || content.querySelectorAll('.profilePanel').length !== 2)
      throw Error('Profile must show account, launch settings and favorites')
    const gameFacts = [...content.querySelectorAll('.gamePanel .gameFact small')].map(el => el.textContent)
    if (gameFacts.join(',') !== 'GTA V,Издание для запуска,RAGE MP') throw Error('Profile game details')
    if (content.querySelector('.profileStats, .sessionLine, .heat, .personalEdit, .openBackup'))
      throw Error('Unverified play statistics are still shown')
    if (content.querySelectorAll('.favoriteEntry').length !== sampleFavorites.length)
      throw Error('Favorite servers missing from profile')
    state.favorites = originalFavorites
    render()
    content.querySelector('.hubLogin').click()
    if (!document.querySelector('dialog[open] .installRelease')) throw Error('Discord sign-in details')
    document.querySelector('dialog').close()
    navigate('updates')
    if (state.patches.length) {
      const year = content.querySelector('.archiveBar button:last-of-type')
      year.click()
      if (!state.archiveYear || content.querySelector('select')) throw Error('Year filter failed')
      content.querySelector('.archiveBar button').click()
      const first = content.querySelector('.entry')
      for (let n = pageSize; n < state.patches.length; n += pageSize) {
        content.querySelector('.archiveMore').click()
        if (
          !first.isConnected ||
          content.querySelectorAll('.entry').length !== Math.min(n + pageSize, state.patches.length)
        )
          throw Error('Archive append failed')
      }
      if (content.querySelector('.archiveMore')) throw Error('Archive end failed')
    }
    const last = !!document.getElementById('excerpt' + state.patches.at(-1)?.id)
    const capture = async (name) => {
      await new Promise((resolve) => setTimeout(resolve, 480))
      await window.__TAURI__.core.invoke('capture', { name })
      await new Promise((resolve) => setTimeout(resolve, 240))
    }
    localStorage.covers = localStorage.rotate = 'false'
    navigate('home')
    if (!content.querySelector('.bannerArt') || !content.querySelector('.fresh .newsThumb'))
      throw Error('Old preferences suppressed covers')
    for (let n = 0; n < 30 && content.querySelector('.bannerArt:empty'); n++)
      await new Promise(resolve => setTimeout(resolve, 100))
    const strip = content.querySelector('.fresh')
    const stripOffset = strip && Math.min(37, strip.scrollWidth - strip.clientWidth)
    if (strip) {
      if (getComputedStyle(strip).scrollSnapType !== 'none') throw Error('Fresh strip snaps')
      strip.scrollLeft = stripOffset
    }
    if (content.querySelector('.headline[tabindex]')) {
      const banner = content.querySelector('.headline')
      const count = banner.querySelectorAll('.dots button').length
      const start = state.slide
      for (const [key, expected] of [['ArrowLeft', (start + count - 1) % count], ['ArrowRight', start]]) {
        banner.dispatchEvent(new KeyboardEvent('keydown', { key }))
        if (Number(banner.dataset.requested ?? state.slide) !== expected)
          throw Error('Wrong banner after rapid keyboard navigation')
      }
      switchSlide(1)
    }
    await new Promise((resolve) => setTimeout(resolve, 700))
    let serverSwitches = 0
    const hero = content.querySelector('.headline')
    const stories = state.projectNews?.length ? state.projectNews : state.news
    const dots = hero.querySelectorAll('.dots button')
    if (dots.length !== Math.min(stories.length, 4)) throw Error('Missing news slides')
    for (const [index, page] of [...hero.querySelectorAll('.bannerPage')].entries()) {
      const image = page.querySelector('img')
      if (!image) continue
      const art = image.parentElement
      const source = new URL(image.src).searchParams.get('src') || image.src
      const story = stories[index % dots.length]
      if ((!source.startsWith('https://i.ytimg.com/vi/') && source !== story.large && source !== story.image) ||
          image.offsetHeight > art.parentElement.clientHeight + 1 ||
          Math.abs(image.clientWidth * 9 / 16 - image.clientHeight) > 1 ||
          art.offsetTop !== 0 || getComputedStyle(art).filter !== 'none' || art.querySelector('canvas'))
        throw Error('Expected a wide news banner without blur')
    }
    if (hero.hasAttribute('tabindex')) {
      const bounds = hero.getBoundingClientRect()
      const visible = [...hero.querySelectorAll('.bannerPage')]
        .map(page => page.getBoundingClientRect())
        .filter(box => box.right > bounds.left && box.left < bounds.right)
        .sort((a, b) => a.left - b.left)
      if (visible.length !== 3 || visible[1].left - visible[0].right < 5 ||
          visible[2].left - visible[1].right < 5 || hero.querySelectorAll('.bannerPage:not([inert])').length !== 1)
        throw Error('Carousel edges or spacing')
    }
    const quick = [...$('short').children]
    const start = quick.find((el) => el.classList.contains('selected'))
    function checkServerSwitches() {
      if (!start || quick.length < 2 || state.pendingServer) return
      const before = hero.getBoundingClientRect()
      const slide = hero.querySelector('.current')
      const timer = slide?.getAnimations({ subtree: true })[0]
      for (const row of [quick.find((el) => el !== start), start]) {
        row.click()
        const after = hero.getBoundingClientRect()
        if (
          !row.isConnected ||
          !row.classList.contains('selected') ||
          !hero.isConnected ||
          content.getAnimations().length ||
          before.x !== after.x ||
          before.y !== after.y ||
          before.width !== after.width ||
          before.height !== after.height ||
          slide !== hero.querySelector('.current') ||
          timer !== slide?.getAnimations({ subtree: true })[0]
        )
          throw Error('Quick server selection restarted home')
        serverSwitches++
      }
    }
    const quickBefore = [...$('short').children]
    const playBefore = $('play').getBoundingClientRect()
    const beforeRefresh = state.servers
    state.servers = beforeRefresh.map(item => ({...item, players:item.players + 1}))
    render()
    state.servers = beforeRefresh
    render()
    const playAfter = $('play').getBoundingClientRect()
    if (!hero.isConnected || playAfter.x !== playBefore.x || playAfter.y !== playBefore.y ||
        quickBefore.some((item,index) => item !== $('short').children[index]))
      throw Error('Server refresh replaced controls or moved the launch button')
    const pictures = [...content.querySelectorAll('img')].filter(
      (el) => el.naturalWidth && el.src.startsWith('http://covers.localhost/'),
    ).length
    const heroY = () => content.querySelector('.bannerPage:not([inert]) h1').offsetTop

    if (strip) {
      if (!strip.isConnected || strip.querySelector('button[hidden]') ||
          Math.abs(strip.scrollLeft - stripOffset) > 1) throw Error('Banner changed the fresh strip')
      strip.scrollLeft = 0
    }
    const thumbs = checkThumbnails()
    const socialIcons = document.querySelectorAll('.social button > i:first-child svg path').length
    if (socialIcons !== 2) throw Error('Missing brand SVG')
    const widths = []
    const links = [...document.querySelectorAll('aside .links button')]
    if (
      links.length !== 4 ||
      links.some(
        (b) =>
          !b.querySelector('i:first-child svg path') ||
          !b.querySelector('i:last-child[data-glyph="external-link"]'),
      )
    )
      throw Error('Sidebar icons missing')
    const sample = {updateProgress: 67, updateBytes: 18184576, downloadSize: 27193344,
      updateSpeed: 901120, updateEta: 10, updatePhase: 'download', downloadId:'preview'}
    const savedTransfer = Object.fromEntries(Object.keys(sample).map(key => [key, state[key]]))
    Object.assign(state, sample)
    updateBar()
    if (!$('updateNow').textContent.includes('МБ') || $('cancelDownload').hidden)
      throw Error('Missing download details')
    await capturePreview('transfer')
    for (const scale of [90, 100, 110, 120, 125, 150]) {
      await window.__TAURI__.core.invoke('dispatch', { message: 'scale:' + scale })
      await new Promise((resolve) => setTimeout(resolve, 140))
      widths.push(innerWidth)
      const selectedDot = hero.querySelector('.current')
      const progress = selectedDot?.getAnimations({ subtree:true })[0]
      const box = hero.getBoundingClientRect()
      $('home').click()
      if (!hero.isConnected || hero.getBoundingClientRect().top !== box.top || content.getAnimations().length ||
          hero.querySelector('.current') !== selectedDot || selectedDot?.getAnimations({ subtree:true })[0] !== progress)
        throw Error('Home restarted at ' + scale)
      checkServerSwitches()
      if (innerWidth - document.querySelector('header [data-go="close"]').getBoundingClientRect().right > 18)
        throw Error('Window controls moved at ' + scale)
      if (scale === 150) await capture('scaled')
      if (links.some((b) => b.scrollWidth > b.clientWidth + 1))
        throw Error('Sidebar link overflow at ' + scale)
      for (const id of ['play', 'select', 'notices', 'updateNow', 'cancelDownload']) {
        const rect = $(id).getBoundingClientRect()
        if (
          !rect.width ||
          rect.left < -1 ||
          rect.right > innerWidth + 1 ||
          rect.bottom > innerHeight + 1
        )
          throw Error('Control out of bounds: ' + id + ' at ' + scale)
      }
    }
    Object.assign(state, savedTransfer)
    updateBar()
    await window.__TAURI__.core.invoke('dispatch', { message: 'scale:' + (localStorage.scale || 100) })
    await new Promise((resolve) => setTimeout(resolve, 250))
    if (dots.length > 1) {
      await checkRotation(hero, dots.length)
      const minimal = document.body.classList.contains('still')
      document.body.classList.add('still')
      await checkRotation(hero, dots.length)
      document.body.classList.toggle('still', minimal)
    }
    delete localStorage.covers
    delete localStorage.rotate
    // Test both idle and playing states, even if a real game is already open on this PC.
    document.body.classList.remove('playing')
    const savedLook = ['motion','season','snowDensity','glass'].map(k => [k,localStorage.getItem(k)])
    navigate('settings')
    openSettingsPane('interface')
    if (/Обложки новостей|Смена новостей/.test(activeSettingsPane().textContent))
      throw Error('Obsolete news preferences')
    const choose = (label, text) => {
      const row = activeSettingsPane().querySelector('.segments[aria-label="' + label + '"]')
      ;[...row.children].find(el => el.textContent === text).click()
    }
    choose('Анимации', 'Минимум')
    openSettingsPane('appearance')
    const season = label => choose('Зимнее оформление', label)
    season('Выкл')
    if (document.querySelector('.snow,.winterSample')) throw Error('Snow still enabled')
    season('Авто')
    if (document.body.classList.contains('winter') !== [11,0,1].includes(new Date().getMonth()))
      throw Error('Winter calendar')
    season('Вкл')
    choose('Снегопад', 'Густой')
    openSettingsPane('interface')
    await new Promise(resolve => setTimeout(resolve, 60))
    openSettingsPane('appearance')
    await new Promise(resolve => setTimeout(resolve, 150))
    const wasPlaying = document.body.classList.contains('playing')
    document.body.classList.add('playing')
    await Promise.resolve()
    snowPixels('.winterSample .snow')
    snowPixels('aside>.snow')
    const glass = activeSettingsPane().querySelector('[aria-label="Прозрачность"]')
    if (!glass.checked) glass.click()
    const translucent = getComputedStyle($('noticeTray')).backgroundColor
    glass.click()
    if (getComputedStyle($('noticeTray')).backdropFilter !== 'none' ||
        translucent === getComputedStyle($('noticeTray')).backgroundColor)
      throw Error('Transparency has no effect')
    glass.click()
    openSettingsPane('interface')
    choose('Анимации', 'Все')
    navigate('home')
    await new Promise(resolve => setTimeout(resolve, 150))
    const beforeSnow = heroY()
    const firstSnow = snowPixels('.headline .snow')
    await capture('winter')
    snowPixels('aside>.snow')
    const secondSnow = snowPixels('.headline .snow')
    if (firstSnow === secondSnow) throw Error('Frozen snowfall')
    const canvas = () => document.querySelector('.headline .snow canvas')
    if (getComputedStyle(canvas()).animationPlayState !== 'running') throw Error('Snow paused with GTA open')
    document.body.classList.add('unfocused')
    if (getComputedStyle(canvas()).animationPlayState !== 'paused') throw Error('Snow active behind game')
    document.body.classList.remove('unfocused')
    for (const flag of ['asleep', 'backgrounded']) {
      document.body.classList.add(flag)
      await Promise.resolve()
      if (document.querySelector('.snow')) throw Error('Snow still allocated: ' + flag)
      document.body.classList.remove(flag)
      await Promise.resolve()
      snowPixels('.headline .snow')
    }
    document.body.classList.toggle('playing', wasPlaying)
    if (heroY() !== beforeSnow) throw Error('Snow moved the headline')
    const heroStyle = getComputedStyle(content.querySelector('.headline'))
    if (heroStyle.clipPath === 'none' || heroStyle.boxShadow !== 'none')
      throw Error('Banner edge clipping')
    for (const [k,v] of savedLook) {
      if (v === null) localStorage.removeItem(k)
      else localStorage[k] = v
    }
    document.body.classList.toggle('playing', !!state.runningEdition)
    appearance()
    const trigger = $('community'),
      menu = $('communityMenu')
    trigger.click()
    await capture('community')
    if (
      menu.hidden ||
      menu.children.length !== 5 ||
      menu.textContent.includes('Форум') ||
      Math.abs(menu.getBoundingClientRect().right - trigger.getBoundingClientRect().right) > 1 ||
      menu.getBoundingClientRect().bottom > trigger.getBoundingClientRect().top ||
      document.querySelector('dialog').open
    )
      throw Error('Community menu position')
    trigger.click()
    if (!menu.hidden) throw Error('Community toggle failed')
    trigger.click()
    content.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    if (!menu.hidden) throw Error('Outside click failed')
    trigger.click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    if (!menu.hidden || document.activeElement !== trigger) throw Error('Escape failed')
    async function previewRelease(name) {
      const previous = state.version,
        size = state.updateSize
      state.version = '0.8.7'
      state.updateSize = 17341952
      showRelease('0.8.8')
      await capture(name)
      const prompt = document.querySelector('.releasePrompt')
      if (prompt.scrollWidth > prompt.clientWidth + 1 || !prompt.querySelector('.installRelease'))
        throw Error('Release layout')
      prompt.querySelector('button').click()
      state.version = previous
      state.updateSize = size
    }
    await previewRelease('release')
    const before = { runningEdition: state.runningEdition, availableVersion: state.availableVersion, releases: state.releases }
    state.runningEdition = 'Legacy'
    state.availableVersion = '0.8.99'
    state.releases = [{ tag: 'v0.8.99', body: '## Добавлено\n- A\n- B\n- C\n- D' }]
    showRelease(state.availableVersion)
    if (!document.querySelector('.allChanges')?.textContent.includes('D')) throw Error('Full notes missing')
    document.querySelector('.afterGame').click()
    if (state.afterGame !== '0.8.99') throw Error('Deferred update missing')
    $('updateNow').click()
    document.querySelector('.releasePrompt .releaseActions button').click()
    if (state.afterGame) throw Error('Deferred update not cancelled')
    Object.assign(state, before)
    updateBar()
    $('notices').click()
    await capture('notifications')
    const unread = $('noticeTray').querySelector('[data-notice=unread]')
    unread.click()
    if ($('noticeTray').querySelector('.notice:not(.unread)')) throw Error('Unread filter leaked read notices')
    $('noticeTray').querySelector('[data-notice=all]').click()
    $('notices').click()
    navigate('news')
    for (let i = 0; i < 35 && !content.querySelector('.newsStory p:not(:only-of-type)'); i++)
      await new Promise((resolve) => setTimeout(resolve, 100))
    const story = {
      shifts: checkStoryLayout(),
      lines: content.querySelectorAll('.newsStory p').length,
      video: !!content.querySelector('.newsMovie'),
    }
    const poster = content.querySelector('.newsMovie img')
    if (poster) await Promise.race([
      poster.decode().catch(() => {}),
      new Promise(resolve => setTimeout(resolve, 2200)),
    ])
    const searchNews = content.querySelector('.newsSearch input')
    if (searchNews) {
      searchNews.value = '____no_results____'
      searchNews.dispatchEvent(new Event('input'))
      if (!content.querySelector('.newsList button[hidden]')) throw Error('News search missed')
      searchNews.value = ''
      searchNews.dispatchEvent(new Event('input'))
    }
    await capture('news')
    if (content.querySelector('.newsColumn img.loaded')) {
      content.querySelector('.zoomCover').click()
      if (!dialog.open || !dialog.querySelector('.fullCover')) throw Error('Missing cover preview')
      dialog.close()
    }
    checkThumbnails()
    if (story.video) {
      content.querySelector('.newsMovie').click()
      await new Promise((resolve) => setTimeout(resolve, 1400))
      await capture('movie')
      stopPlayback()
      if (content.querySelector('.newsStory iframe') || !content.querySelector('.newsMovie'))
        throw Error('Video still active in tray')
      story.posterRestored = true
    }
    const articleId = content.querySelector('.newsColumn')?.dataset.id
    if (articleId && state.excerpts[articleId]?.length) {
      const expected = content.querySelector('.newsStory p').textContent
      receiveArticle(articleId, null, true)
      if (!content.querySelector('.storyStatus button') || content.querySelector('.newsStory p')?.textContent !== expected)
        throw Error('Saved text or refresh action missing')
      story.savedPreview = true
    }
    const next = content.querySelector('.newsList button:nth-child(4)')
    if (next) {
      next.click()
      const title = content.querySelector('.newsStory h1')
      const left = title.getBoundingClientRect().left
      await capture('article')
      if (!title.isConnected || title.getBoundingClientRect().left !== left)
        throw Error('Article header moved while loading')
    }
    for (const id of ['article135','article127']) {
      const row = content.querySelector('.newsList button[data-id="' + id + '"]')
      if (!row) continue
      row.click()
      row.scrollIntoView({block:'nearest'})
      for (let n = 0; n < 32 && !content.querySelector('.articleCover img.loaded'); n++)
        await new Promise(resolve => setTimeout(resolve, 80))
      const img = content.querySelector('.articleCover img.loaded')
      if (img && !/^(?:http:\/\/covers\.localhost\/|https:\/\/(?:storage\.gta5rp\.com|i\.ytimg\.com)\/)/.test(img.src))
        throw Error('Unexpected packaged cover')
      if (img && id === 'article135' && img.naturalWidth >= 720) {
        content.querySelector('.zoomCover').click()
        const full = dialog.querySelector('.fullCover')
        await full.decode()
        if (full.src !== img.src || full.naturalWidth !== img.naturalWidth) throw Error('Viewer image changed')
        dialog.close()
        await capturePreview('organizations')
      } else if (img && img.naturalWidth < 720) {
        const box = img.parentElement
        const column = box.closest('.newsColumn')
        if (getComputedStyle(box).float !== (column.clientWidth >= 640 ? 'right' : 'none'))
          throw Error('Unexpected archive cover alignment')
        if (box.clientWidth > img.naturalWidth || box.clientHeight > img.naturalHeight ||
            Math.abs(box.clientHeight - img.clientHeight) > 1) throw Error('Empty space around small cover')
        await capturePreview('archiveCover')
      }
    }
    navigate('settings')
    await new Promise((resolve) => setTimeout(resolve, 750))
    const badge = $('badge')
    const original = badge.textContent
    badge.textContent = '1'
    const { width, height } = badge.getBoundingClientRect()
    if (!width || Math.abs(width - height) > 0.1) throw Error('Notification badge is not square')
    openSettingsPane('appearance')
    content.querySelector('.themeEditor').scrollIntoView({ block: 'start', behavior: 'instant' })
    await capture('appearance')
    const still = document.body.classList.contains('still')
    document.body.classList.remove('still')
    content.querySelector('.themes button:first-child').click()
    await themeTransition?.finished
    content.querySelector('.themes button:last-child').click()
    await themeTransition?.ready
    const effects = document.getAnimations()
    const sweep = effects.find((a) => a.animationName === 'revealPalette')
    if (sweep) {
      const light = effects.find((a) => a.animationName === 'travelLight')
      if (!light) throw Error('Missing theme light')
      for (const effect of [sweep, light]) {
        effect.pause()
        effect.currentTime = 225
      }
      await capture('themeSweep')
    }
    content.querySelector('.themes button:nth-child(3)').click()
    content.querySelector('.themes button:nth-child(2)').click()
    await themeTransition?.finished
    if (document.querySelector('.paletteLight')) throw Error('Theme light still visible')
    if (document.body.style.getPropertyValue('--accent') !== '#ffbe32') throw Error('Theme race')
    document.body.classList.add('still')
    content.querySelector('.themes button:first-child').click()
    if (themeTransition) throw Error('Unexpected theme animation')
    const themes = [...content.querySelectorAll('.themes button')]
    if (themes.length !== presets.length) throw Error('Theme gallery incomplete')
    for (const [index, option] of themes.entries()) {
      option.click()
      const { name, theme } = presets[index]
      const style = getComputedStyle(document.body)
      if (style.getPropertyValue('--accent').trim() !== theme.accent ||
          style.getPropertyValue('--radius').trim() !== theme.radius + 'px' ||
          content.scrollWidth > content.clientWidth + 2)
        throw Error('Theme controls changed size or palette: ' + name)
    }
    themes[0].click()
    content.querySelector('.themes button:nth-child(2)').click()
    document.body.classList.toggle('still', still)
    if (document.body.style.getPropertyValue('--radius') !== '10px') throw Error('OLED radius')
    await capture('oled')
    if (themes.length !== 3 || themes[1].getAttribute('aria-pressed') !== 'true' ||
        content.querySelector('.colorButton,.themeSharing,.fineTune'))
      throw Error('Unexpected appearance controls')
    badge.textContent = original
    const inspect = async (name) => {
      openSettingsPane('computer')
      const panel = content.querySelector('.diagnostics')
      panel.parentElement.previousElementSibling.scrollIntoView({ block: 'start', behavior: 'instant' })
      await capture(name)
      return [panel.querySelector('.verdict')?.textContent, panel.querySelectorAll('.gauge').length]
    }
    const pc = await inspect('computer')
    if (
      [...content.querySelectorAll('.gauge circle')].some(
        (el) => getComputedStyle(el).animationName !== 'none',
      )
    )
      throw Error('Gauge replay')
    const icons = document.querySelectorAll('#short .serverBadge :is(img,svg)').length
    openSettingsPane('appearance')
    const editor = content.querySelector('.themeEditor')
    editor.querySelector('.themes button:last-child').click()
    await themeTransition?.finished
    const enhanced = diagnostics('Enhanced')
    content.querySelector('.diagnostics').replaceWith(enhanced)
    await inspect('enhanced')
    navigate('settings')
    await capture('light')
    await previewRelease('releaseLight')
    navigate('profile')
    await capture('profileLight')
    const avatar = content.querySelector('.hubAvatar')
    if (getComputedStyle(avatar.firstChild).color !== getComputedStyle(avatar).color)
      throw Error('Discord mark lost contrast on the light theme')
    navigate('settings')
    openSettingsPane('appearance')
    content.querySelector('.themes button:first-child').click()
    await themeTransition?.finished
    showServices()
    for (const result of [{offline:true}, {project:[]}, {patches:[{}]}, {history:[]}]) observeService(result)
    if (document.querySelectorAll('.serviceRow[data-ok=true]').length !== 2) throw Error('Service status')
    document.querySelector('dialog').close()
    showJournal()
    await capture('journal')
    document.querySelector('dialog').close()
    const nodeCounts = []
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 5; i++) {
        navigate('servers')
        navigate('profile')
      }
      await new Promise((resolve) => setTimeout(resolve, 300))
      nodeCounts.push(document.querySelectorAll('*').length)
    }
    if (!content.querySelector('.hubAccount') || nodeCounts.at(-1) > nodeCounts[0] + 4)
      throw Error('Profile DOM growth')
    const result = {
      readyMs,
      serverSwitches,
      recoveryTest: true,
      duplicate: !!state.duplicate,
      updateNotes: !!state.previewUpdate,
      nodeCounts,
      version: state.version,
      pc,
      story,
      widths,
      themesChecked: themes.length,
      glyphCount: iconsToTest.length,
      themeSweep: !!sweep,
      socialIcons,
      thumbnails: thumbs.length,
      badge: [width, height],
      icons,
      pictures,
      offline: state.offline,
      cacheNews: state.cacheNews,
      cacheBlog: state.cacheBlog,
      slide: state.slide,
      log: !!document.querySelector('.logText'),
      logo: brand.naturalWidth,
      servers: state.servers.length,
      news: state.projectNews.length,
      patches: state.patches.length,
      last,
      games: state.games.map((g) => g.edition),
      rage: state.rage,
      releases: state.releases.length,
      screens,
      imported: localStorage.orbitImported,
    }
    window.__TAURI__.core.invoke('report', { data: result })
  }, 400)
}

export { runPreview }
