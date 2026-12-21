import type { PaneId } from './model.ts'
import type { Machine } from '../diagnostics/model.ts'
import { runtime } from '../../core/runtime.ts'
import { appStorage as storage, forgetTemporaryPreferences } from '../../core/storage.ts'
import { checkPaths, confirmRepair } from '../diagnostics/maintenance.ts'
import { showDocuments } from '../legal/controller.ts'
import { cancel, hideDeveloperSettings, showDialog } from './view.ts'
import { applyPreferences, afterLaunch, setAfterLaunch, settingKeys, exportSettings, importedSettings } from '../../domain/preferences.ts'
import { $, content, dialog, toast } from '../../core/dom.ts'
import { machine, showJournal, showServices, versionHistory } from '../diagnostics/controller.ts'
import { appearance, themeModel } from './appearance.ts'
import { checkUpdates, syncReleaseMonitor, updateNote } from '../updates/releases.ts'
import { noticeCount } from '../notifications/controller.ts'
import { launchStatus, refreshPing, selectEdition } from '../launch/controller.ts'
import { settingsState, selectPane } from './state.ts'
import { launch } from '../launch/session.ts'
import { updates } from '../updates/state.ts'
import { serverState } from '../servers/state.ts'
import { post } from '../../bridge/commands.ts'
import { preferredEdition } from '../launch/select.ts'
import { gameForServer } from '../../domain/launch.ts'
import { render } from '../../core/navigation.ts'

function toggle(name: string, on: boolean) {
  const error = applyPreferences(storage, { [name]: String(on) })
  if (error) { render(); return toast(error) }
  if (name === 'check') syncReleaseMonitor()
  if (name === 'alerts') noticeCount()
  if (name === 'ping') {
    refreshPing()
    launchStatus()
  }
  if (name === 'glass') appearance()
}

function change(key: string, value: string) {
  const error = key === 'afterLaunch' ? setAfterLaunch(storage, value) : applyPreferences(storage, { [key]: value })
  if (error) toast(error)
  else if (key !== 'afterLaunch' && key !== 'onClose') appearance()
  render()
}

// A settings search can build all tabs and a response can trigger another render.
// Refresh expensive samples once per visit interval, never on every keystroke.
type Inspection = 'system' | 'cacheSize'
const inspected = new Map<Inspection, number>()
function inspect(command: Inspection) {
  const now = performance.now()
  if (window.uiSmoke || now - (inspected.get(command) ?? -Infinity) < 30000) return
  inspected.set(command, Infinity)
  post(command).finally(() => inspected.set(command, performance.now()))
}

function display(pane: PaneId, query: string) {
  if (pane !== settingsState.settingsPane || query !== settingsState.settingsQuery) content.scrollTop = 0
  selectPane(pane, query)
  if (!query.trim()) {
    if (pane === 'computer') inspect('system')
    if (pane === 'launcher') inspect('cacheSize')
  }
}

export function showSettings() {
  const preferred = preferredEdition()
  const choice = gameForServer(launch.games, preferred)
  let pc: Machine | undefined
  runtime.settingsUi.show(content, {
    pane: settingsState.settingsPane,
    query: settingsState.settingsQuery,
    display, prefs: storage,
    scanned: launch.scanned,
    games: launch.games,
    choice, preferred,
    running: !!launch.runningEdition,
    rage: launch.rage,
    ragePath: settingsState.hardware.ragePath ?? undefined,
    rageRepair: launch.rageRepair,
    startup: !!settingsState.desktop.startup,
    available: !!updates.availableVersion,
    checking: updates.checkingRelease,
    updating: updates.updateProgress !== null,
    integrity: updates.integrity,
    note: updateNote(),
    afterLaunch: afterLaunch(storage),
    cacheBytes: settingsState.cacheBytes,
    theme: themeModel(),
    winter: document.body.classList.contains('winter'),
    version: updates.version,
    hardware: () => pc ??= machine(choice?.edition || preferred || 'Legacy'),
    post, toggle, change, edition: selectEdition,
    action: {
      checkPaths,
      check: () => updates.availableVersion ? $('updateNow').click() : checkUpdates(true),
      repair: confirmRepair, transfer, cache: clearCache, reset: resetPreferences,
      documents: () => showDocuments('terms'),
      hide: hideDeveloperSettings, services: showServices, history: versionHistory, journal: showJournal,
      copy: () => copy(JSON.stringify({
        version: updates.version,
        editions: launch.games.map(g => g.edition).filter(id => id === 'Legacy' || id === 'Enhanced'),
        rage: !!launch.rage,
        offline: serverState.offline,
        cacheBytes: settingsState.cacheBytes,
        updateFailed: !!updates.releaseFailed,
      }, null, 2)),
      save: () => post('saveDiagnostic:' + Number(!!serverState.offline) + Number(!!updates.releaseFailed)),
    },
  })
}

function clearCache() {
  showDialog('Очистить кэш?', {
    kind: 'notice',
    text: 'Для повторной загрузки новостей понадобится интернет.',
    actions: [cancel, { label: 'Очистить', click() {
      dialog.close()
      post('clearCache')
    } }],
  })
}

function refreshPreferences(resetGames = false) {
  forgetTemporaryPreferences(settingKeys, resetGames)
  dialog.close()
  appearance()
  syncReleaseMonitor()
  render()
}

function resetPreferences() {
  if (launch.pendingServer) return toast('Дождитесь запуска игры')
  showDialog('Восстановить настройки?', {
    kind: 'notice',
    text: 'Вернутся стандартное оформление, режим запуска и уведомления. Автозапуск отключится. Пути и избранное сохранятся.',
    actions: [{ label: 'Восстановить', click() {
      if (launch.pendingServer) return toast('Дождитесь запуска игры')
      const keys = [...settingKeys, 'developerSettings', ...Object.keys(storage).filter(k => /^gameFor\.server\d+$/.test(k))]
      const error = applyPreferences(storage, { ...Object.fromEntries(keys.map(k => [k, null])), skin: 'original' })
      if (error) return toast(error)
      if (settingsState.desktop.startup) post('autoOff')
      selectPane('launcher')
      refreshPreferences(true)
    } }, cancel],
  })
}

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast('Скопировано')
  } catch {
    toast('Буфер обмена недоступен')
  }
}
function transfer() {
  showDialog('Перенос настроек', {
    kind: 'transfer',
    copy: () => copy(exportSettings(storage)),
    apply(text) {
      if (launch.pendingServer) return 'Дождитесь завершения запуска игры.'
      let imported: Record<string, string>
      try {
        const data: unknown = JSON.parse(text)
        if (!data || typeof data !== 'object' || !('format' in data) ||
            data.format !== 'GTA5RP-1' || !('values' in data)) throw Error('Invalid settings')
        imported = importedSettings(data.values, matchMedia('(prefers-color-scheme:light)').matches)
      } catch {
        return 'Проверьте код настроек.'
      }
      const error = applyPreferences(storage, Object.fromEntries(settingKeys.map(k => [k, imported[k] ?? null])))
      if (error) return error
      refreshPreferences()
      toast('Настройки применены')
      return undefined
    },
  })
}
