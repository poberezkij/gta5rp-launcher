import type { Entry } from './model.ts'
import { appStorage as localStorage } from '../../core/storage.ts'
import { runtime } from '../../core/runtime.ts'
import { $, dialog, popup, toast } from '../../core/dom.ts'
import { preference, savePreference, storedArray } from '../../core/storage.ts'
import { newsFeed } from '../news/state.ts'
import { updates } from '../updates/state.ts'
import { windowState } from '../../core/windowState.ts'
import { openArticle } from '../news/controller.ts'
import { clean } from '../../core/format.ts'
import { serverRefresh } from '../../app/manualRefresh.ts'
import { post } from '../../bridge/commands.ts'
import { navigate } from '../../core/navigation.ts'
import { journal, showJournal, redactPaths } from '../diagnostics/controller.ts'
import { remedy } from '../../domain/remedies.ts'
import { recordFailure } from '../../domain/feed.ts'
import { checkUpdates } from '../updates/releases.ts'
import { openLauncherUpdates } from '../updates/controller.ts'

function savedNotices(key: 'slotAlerts' | 'failures') {
  return storedArray(key).filter(item => typeof item?.id === 'string' &&
    typeof item.title === 'string' && typeof item.date === 'string' &&
    (key !== 'failures' || (typeof item.desc === 'string' && item.desc.length > 0)))
    .slice(0, 5)
    .map(item => ({ ...item, desc: typeof item.desc === 'string' ? redactPaths(item.desc) : undefined }))
}

function noticeCount() {
  const read = new Set(storedArray('readItems'))
  const entries: Entry[] = (newsFeed.projectNews?.length ? newsFeed.projectNews : newsFeed.news).slice(0, 3).map((a) => ({
    id: a.id,
    title: clean(a.title),
    date: a.date,
    kind: 'newspaper',
    open: () => openArticle(a),
  }))
  if (!preference('newsBaselineV1') && entries.length) {
    if (!preference('readItems')) {
      for (const e of entries) read.add(e.id)
      if (updates.version) read.add('installed' + updates.version)
      savePreference('readItems', JSON.stringify([...read]))
    }
    savePreference('newsBaselineV1', '1')
  }
  for (const alert of savedNotices('slotAlerts'))
    entries.push({ ...alert, kind: 'bell', open: () => navigate('servers') })
  const latest = updates.availableVersion || updates.version
  if (latest) {
    const release = updates.releases?.find((r) => r.tag === 'v' + latest)
    entries.unshift({
      id: (updates.availableVersion ? 'new' : 'installed') + latest,
      title: updates.availableVersion ? 'Доступна версия ' + latest : 'Установлена версия ' + latest,
      kind: 'download',
      date: release?.date,
      desc: updates.availableVersion ? 'Скачать обновление и перезапустить' : release?.body?.split('\n')[0],
      open: () => {
        if (updates.availableVersion) $('updateNow').click()
        else openLauncherUpdates()
      },
    })
  }
  entries.unshift(
    ...savedNotices('failures')
      .map((item) => ({
        ...item,
        kind: 'circle-alert' as const,
        open: () => showFailure(item.desc ?? item.title, item.source),
      })),
  )
  // Persisted records from older profiles may contain a duplicate key.
  const seen = new Set<string>()
  const unique = entries.filter(item => !seen.has(item.id) && seen.add(item.id))
  function mark(items: Entry[]) {
    for (const entry of items) read.add(entry.id)
    savePreference('readItems', JSON.stringify([...read].slice(-100)))
    noticeCount()
  }
  const count = unique.filter((e) => !read.has(e.id)).length
  runtime.notices({
    entries: unique, read, count, mark, badge: localStorage.alerts === 'false' ? 0 : count,
    missed() {
      const previous = new Set(storedArray('lastNoticeView'))
      savePreference('lastNoticeView', JSON.stringify(unique.map(e => e.id)))
      return previous
    },
  })
}
function failure(message: string, source = '') {
  const [code, title] = remedy(message, source)
  journal(code, message)
  const errors = savedNotices('failures')
  const groups = recordFailure(errors, {
    id: 'err-' + crypto.randomUUID(),
    date: new Date().toISOString(),
    title: code + ' · ' + title,
    source,
    desc: redactPaths(message),
    kind: 'circle-alert',
  })
  savePreference('failures', JSON.stringify(groups))
  noticeCount()
  const canShow = !dialog.open && !windowState.inTray
  if (canShow && (source === 'launch' || source === 'timeout')) return showFailure(message, source)
  toast(code + ' · ' + message)
  if (canShow && source === 'install') showFailure(message, source)
}
function showFailure(message: string, source = '') {
  const [code, title, advice, label, action] = remedy(message, source)
  popup(title, [runtime.prompts.failure({
    code, message, advice, label,
    act() {
      dialog.close()
      if (action === 'settings') navigate('settings')
      else if (action === 'history') checkUpdates(true)
      else if (action === 'refresh') serverRefresh.start()
      else if (action !== 'close') post(action)
    },
    journal() {
      dialog.close()
      showJournal()
    },
  })])
}
export { failure, showFailure, noticeCount }
