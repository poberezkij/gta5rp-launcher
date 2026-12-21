import test from 'node:test'
import assert from 'node:assert/strict'
import { newsFeed } from '../src/features/news/state.ts'
import { updates } from '../src/features/updates/state.ts'
import { serverState } from '../src/features/servers/state.ts'
import { selectPage, setInTray } from '../src/core/windowState.ts'
import { bindRuntime } from '../src/core/runtime.ts'
import { appStorage, prepareStorage } from '../src/core/storage.ts'
import { receiveNews } from '../src/features/news/events.ts'
import { receiveUpdate } from '../src/features/updates/events.ts'
import { feedKey, invalidateArticles, selectStory, story } from '../src/features/news/requests.ts'
import { showUpdates } from '../src/features/updates/controller.ts'
import { homepage, resumeBanner, stopCoverTimer } from '../src/features/home/carousel.ts'

const entry = { id: 'article1', title: 'Видеоновость', date: '2026-12-19' }
const initialFeed = { ...newsFeed }
const initialUpdates = { ...updates }
const token = () => commands.at(-1).split(':').at(-1)
const commands = []
let archive, covers, releaseBar

test.beforeEach(() => {
  invalidateArticles()
  Object.assign(newsFeed, initialFeed, { projectNews: [entry], excerpts: {}, expanded: new Map() })
  Object.assign(updates, initialUpdates)
  selectPage('settings')
  setInTray(false)
  commands.length = 0
  prepareStorage({})
  bindRuntime({
    ipc: { async invoke(_, { message }) { commands.push(message) } },
    notices() {}, notify() {}, render() {},
    updatesUi: { render(_, model) { archive = model }, bar(model) { releaseBar = model } },
    homeUi: { show(_, model) { model.changed(2) }, covers(ready) { covers = ready } },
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
  newsFeed.projectNews = null
  assert.equal(receiveNews({ command: 'projects', error: 'request' }), true)
  assert.ok(newsFeed.newsIssue)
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
  assert.equal(newsFeed.blogIssue, '')
})

test('server monitoring failures do not replace the news reader or banner track', () => {
  const before = feedKey()
  serverState.offline = true
  serverState.serverIssue = 'network'
  assert.equal(feedKey(), before)
  newsFeed.projectNews = null
  const empty = feedKey()
  serverState.offline = false
  serverState.serverIssue = ''
  assert.notEqual(feedKey(), empty)
})

test('banner loading shares pending requests, ignores a replaced item and resumes with the new cover', () => {
  selectPage('home')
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
  assert.equal(newsFeed.projectNews[0].title, entry.title)
  assert.deepEqual(newsFeed.excerpts[patch.id], patch.lines)
  assert.equal(newsFeed.cacheNews, '')
  assert.equal(newsFeed.cacheBlog, '')
  assert.equal(newsFeed.newsIssue, 'network')
  assert.equal(newsFeed.blogIssue, 'network')
})

test('launcher retry uses the guarded update check when no history is available', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  Object.assign(updates, { updatesTab: 'launcher', releaseFailed: true, releases: [] })
  showUpdates()
  assert.ok(archive.failed)
  assert.deepEqual(archive.items, [])
  archive.open('history')
  archive.open('history')
  assert.deepEqual(commands, ['history'])
  assert.equal(updates.checkingRelease, true)
})

test('native null offer clears the old version and its deferred action without a download', () => {
  const history = [{ tag: 'v0.9.0', date: entry.date, body: 'Выпуск' }]
  Object.assign(updates, { availableVersion: '0.9.1', updateSize: 1024, afterGame: '0.9.1', checkingRelease: true })
  assert.equal(receiveUpdate({ history, available: null, updateSize: null, unsigned: false }), true)
  assert.equal(updates.checkingRelease, false)
  assert.equal(updates.availableVersion, '')
  assert.equal(updates.updateSize, null)
  assert.equal(releaseBar.available, '')
  assert.equal(releaseBar.afterGame, '')
  assert.deepEqual(commands, [])
})

test('release failures use only valid cached entries and keep a newer in-memory catalog', () => {
  const valid = { tag: 'v0.9.0', date: entry.date, body: 'Ранее' }
  appStorage.setItem('releaseCache', JSON.stringify([null, valid, { ...valid, body: 123 }]))
  receiveUpdate({ releaseError: true })
  assert.deepEqual(updates.releases, [valid])
  const latest = [{ tag: 'v0.9.1', date: entry.date, body: 'Сейчас' }]
  receiveUpdate({ history: latest })
  appStorage.setItem('releaseCache', JSON.stringify([valid]))
  receiveUpdate({ releaseError: true })
  assert.deepEqual(updates.releases, latest)
  assert.equal(updates.releaseFailed, true)
})

test('the carousel requests only the active story until a neighbour is prepared', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  selectPage('home')
  newsFeed.projectNews = [1, 2, 3, 4].map(n => ({ ...entry, id: 'article' + n }))
  homepage()
  assert.equal(commands.length, 1)
  assert.match(commands[0], /^excerpt:article3:/)
  t.mock.timers.tick(1000)
  resumeBanner(3)
  assert.equal(commands.length, 2)
  assert.match(commands[1], /^excerpt:article4:/)
  t.mock.timers.tick(500)
  assert.deepEqual([...covers.keys()], ['article3'])
  setInTray(true)
  stopCoverTimer()
  resumeBanner(0)
  t.mock.timers.tick(2000)
  assert.equal(commands.length, 2)
  assert.deepEqual([...covers.keys()], ['article3'])
})
