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
    $('notices').click()
    await capture('notifications')
    $('notices').click()
    navigate('settings')
    await new Promise((resolve) => setTimeout(resolve, 750))
    const badge = $('badge')
    const original = badge.textContent
    badge.textContent = '1'
    const { width, height } = badge.getBoundingClientRect()
    if (!width || Math.abs(width - height) > 0.1) throw Error('Notification badge is not square')
    content.querySelector('.themes').scrollIntoView({ block: 'start', behavior: 'instant' })
    await capture('appearance')
    badge.textContent = original
    const inspect = async (name) => {
      const panel = content.querySelector('.diagnostics')
      panel.parentElement.previousElementSibling.scrollIntoView({ block: 'start', behavior: 'instant' })
      await capture(name)
      return [panel.querySelector('.verdict')?.textContent, panel.querySelectorAll('.gauge').length]
    }
    const pc = await inspect('computer')
    const icons = document.querySelectorAll('#short .serverBadge :is(img,svg)').length
    document.body.classList.add('light')
    const enhanced = diagnostics('Enhanced')
    content.querySelector('.diagnostics').replaceWith(enhanced)
    await inspect('enhanced')
    navigate('settings')
    await capture('light')
    showJournal()
    await capture('journal')
    const result = {
      version: state.version,
      pc,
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
