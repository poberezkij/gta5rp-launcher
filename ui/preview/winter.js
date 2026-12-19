import { appStorage as localStorage } from '../core/storage.js'
import { appearance } from '../screens/appearance.js'
import { state } from '../core/state.js'
import { $, content } from '../core/dom.js'
import { navigate } from '../core/navigation.js'
import { pause, capture } from './common.js'
import { openSettingsPane, activeSettingsPane } from './settings.js'

function snowPixels(selector) {
  const layers = document.querySelectorAll(selector)
  const canvas = layers[0]?.querySelector('canvas')
  if (layers.length !== 1 || layers[0].children.length !== 2 || !canvas?.clientWidth || !canvas.clientHeight ||
      getComputedStyle(canvas).pointerEvents !== 'none') throw Error('Snow layer: ' + selector)
  const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
  if (!pixels.some((v,i) => i % 4 === 3 && v > 100)) throw Error('Empty snow: ' + selector)
  return getComputedStyle(canvas).transform
}

export async function checkWinter() {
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
  await pause(60)
  openSettingsPane('appearance')
  await pause(150)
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
  await pause(150)
  const heroY = () => content.querySelector('.bannerPage:not([inert]) h1').offsetTop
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
}
