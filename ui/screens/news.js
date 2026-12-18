import { button, content, heading, node, icon } from '../core/dom.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { clean, stamp } from '../core/format.js'
import { bindBanner, bindFreshStrip } from './carousel.js'
import { cover, showBannerArt, thumbnail, videoPoster } from './newsMedia.js'
import { navigate } from '../core/navigation.js'

function feedKey() {
  return JSON.stringify([
    articles(),
    !!state.cacheNews,
    localStorage.covers,
  ])
}
function bannerPage(pick) {
  const page = node('div', '', 'bannerPage')
  if (localStorage.covers !== 'false') {
    const art = node('div', '', 'bannerArt')
    art.dataset.pending = pick.id
    page.append(art)
    // Keep a slow article lookup or video host from leaving a blank banner.
    setTimeout(() => {
      if (art.isConnected && !art.childElementCount && !state.inTray && localStorage.covers !== 'false')
        art.append(cover(pick))
    }, 1500)
  }
  page.append(node('b', (state.cacheNews ? 'Сохранено · ' : 'Новости, ') + stamp(pick.date)),
    node('h1', clean(pick.title)), button('Читать новость', () => openArticle(pick), 'read'))
  return page
}

function populateBanner(hero, items) {
  const slides = items.slice(0, 4)
  const count = slides.length
  state.slide %= count
  const dots = node('div', '', 'dots')
  bindBanner(hero, count, state.slide, i => bannerPage(slides[i]), i => {
    state.slide = i
    for (const [k, el] of [...dots.children].entries()) {
      el.classList.toggle('current', i === k)
      el.setAttribute('aria-pressed', String(i === k))
    }
    if (dots.contains(document.activeElement)) dots.children[i].focus({ preventScroll: true })
  })
  dots.classList.toggle('timed', count > 1 && localStorage.rotate !== 'false')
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
  if (state.inTray || localStorage.covers === 'false') return
  for (const art of content.querySelectorAll('.bannerArt[data-pending]')) {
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
    if (!state.offline) hero.classList.add('waiting')
    if (state.offline) hero.classList.add('offlineHero')
    hero.append(
      node('h2', state.offline ? 'Не удалось получить новости' : 'Загружаем новости…'),
      button('Обновить', () => post('refresh')),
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
    if (localStorage.covers !== 'false') card.append(thumbnail(a))
    card.append(text)
    fresh.append(card)
  }
  bindFreshStrip(fresh)
  content.append(fresh)
}
function switchSlide(i, step) {
  if (state.inTray || (state.runningEdition && document.hidden)) return
  content.querySelector('.headline')?.goToSlide?.(i, step)
}
let selected
const videos = new Map()
const saved = new Set()
const loading = new Set()

function requestArticle(id) {
  if (loading.has(id)) return
  loading.add(id)
  post('excerpt:' + id)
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
    view.dataset.selected === selected &&
    view.dataset.ids ===
      articles()
        .map((a) => a.id)
        .join(',')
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
  const showCover = localStorage.covers !== 'false'
  let column = pane.firstElementChild
  if (column?.dataset.id !== id) {
    column = node('div', '', 'newsColumn')
    column.dataset.id = id
    column.append(
      heading(stamp(article.date), 'На сайте ↗', () => post(id)),
      node('h1', clean(article.title)),
    )
    if (showCover && !lines && !video) column.append(node('div', '', 'waiting'))
    column.append(node('div', '', 'newsText'))
    pane.replaceChildren(column)
    pane.scrollTop = 0
  }
  const text = column.querySelector('.newsText')
  if (lines || video) column.querySelector(':scope > .waiting')?.remove()
  if (showCover && lines && !video && (article.large || article.image) &&
      !column.querySelector('img, .newsMovie, iframe'))
    text.before(cover({ ...article, image: article.large || article.image }))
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
    caption.append(icon('youtube'))
    column.querySelector(':scope > img')?.remove()
    if (showCover) play.append(videoPoster(video, article))
    else caption.append('Смотреть видео')
    play.append(caption)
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
function showNews() {
  const items = articles()
  content.append(heading('Новости проекта', 'Все новости ↗', () => post('news')))
  if (!items.length) {
    content.append(
      node(
        'p',
        state.offline ? 'Нет связи с сайтом GTA5RP' : 'Загрузка…',
        state.offline ? '' : 'waiting',
      ),
    )
    return
  }
  const view = node('div', '', 'newsReader')
  view.dataset.ids = items.map((a) => a.id).join(',')
  const list = node('div', '', 'newsList')
  const pane = node('article', '', 'newsStory')
  view.append(list, pane)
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
    if (localStorage.covers !== 'false') row.append(thumbnail(article))
    row.append(text)
    list.append(row)
  }
  select(items.find((a) => a.id === selected) || items[0])
  list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
}

export function stopPlayback() {
  content.querySelector('.newsStory iframe')?.restorePoster?.()
}
export { feedKey, homepage, showNews, switchSlide, openArticle, receiveArticle, sameReader }
