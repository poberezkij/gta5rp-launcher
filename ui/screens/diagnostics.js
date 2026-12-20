import { portalMessage } from '../domain/portalStatus.js'
import { attempts, recordUpdate, resultNames } from '../domain/updateHistory.ts'
import { showDialog } from './settingsView.js'
import { runtime } from '../core/runtime.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { assess } from '../domain/hardware.js'
import { post } from '../core/bridge.js'
import { appStorage, savePreference, storedArray } from '../core/storage.js'
import { updateNote } from './releases.js'

export function machine(edition = selectedGame()?.edition || preferredEdition() || 'Legacy') {
  const hardware = state.hardware
  const actions = { refresh: () => post('system'), requirements: () => post('requirements') }
  if (!hardware.volumes) return actions
  const { scanned, rageRepair, rage } = state
  const installed = state.games.some(g => g.edition === edition)
  return {
    ...actions,
    data: {
      ...assess({ ...hardware, scanned, rageRepair, rage }, edition, installed),
      edition, installed, scanned, rageRepair, rage: !!rage, usage: hardware.usage,
      usable: hardware.usable, available: hardware.available,
    },
  }
}

export function diagnostics(edition) {
  return runtime.settingsUi.computer(machine(edition))
}

// Paths may contain a Windows account name. URLs can contain query tokens.
// Apply before persistence and again when reading older records.
export function redactPaths(message) {
  return String(message).replace(/(?:https?:\/\/|file:\/+|[a-z]:[\\/]|\\\\)[^\r\n]*/gi,
    fragment => /^https?:/i.test(fragment) ? '[ссылка]' : '[локальный путь]')
}

function journalEntry(area, at, version, message) {
  return {
    area: typeof area === 'string' ? redactPaths(area).slice(0, 100) : 'Лаунчер',
    at,
    version: typeof version === 'string' && /^v?\d+\.\d+\.\d+$/.test(version) ? version : '',
    message: redactPaths(message).slice(0, 350),
  }
}

const journalLimit = 40
const journalRows = (limit = journalLimit) => storedArray('journal')
  .filter(row => Number.isFinite(row?.at) && typeof row.message === 'string')
  .slice(0, limit)
  .map(row => journalEntry(row.area, row.at, row.version, row.message))

export function journal(area, message) {
  const now = Date.now()
  const log = journalRows(journalLimit - 1)
  const entry = journalEntry(area, now, state.version, message)
  if (log[0]?.area === entry.area && log[0].message === entry.message && now - log[0].at < 60000) return
  savePreference('journal', JSON.stringify([entry, ...log]))
}

export function showJournal() {
  const report = [
    'GTA5RP Launcher ' + state.version + ' · Windows x64',
    'GTA V · ' + (!state.scanned ? 'проверяем' : state.games.map((g) => g.edition).join(', ') || 'не найдена'),
    'RAGE MP · ' + (!state.scanned ? 'проверяем' : state.rage ? 'найден' : state.rageRepair ? 'нужно восстановление' : 'не найден'),
    'Серверы · ' + (state.offline ? portalMessage(state.serverIssue) : state.servers.length),
    (state.releaseSource || 'Обновления') + ' · ' + updateNote(),
    '',
    ...journalRows().map(x => new Date(x.at).toLocaleString('ru') + ' · ' + x.area +
      (x.version ? ' · ' + x.version : '') + '\n' + x.message),
  ]
  showDialog('Журнал диагностики', {
    kind: 'journal',
    text: redactPaths(report.join('\n')),
    clear() {
      savePreference('journal', '[]')
      showJournal()
    },
  })
}

export function rememberVersion(version) {
  if (window.orbitPreview || !/^\d+\.\d+\.\d+$/.test(version)) return
  recordUpdate(appStorage, version, 'startup')
  const history = storedArray('localVersions')
  if (history[0]?.version === version) return
  history.unshift({ version, at: Date.now() })
  savePreference('localVersions', JSON.stringify(history.slice(0, 30)))
}

export function versionHistory() {
  const status = item => new Date(item.at).toLocaleString('ru')
  const versions = storedArray('localVersions').filter(x => x?.version && Number.isFinite(x.at))
  showDialog('История версий', {
    kind: 'history',
    versions: versions.map((item, index) => ({
      title: item.version + (index ? '' : ' · Текущая'), status: status(item),
    })),
    attempts: attempts(appStorage).map(item => ({
      title: item.version + ' · ' + resultNames[item.result], status: status(item),
    })),
  })
}

const probes = [
  { key: 'refresh', label: 'Серверы GTA5RP' },
  { key: 'projects', label: 'Новости' },
  { key: 'devRefresh', label: 'Dev Blog' },
  { key: 'history', label: 'Обновления лаунчера' },
]
let activeCheck
export function observeService(d) {
  if (!activeCheck) return
  if (d.list || d.offline) activeCheck('refresh', !d.offline && d.list?.length > 0)
  if (d.project) activeCheck('projects', !d.unavailable && d.project.length > 0)
  if (d.patches) activeCheck('devRefresh', !d.unavailable && d.patches.length > 0)
  if (d.history || d.releaseError) activeCheck('history', !d.releaseError)
}

export function showServices() {
  showDialog('Связь с сервисами', {
    kind: 'services',
    check: {
      probes,
      start(receive) {
        activeCheck = receive
        for (const { key } of probes) post(key)
        return () => { if (activeCheck === receive) activeCheck = null }
      },
    },
  })
}
