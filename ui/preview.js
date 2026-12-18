import { syncSnow } from './shell/winter.js'
import { checkUpdates } from './screens/releases.js'
import { startupSteps } from './shell/intro.js'
import { state } from './core/state.js'
import { $, brand, content } from './core/dom.js'
import { navigate, pages, render } from './core/navigation.js'
import { pageSize } from './screens/updates.js'
import { switchSlide } from './screens/news.js'
import { diagnostics, showJournal } from './screens/diagnostics.js'
import { storedArray } from './core/storage.js'

function runPreview() {
  if (localStorage.check === 'false') checkUpdates()
  setTimeout(
    () =>
      window.__TAURI__.core.invoke('report', {
        data: { error: 'preview timeout', steps: [...startupSteps] },
      }),
    35000,
  )
  const timer = setInterval(async () => {
    if (startupSteps.size < 4 || !state.releases || !$('intro').hidden) return
    clearInterval(timer)
    const screens = {}
    for (const name of pages) {
      navigate(name)
      screens[name] = content.children.length
      if (['home', 'settings', 'updates', 'servers'].includes(name)) {
        await new Promise((resolve) => setTimeout(resolve, 450))
        await window.__TAURI__.core.invoke('capture', { name })
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    }
    navigate('updates')
    if (state.patches.length) {
      state.archivePage = Math.ceil(state.patches.length / pageSize) - 1
      render()
    }
    const last = !!document.getElementById('excerpt' + state.patches.at(-1)?.id)
    const capture = async (name) => {
      await new Promise((resolve) => setTimeout(resolve, 480))
      await window.__TAURI__.core.invoke('capture', { name })
      await new Promise((resolve) => setTimeout(resolve, 240))
    }
    navigate('home')
    if ((state.projectNews?.length || state.news.length) > 1) switchSlide(1)
    await new Promise((resolve) => setTimeout(resolve, 700))
    const pictures = [...content.querySelectorAll('img')].filter(
      (el) => el.naturalWidth && el.src.startsWith('http://covers.localhost/'),
    ).length
    const heroY = () => content.querySelector('.headline h1').offsetTop

    const thumbs = [...content.querySelectorAll('.fresh img')].filter((el) => el.clientWidth)
    for (const img of thumbs) {
      if (
        Math.abs((img.clientWidth * 9) / 16 - img.clientHeight) > 1 ||
        getComputedStyle(img).objectFit !== 'contain'
      )
        throw Error('Thumbnail cropped')
    }
    const socialIcons = document.querySelectorAll('.social button > i:first-child svg path').length
    if (socialIcons !== 2) throw Error('Missing brand SVG')
    const widths = []
    for (const scale of [90, 100, 110, 120]) {
      await window.__TAURI__.core.invoke('dispatch', { message: 'scale:' + scale })
      await new Promise((resolve) => setTimeout(resolve, 140))
      widths.push(innerWidth)
      for (const id of ['play', 'select', 'notices']) {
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
    await window.__TAURI__.core.invoke('dispatch', { message: 'scale:' + (localStorage.scale || 100) })
    await new Promise((resolve) => setTimeout(resolve, 250))
    const beforeSnow = heroY()
    document.body.classList.add('winter')
    syncSnow()
    await capture('winter')
    if (!content.querySelector('.headline .snow')) throw Error('Snow missing')
    if (heroY() !== beforeSnow) throw Error('Snow moved the headline')
    document.body.classList.remove('winter')
    $('notices').click()
    await capture('notifications')
    $('notices').click()
    navigate('news')
    for (let i = 0; i < 35 && !content.querySelector('.newsStory p:not(:only-of-type)'); i++)
      await new Promise((resolve) => setTimeout(resolve, 100))
    const story = {
      lines: content.querySelectorAll('.newsStory p').length,
      video: !!content.querySelector('.newsMovie'),
    }
    await capture('news')
    if (story.video) {
      content.querySelector('.newsMovie').click()
      await new Promise((resolve) => setTimeout(resolve, 1400))
      await capture('movie')
    }
    navigate('settings')
    await new Promise((resolve) => setTimeout(resolve, 750))
    const badge = $('badge')
    const original = badge.textContent
    badge.textContent = '1'
    const { width, height } = badge.getBoundingClientRect()
    if (!width || Math.abs(width - height) > 0.1) throw Error('Notification badge is not square')
    content.querySelector('.themes').scrollIntoView({ block: 'start', behavior: 'instant' })
    await capture('appearance')
    const advanced = content.querySelector('.fineTune')
    advanced.open = true
    advanced.scrollIntoView({ block: 'center', behavior: 'instant' })
    await capture('sharing')
    advanced.open = false
    badge.textContent = original
    const inspect = async (name) => {
      const panel = content.querySelector('.diagnostics')
      panel.parentElement.previousElementSibling.scrollIntoView({ block: 'start', behavior: 'instant' })
      await capture(name)
      return [panel.querySelector('.verdict')?.textContent, panel.querySelectorAll('.gauge').length]
    }
    const pc = await inspect('computer')
    const icons = document.querySelectorAll('#short .serverBadge :is(img,svg)').length
    const editor = content.querySelector('.themeEditor')
    const buttons = editor.querySelectorAll('.themeActions button')
    const code = editor.querySelector('.themeActions input')
    code.value = 'GTA5RP-1:#569aff,#0b1121,#f6f6f8,#58d4a2,#ffba63,#fa8787,,,,,100,100,3'
    buttons[1].click()
    if (document.body.style.getPropertyValue('--radius') !== '3px') throw Error('Theme import failed')
    buttons[2].click()
    editor.querySelector('.themes button:last-child').click()
    const enhanced = diagnostics('Enhanced')
    content.querySelector('.diagnostics').replaceWith(enhanced)
    await inspect('enhanced')
    navigate('settings')
    await capture('light')
    content.querySelector('.themeActions button:nth-child(4)').click()
    showJournal()
    await capture('journal')
    const result = {
      version: state.version,
      pc,
      story,
      widths,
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
      official: state.official,
      releases: state.releases.length,
      screens,
      imported: localStorage.orbitImported,
      sessionCount: storedArray('playHistory').length,
    }
    window.__TAURI__.core.invoke('report', { data: result })
  }, 400)
}

export { runPreview }
