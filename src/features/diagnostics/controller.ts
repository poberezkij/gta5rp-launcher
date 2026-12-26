import { backgroundFeed, serverRefresh } from '../../app/manualRefresh.ts'
import type { OrbitEvent } from '../../bridge/ipc.ts'
import { launcherTitle } from '../../domain/identity.ts'
import type { Machine, Probe, Result } from './model.ts'
import type { Edition } from '../../domain/gameStatus.ts'
import { portalMessage } from '../../domain/portalStatus.ts'
import { attempts, recordUpdate, resultNames } from '../../domain/updateHistory.ts'
import { showDialog } from '../settings/view.ts'
import { runtime } from '../../core/runtime.ts'
import { preferredEdition, selectedGame } from '../launch/select.ts'
import { launch } from '../launch/session.ts'
import { settingsState } from '../settings/state.ts'
import { updates } from '../updates/state.ts'
import { serverState } from '../servers/state.ts'
import { assess } from '../../domain/hardware.ts'
import { post } from '../../bridge/commands.ts'
import { appStorage, savePreference, storedArray } from '../../core/storage.ts'
import { updateNote } from '../updates/releases.ts'

export function machine(edition: Edition = selectedGame()?.edition || preferredEdition() || 'Legacy'): Machine {
  const hardware = settingsState.hardware
  const actions = { refresh: () => post('system'), requirements: () => post('requirements') }
  if (!hardware.volumes) return actions
  const { scanned, rageRepair, rage } = launch
  const installed = launch.games.some(g => g.edition === edition)
  return {
    ...actions,
    data: {
      ...assess({ ...hardware, scanned, rageRepair, rage }, edition, installed),
      edition, installed, scanned, rageRepair, rage: !!rage, usage: hardware.usage ?? null,
      usable: hardware.usable, available: hardware.available,
    },
  }
}

export function diagnostics(edition?: Edition) {
  return runtime.settingsUi.computer(machine(edition))
}

// Paths may contain a Windows account name. URLs can contain query tokens.
// Apply before persistence and again when reading older records.
export function redactPaths(message: string) {
  return message.replace(/(?:https?:\/\/|file:\/+|[a-z]:[\\/]|\\\\)[^\r\n]*/gi,
    fragment => /^https?:/i.test(fragment) ? '[ссылка]' : '[локальный путь]')
}

function journalEntry(area: unknown, at: number, version: unknown, message: string) {
  return {
    area: typeof area === 'string' ? redactPaths(area).slice(0, 100) : 'Лаунчер',
    at,
    version: typeof version === 'string' && /^v?\d+\.\d+\.\d+$/.test(version) ? version : '',
    message: redactPaths(message).slice(0, 350),
  }
}

function timestamp(item: unknown): item is { at: number } {
  return !!item && typeof item === 'object' && 'at' in item && typeof item.at === 'number' &&
    item.at > 0 && Number.isFinite(new Date(item.at).getTime())
}

function journalRow(item: unknown): item is { area?: unknown; at: number; version?: unknown; message: string } {
  return timestamp(item) && 'message' in item && typeof item.message === 'string'
}

const journalLimit = 40
const journalRows = (limit = journalLimit) => storedArray('journal')
  .filter(journalRow)
  .slice(0, limit)
  .map(row => journalEntry(row.area, row.at, row.version, row.message))

export function journal(area: string, message: string) {
  const now = Date.now()
  const log = journalRows(journalLimit - 1)
  const entry = journalEntry(area, now, updates.version, message)
  if (log[0]?.area === entry.area && log[0].message === entry.message && now >= log[0].at && now - log[0].at < 60000) return
  savePreference('journal', JSON.stringify([entry, ...log]))
}

export function showJournal() {
  const report = [
    launcherTitle + ' · ' + updates.version + ' · Windows x64',
    'GTA V · ' + (!launch.scanned ? 'проверяем' : launch.games.map((g) => g.edition).join(', ') || 'не найдена'),
    'RAGE MP · ' + (!launch.scanned ? 'проверяем' : launch.rage ? 'найден' : launch.rageRepair ? 'нужно восстановление' : 'не найден'),
    'Серверы · ' + (serverState.offline ? portalMessage(serverState.serverIssue) : serverState.servers.length),
    (updates.releaseSource || 'Обновления') + ' · ' + updateNote(),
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

function localVersions() {
  return storedArray('localVersions')
    .filter((item): item is { version: string; at: number } =>
      timestamp(item) && 'version' in item && typeof item.version === 'string' && /^\d+\.\d+\.\d+$/.test(item.version))
    .slice(0, 30)
}

export function rememberVersion(version: string) {
  if (window.orbitPreview || !/^\d+\.\d+\.\d+$/.test(version)) return
  recordUpdate(appStorage, version, 'startup')
  const history = localVersions()
  if (history[0]?.version === version) return
  history.unshift({ version, at: Date.now() })
  savePreference('localVersions', JSON.stringify(history.slice(0, 30)))
}

export function versionHistory() {
  const status = (item: { at: number }) => new Date(item.at).toLocaleString('ru')
  const versions = localVersions()
  showDialog('История версий', {
    kind: 'history',
    versions: versions.map((item, index) => ({
      title: item.version + (!index && item.version === updates.version ? ' · Текущая' : ''), status: status(item),
    })),
    attempts: attempts(appStorage).map(item => ({
      title: item.version + ' · ' + resultNames[item.result], status: status(item),
    })),
  })
}

const probes: Probe[] = [
  { key: 'refresh', label: 'Серверы GTA5RP' },
  { key: 'projects', label: 'Новости' },
  { key: 'devRefresh', label: 'Dev Blog' },
  { key: 'history', label: 'Обновления лаунчера' },
]
let activeCheck: Result | null = null
export function observeService(d: OrbitEvent) {
  if (!activeCheck) return
  if (d.error) {
    const probe = probes.find(({ key }) => key === d.command)
    if (probe) activeCheck(probe.key, false)
    return
  }
  // A combined event can finish the last outstanding probe and unmount
  // its dialog before the next field is visited.
  const receive = activeCheck
  if (d.list || d.offline) receive('refresh', !d.offline && !!d.list?.length)
  if (d.project && activeCheck === receive) receive('projects', !d.unavailable && d.project.length > 0)
  if (d.patches && activeCheck === receive) receive('devRefresh', !d.unavailable && d.patches.length > 0)
  if ((d.history || d.releaseError) && activeCheck === receive) receive('history', !d.releaseError)
}

export function showServices() {
  showDialog('Связь с сервисами', {
    kind: 'services',
    check: {
      probes,
      start(receive) {
        activeCheck = receive
        for (const { key } of probes) {
          if (key === 'refresh') serverRefresh.start()
          else if (key === 'history') void post(key)
          else backgroundFeed(key)
        }
        return () => { if (activeCheck === receive) activeCheck = null }
      },
    },
  })
}
