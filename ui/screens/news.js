import { portalMessage } from '../domain/portalStatus.js'
import { button, content, heading, node, icon } from '../core/dom.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { clean, stamp } from '../core/format.js'
import { bindBanner, bindFreshStrip } from './carousel.js'
import { cover, hasCover, showBannerArt, thumbnail, videoPoster, zoomCover } from './newsMedia.js'
import { navigate } from '../core/navigation.js'

import { storedArray } from '../core/storage.js'
import { bannerOrder, newsMatches, recentNewsIds } from '../domain/feed.js'

let stripLeft = 0
let selectedSlide
let coverTimer
export function rememberStrip() {
  const strip = content.querySelector('.fresh')
  if (strip) stripLeft = strip.scrollLeft
}

function feedKey() {
  return JSON.stringify([articles(), !!state.cacheNews, state.newsIssue, state.serverIssue])
}
function bannerPage(pick) {
  const page = node('div', '', 'bannerPage')
  const art = node('div', '', 'bannerArt')
  art.dataset.article = pick.id
  art.dataset.pending = pick.id
  page.append(art)
  page.append(node('b', (state.cacheNews ? 'Сохранено · ' : 'Новости, ') + stamp(pick.date)),
    node('h1', clean(pick.title)), button('Читать новость', () => openArticle(pick), 'read'))
  return page
}

function populateBanner(hero, items) {
  const slides = items.slice(0, 4)
  const count = slides.length
  const previous = slides.findIndex(item => item.id === selectedSlide)
  state.slide = previous < 0 ? state.slide % count : previous
  selectedSlide = slides[state.slide].id
  const dots = node('div', '', 'dots')
  bindBanner(hero, count, state.slide, i => bannerPage(slides[i]), i => {
    state.slide = i
    selectedSlide = slides[i].id
    for (const [k, el] of [...dots.children].entries()) {
      el.classList.toggle('current', i === k)
      el.setAttribute('aria-pressed', String(i === k))
    }
    if (dots.contains(document.activeElement)) dots.children[i].focus({ preventScroll: true })
  })
  if (count > 1) {
    dots.classList.add('timed')
    // Use the indicator's own clock so hover, focus and tray pauses stay in sync.
    dots.addEventListener('animationend', event => {
      if (event.animationName !== 'bannerTime' || !hero.isConnected ||
          event.target !== dots.children[state.slide] || hero.classList.contains('sliding')) return
      switchSlide((state.slide + 1) % count, 1)
    })
  }
  slides.forEach((article, i) => {
    const dot = button('', () => switchSlide(i), i === state.slide ? 'current' : '')
    dot.setAttribute('aria-label', clean(article.title))
    dot.setAttribute('aria-pressed', String(i === state.slide))
    dots.append(dot)
  })
  hero.append(dots)
  resumeBanner()
}

export function resumeBanner() {
  if (state.inTray) return
  const slots = content.querySelectorAll('.bannerArt')
  if (!slots.length) return
  // One fallback for the whole carousel, cancelled on navigation and in the tray.
  if (!coverTimer && [...slots].some(slot => !slot.childElementCount)) {
    coverTimer = setTimeout(() => {
      coverTimer = undefined
      if (state.inTray) return
      for (const art of slots) {
        if (!art.isConnected || art.childElementCount) continue
        const pick = articles().find(item => item.id === art.dataset.article)
        if (pick) art.append(cover(pick))
      }
    }, 1500)
  }
  for (const index of bannerOrder(slots.length, state.slide)) {
    const art = slots[index]
    if (!art?.dataset.pending) continue
    const id = art.dataset.pending
    const item = articles().find(article => article.id === id)
    if (!item) continue
    const video = videos.get(id) || item.video
    if (!video && !state.cacheNews && !state.excerpts[id]) {
      requestArticle(id)
      continue
    }
    delete art.dataset.pending
    showBannerArt(art, item, video)
  }
}

function homepage() {
  const items = articles()
  const hero = node('div', '', 'headline')
  content.append(hero)
  if (!items.length) {
    const issue = state.newsIssue || state.serverIssue
    hero.classList.add(issue || state.offline ? 'offlineHero' : 'waiting')
    hero.append(
      node('h2', issue || state.offline ? portalMessage(issue) : 'Загружаем новости…'),
      button('Обновить', () => post('projects')),
    )
    return
  }
  hero.dataset.feed = feedKey()
  populateBanner(hero, items)
  if (items.length < 2) return
  content.append(heading('Свежее', 'Все новости  ›', () => navigate('news')))
  const fresh = node('div', '', 'fresh')
  fresh.setAttribute('role', 'region')
  fresh.setAttribute('aria-label', 'Свежие новости')
  for (const a of items) {
    const card = button('', () => openArticle(a))
    const text = node('div', clean(a.title))
    text.append(node('small', stamp(a.date)))
    card.append(thumbnail(a), text)
    fresh.append(card)
  }
  bindFreshStrip(fresh)
  content.append(fresh)
  fresh.scrollLeft = stripLeft
}
function switchSlide(i, step) {
  if (state.inTray || document.hidden) return
  content.querySelector('.headline')?.goToSlide?.(i, step)
}
let selected
const videos = new Map()
const saved = new Set()
const loading = new Map()
let sequence = 0

export function requestArticle(id) {
  if (loading.has(id)) return
  const token = String(++sequence)
  loading.set(id, token)
  post('excerpt:' + id + ':' + token)
}

export function acceptsArticle(id, token) {
  return token ? loading.get(id) === token : !loading.has(id)
}

export function invalidateArticles(next = []) {
  const versions = new Map(next.map(row => [row.id, JSON.stringify(row)]))
  for (const article of articles() || []) {
    const { id } = article
    if (versions.get(id) === JSON.stringify(article)) continue
    delete state.excerpts[id]
    saved.delete(id)
    videos.delete(id)
    loading.delete(id)
  }
  if (!next.length) {
    for (const id of Object.keys(state.excerpts)) if (id.startsWith('article')) delete state.excerpts[id]
    videos.clear()
    saved.clear()
    loading.clear()
  }
}

function openArticle(article) {
  selected = article.id
  navigate('news')
}
function articles() {
  return state.projectNews?.length ? state.projectNews : state.news
}
function sameReader() {
  const view = content.querySelector('.newsReader')
  return (
    view &&
    view.dataset.issue === state.newsIssue &&
    view.dataset.selected === selected &&
    view.dataset.feed === feedKey()
  )
}
function receiveArticle(id, video, cached) {
  if (cached) saved.add(id)
  else saved.delete(id)
  videos.delete(id)
  if (/^[A-Za-z0-9_-]{11}$/.test(video || '')) videos.set(id, video)
  loading.delete(id)
  if (state.page === 'home') resumeBanner()
  if (state.page === 'news' && selected === id) {
    const item = articles().find((a) => a.id === id)
    if (item) fillReader(item)
  }
}
function fillReader(article) {
  const pane = content.querySelector('.newsStory')
  if (!pane) return
  const { id } = article
  const lines = state.excerpts[id]
  const video = videos.get(id)
  let column = pane.firstElementChild
  if (column?.dataset.id !== id) {
    column = node('div', '', 'newsColumn')
    column.dataset.id = id
    column.append(
      heading(stamp(article.date), 'На сайте ↗', () => post(id)),
      node('h1', clean(article.title)),
    )
    if (!lines && !video) column.append(node('div', '', 'waiting'))
    column.append(node('div', '', 'newsText'))
    pane.replaceChildren(column)
    pane.scrollTop = 0
  }
  if (lines?.length || video) {
    const row = [...content.querySelectorAll('.newsList button')].find(btn => btn.dataset.id === id)
    if (row && !row.querySelector('.readMark')) {
      markRead(row)
      try { localStorage.readArticles = JSON.stringify(recentNewsIds(storedArray('readArticles'), id)) }
      catch { /* Storage is optional for reading. */ }
    }
  }
  const text = column.querySelector('.newsText')
  if (lines || video) column.querySelector(':scope > .waiting')?.remove()
  if (!column.querySelector('.zoomCover')) zoomCover(column)
  if (lines && !video && hasCover(article) &&
      !column.querySelector('.articleCover, .newsMovie, iframe')) {
    const photo = button('', () => column.querySelector('.zoomCover').click(), 'articleCover')
    photo.setAttribute('aria-label', 'Открыть изображение')
    photo.append(cover(article))
    text.before(photo)
  }
  if (video && !column.querySelector('.newsMovie, iframe')) {
    const play = button(
      '',
      () => {
        const frame = node('iframe')
        frame.title = clean(article.title)
        frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation')
        frame.referrerPolicy = 'strict-origin-when-cross-origin'
        frame.src =
          'https://www.youtube-nocookie.com/embed/' +
          video +
          (window.orbitPreview ? '?autoplay=0' : '?autoplay=1&playsinline=1')
        frame.restorePoster = () => frame.replaceWith(play)
        play.replaceWith(frame)
      },
      'newsMovie',
    )
    play.setAttribute('aria-label', 'Смотреть видео на YouTube · ' + clean(article.title))
    const caption = node('span')
    caption.append(icon('youtube'), node('b', 'Смотреть видео'))
    column.querySelector('.articleCover')?.remove()
    play.append(videoPoster(video, article), caption)
    text.before(play)
  }
  const body = document.createDocumentFragment()
  if (saved.has(id)) {
    const bar = node('div', '', 'storyStatus')
    const retry = button('Обновить', () => {
      requestArticle(id)
      fillReader(article)
    })
    retry.disabled = loading.has(id)
    retry.textContent = retry.disabled ? 'Обновляем…' : 'Обновить'
    retry.prepend(icon('refresh-cw'))
    bar.append(icon('info'), node('span', 'Сохранённая копия · сайт недоступен'), retry)
    body.append(bar)
  }
  if (!lines) {
    body.append(node('p', 'Загружаем публикацию…', 'waiting'))
    requestArticle(id)
  } else if (!lines.length && !video) {
    body.append(
      node('p', 'Описание недоступно.'),
      button('Повторить', () => {
        delete state.excerpts[id]
        fillReader(article)
      }),
    )
  } else for (const line of lines) body.append(node('p', line))
  text.replaceChildren(body)
}
function markRead(row) {
  const mark = icon('check')
  mark.classList.add('readMark')
  mark.removeAttribute('aria-hidden')
  mark.setAttribute('role', 'img')
  mark.setAttribute('aria-label', 'Прочитано')
  row.append(mark)
}
function showNews() {
  const items = articles()
  const issue = state.newsIssue || (!items.length && state.serverIssue)
  const saved = state.cacheNews ? ' · копия от ' + stamp(state.cacheNews) : ''
  content.append(heading('Новости проекта' + (issue ? ' · ' + portalMessage(issue) : '') + saved, 'Все новости ↗', () => post('news')))
  if (!items.length) {
    content.append(
      node(
        'p',
        issue || state.offline ? 'Не удалось загрузить новости' : 'Загрузка…',
        issue || state.offline ? '' : 'waiting',
      ),
    )
    return
  }
  const view = node('div', '', 'newsReader')
  view.dataset.feed = feedKey()
  view.dataset.issue = state.newsIssue
  const list = node('div', '', 'newsList')
  const pane = node('article', '', 'newsStory')
  const index = node('div', '', 'newsIndex')
  const search = node('label', '', 'newsSearch')
  const input = node('input')
  input.type = 'search'
  input.placeholder = 'Поиск по заголовку'
  input.setAttribute('aria-label', input.placeholder)
  search.append(icon('search'), input)
  const empty = node('span', 'Ничего не найдено', 'emptyNews')
  empty.hidden = true
  index.append(search, list, empty)
  view.append(index, pane)
  const read = new Set(storedArray('readArticles'))
  input.oninput = () => {
    let count = 0
    for (const [i, row] of [...list.children].entries()) {
      row.hidden = !newsMatches(items[i].title, input.value)
      if (!row.hidden) count++
    }
    empty.hidden = count > 0
    list.scrollTop = 0
  }
  input.onkeydown = e => {
    if (e.key === 'Enter') list.querySelector('button:not([hidden])')?.click()
  }
  content.append(view)
  function select(item) {
    if (view.dataset.selected === item.id) return
    selected = view.dataset.selected = item.id
    // A failed background lookup should not prevent a fresh request when opening the story.
    if (!state.excerpts[item.id]?.length && !videos.has(item.id)) delete state.excerpts[item.id]
    for (const btn of list.children)
      btn.setAttribute('aria-pressed', String(btn.dataset.id === selected))
    fillReader(item)
  }
  for (const article of items) {
    const row = button('', () => select(article))
    row.dataset.id = article.id
    const text = node('div')
    text.append(node('b', clean(article.title)), node('small', stamp(article.date)))
    row.append(thumbnail(article), text)
    if (read.has(article.id)) markRead(row)
    list.append(row)
  }
  select(items.find((a) => a.id === selected) || items[0])
  list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
}

export function stopCoverTimer() {
  clearTimeout(coverTimer)
  coverTimer = undefined
}

export function stopPlayback() {
  stopCoverTimer()
  content.querySelector('.newsStory iframe')?.restorePoster?.()
}
export { feedKey, homepage, showNews, switchSlide, openArticle, receiveArticle, sameReader }
