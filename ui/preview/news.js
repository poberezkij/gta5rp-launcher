import { isWideCover } from '../../src/domain/feed.ts'
import { newsFeed } from '../../src/features/news/state.ts'
import { content, dialog } from '../../src/core/dom.ts'
import { navigate } from '../../src/core/navigation.ts'
import { receiveArticle, stopPlayback } from '../../src/features/news/controller.ts'
import { pause, capture, capturePreview } from './common.js'

export function checkThumbnails() {
  const thumbs = [...content.querySelectorAll('.newsThumb img')].filter(img => img.naturalWidth && img.clientWidth)
  for (const img of thumbs) {
    const slot = img.parentElement
    if (Math.abs(slot.clientWidth * 9 / 16 - slot.clientHeight) > 1 ||
        Math.abs(img.clientWidth * img.naturalHeight / img.naturalWidth - img.clientHeight) > 1 ||
        img.clientWidth > slot.clientWidth + 1 || img.clientHeight > slot.clientHeight + 1 ||
        getComputedStyle(img).objectFit !== 'contain')
      throw Error('News thumbnail does not fit its rounded frame')
  }
  return thumbs
}

// Force a scrollbar transition at narrow and wide reading widths.
function checkStoryLayout() {
  const pane = document.createElement('article')
  pane.className = 'newsStory'
  pane.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;height:240px'
  pane.innerHTML =
    '<div class="newsColumn"><h1>Заголовок</h1><div class="newsText"><p>Загрузка…</p></div></div>'
  content.append(pane)
  try {
    const shifts = []
    const title = pane.querySelector('h1')
    const paragraph = pane.querySelector('p')
    const movie = document.createElement('button')
    movie.className = 'newsMovie'
    movie.innerHTML = '<div class="movieCover"><img class="failed"></div><span><b>Смотреть видео</b></span>'
    title.after(movie)
    pane.style.width = '620px'
    if (movie.clientHeight > 64 || !movie.querySelector('b').clientWidth)
      throw Error('Missing compact video action without poster at ' + movie.clientWidth + '×' + movie.clientHeight)
    const poster = movie.querySelector('img')
    poster.className = 'loaded compactCover'
    poster.style.cssText = 'width:348px;height:185px'
    for (const width of [620, 1260]) {
      pane.style.width = width + 'px'
      const wide = width === 1260
      if (getComputedStyle(movie).float !== (wide ? 'right' : 'none') ||
          movie.clientHeight !== 185 || movie.clientWidth !== 348 || movie.querySelector('b').clientWidth)
        throw Error('Unexpected compact poster layout at ' + width + ' · ' + movie.clientWidth + '×' + movie.clientHeight)
      paragraph.style.height = 'auto'
      const start = title.getBoundingClientRect().left
      paragraph.style.height = '1000px'
      const end = title.getBoundingClientRect().left
      if (start !== end || paragraph.getBoundingClientRect().left !== end)
        throw Error('News layout shifted at ' + width)
      shifts.push(end - start)
    }
    return shifts
  } finally {
    pane.remove()
  }
}

export async function checkNews() {
  navigate('news')
  for (let i = 0; i < 35 && !content.querySelector('.newsStory p:not(:only-of-type)'); i++)
    await pause(100)
  const story = {
    shifts: checkStoryLayout(),
    lines: content.querySelectorAll('.newsStory p').length,
    video: !!content.querySelector('.newsMovie'),
  }
  const poster = content.querySelector('.newsMovie img')
  if (poster) await Promise.race([
    poster.decode().catch(() => {}),
    pause(2200),
  ])
  const searchNews = content.querySelector('.newsSearch input')
  if (searchNews) {
    searchNews.value = '____no_results____'
    searchNews.dispatchEvent(new Event('input'))
    if (!content.querySelector('.newsList button[hidden]')) throw Error('News search missed')
    searchNews.value = ''
    searchNews.dispatchEvent(new Event('input'))
  }
  await capture('news')
  if (content.querySelector('.newsColumn img.loaded')) {
    content.querySelector('.zoomCover').click()
    if (!dialog.open || !dialog.querySelector('.fullCover')) throw Error('Missing cover preview')
    dialog.close()
  }
  checkThumbnails()
  if (story.video) {
    content.querySelector('.newsMovie').click()
    await pause(1400)
    await capture('movie')
    stopPlayback()
    if (content.querySelector('.newsStory iframe') || !content.querySelector('.newsMovie'))
      throw Error('Video still active in tray')
    story.posterRestored = true
  }
  const articleId = content.querySelector('.newsColumn')?.dataset.id
  if (articleId && newsFeed.excerpts[articleId]?.length) {
    const expected = content.querySelector('.newsStory p').textContent
    receiveArticle(articleId, null, true)
    if (!content.querySelector('.storyStatus button') || content.querySelector('.newsStory p')?.textContent !== expected)
      throw Error('Saved text or refresh action missing')
    story.savedPreview = true
  }
  const next = content.querySelector('.newsList button:nth-child(4)')
  if (next) {
    next.click()
    const title = content.querySelector('.newsStory h1')
    const left = title.getBoundingClientRect().left
    await capture('article')
    if (!title.isConnected || title.getBoundingClientRect().left !== left)
      throw Error('Article header moved while loading')
  }
  for (const id of ['article135','article138','article127']) {
    const row = content.querySelector('.newsList button[data-id="' + id + '"]')
    if (!row) continue
    row.click()
    row.scrollIntoView({block:'nearest'})
    for (let n = 0; n < 32 && !content.querySelector('.articleCover img.loaded'); n++)
      await pause(80)
    const img = content.querySelector('.articleCover img.loaded')
    if (img && !/^(?:http:\/\/covers\.localhost\/|https:\/\/(?:storage\.gta5rp\.com|i\.ytimg\.com)\/)/.test(img.src))
      throw Error('Unexpected packaged cover')
    if (!img) continue
    const compact = !isWideCover(img.naturalWidth, img.naturalHeight)
    if (img.classList.contains('compactCover') !== compact) throw Error('Unexpected cover size')
    if (id === 'article135') {
      content.querySelector('.zoomCover').click()
      const full = dialog.querySelector('.fullCover')
      await full.decode()
      if (full.src !== img.src || full.naturalWidth !== img.naturalWidth) throw Error('Viewer image changed')
      dialog.close()
      await capturePreview('organizations')
    }
    if (compact) {
      const box = img.parentElement
      const column = box.closest('.newsColumn')
      if (getComputedStyle(box).float !== (column.clientWidth >= 640 ? 'right' : 'none'))
        throw Error('Unexpected compact cover alignment')
      if (box.clientWidth > img.naturalWidth || box.clientHeight > img.naturalHeight ||
          Math.abs(box.clientHeight - img.clientHeight) > 1) throw Error('Empty space around small cover')
      await capturePreview('archiveCover')
    }
  }
  return story
}
