import { glyphs } from '../icons.js'
import { brands } from '../brands.js'
import { state } from '../core/state.js'
import { $, brand, content, icon } from '../core/dom.js'
import { navigate, pages, render } from '../core/navigation.js'
import { pause, capture } from './common.js'

export async function checkAssets() {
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
}

export async function checkNavigation() {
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
      await capture(name, 450, 250)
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
  return { screens, glyphCount: iconsToTest.length }
}

export async function checkCommunity() {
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
}

export async function checkProfileGrowth() {
  const nodeCounts = []
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < 5; i++) {
      navigate('servers')
      navigate('profile')
    }
    await pause(300)
    nodeCounts.push(document.querySelectorAll('*').length)
  }
  if (!content.querySelector('.hubAccount') || nodeCounts.at(-1) > nodeCounts[0] + 4)
    throw Error('Profile DOM growth')
  return nodeCounts
}
