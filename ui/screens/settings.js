import { askReporting, documentsButton } from './legal.js'
import { card, settingsView, hideDeveloperSettings } from './settingsView.js'
import { afterLaunch, setAfterLaunch, settingKeys, validPreference } from '../domain/preferences.js'
import { $, button, content, dialog, icon, node, popup, segments, toast } from '../core/dom.js'
import { diagnostics, showJournal, showServices, versionHistory } from './diagnostics.js'
import { appearance, themePanel, clearThemeHistory } from './appearance.js'
import { checkUpdates, syncReleaseMonitor, updateNote } from './releases.js'
import { noticeCount } from '../shell/notifications.js'
import { launchStatus, refreshPing, selectEdition } from '../shell/launch.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { direct, selectedGame } from '../core/select.js'
import { render } from '../core/navigation.js'
import { opening } from '../shell/intro.js'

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
    if (control) row.append(control)
    const sw = row.querySelector('input[type=checkbox]')
    if (sw) {
      sw.setAttribute('role', 'switch')
      sw.setAttribute('aria-label', key)
    }
    if (control?.classList.contains('segments')) control.setAttribute('aria-label', key)
    block.append(row)
  }
}

function togglePref(name, def = false) {
  return customSwitch((localStorage[name] ?? String(def)) === 'true', on => {
    localStorage[name] = on
    if (name === 'check') syncReleaseMonitor()
    if (name === 'alerts') noticeCount()
    if (name === 'ping') {
      refreshPing()
      launchStatus()
    }
    if (name === 'glass' || name === 'covers') appearance()
  })
}

function gameSettings(pane) {
  const game = rows(card(pane))
  game(
    'Способ запуска',
    direct() ? 'Подключаться к выбранному серверу напрямую' : 'Выбирать сервер в официальном клиенте',
    segments({ rage: 'RAGE MP', official: 'GTA5RP' }, direct() ? 'rage' : 'official', id => {
      if (state.pendingServer) return toast('Дождитесь запуска игры')
      localStorage.launchMode = id
      render()
    }),
    'rocket',
  )
  const choice = selectedGame()
  if (!choice) {
    game('GTA V не найдена', 'Выберите папку с GTA5.exe или GTA5_Enhanced.exe',
      button('Указать папку', () => post('pickGame')), 'gamepad-2')
  } else if (direct()) {
    const editions = Object.fromEntries(state.games.map(g => [g.edition, g.edition]))
    game(
      'Версия GTA V',
      state.runningEdition ? 'Для следующего запуска игры' : 'Запоминается отдельно для каждого сервера',
      Object.keys(editions).length > 1
        ? segments(editions, choice.edition, selectEdition)
        : node('small', choice.edition),
      'gamepad-2',
    )
  }
  game('Пинг сервера', 'Показывать время ответа сервера в миллисекундах', togglePref('ping'), 'activity')

  const paths = rows(card(pane, 'Пути к файлам', 'folder', 'gamePaths'))
  for (const g of state.games) {
    const platform = { steam: 'Steam', egs: 'Epic Games', rgl: 'Rockstar' }[g.platform]
    paths('GTA V ' + g.edition + (platform ? ' · ' + platform : ''), g.dir)
  }
  const rage = direct() && !state.rage ? game : paths
  rage('RAGE Multiplayer', state.hardware.ragePath || 'Укажите ragemp_v.exe',
    button(state.rage ? 'Изменить' : 'Выбрать', () => post('pickRage')), 'folder')
  const official = !direct() && !state.official ? game : paths
  official('Официальный клиент', state.hardware.official || 'Укажите GTA5RPLauncher.exe',
    button(state.official ? 'Изменить' : 'Выбрать', () => post('choose')), 'folder')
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
      setAfterLaunch(localStorage, mode)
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
  updates.append(check, togglePref('check', true))
  privacy('Проверять обновления автоматически', updateNote(), updates, 'clock')
  const sharing = customSwitch(!!state.reporting, on => {
    sharing.checked = !!state.reporting
    if (!on) return post('reportsOff')
    askReporting()
  })
  privacy(
    'Отчёты об ошибках · Sentry',
    state.reporting
      ? 'Отправка включена. При отключении очередь очистится.'
      : 'Отправка отключена. Для включения нужно отдельное согласие.',
    sharing,
    'shield-check',
  )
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
  data('Сброс настроек', 'Пути, избранное и история сохранятся', button('Восстановить', resetPreferences))
}

function developerSettings(pane) {
  const forum = rows(card(pane))
  const login = button('Войти на форум ↗', () => post('forumLogin'))
  login.id = 'forumLogin'
  forum('Вход на форум GTA5RP',
    'Вход откроется на gta5rp.com в браузере. Лаунчер не получает пароль и файлы cookie.',
    login, 'shield-check')
  forum('Проверить вход',
    'Статус входа виден на форуме. Раздел «Жизнь сервера» доступен без авторизации.',
    button('Открыть форум ↗', () => post('forum')), 'messages-square')
  if (state.ownerInbox) forum('Сверка составов на этом ПК',
    'Сохраните свежую страницу списка в формате «Только HTML» с именем сервера, например mirror.html. Пока открыт лаунчер, на VPS отправляются только данные состава.',
    button('Открыть папку', () => post('ownerInbox')), 'folder')
  const dev = rows(card(pane))
  dev('Предпросмотр заставки', 'Нажмите Esc, чтобы пропустить', button('Показать', () => opening(true)), 'eye')
  dev('Связь с сервисами', 'Серверы GTA5RP, новости, Dev Blog и обновления', button('Проверить', showServices), 'globe')
  const verify = button('Проверить', () => {
    if (state.verifying) return
    state.verifying = true
    render()
    post('integrity')
  })
  verify.disabled = !!state.verifying
  dev(
    'Целостность лаунчера',
    state.verifying ? 'Сверяем файл с подписанным релизом…' : state.integrity || 'Сравнить установленный EXE с подписанным выпуском',
    verify,
    'package-check',
  )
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
            official: !!state.official,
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
  look('Прозрачность', 'Размытие под всплывающими окнами', togglePref('glass', true), 'palette')
  look(
    'Зимнее оформление',
    'Автоматически с декабря по февраль',
    options('season', { auto: 'Авто', on: 'Вкл', off: 'Выкл' }, 'off'),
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
      localStorage.motion || 'true',
      (value) => {
        localStorage.motion = value
        appearance()
        render()
      },
    ),
    'sparkles',
  )
  ui('Заставка', 'Показывать логотип при запуске', togglePref('intro', true), 'play')
  const news = rows(card(pane))
  news('Счётчик уведомлений', 'Показывать число непрочитанных событий', togglePref('alerts', true), 'bell')
  news('Обложки новостей', 'Показывать изображения GTA5RP и превью роликов YouTube', togglePref('covers', true), 'newspaper')
  news('Смена новостей', 'Менять баннер на главной каждые 11 секунд', togglePref('rotate', true), 'clock')
}

function showSettings() {
  const { group, filter } = settingsView()
  gameSettings(group('game', 'Игра', 'gamepad-2'))
  launcherSettings(group('launcher', 'Лаунчер', 'rocket'))
  appearanceSettings(group('appearance', 'Оформление', 'paintbrush'))
  interfaceSettings(group('interface', 'Интерфейс', 'sliders-horizontal'))
  card(group('computer', 'Компьютер', 'monitor')).append(diagnostics())
  const about = rows(card(group('about', 'О лаунчере', 'info')))
  about(
    'GTA5RP Launcher ' + state.version,
    'Неофициальный проект · poberezkij · Windows x64',
    button('GitHub ↗', () => post('release')),
    'info',
  )
  about(
    'Документы и права',
    'Соглашение, конфиденциальность, отчёты, лицензии и контакты разработчика',
    documentsButton('terms', 'Документы'),
    'shield-check',
  )
  if (localStorage.developerSettings === 'true') {
    const hide = button('Скрыть раздел', hideDeveloperSettings)
    developerSettings(group('developer', 'Для разработчиков', 'wrench', hide))
  }
  filter()
}

function resetPreferences() {
  if (state.pendingServer) return toast('Дождитесь запуска игры')
  popup('Восстановить настройки?', [
    node(
      'p',
      'Вернутся стандартное оформление, режим запуска и уведомления. Автозапуск отключится. Пути, история и избранное сохранятся.',
    ),
    button('Восстановить', () => {
      for (const k of settingKeys) localStorage.removeItem(k)
      for (const k of Object.keys(localStorage)) if (/^gameFor\.server\d+$/.test(k)) localStorage.removeItem(k)
      if (state.desktop.startup) post('autoOff')
      clearThemeHistory()
      state.settingsQuery = ''
      localStorage.removeItem('developerSettings')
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
  const sw = node('input')
  sw.type = 'checkbox'
  sw.checked = checked
  sw.onchange = () => onChange(sw.checked)
  return sw
}
function options(key, choices, def) {
  return segments(choices, localStorage[key] || def, (value) => {
    localStorage[key] = value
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
  const note = node('small', 'Импорт заменит текущие настройки.')

  popup('Перенос настроек', [
    button('Скопировать настройки', () => copy(JSON.stringify({ format: 'GTA5RP-1', values }))),
    field,
    note,
    button('Импортировать', () => {
      try {
        if (state.pendingServer) throw Error()
        const data = JSON.parse(field.value)
        if (
          data.format !== 'GTA5RP-1' ||
          !data.values ||
          typeof data.values !== 'object' ||
          Array.isArray(data.values)
        )
          throw Error()
        for (const [k, v] of Object.entries(data.values)) {
          if (!validPreference(k, v)) throw Error()
        }
        for (const k of settingKeys)
          if (k in data.values) localStorage[k] = data.values[k]
          else localStorage.removeItem(k)
        clearThemeHistory()
        dialog.close()
        appearance()
        syncReleaseMonitor()
        render()
        toast('Настройки применены')
      } catch {
        note.textContent = 'Проверьте код и дождитесь завершения запуска игры.'
      }
    }),
  ])
}
