import { appStorage as localStorage } from '../../src/core/storage.ts'
import { invoke } from '../../src/core/runtime.ts'
import { updateBar } from '../../src/features/updates/releases.ts'
import { launchStatus } from '../../src/features/launch/controller.ts'
import { updates } from '../../src/features/updates/state.ts'
import { launch } from '../../src/features/launch/session.ts'
import { slide } from '../../src/features/home/carousel.ts'
import { newsFeed } from '../../src/features/news/state.ts'
import { serverState } from '../../src/features/servers/state.ts'
import { $, content } from '../../src/core/dom.ts'
import { navigate, render } from '../../src/core/navigation.ts'
import { switchSlide } from '../../src/features/news/controller.ts'
import { pause, capture, capturePreview } from './common.js'
import { checkThumbnails } from './news.js'

// Video posters are decoded before assigning src. Re-read the active slots
// on each check because a slide change can replace the pending image.
export async function waitForBannerSources(hero, wait = pause) {
  for (let attempt = 0; ; attempt++) {
    const images = hero.querySelectorAll('.bannerArt img:not([data-preview])')
    if (![...images].some(image => !image.src)) return
    if (attempt === 50) throw Error('Missing banner source after poster fallback')
    await wait(50)
  }
}

async function checkRotation(hero, count) {
  const current = hero.querySelector('.dots .current')
  const timer = current.getAnimations({subtree:true}).find(a => a.animationName === 'bannerTime')
  if (timer?.effect.getTiming().duration !== 11000) throw Error('Missing 11s banner timer')
  const expected = (slide + 1) % count
  timer.finish()
  for (let n = 0; n < 30 && slide !== expected; n++)
    await pause(40)
  if (slide !== expected || current.classList.contains('current'))
    throw Error('Timer did not advance the carousel')
}

export async function checkHome() {
  localStorage.covers = localStorage.rotate = 'false'
  navigate('home')
  if (!content.querySelector('.bannerArt') || !content.querySelector('.fresh .newsThumb'))
    throw Error('Old preferences suppressed covers')
  for (let n = 0; n < 30 && !content.querySelector('.bannerPage:not([inert]) img:not([data-preview])'); n++)
    await pause(100)
  if (!content.querySelector('.bannerPage:not([inert]) img:not([data-preview])'))
    throw Error('Selected banner was not prepared')
  if (new Set([...content.querySelectorAll('.bannerArt:has(img:not([data-preview]))')].map(img => img.dataset.article)).size > 2)
    throw Error('Too many full-size banners')
  const strip = content.querySelector('.fresh')
  const stripOffset = strip && Math.min(37, strip.scrollWidth - strip.clientWidth)
  if (strip) {
    if (getComputedStyle(strip).scrollSnapType !== 'none') throw Error('Fresh strip snaps')
    strip.scrollLeft = stripOffset
  }
  if (content.querySelector('.headline[tabindex]')) {
    const banner = content.querySelector('.headline')
    const count = banner.querySelectorAll('.dots button').length
    const start = slide
    for (const [key, expected] of [['ArrowLeft', (start + count - 1) % count], ['ArrowRight', start]]) {
      banner.dispatchEvent(new KeyboardEvent('keydown', { key }))
      if (Number(banner.dataset.requested ?? slide) !== expected)
        throw Error('Wrong banner after rapid keyboard navigation')
    }
    switchSlide(1)
  }
  await pause(700)
  const demo = {pendingServer:'Mirror', waitId:'preview', rageRunning:true}
  const restore = Object.fromEntries(Object.keys(demo).map(key => [key, launch[key]]))
  try {
    Object.assign(launch, demo)
    launchStatus()
    await capture('launchPending')
  } finally {
    Object.assign(launch, restore)
    launchStatus()
  }
  let serverSwitches = 0
  const hero = content.querySelector('.headline')
  const stories = newsFeed.projectNews?.length ? newsFeed.projectNews : newsFeed.news
  const dots = hero.querySelectorAll('.dots button')
  if (dots.length !== Math.min(stories.length, 4)) throw Error('Missing news slides')
  await waitForBannerSources(hero)
  for (const [index, page] of [...hero.querySelectorAll('.bannerPage')].entries()) {
    const image = page.querySelector('img:not([data-preview])')
    if (!image) continue
    const art = image.parentElement
    const source = new URL(image.src).searchParams.get('src') || image.src
    const story = stories[index % dots.length]
    if ((!source.startsWith('https://i.ytimg.com/vi/') && source !== story.large && source !== story.image) ||
        Math.abs(image.clientWidth - art.parentElement.clientWidth) > 1 ||
        image.offsetHeight > art.parentElement.clientHeight + 1 ||
        Math.abs(Math.min(image.clientWidth * 9 / 16, art.parentElement.clientHeight) - image.clientHeight) > 1 ||
        art.offsetTop !== 0 || getComputedStyle(art).filter !== 'none' || art.querySelector('canvas'))
      throw Error('Expected a wide news banner without blur')
  }
  if (hero.hasAttribute('tabindex')) {
    const bounds = hero.getBoundingClientRect()
    const visible = [...hero.querySelectorAll('.bannerPage')]
      .map(page => page.getBoundingClientRect())
      .filter(box => box.right > bounds.left + 1 && box.left < bounds.right - 1)
    if (visible.length !== 1 || Math.abs(visible[0].width - bounds.width) > 1 ||
        hero.querySelectorAll('.bannerPage:not([inert])').length !== 1 ||
        hero.querySelectorAll('.bannerEdge').length !== 2)
      throw Error('Expected one full-width slide with previous and next controls')
  }
  const quick = [...$('short').children]
  const start = quick.find((el) => el.classList.contains('selected'))
  function checkServerSwitches() {
    if (!start || quick.length < 2 || launch.pendingServer) return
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
  const beforeRefresh = serverState.servers
  serverState.servers = beforeRefresh.map(item => ({...item, players:item.players + 1}))
  render()
  serverState.servers = beforeRefresh
  render()
  const playAfter = $('play').getBoundingClientRect()
  if (!hero.isConnected || playAfter.x !== playBefore.x || playAfter.y !== playBefore.y ||
      quickBefore.some((item,index) => item !== $('short').children[index]))
    throw Error('Server refresh replaced controls or moved the launch button')
  const pictures = [...content.querySelectorAll('img')].filter(
    (el) => el.naturalWidth && el.src.startsWith('http://covers.localhost/'),
  ).length

  if (strip) {
    if (!strip.isConnected || strip.querySelector('button[hidden]') ||
        Math.abs(strip.scrollLeft - stripOffset) > 1) throw Error('Banner changed the fresh strip')
    strip.scrollLeft = 0
  }
  const thumbs = checkThumbnails()
  const socialIcons = document.querySelectorAll('.social button > i:first-child svg path').length
  if (socialIcons !== 2) throw Error('Missing brand SVG')
  const widths = await checkScales(hero, checkServerSwitches)
  if (dots.length > 1) {
    await checkRotation(hero, dots.length)
    const minimal = document.body.classList.contains('still')
    document.body.classList.add('still')
    await checkRotation(hero, dots.length)
    document.body.classList.toggle('still', minimal)
  }
  delete localStorage.covers
  delete localStorage.rotate
  return { widths, pictures, serverSwitches, socialIcons, thumbnails: thumbs.length }
}

async function checkScales(hero, checkServerSwitches) {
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
  const savedTransfer = Object.fromEntries(Object.keys(sample).map(key => [key, updates[key]]))
  Object.assign(updates, sample)
  updateBar()
  if (!$('updateNow').textContent.includes('МБ') || $('cancelDownload').hidden)
    throw Error('Missing download details')
  await capturePreview('transfer')
  for (const scale of [90, 100, 110, 120, 125, 150]) {
    await invoke('dispatch', { message: 'scale:' + scale })
    await pause(140)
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
  Object.assign(updates, savedTransfer)
  updateBar()
  await invoke('dispatch', { message: 'scale:' + (localStorage.scale || 100) })
  await pause(250)
  return widths
}
