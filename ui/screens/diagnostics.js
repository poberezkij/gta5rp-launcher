import { portalMessage } from '../domain/portalStatus.js'
import { attempts, recordUpdate, resultNames } from '../domain/updateHistory.js'
import { dialog, popup } from '../core/dom.js'
import { runtime } from '../core/runtime.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { assess } from '../domain/hardware.js'
import { post } from '../core/bridge.js'
import { savePreference, storedArray } from '../core/storage.js'
import { updateNote } from './releases.js'

export function machine(edition = selectedGame()?.edition || preferredEdition() || 'Legacy') {
  const hardware = state.hardware
  const actions = { refresh: () => post('system'), requirements: () => post('requirements') }
  if (!hardware.volumes) return actions
  const installed = !!hardware.games?.some(g => g.edition === edition)
  return {
    ...actions,
    data: {
      ...assess(hardware, edition, installed),
      edition, installed, rage: !!hardware.ragePath, usage: hardware.usage,
      usable: hardware.usable, available: hardware.available,
    },
  }
}

export function diagnostics(edition) {
  return runtime.settingsUi.computer(machine(edition))
}

export function journal(area, message) {
  const now = Date.now(),
    log = storedArray('journal').filter((x) => x?.at && typeof x.message === 'string')
  if (log[0]?.message === message && now - log[0].at < 60000) return
  log.unshift({ area, at: now, version: state.version, message: String(message).slice(0, 350) })
  savePreference('journal', JSON.stringify(log.slice(0, 40)))
}
export function showJournal() {
  const report = [
    'GTA5RP Launcher ' + state.version + ' · Windows x64',
    'GTA V · ' + (state.games.map((g) => g.edition).join(', ') || 'не найдена'),
    'RAGE MP · ' + (state.rage ? 'найден' : 'не найден'),
    'Серверы · ' + (state.offline ? portalMessage(state.serverIssue) : state.servers.length),
    (state.releaseSource || 'Обновления') + ' · ' + updateNote(),
    '',
    ...storedArray('journal')
      .filter((x) => x?.at && x.message)
      .map((x) => new Date(x.at).toLocaleString('ru') + ' · ' + x.area +
          (x.version ? ' · ' + x.version : '') + '\n' + x.message),
  ]
  popup('Журнал диагностики', [runtime.settingsUi.dialog({
    kind: 'journal',
    text: report.join('\n').replace(/[a-z]:[\\/][^\n]*/gi, '[локальный путь]'),
    clear() {
      localStorage.removeItem('journal')
      dialog.close()
      showJournal()
    },
  })])
}

export function rememberVersion(version) {
  if (window.orbitPreview || !/^\d+\.\d+\.\d+$/.test(version)) return
  recordUpdate(localStorage, version, 'startup')
  const history = storedArray('localVersions')
  if (history[0]?.version === version) return
  history.unshift({ version, at: Date.now() })
  try { localStorage.localVersions = JSON.stringify(history.slice(0, 30)) } catch {}
}

export function versionHistory() {
  const status = item => new Date(item.at).toLocaleString('ru')
  const versions = storedArray('localVersions').filter(x => x?.version && Number.isFinite(x.at))
  popup('История версий', [runtime.settingsUi.dialog({
    kind: 'history',
    versions: versions.map((item, index) => ({
      title: item.version + (index ? '' : ' · Текущая'), status: status(item),
    })),
    attempts: attempts(localStorage).map(item => ({
      title: item.version + ' · ' + resultNames[item.result], status: status(item),
    })),
  })])
}

const probes = { refresh: 'Серверы GTA5RP', projects: 'Новости', devRefresh: 'Dev Blog', history: 'Обновления лаунчера' }
let activeCheck
export function observeService(d) {
  if (!activeCheck) return
  if (d.list || d.offline) activeCheck('refresh', !d.offline && d.list?.length > 0)
  if (d.project) activeCheck('projects', !d.unavailable && d.project.length > 0)
  if (d.patches) activeCheck('devRefresh', !d.unavailable && d.patches.length > 0)
  if (d.history || d.releaseError) activeCheck('history', !d.releaseError)
}

export function showServices() {
  popup('Связь с сервисами', [runtime.settingsUi.dialog({
    kind: 'services',
    check: {
      probes: Object.entries(probes).map(([key, label]) => ({ key, label })),
      start(receive) {
        activeCheck = receive
        for (const key of Object.keys(probes)) post(key)
        return () => { if (activeCheck === receive) activeCheck = null }
      },
    },
  })])
}
