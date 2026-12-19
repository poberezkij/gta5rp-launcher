import { runtime } from '../core/runtime.js'
import { appStorage as localStorage } from '../core/storage.js'
import { checkPaths, confirmRepair } from './maintenance.js'
import { documentsButton } from './legal.js'
import { card, settingsView, hideDeveloperSettings } from './settingsView.js'
import { applyPreferences, afterLaunch, setAfterLaunch, settingKeys, importedSettings } from '../domain/preferences.js'
import { $, button, dialog, icon, node, popup, toast } from '../core/dom.js'
import { diagnostics, showJournal, showServices, versionHistory } from './diagnostics.js'
import { appearance, themePanel } from './appearance.js'
import { checkUpdates, syncReleaseMonitor, updateNote } from './releases.js'
import { noticeCount } from '../shell/notifications.js'
import { launchStatus, refreshPing, selectEdition } from '../shell/launch.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { forgetTemporaryPreferences } from '../core/storage.js'
import { render } from '../core/navigation.js'

function rows(block) {
  return (key, desc, control, mark) => {
    const row = node('div', '', 'pref')
    const text = node('div', '', 'prefText')
    text.append(node('b', key))
    if (desc) text.append(node('small', desc))
    if (/^[a-z]:/i.test(desc)) text.classList.add('path')
    if (mark) row.append(icon(mark))
    row.append(text)
    if (control?.tagName === 'BUTTON') {
      const symbol = {
        'Указать папку': 'folder',
        Изменить: 'folder',
        Проверить: 'refresh-cw',
        Обновить: 'download',
      }[control.textContent]
      if (symbol) control.prepend(icon(symbol))
    }
    if (typeof control === 'function') control(row, key)
    else if (control) row.append(control)
    if (control?.tagName === 'BUTTON' && !control.hasAttribute('aria-label'))
      control.setAttribute('aria-label', control.textContent.trim() + ' · ' + key)
    block.append(row)
  }
}

function togglePref(name, def = false) {
  return customSwitch((localStorage[name] ?? String(def)) === 'true', on => {
    const error = applyPreferences(localStorage, { [name]: String(on) })
    if (error) { render(); return toast(error) }
    if (name === 'check') syncReleaseMonitor()
    if (name === 'alerts') noticeCount()
    if (name === 'ping') {
      refreshPing()
      launchStatus()
    }
    if (name === 'glass') appearance()
  })
}

function gameSettings(pane) {
  const game = rows(card(pane))
  const choice = selectedGame()
  const preferred = preferredEdition()
  if (!choice) {
    game(preferred ? 'GTA V ' + preferred + ' не найдена' : 'GTA V не найдена',
      preferred ? 'Проверьте подключение диска или укажите папку игры.' : 'Выберите папку с GTA5.exe или GTA5_Enhanced.exe',
      button('Указать папку', () => post(preferred ? 'pickGame:' + preferred : 'pickGame')), 'gamepad-2')
    if (state.games.length === 1) {
      const available = state.games[0].edition
      game('GTA V ' + available, 'Сменить издание для этого сервера',
        button('Выбрать ' + available, () => selectEdition(available)), 'gamepad-2')
    }
  } else {
    const editions = Object.fromEntries(state.games.map(g => [g.edition, g.edition]))
    const missing = choice.edition === 'Legacy' ? 'Enhanced' : 'Legacy'
    game(
      state.games.length === 1 ? 'GTA V ' + choice.edition : 'Версия GTA V',
      state.runningEdition ? 'Для следующего запуска игры' : 'Запоминается отдельно для каждого сервера',
      Object.keys(editions).length > 1
        ? segments(editions, choice.edition, selectEdition)
        : button('Добавить ' + missing, () => post('pickGame:' + missing)),
      'gamepad-2',
    )
  }
  game('Проверка запуска', 'Файлы GTA V, RAGE MP и состояние игрового магазина',
    button('Проверить', checkPaths), 'package-check')
  game('Пинг сервера', 'Показывать время ответа сервера в миллисекундах', togglePref('ping'), 'activity')

  const paths = state.games.length || state.rage
    ? rows(card(pane, 'Пути к файлам', 'folder', 'gamePaths'))
    : game
  for (const g of state.games) {
    const platform = { steam: 'Steam', egs: 'Epic Games', rgl: 'Rockstar' }[g.platform]
    paths('GTA V ' + g.edition + (platform ? ' · ' + platform : ''), g.dir,
      button('Изменить', () => post('pickGame:' + g.edition)))
  }
  const rage = state.rage ? paths : game
  const hint = state.rage ? state.hardware.ragePath || 'Установлен'
    : state.rageRepair ? 'Проверьте папку клиента или нажмите «Восстановить» в панели запуска.'
      : 'Установится по кнопке «Играть». Можно выбрать готовый клиент.'
  rage('RAGE Multiplayer', hint,
    button(state.rage ? 'Изменить' : 'Выбрать', () => post('pickRage')), 'folder')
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

function launcherSettings(pane) {
  const launcher = rows(card(pane))
  launcher(
    'Автозапуск с Windows',
    'Открывать лаунчер в трее при входе в систему',
    customSwitch(!!state.desktop.startup, on => post(on ? 'autoOn' : 'autoOff')),
    'rocket',
  )
  launcher(
    'При закрытии окна',
    'Что делать при нажатии на крестик',
    options('onClose', { exit: 'Выйти', tray: 'В трей' }, 'exit'),
    'panel-top',
  )
  launcher(
    'После запуска игры',
    'Что делать с окном лаунчера, когда откроется GTA V',
    segments({ open: 'Оставить открытым', min: 'Свернуть', tray: 'В трей' }, afterLaunch(localStorage), mode => {
      const error = setAfterLaunch(localStorage, mode)
      if (error) toast(error)
      render()
    }),
    'gamepad-2',
  )

  const privacy = rows(card(pane))
  const updates = node('div', '', 'settingActions')
  const check = button(state.availableVersion ? 'Обновить' : 'Проверить', () =>
    state.availableVersion ? $('updateNow').click() : checkUpdates(true))
  check.prepend(icon(state.availableVersion ? 'download' : 'refresh-cw'))
  check.disabled = state.checkingRelease || state.updateProgress !== null
  updates.append(check)
  const checkLabel = 'Проверять обновления автоматически'
  togglePref('check', true)(updates, checkLabel)
  privacy(checkLabel, updateNote(), updates, 'clock')
  const repair = button('Проверить и восстановить', confirmRepair)
  repair.disabled = state.updateProgress !== null
  privacy('Восстановление лаунчера', state.integrity || 'Проверка файла и замена при повреждении', repair, 'package-check')
  const data = rows(card(pane, 'Данные и настройки', 'hard-drive', 'launcherData'))
  data(
    'Перенос настроек',
    'Скопируйте или вставьте код. Пути и автозапуск останутся на этом ПК.',
    button('Перенести', transfer),
  )
  data(
    'Кэш новостей',
    state.cacheBytes == null ? 'Обложки и публикации' : (state.cacheBytes / 1048576).toFixed(1) + ' МБ на диске',
    button('Очистить', () =>
      popup('Очистить кэш?', [
        node('p', 'Для повторной загрузки новостей понадобится интернет.'),
        button('Отмена', () => dialog.close()),
        button('Очистить', () => {
          dialog.close()
          post('clearCache')
        }),
      ]),
    ),
  )
  data('Сброс настроек', 'Пути и избранное сохранятся', button('Восстановить', resetPreferences))
}

function developerSettings(pane) {
  const dev = rows(card(pane))
  dev('Связь с сервисами', 'Серверы GTA5RP, новости, Dev Blog и обновления', button('Проверить', showServices), 'globe')
  const logs = rows(card(pane))
  logs('История версий', 'Установленные версии и результаты обновлений', button('Открыть', versionHistory), 'clock')
  logs('Журнал диагностики', 'Последние 40 ошибок на этом компьютере', button('Открыть', showJournal), 'scroll-text')
  const exportTools = node('div', '', 'settingActions')
  exportTools.append(
    button('Скопировать', () =>
      copy(
        JSON.stringify(
          {
            version: state.version,
            editions: state.games.map((g) => g.edition),
            rage: !!state.rage,
            offline: state.offline,
            cacheBytes: state.cacheBytes,
            updateFailed: !!state.releaseFailed,
          },
          null,
          2,
        ),
      ),
    ),
    button('Сохранить…', () => post('saveDiagnostic:' + Number(!!state.offline) + Number(!!state.releaseFailed))),
  )
  exportTools.lastChild.prepend(icon('download'))
  logs('Сводка диагностики', 'Без путей, имён и истории игры', exportTools, 'activity')
}

function appearanceSettings(pane) {
  const block = card(pane)
  block.append(themePanel())
  const look = rows(card(pane))
  look('Прозрачность', 'Размывать фон за диалогами и уведомлениями', togglePref('glass', true), 'palette')
  look(
    'Зимнее оформление',
    'Автоматически с декабря по февраль',
    options('season', { auto: 'Авто', on: 'Вкл', off: 'Выкл' }, 'auto'),
    'snowflake',
  )
  if (document.body.classList.contains('winter')) {
    look(
      'Снегопад',
      'Интенсивность на баннере и в меню',
      options('snowDensity', { soft: 'Лёгкий', normal: 'Обычный', heavy: 'Густой' }, 'normal'),
      'sliders-horizontal',
    )
    pane.lastElementChild.append(node('div', '', 'winterSample'))
  }
}

function interfaceSettings(pane) {
  const ui = rows(card(pane))
  ui(
    'Масштаб',
    'Размер интерфейса',
    options('scale', { 90: '90%', 100: '100%', 110: '110%', 120: '120%' }, '100'),
    'monitor',
  )

  ui(
    'Анимации',
    'Движение логотипа и переходы между разделами',
    segments(
      { system: 'Как в системе', true: 'Все', false: 'Минимум' },
      localStorage.motion || 'system',
      (value) => {
        const error = applyPreferences(localStorage, { motion: value })
        if (error) { render(); return toast(error) }
        appearance()
        render()
      },
    ),
    'sparkles',
  )
  ui('Заставка', 'Показывать логотип при запуске', togglePref('intro', true), 'play')
  ui('Счётчик уведомлений', 'Показывать число непрочитанных событий', togglePref('alerts', true), 'bell')
}

function aboutSettings(pane) {
  const about = rows(card(pane))
  about(
    'GTA5RP Launcher ' + state.version,
    'Неофициальный проект · poberezkij · Windows x64',
    button('GitHub ↗', () => post('release')),
    'info',
  )
  about(
    'Документы и права',
    'Соглашение, конфиденциальность, лицензии и контакты разработчика',
    documentsButton('terms', 'Документы'),
    'shield-check',
  )
}

function showSettings() {
  const { group, filter } = settingsView(id => {
    if (id === 'computer') inspect('system')
    if (id === 'launcher') inspect('cacheSize')
  })
  group('game', 'Игра', 'gamepad-2', gameSettings)
  group('launcher', 'Лаунчер', 'rocket', launcherSettings)
  group('appearance', 'Оформление', 'paintbrush', appearanceSettings)
  group('interface', 'Интерфейс', 'sliders-horizontal', interfaceSettings)
  group('computer', 'Компьютер', 'monitor', pane => {
    card(pane).append(diagnostics())
  })
  group('about', 'О лаунчере', 'info', aboutSettings)
  if (localStorage.developerSettings === 'true') {
    const hide = button('Скрыть раздел', hideDeveloperSettings)
    group('developer', 'Для разработчиков', 'wrench', developerSettings, hide)
  }
  filter()
}

function resetPreferences() {
  if (state.pendingServer) return toast('Дождитесь запуска игры')
  popup('Восстановить настройки?', [
    node(
      'p',
      'Вернутся стандартное оформление, режим запуска и уведомления. Автозапуск отключится. Пути и избранное сохранятся.',
    ),
    button('Восстановить', () => {
      if (state.pendingServer) return toast('Дождитесь запуска игры')
      const keys = [...settingKeys, 'developerSettings', ...Object.keys(localStorage).filter(k => /^gameFor\.server\d+$/.test(k))]
      const error = applyPreferences(localStorage, { ...Object.fromEntries(keys.map(k => [k, null])), skin: 'original' })
      if (error) return toast(error)
      forgetTemporaryPreferences(settingKeys)
      if (state.desktop.startup) post('autoOff')
      state.settingsQuery = ''
      state.settingsPane = 'launcher'
      dialog.close()
      appearance()
      syncReleaseMonitor()
      render()
    }),
    button('Отмена', () => dialog.close()),
  ])
}
function customSwitch(checked, onChange) {
  return (parent, label) => runtime.controls.toggle(parent, label, checked, onChange)
}
function segments(values, current, onChange) {
  return (parent, label) => runtime.controls.choices(parent, label, values, current, onChange)
}
function options(key, choices, def) {
  return segments(choices, localStorage[key] || def, (value) => {
    const error = applyPreferences(localStorage, { [key]: value })
    if (error) { render(); return toast(error) }
    appearance()
    render()
  })
}

export { showSettings }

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
    settingKeys.filter((k) => localStorage.getItem(k) !== null).map((k) => [k, localStorage[k]]),
  )
  const field = node('textarea')
  field.placeholder = 'Вставьте код настроек'
  field.maxLength = 8192
  field.id = 'settingsCode'
  field.setAttribute('aria-describedby', 'settingsNote')
  const label = node('label', 'Код настроек')
  label.htmlFor = field.id
  const note = node('small', 'Импорт заменит текущие настройки.')

  note.id = 'settingsNote'
  note.setAttribute('role','status')
  popup('Перенос настроек', [
    button('Скопировать настройки', () => copy(JSON.stringify({ format: 'GTA5RP-1', values }))),
    label,
    field,
    note,
    button('Импортировать', () => {
      if (state.pendingServer) {
        note.textContent = 'Дождитесь завершения запуска игры.'
        return
      }
      let values
      try {
        const data = JSON.parse(field.value)
        if (data.format !== 'GTA5RP-1') throw Error()
        values = importedSettings(data.values, matchMedia('(prefers-color-scheme:light)').matches)
      } catch {
        note.textContent = 'Проверьте код настроек.'
        return
      }
      const error = applyPreferences(localStorage, Object.fromEntries(settingKeys.map(k => [k, values[k] ?? null])))
      if (error) {
        note.textContent = error
        return
      }
      forgetTemporaryPreferences(settingKeys)
      dialog.close()
      appearance()
      syncReleaseMonitor()
      render()
      toast('Настройки применены')
    }),
  ])
}
