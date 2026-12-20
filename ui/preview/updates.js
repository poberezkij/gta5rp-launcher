import { showRelease, updateBar } from '../../src/features/updates/releases.ts'
import { state } from '../../src/core/state.ts'
import { $, content } from '../../src/core/dom.ts'
import { navigate } from '../../src/core/navigation.ts'
import { pageSize } from '../../src/features/updates/controller.ts'
import { capture } from './common.js'

export async function checkArchive() {
  navigate('updates')
  if (state.patches.length) {
    const older = state.patches[1]
    if (older?.bodyRevision) {
      const row = document.getElementById('excerpt' + older.id)
      const summary = row?.closest('details')?.querySelector('summary')
      if (!summary) throw Error('Missing archived post')
      summary.click()
      await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => {
          observer.disconnect()
          reject(Error('Archived post did not load'))
        }, 4000)
        const observer = new MutationObserver(() => {
          if (!row.querySelector('p') || row.querySelector('[role=status]')) return
          clearTimeout(deadline)
          observer.disconnect()
          resolve()
        })
        observer.observe(row, { childList: true, subtree: true })
      })
      summary.click()
    }
    const year = content.querySelector('.archiveBar button:last-of-type')
    year.click()
    if (!state.archiveYear || content.querySelector('select')) throw Error('Year filter failed')
    content.querySelector('.archiveBar button').click()
    const first = content.querySelector('.entry')
    for (let n = pageSize; n < state.patches.length; n += pageSize) {
      content.querySelector('.archiveMore').click()
      if (
        !first.isConnected ||
        content.querySelectorAll('.entry').length !== Math.min(n + pageSize, state.patches.length)
      )
        throw Error('Archive append failed')
    }
    if (content.querySelector('.archiveMore')) throw Error('Archive end failed')
  }
  return !!document.getElementById('excerpt' + state.patches.at(-1)?.id)
}

export async function previewRelease(name) {
  const before = { version: state.version, updateSize: state.updateSize }
  try {
    state.version = '0.8.7'
    state.updateSize = 17341952
    showRelease('0.8.8')
    await capture(name)
    const prompt = document.querySelector('.releasePrompt')
    if (prompt.scrollWidth > prompt.clientWidth + 1 || !prompt.querySelector('.installRelease'))
      throw Error('Release layout')
    prompt.querySelector('button').click()
  } finally {
    Object.assign(state, before)
  }
}

export async function checkReleases() {
  await previewRelease('release')
  const before = { runningEdition: state.runningEdition, availableVersion: state.availableVersion, releases: state.releases }
  state.runningEdition = 'Legacy'
  state.availableVersion = '0.8.99'
  state.releases = [{ tag: 'v0.8.99', body: '## Добавлено\n- A\n- B\n- C\n- D' }]
  showRelease(state.availableVersion)
  if (!document.querySelector('.allChanges')?.textContent.includes('D')) throw Error('Full notes missing')
  document.querySelector('.afterGame').click()
  if (state.afterGame !== '0.8.99') throw Error('Deferred update missing')
  $('updateNow').click()
  document.querySelector('.releasePrompt .releaseActions button').click()
  if (state.afterGame) throw Error('Deferred update not cancelled')
  Object.assign(state, before)
  updateBar()
  $('notices').click()
  await capture('notifications')
  const unread = $('noticeTray').querySelector('[data-notice=unread]')
  unread.click()
  if ($('noticeTray').querySelector('.notice:not(.unread)')) throw Error('Unread filter leaked read notices')
  $('noticeTray').querySelector('[data-notice=all]').click()
  $('notices').click()
}
