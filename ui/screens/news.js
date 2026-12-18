import { button, content, heading, node, icon } from '../core/dom.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { clean, stamp } from '../core/format.js'
import { swipeStep } from '../domain/feed.js'
import { navigate } from '../core/navigation.js'

function cover(article) {
  const img = node('img')
  img.alt = ''
  img.decoding = 'async'
  img.referrerPolicy = 'no-referrer'
  img.onerror = () => img.remove()
  loadPicture(img, article.image)
  return img
}
function feedKey() {
  return JSON.stringify([
    (state.projectNews?.length ? state.projectNews : state.news).slice(0, 4),
    !!state.cacheNews,
    localStorage.covers,
  ])
}
function bindSlides(hero, count) {
  if (count < 2) return
  hero.tabIndex = 0
  hero.setAttribute('role', 'region')
  hero.setAttribute('aria-label', 'Новости проекта. Листайте стрелками влево и вправо')
  const move = (step) => {
    const index = Number(hero.dataset.requested ?? state.slide)
    switchSlide((index + step + count) % count)
  }
  hero.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    move(e.key === 'ArrowLeft' ? -1 : 1)
  }
  let drag
  hero.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return
    drag = e
    hero.setPointerCapture(e.pointerId)
  }
  hero.onlostpointercapture = hero.onpointercancel = () => { drag = null }
  hero.onpointerup = (e) => {
    if (drag?.pointerId !== e.pointerId) return
    const direction = swipeStep(e.clientX - drag.clientX, e.clientY - drag.clientY)
    drag = null
    if (direction) move(direction)
  }
}
function homepage() {
  const items = state.projectNews?.length ? state.projectNews : state.news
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
  const count = Math.min(4, items.length)
  state.slide %= count
  bindSlides(hero, count)
  const pick = items[state.slide]
  const dots = node('div', '', 'dots')
  dots.classList.toggle('timed', items.length > 1 && localStorage.rotate !== 'false')
  items.slice(0, 4).forEach((a, i) => {
    const dot = button('', () => switchSlide(i), a === pick ? 'current' : '')
    dot.setAttribute('aria-label', clean(a.title))
    dot.setAttribute('aria-pressed', String(a === pick))
    dots.append(dot)
  })
  hero.append(
    cover({ ...pick, image: pick.large || pick.image }),
    node('b', (state.cacheNews ? 'Сохранено · ' : 'Новости, ') + stamp(pick.date)),
    node('h1', clean(pick.title)),
    button('Читать новость', () => openArticle(pick), 'read'),
    dots,
  )
  content.append(heading('Свежее', 'Все новости  ›', () => navigate('news')))
  const fresh = node('div', '', 'fresh')
  fillFresh(fresh, items, pick)
  content.append(fresh)
}
function fillFresh(fresh, items, pick) {
  for (const a of items.filter((x) => x !== pick).slice(0, 3)) {
    const card = button('', () => openArticle(a))
    const text = node('div', clean(a.title))
    text.append(node('small', stamp(a.date)))
    card.append(cover(a), text)
    fresh.append(card)
  }
}
function loadPicture(img, url) {
  if (localStorage.covers === 'false' || !/^https:\/\/storage\.gta5rp\.com\/images\/news\//.test(url))
    return
  img.onerror = () => {
    img.onerror = () => img.remove()
    img.src = url
  }
  img.src = 'http://covers.localhost/?src=' + encodeURIComponent(url)
}
function switchSlide(i) {
  const hero = content.querySelector('.headline')
  if (!hero || hero.dataset.requested === String(i)) return
  if (state.slide === i) {
    hero.querySelector('.incoming')?.remove()
    delete hero.dataset.requested
    return
  }
  const items = state.projectNews?.length ? state.projectNews : state.news,
    pick = items[i]
  if (!pick) return
  if (state.inTray || (state.runningEdition && document.hidden)) return
  hero.dataset.requested = i
  const next = cover({ ...pick, image: pick.large || pick.image })
  hero.querySelector('.incoming')?.remove()
  hero.querySelector('.outgoing')?.remove()
  next.className = 'incoming'
  hero.prepend(next)
  let fallback
  const finish = () => {
    clearTimeout(fallback)
    if (!next.isConnected || !next.classList.contains('incoming')) return
    const old = hero.querySelector('img:not(.incoming)')
    delete hero.dataset.requested
    state.slide = i
    next.className = ''
    hero.querySelector('h1').textContent = clean(pick.title)
    hero.querySelector('b').textContent =
      (state.cacheNews ? 'Сохранено · ' : 'Новости, ') + stamp(pick.date)
    hero.querySelector('.read').onclick = () => openArticle(pick)
    hero.querySelectorAll('.dots button').forEach((el, k) => {
      el.classList.toggle('current', i === k)
      el.setAttribute('aria-pressed', String(i === k))
    })
    if (hero.querySelector('.dots')?.contains(document.activeElement))
      hero.querySelector('.current').focus({ preventScroll: true })
    const fresh = content.querySelector('.fresh')
    fresh.replaceChildren()
    fillFresh(fresh, items, pick)
    if (document.body.classList.contains('still')) {
      old?.remove()
      return
    }
    if (old) {
      old.className = 'outgoing'
      old.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 480,
        easing: 'ease-in-out',
        fill: 'forwards',
      }).onfinish = () => old.remove()
    }
    hero.querySelector('h1').animate(
      [
        { opacity: 0, translate: '0 6px' },
        { opacity: 1, translate: '0 0' },
      ],
      240,
    )
  }
  if (localStorage.covers === 'false' || (!pick.image && !pick.large)) finish()
  else {
    next.addEventListener('load', finish, { once: true })
    next.addEventListener('error', finish, { once: true, capture: true })
    fallback = setTimeout(finish, 2300)
  }
}
let selected
const videos = new Map()
const saved = new Set()
const loading = new Set()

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
  loading.delete(id)
  if (/^[A-Za-z0-9_-]{11}$/.test(video || '')) videos.set(id, video)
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
  // Keep the header and decoded cover mounted when the excerpt arrives.
  let column = pane.firstElementChild
  if (column?.dataset.id !== id) {
    column = node('div', '', 'newsColumn')
    column.dataset.id = id
    column.append(
      heading(stamp(article.date), 'На сайте ↗', () => post(id)),
      node('h1', clean(article.title)),
    )
    if (localStorage.covers !== 'false' && (article.large || article.image))
      column.append(cover({ ...article, image: article.large || article.image }))
    column.append(node('div', '', 'newsText'))
    pane.replaceChildren(column)
    pane.scrollTop = 0
  }
  const text = column.querySelector('.newsText')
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
    const caption = node('span', 'Смотреть видео')
    caption.prepend(icon('play'))
    const poster = column.querySelector(':scope > img')
    if (poster) play.append(poster)
    play.append(caption)
    text.before(play)
  }
  const body = document.createDocumentFragment()
  if (saved.has(id)) {
    const bar = node('div', '', 'storyStatus')
    const retry = button('Обновить', () => {
      if (loading.has(id)) return
      loading.add(id)
      post('excerpt:' + id)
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
    if (!loading.has(id)) {
      loading.add(id)
      post('excerpt:' + id)
    }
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
    for (const btn of list.children)
      btn.setAttribute('aria-pressed', String(btn.dataset.id === selected))
    fillReader(item)
  }
  for (const article of items) {
    const row = button('', () => select(article))
    row.dataset.id = article.id
    const text = node('div')
    text.append(node('b', clean(article.title)), node('small', stamp(article.date)))
    if (localStorage.covers !== 'false') {
      const img = cover(article)
      img.loading = 'lazy'
      row.append(img)
    }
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
