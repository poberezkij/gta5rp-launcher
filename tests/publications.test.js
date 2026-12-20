import test from 'node:test'
import assert from 'node:assert/strict'
import { state } from '../ui/core/state.js'
import { bindRuntime } from '../ui/core/runtime.js'
import { prepareStorage } from '../ui/core/storage.js'
import { receiveNews } from '../ui/events/news.js'
import { feedKey, invalidateArticles, selectStory, story } from '../ui/screens/newsFeed.js'
import { showUpdates } from '../ui/screens/updates.js'
import { resumeBanner, stopCoverTimer } from '../ui/screens/carousel.js'

const entry = { id: 'article1', title: 'Видеоновость', date: '2026-12-19' }
const initial = { ...state }
const token = () => commands.at(-1).split(':').at(-1)
const commands = []
let archive, covers

test.beforeEach(() => {
  invalidateArticles()
  Object.assign(state, initial, { projectNews: [entry], page: 'settings', excerpts: {} })
  commands.length = 0
  prepareStorage({})
  bindRuntime({
    ipc: { async invoke(_, { message }) { commands.push(message) } },
    notices() {}, notify() {}, render() {},
    updatesUi: { render(_, model) { archive = model } },
    homeUi: { covers(ready) { covers = ready } },
  })
})
test.afterEach(stopCoverTimer)

test('failed cached refresh keeps the readable text and video and allows another retry', () => {
  const articleId = entry.id
  selectStory(articleId)
  receiveNews({ articleId, articleRequest: token(), savedStory: true, lines: ['Копия'], video: 'test_123456' })
  selectStory(articleId, true)
  const failed = token()
  receiveNews({ articleId, articleRequest: failed, lines: [] })
  assert.deepEqual(story(articleId), { cached: true, loading: false, lines: ['Копия'], video: 'test_123456' })
  selectStory(articleId, true)
  assert.notEqual(failed, token())
  receiveNews({ articleId, articleRequest: failed, lines: ['Старый ответ'] })
  assert.equal(story(articleId).loading, true)
  receiveNews({ articleId, articleRequest: token(), lines: ['Обновлено'] })
  assert.deepEqual(story(articleId), { cached: false, loading: false, lines: ['Обновлено'], video: undefined })
})

test('the first failure leaves a retryable article and duplicate and unrequested replies are ignored', () => {
  const articleId = entry.id
  selectStory(articleId)
  const articleRequest = token()
  receiveNews({ articleId, articleRequest, lines: [] })
  assert.deepEqual(story(articleId).lines, [])
  selectStory(articleId, true)
  assert.equal(story(articleId).lines, undefined)
  invalidateArticles()
  receiveNews({ articleId, articleRequest: token(), lines: ['Старая версия'] })
  receiveNews({ articleId, lines: ['Нет номера запроса'] })
  assert.equal(story(articleId).lines, undefined)
})

test('IPC rejection ends the game archive loading state and a later normal response recovers', () => {
  state.projectNews = null
  assert.equal(receiveNews({ command: 'projects', error: 'request' }), true)
  assert.ok(state.newsIssue)
  assert.equal(receiveNews({ command: 'devRefresh', error: 'request' }), true)
  showUpdates()
  assert.ok(archive.failed)
  receiveNews({ project: [entry] })
  showUpdates()
  assert.equal(archive.items[0].id, entry.id)
  assert.equal(archive.failed, undefined)
  receiveNews({ patches: [{ ...entry, id: 'p-11', lines: ['Зима', '- Снег'] }] })
  showUpdates()
  assert.equal(archive.archive, true)
  assert.equal(state.blogIssue, '')
})

test('server monitoring failures do not replace the news reader or banner track', () => {
  const before = feedKey()
  state.offline = true
  state.serverIssue = 'network'
  assert.equal(feedKey(), before)
  state.projectNews = null
  const empty = feedKey()
  state.offline = false
  state.serverIssue = ''
  assert.notEqual(feedKey(), empty)
})

test('banner loading shares pending requests, ignores a replaced item and resumes with the new cover', () => {
  state.page = 'home'
  resumeBanner()
  resumeBanner()
  assert.equal(commands.length, 1)
  const stale = token()
  receiveNews({ project: [{ ...entry, title: 'Другая версия' }] })
  resumeBanner()
  assert.notEqual(stale, token())
  receiveNews({ articleId: entry.id, articleRequest: stale, video: 'old_1234567', lines: [] })
  assert.equal(covers.size, 0)
  receiveNews({ articleId: entry.id, articleRequest: token(), video: 'new_1234567', lines: [] })
  assert.equal(covers.get(entry.id), 'new_1234567')
})

test('a failed refresh cannot roll back a live feed to an older disk snapshot', () => {
  const cached = '2026-01-01T10:00:00Z'
  const patch = { ...entry, id: 'p-11', lines: ['Зима', '- Новая запись'] }
  receiveNews({ patches: [patch] })
  receiveNews({ unavailable: 'patches', portalIssue: 'network', cached, patches: [{ ...patch, lines: ['Архив'] }] })
  receiveNews({ unavailable: 'project', portalIssue: 'network', cached, project: [{ ...entry, title: 'Архив' }] })
  assert.equal(state.projectNews[0].title, entry.title)
  assert.deepEqual(state.excerpts[patch.id], patch.lines)
  assert.equal(state.cacheNews, '')
  assert.equal(state.cacheBlog, '')
  assert.equal(state.newsIssue, 'network')
  assert.equal(state.blogIssue, 'network')
})

test('launcher retry uses the guarded update check when no history is available', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  Object.assign(state, { updatesTab: 'launcher', releaseFailed: true, releases: [] })
  showUpdates()
  assert.ok(archive.failed)
  assert.deepEqual(archive.items, [])
  archive.open('history')
  archive.open('history')
  assert.deepEqual(commands, ['history'])
  assert.equal(state.checkingRelease, true)
})
