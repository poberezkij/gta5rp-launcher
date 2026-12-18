import { button, content, heading, node } from '../core/dom.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { clean, stamp } from '../core/format.js'
import { navigate } from '../core/navigation.js'

function cover(article) {
  const img = node('img')
  img.alt = ''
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
function homepage() {
  const items = state.projectNews?.length ? state.projectNews : state.news
  const hero = node('div', '', 'headline')
  content.append(hero)
  if (!items.length) {
    hero.append(
      node('h2', state.offline ? 'Не удалось получить новости' : 'Загружаем новости…'),
      button('Обновить', () => post('refresh')),
    )
    return
  }
  hero.dataset.feed = feedKey()
  const pick = items[state.slide % Math.min(4, items.length)]
  const dots = node('div', '', 'dots')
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
    button('Читать новость', () => post(pick.id), 'read'),
    dots,
  )
  content.append(heading('Свежее', 'Все новости  ›', () => navigate('news')))
  const fresh = node('div', '', 'fresh')
  fillFresh(fresh, items, pick)
  content.append(fresh)
}
function fillFresh(fresh, items, pick) {
  for (const a of items.filter((x) => x !== pick).slice(0, 3)) {
    const card = button('', () => post(a.id))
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
  if (!hero || state.slide === i) return
  const items = state.projectNews?.length ? state.projectNews : state.news,
    pick = items[i]
  if (!pick) return
  const next = cover({ ...pick, image: pick.large || pick.image })
  hero.querySelector('.incoming')?.remove()
  hero.querySelector('.outgoing')?.remove()
  next.className = 'incoming'
  hero.prepend(next)
  const visit = hero.querySelector('.dots')?.contains(document.activeElement)
  const finish = () => {
    if (!next.isConnected || !next.classList.contains('incoming')) return
    const old = hero.querySelector('img:not(.incoming)')
    state.slide = i
    next.className = ''
    hero.querySelector('h1').textContent = clean(pick.title)
    hero.querySelector('b').textContent =
      (state.cacheNews ? 'Сохранено · ' : 'Новости, ') + stamp(pick.date)
    hero.querySelector('.read').onclick = () => post(pick.id)
    hero.querySelectorAll('.dots button').forEach((el, k) => {
      el.classList.toggle('current', i === k)
      el.setAttribute('aria-pressed', String(i === k))
    })
    if (visit) hero.querySelector('.current').focus({ preventScroll: true })
    const fresh = content.querySelector('.fresh')
    fresh.replaceChildren()
    fillFresh(fresh, items, pick)
    if (document.body.classList.contains('still')) {
      old?.remove()
      return
    }
    if (old) {
      old.className = 'outgoing'
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 340, fill: 'forwards' }).onfinish = () =>
        old.remove()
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
    setTimeout(finish, 2300)
  }
}
function showNews() {
  const line = heading('Новости проекта', 'Все новости ↗', () => post('news'))
  if (state.page === 'home') line.classList.add('feed')
  content.append(line)
  for (const article of state.projectNews?.length ? state.projectNews : state.news) {
    const title = article.title.replace(/\p{Extended_Pictographic}|\ufe0f/gu, '').trim()
    const date = new Date(article.date.slice(0, 10) + 'T12:00').toLocaleDateString('ru', {
      day: 'numeric',
      month: 'short',
    })
    const link = button(title, () => post(article.id), 'article')
    link.append(node('small', date + '  ↗'))
    content.append(link)
  }
  if (!state.news.length && !state.projectNews?.length)
    content.append(node('p', state.offline ? 'Нет связи с сайтом GTA5RP' : 'Загрузка…'))
}

export { feedKey, homepage, showNews, switchSlide }
