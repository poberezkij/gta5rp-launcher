import { runtime } from '../core/runtime.js'
import { appStorage as storage, forgetTemporaryPreferences } from '../core/storage.js'
import { checkPaths, confirmRepair } from './maintenance.js'
import { showDocuments } from './legal.js'
import { hideDeveloperSettings } from './settingsView.js'
import { applyPreferences, afterLaunch, setAfterLaunch, settingKeys, importedSettings } from '../domain/preferences.js'
import { $, content, dialog, popup, toast } from '../core/dom.js'
import { machine, showJournal, showServices, versionHistory } from './diagnostics.js'
import { appearance, themeModel } from './appearance.js'
import { checkUpdates, syncReleaseMonitor, updateNote } from './releases.js'
import { noticeCount } from '../shell/notifications.js'
import { launchStatus, refreshPing, selectEdition } from '../shell/launch.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { render } from '../core/navigation.js'

function toggle(name, on) {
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

function change(key, value) {
  const error = key === 'afterLaunch' ? setAfterLaunch(storage, value) : applyPreferences(storage, { [key]: value })
  if (error) toast(error)
  else if (key !== 'afterLaunch') appearance()
  render()
}

// A settings search can build all tabs and a response can trigger another render.
// Refresh expensive samples once per visit interval, never on every keystroke.
const inspected = new Map()
function inspect(command) {
  const now = performance.now()
  if (window.uiSmoke || now - (inspected.get(command) ?? -Infinity) < 30000) return
  inspected.set(command, Infinity)
  post(command).finally(() => inspected.set(command, performance.now()))
}

function display(pane, query) {
  if (pane !== state.settingsPane || query !== state.settingsQuery) content.scrollTop = 0
  state.settingsPane = pane
  state.settingsQuery = query
  if (!query.trim()) {
    if (pane === 'computer') inspect('system')
    if (pane === 'launcher') inspect('cacheSize')
  }
}

export function showSettings() {
  let pc
  runtime.settingsUi.show(content, {
    pane: state.settingsPane,
    query: state.settingsQuery,
    display, prefs: storage,
    games: state.games,
    choice: selectedGame(),
    preferred: preferredEdition(),
    running: !!state.runningEdition,
    rage: state.rage,
    ragePath: state.hardware.ragePath,
    rageRepair: state.rageRepair,
    startup: !!state.desktop.startup,
    available: !!state.availableVersion,
    checking: state.checkingRelease,
    updating: state.updateProgress !== null,
    integrity: state.integrity,
    note: updateNote(),
    afterLaunch: afterLaunch(storage),
    cacheBytes: state.cacheBytes,
    theme: themeModel(),
    winter: document.body.classList.contains('winter'),
    version: state.version,
    hardware: () => pc ??= machine(),
    post, toggle, change, edition: selectEdition,
    action: {
      checkPaths,
      check: () => state.availableVersion ? $('updateNow').click() : checkUpdates(true),
      repair: confirmRepair, transfer, cache: clearCache, reset: resetPreferences,
      documents: () => showDocuments('terms'),
      hide: hideDeveloperSettings, services: showServices, history: versionHistory, journal: showJournal,
      copy: () => copy(JSON.stringify({
        version: state.version,
        editions: state.games.map(g => g.edition),
        rage: !!state.rage,
        offline: state.offline,
        cacheBytes: state.cacheBytes,
        updateFailed: !!state.releaseFailed,
      }, null, 2)),
      save: () => post('saveDiagnostic:' + Number(!!state.offline) + Number(!!state.releaseFailed)),
    },
  })
}

function showDialog(title, view) {
  popup(title, [runtime.settingsUi.dialog(view)])
}
const cancel = { label: 'Отмена', click: () => dialog.close() }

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

function resetPreferences() {
  if (state.pendingServer) return toast('Дождитесь запуска игры')
  showDialog('Восстановить настройки?', {
    kind: 'notice',
    text: 'Вернутся стандартное оформление, режим запуска и уведомления. Автозапуск отключится. Пути и избранное сохранятся.',
    actions: [{ label: 'Восстановить', click() {
      if (state.pendingServer) return toast('Дождитесь запуска игры')
      const keys = [...settingKeys, 'developerSettings', ...Object.keys(storage).filter(k => /^gameFor\.server\d+$/.test(k))]
      const error = applyPreferences(storage, { ...Object.fromEntries(keys.map(k => [k, null])), skin: 'original' })
      if (error) return toast(error)
      forgetTemporaryPreferences(settingKeys)
      if (state.desktop.startup) post('autoOff')
      state.settingsQuery = ''
      state.settingsPane = 'launcher'
      dialog.close()
      appearance()
      syncReleaseMonitor()
      render()
    } }, cancel],
  })
}

async function copy(value) {
  try {
    await navigator.clipboard.writeText(value)
    toast('Скопировано')
  } catch {
    toast('Буфер обмена недоступен')
  }
}
function transfer() {
  const values = Object.fromEntries(
    settingKeys.filter((k) => storage.getItem(k) !== null).map((k) => [k, storage[k]]),
  )
  showDialog('Перенос настроек', {
    kind: 'transfer',
    copy: () => copy(JSON.stringify({ format: 'GTA5RP-1', values })),
    apply(text) {
      if (state.pendingServer) return 'Дождитесь завершения запуска игры.'
      let imported
      try {
        const data = JSON.parse(text)
        if (data.format !== 'GTA5RP-1') throw Error()
        imported = importedSettings(data.values, matchMedia('(prefers-color-scheme:light)').matches)
      } catch {
        return 'Проверьте код настроек.'
      }
      const error = applyPreferences(storage, Object.fromEntries(settingKeys.map(k => [k, imported[k] ?? null])))
      if (error) return error
      forgetTemporaryPreferences(settingKeys)
      dialog.close()
      appearance()
      syncReleaseMonitor()
      render()
      toast('Настройки применены')
    },
  })
}
