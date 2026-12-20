import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { bannerSlot, swipeStep, recordFailure, newsMatches, recentNewsIds, bannerOrder, articlePictures, isWideCover, pictureSources } from '../src/domain/feed.ts'

test('Only detailed landscape covers fill the article column', () => {
  for (const [w, h] of [[3840, 2160], [2730, 1536], [1280, 720], [720, 400]])
    assert.ok(isWideCover(w, h))
  for (const [w, h] of [[348, 185], [640, 480], [719, 404], [720, 390], [1000, 1000],
    [800, 1200], [2000, 450], [0, 0]])
    assert.equal(isWideCover(w, h), false)
})

test('Tauri frontend contains no packaged news images', () => {
  const files = readdirSync(new URL('../ui/', import.meta.url), {recursive:true})
  assert.deepEqual(files.filter(file => /\.(?:png|webp|avif|gif|jpe?g)$/i.test(file)), [])
})

test('Cover fallbacks keep the source allowlist and avoid duplicate requests', () => {
  const image = 'https://storage.gta5rp.com/images/news/preview.jpg'
  const large = 'https://storage.gta5rp.com/images/news/banner.jpg'
  assert.deepEqual(articlePictures({ image, large }), [large, image])
  assert.deepEqual(articlePictures({ image, large }, true), [image, large])
  assert.deepEqual(articlePictures({ image, large: image }), [image])
  assert.deepEqual(articlePictures({ image, large: 'https://other.invalid/poster' }), [image])
  assert.deepEqual(articlePictures({ image: null }), [])
})

test('News uses only remote and cached covers, with small thumbnails first in lists', () => {
  const image = 'https://storage.gta5rp.com/images/news/preview.jpg'
  const large = 'https://storage.gta5rp.com/images/news/banner.jpg'
  const cache = url => 'cached:' + url
  const story = { image, large }
  assert.deepEqual(pictureSources(story, true, cache), [cache(image), image, cache(large), large])
  assert.deepEqual(pictureSources(story, false, cache), [cache(large), large, cache(image), image])
  assert.deepEqual(pictureSources({ large }, true, cache), [cache(large), large])
  assert.deepEqual(pictureSources({ image }, true, cache), [cache(image), image])
  assert.deepEqual(pictureSources({ id:'article135', image:'media/local.webp', large:large + '/../../admin' }, false, cache), [])
  assert.deepEqual(pictureSources({ id:'article138' }, false, cache), [])
})

test('Carousel always has both neighbours, including across the loop boundary', () => {
  for (const count of [2, 3, 4]) {
    const size = count === 2 ? 4 : count
    for (let center = -5; center <= 5; center++) {
      const slots = Array.from({ length: size }, (_, i) => bannerSlot(i, center, size))
      for (const offset of [-1, 0, 1]) {
        const index = slots.indexOf(offset)
        assert.ok(index >= 0)
        assert.equal(index % count, (center + offset + count * 4) % count)
      }
    }
  }
})

test('Banner swipe respects intent and ignores scrolling and taps', () => {
  assert.equal(swipeStep(0, 0), 0)
  assert.equal(swipeStep(45, 0), 0)
  assert.equal(swipeStep(60, -50), 0)
  assert.equal(swipeStep(-60, 12), 1)
  assert.equal(swipeStep(120, 10), -1)
})
const item = (min, source = 'launch') => ({
  id: 'event' + min, date: new Date(60000 * min).toISOString(),
  desc: 'Ошибка', source, title: 'Тест',
})
test('Repeated alerts retain the new unread identity without losing unrelated alerts', () => {
  const history = [item(10, 'update'), item(0)]
  const result = recordFailure(history, item(29))
  assert.equal(result.length, 2)
  assert.equal(result[0].count, 2)
  assert.equal(result[0].id, 'event29')
  assert.equal(result[1].source, 'update')
  assert.equal(recordFailure(result, item(32))[0].count, 3)
  assert.equal(history[1].count, undefined)
})
test('The notification window is bounded and keeps distinct failures separate', () => {
  assert.equal(recordFailure([item(0)], item(30)).length, 2)
  assert.equal(recordFailure([item(1)], item(0)).length, 2)
  assert.equal(recordFailure([item(0)], { ...item(1), desc:'Другая ошибка' }).length, 2)
  assert.equal(recordFailure([1,2,3,4,5].map(i => item(i * 60)), item(360)).length, 5)
})

test('News search ignores order, case, spacing and ё', () => {
  assert.ok(newsMatches('Чёрная пятница', ' ПЯТ  чер '))
  assert.ok(!newsMatches('Вайс-Сити', 'Зима'))
  assert.ok(newsMatches('Вайс-Сити', ''))
})
test('Read list stays local, unique and bounded', () => {
  assert.deepEqual(recentNewsIds(['a', 'b', null], 'b'), ['b', 'a'])
  assert.equal(recentNewsIds(Array.from({ length: 270 }, (_, i) => String(i)), 'latest').length, 250)
})
test('Banner priority starts at current card and neighbours', () => {
  assert.deepEqual(bannerOrder(4, 3), [3, 0, 2, 1])
  assert.deepEqual(bannerOrder(1, 0), [0])
  assert.deepEqual(bannerOrder(2, 1), [1, 0])
})
