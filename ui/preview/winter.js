import { appStorage as localStorage } from '../../src/core/storage.ts'
import { appearance } from '../../src/features/settings/appearance.ts'
import { launch } from '../../src/features/launch/session.ts'
import { $, content } from '../../src/core/dom.ts'
import { navigate } from '../../src/core/navigation.ts'
import { pause, capture } from './common.js'
import { openSettingsPane, activeSettingsPane } from './settings.js'

function snowPixels(selector) {
  const layers = document.querySelectorAll(selector)
  const canvases = layers[0]?.querySelectorAll('canvas')
  const canvas = canvases?.[0]
  const still = document.body.classList.contains('still')
  if (layers.length !== 1 || canvases.length !== (still ? 1 : 2) || !canvas?.clientWidth || !canvas.clientHeight ||
      getComputedStyle(canvas).pointerEvents !== 'none') throw Error('Snow layer: ' + selector)
  const playing = document.body.classList.contains('playing')
  const crystals = layers[0].querySelectorAll('.crystal')
  if ((still || playing) ? crystals.length > 0 : !crystals.length || crystals.length > 18)
    throw Error('Snow crystal budget: ' + selector)
  const repeat = still ? 1 : 2
  const limits = still ? [playing ? 144_000 : 256_000] : playing ? [64_000,144_000] : [96_000,256_000]
  for (const [i, layer] of canvases.entries()) {
    const area = layer.width * layer.height
    if (!area || area > limits[i] * repeat) throw Error('Snow texture budget: ' + selector)
  }
  const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height / repeat).data
  if (!pixels.some((v,i) => i % 4 === 3 && v > 120)) throw Error('Faint snow: ' + selector)
  if (still && (getComputedStyle(canvas).animationName !== 'none' || getComputedStyle(layers[0]).maskImage !== 'none'))
    throw Error('Unexpected static snow layer: ' + selector)
  return getComputedStyle(canvas).transform
}

export async function checkWinter() {
  // Test both idle and playing states, even if a real game is already open on this PC.
  document.body.classList.remove('playing')
  const savedLook = ['motion','season','snowDensity','glass'].map(k => [k,localStorage.getItem(k)])
  try {
    await checkSnowfall()
  } finally {
    for (const [k,v] of savedLook) {
      if (v === null) localStorage.removeItem(k)
      else localStorage[k] = v
    }
    document.body.classList.toggle('playing', !!launch.runningEdition)
    appearance()
  }
}

async function checkSnowfall() {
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
  if (matchMedia('(forced-colors: active)').matches) {
    navigate('home')
    await pause(150)
    if (document.querySelector('.snow')) throw Error('Snow still allocated in high contrast')
    return
  }
  choose('Снегопад', 'Густой')
  openSettingsPane('interface')
  await pause(60)
  openSettingsPane('appearance')
  await pause(150)
  snowPixels('.winterSample .snow')
  snowPixels('aside>.snow')
  const sidebar = document.querySelector('aside>.snow canvas')
  choose('Снегопад', 'Лёгкий')
  snowPixels('aside>.snow')
  choose('Снегопад', 'Густой')
  if (document.querySelector('aside>.snow canvas') !== sidebar) throw Error('Replaced the static snow buffer')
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
  await pause(150)
  const heroY = () => content.querySelector('.bannerPage:not([inert]) h1').offsetTop
  const beforeSnow = heroY()
  const firstSnow = snowPixels('.headline .snow')
  const card = content.querySelector('.bannerPage:not([inert])')
  const snow = card.querySelector(':scope > .snow')
  if (!snow || getComputedStyle(card).clipPath === 'none' || snow.offsetWidth !== card.clientWidth)
    throw Error('Snow must stay inside the news card')
  if (getComputedStyle(snow).maskImage === 'none')
    throw Error('Missing moving snow mask')
  await capture('winter')
  snowPixels('aside>.snow')
  const secondSnow = snowPixels('.headline .snow')
  if (firstSnow === secondSnow) throw Error('Frozen snowfall')
  const canvas = () => document.querySelector('.headline .snow canvas')
  if (getComputedStyle(canvas()).animationPlayState !== 'running') throw Error('Snow paused with GTA open')
  for (const flag of ['unfocused', 'asleep', 'backgrounded']) {
    const previous = [...document.querySelectorAll('.snow canvas')]
    document.body.classList.add(flag)
    await Promise.resolve()
    if (document.querySelector('.snow') || previous.some(layer => layer.width || layer.height))
      throw Error('Snow still allocated: ' + flag)
    document.body.classList.remove(flag)
    await Promise.resolve()
    snowPixels('.headline .snow')
    snowPixels('aside>.snow')
    if (getComputedStyle(canvas()).animationPlayState !== 'running') throw Error('Snow not restored: ' + flag)
  }
  document.body.classList.remove('playing')
  await Promise.resolve()
  snowPixels('.headline .snow')
  const crystal = content.querySelector('.headline .crystal')
  const initial = crystal.getBoundingClientRect().top
  await pause(150)
  if (crystal.getBoundingClientRect().top === initial) throw Error('Frozen snow crystal')
  if (heroY() !== beforeSnow) throw Error('Snow moved the headline')
  const heroStyle = getComputedStyle(content.querySelector('.headline'))
  if (heroStyle.clipPath === 'none' || heroStyle.boxShadow !== 'none')
    throw Error('Banner edge clipping')
}
