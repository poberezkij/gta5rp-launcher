import { decode } from '../domain/themes.js'
import { $, button, content, dialog, icon, node, popup, segments, toast } from '../core/dom.js'
import { diagnostics, showJournal } from './diagnostics.js'
import { appearance, themePanel, clearThemeHistory } from './appearance.js'
import { checkUpdates, syncReleaseMonitor, updateNote } from './releases.js'
import { noticeCount } from '../shell/notifications.js'
import { launchStatus, refreshPing, selectEdition } from '../shell/launch.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { direct, selectedGame } from '../core/select.js'
import { render } from '../core/navigation.js'
import { opening } from '../shell/intro.js'

function showSettings() {
  const shell = node('div', '', 'prefs'),
    nav = node('div', '', 'subnav'),
    panels = node('div', '', 'panels')
  shell.append(nav, panels)
  content.append(shell)
  nav.append(node('h2', 'Настройки'))
  const links = []
  function group(title, symbol) {
    const block = node('div', '', 'block')
    const h = node('h3', title)
    const link = button(title, () =>
      h.scrollIntoView({
        block: 'start',
        behavior: document.body.classList.contains('still') ? 'instant' : 'smooth',
      }),
    )
    link.prepend(icon(symbol))
    links.push([link, h])
    nav.append(link)
    panels.append(h, block)
    if (symbol === 'monitor') {
      block.append(diagnostics())
      return
    }
    if (symbol === 'paintbrush') {
      block.append(themePanel())
    }
    return (key, desc, control) => {
      const row = node('div', '', 'pref'),
        text = node('div')
      text.append(node('b', key), node('small', desc))
      if (control?.tagName === 'BUTTON') {
        const symbol = {
          'Указать папку': 'folder',
          Изменить: 'folder',
          Проверить: 'refresh-cw',
          Обновить: 'download',
        }[control.textContent]
        if (symbol) control.prepend(icon(symbol))
      }
      if (desc && /^[a-z]:/i.test(desc)) text.classList.add('path')
      if (control?.matches('input[type=checkbox]')) {
        control.setAttribute('role', 'switch')
        control.setAttribute('aria-label', key)
      }
      row.append(text)
      if (control) row.append(control)
      block.append(row)
    }
  }
  function togglePref(name, def = false) {
    const sw = node('input')
    sw.type = 'checkbox'
    sw.checked = (localStorage[name] ?? String(def)) === 'true'
    sw.onchange = () => {
      localStorage[name] = sw.checked
      if (name === 'check') syncReleaseMonitor()
      appearance()
      noticeCount()
      refreshPing()
      launchStatus()
    }
    return sw
  }
  const gameRows = group('Игра', 'gamepad-2')
  if (!state.games.length)
    gameRows(
      'GTA V не найдена',
      'Выберите папку с GTA5.exe или GTA5_Enhanced.exe',
      button('Указать папку', () => post('pickGame')),
    )
  for (const g of state.games) {
    const platform = { steam: 'Steam', egs: 'Epic Games', rgl: 'Rockstar' }[g.platform]
    const title = 'GTA V ' + g.edition + (platform ? ' · ' + platform : '')
    const active = selectedGame()?.edition === g.edition
    const control = active
      ? node('small', state.runningEdition ? 'Следующий запуск' : 'Выбрана')
      : button('Выбрать', () => selectEdition(g.edition))
    if (active) control.prepend(icon('check'))
    gameRows(title, g.dir, direct() ? control : node('small', 'Найдена'))
  }
  gameRows(
    'Официальный клиент',
    state.official ? state.hardware.official : 'Укажите GTA5RPLauncher.exe',
    button('Изменить', () => post('choose')),
  )
  gameRows(
    'RAGE Multiplayer',
    state.hardware.ragePath || 'Путь не найден',
    button(state.rage ? 'Изменить' : 'Выбрать', () => post('pickRage')),
  )
  gameRows(
    'Подключение',
    direct() ? 'Играть сразу на выбранном сервере' : 'Выбор сервера в официальном клиенте',
    segments({ rage: 'RAGE MP', official: 'GTA5RP' }, direct() ? 'rage' : 'official', (id) => {
      if (state.pendingServer) return toast('Дождитесь запуска игры')
      localStorage.launchMode = id
      render()
    }),
  )
  const launcher = group('Лаунчер', 'rocket')
  launcher(
    'Автозапуск с Windows',
    'Открывать в трее при входе в систему',
    customSwitch(!!state.desktop.startup, (on) => post(on ? 'autoOn' : 'autoOff')),
  )
  launcher(
    'При закрытии окна',
    'Действие кнопки ×',
    options('onClose', { exit: 'Выйти', tray: 'В трей' }, 'exit'),
  )
  launcher(
    'Кэш новостей',
    state.cacheBytes == null
      ? 'Обложки и публикации'
      : (state.cacheBytes / 1048576).toFixed(1) + ' МБ на диске',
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
  launcher(
    'Перенос настроек',
    'Оформление, игра и интерфейс. Пути и автозапуск остаются на этом ПК.',
    button('Обмен', transfer),
  )
  launcher(
    'Сводка диагностики',
    'Без путей, имён и истории игры',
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
  )
  launcher('Скрывать в трей', 'При автоматическом сворачивании после запуска игры', togglePref('tray'))
  launcher('Сворачивать после запуска', 'При обнаружении запущенной GTA V', togglePref('minimize'))
  launcher(
    'Проверять обновления',
    'При запуске и каждые 30 секунд. Установка по кнопке.',
    togglePref('check', true),
  )
  launcher(
    'Версия ' + state.version,
    updateNote(),
    button(state.availableVersion ? 'Обновить' : 'Проверить', () =>
      state.availableVersion ? $('updateNow').click() : checkUpdates(true),
    ),
  )
  gameRows(
    'Пинг сервера',
    'Время ответа по ICMP, если хост отвечает. В игре задержка может отличаться.',
    togglePref('ping'),
  )
  const sharing = customSwitch(!!state.reporting, (on) => {
    sharing.checked = !!state.reporting
    if (!on) {
      post('reportsOff')
      return
    }
    popup('Включить отчёты Sentry?', [
      node(
        'p',
        'При сбое лаунчер отправит в облако Sentry тип ошибки, версию лаунчера, сборку Windows, время и строки исходного кода, где произошёл сбой.',
      ),
      node(
        'p',
        'Текст журнала, локальные пути и данные аккаунта не отправляются. При соединении Sentry видит IP-адрес. Без сети до 30 отчётов хранятся до 7 дней. Отключение очищает очередь.',
      ),
      button('Отмена', () => dialog.close()),
      button(
        'Разрешить отправку',
        () => {
          dialog.close()
          post('reportsOn')
        },
        'installRelease',
      ),
    ])
  })
  launcher(
    'Отчёты об ошибках · Sentry',
    state.reporting
      ? 'Включено · отключите, чтобы очистить очередь'
      : 'По желанию · помогает исправлять ошибки лаунчера',
    sharing,
  )
  launcher(
    'Журнал диагностики',
    'Последние 40 ошибок на этом компьютере',
    button('Открыть', showJournal),
  )
  const look = group('Оформление', 'paintbrush')
  look('Прозрачность', 'Размытие под всплывающими окнами', togglePref('glass', true))
  look(
    'Зимнее оформление',
    'Автоматически с декабря по февраль',
    options('season', { auto: 'Авто', on: 'Вкл', off: 'Выкл' }, 'off'),
  )
  if (document.body.classList.contains('winter')) {
    look(
      'Снегопад',
      'Интенсивность на баннере и в меню',
      options('snowDensity', { soft: 'Лёгкий', normal: 'Обычный', heavy: 'Густой' }, 'normal'),
    )
    panels.lastElementChild.append(node('div', '', 'winterSample'))
  }
  const ui = group('Интерфейс', 'palette')
  ui(
    'Масштаб',
    'Размер интерфейса',
    options('scale', { 90: '90%', 100: '100%', 110: '110%', 120: '120%' }, '100'),
  )
  ui('Счётчик уведомлений', 'Показывать число непрочитанных событий', togglePref('alerts', true))
  ui('Смена новостей', 'Менять обложку каждые 11 секунд', togglePref('rotate', true))
  ui('Заставка', 'Показывать логотип при запуске', togglePref('intro', true))
  ui(
    'Предпросмотр заставки',
    'Нажмите Esc, чтобы пропустить',
    button('Показать', () => opening(true)),
  )
  ui('Обложки новостей', 'Изображения с сайта GTA5RP', togglePref('covers', true))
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
  )
  group('Компьютер', 'monitor')
  const about = group('О лаунчере', 'info')
  about(
    'GTA5RP Launcher ' + state.version,
    'Разработчик · poberezkij  /  Windows x64',
    button('GitHub ↗', () => post('release')),
  )
  about(
    'Поддержка',
    'Обращения на сайте GTA5RP',
    button('Открыть ↗', () => post('support')),
  )
  about(
    'Установка',
    'Загрузка официального клиента',
    button('Скачать ↗', () => post('download')),
  )
  about(
    'GTA V',
    'Магазин по ссылке с сайта GTA5RP',
    button('Купить ↗', () => post('buy')),
  )
  about(
    'Сброс настроек',
    'Сохранить пути, избранное и историю',
    button('Восстановить', resetPreferences),
  )
  searchSettings(nav, links, panels)
  content.onscroll = () => {
    const visible = links.filter(([el]) => !el.hidden)
    const active =
      content.scrollHeight - content.clientHeight - content.scrollTop < 3
        ? visible.at(-1)
        : visible
            .filter(([, h]) => h.getBoundingClientRect().top <= content.getBoundingClientRect().top + 42)
            .at(-1) || visible[0]
    for (const entry of links) entry[0].classList.toggle('chosen', entry === active)
  }
  content.onscroll()
}
const settingKeys = [
  'onClose',
  'motion',
  'minimize',
  'check',
  'intro',
  'covers',
  'themeDark',
  'themeLight',
  'tint',
  'accent',
  'season',
  'snowDensity',
  'scheme',
  'glass',
  'scale',
  'alerts',
  'rotate',
  'tray',
  'ping',
  'launchMode',
  'edition',
]
function resetPreferences() {
  if (state.pendingServer) return toast('Дождитесь запуска игры')
  popup('Восстановить настройки?', [
    node(
      'p',
      'Вернутся стандартное оформление, режим запуска и уведомления. Автозапуск отключится. Пути, история и избранное сохранятся.',
    ),
    button('Восстановить', () => {
      for (const k of settingKeys) localStorage.removeItem(k)
      if (state.desktop.startup) post('autoOff')
      clearThemeHistory()
      state.settingsQuery = ''
      dialog.close()
      appearance()
      syncReleaseMonitor()
      render()
    }),
    button('Отмена', () => dialog.close()),
  ])
}
function searchSettings(nav, links, panels) {
  const input = node('input')
  input.type = 'search'
  input.placeholder = 'Поиск настроек'
  input.value = state.settingsQuery
  input.setAttribute('aria-label', 'Поиск настроек')
  nav.children[0].after(input)
  const empty = node('p', 'Нет подходящих настроек')
  panels.append(empty)
  function apply() {
    let count = 0
    for (const [link, h] of links) {
      const block = h.nextElementSibling
      const entire = h.textContent.toLowerCase().includes(state.settingsQuery)
      for (const row of block.children)
        row.hidden = !entire && !row.textContent.toLowerCase().includes(state.settingsQuery)
      link.hidden = h.hidden = block.hidden = ![...block.children].some((el) => !el.hidden)
      if (!block.hidden) count++
    }
    if (window.Highlight && CSS.highlights) {
      const ranges = new Highlight()
      if (state.settingsQuery)
        for (const el of panels.querySelectorAll('.pref b,.pref small,h3')) {
          const text = el.firstChild
          const at = el.textContent.toLowerCase().indexOf(state.settingsQuery)
          if (at < 0 || text?.nodeType !== 3 || text.length < at + state.settingsQuery.length) continue
          const r = new Range()
          r.setStart(text, at)
          r.setEnd(text, at + state.settingsQuery.length)
          ranges.add(r)
        }
      CSS.highlights.set('match', ranges)
    }
    empty.hidden = !!count
  }
  input.oninput = () => {
    state.settingsQuery = input.value.toLowerCase().trim()
    apply()
    content.scrollTop = 0
    content.onscroll?.()
  }
  apply()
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
  const choices = {
    motion: 'true false system',
    scale: '90 100 110 120',
    season: 'auto off on',
    snowDensity: 'normal heavy soft',
    scheme: 'dark light auto',
    edition: 'Legacy Enhanced',
    launchMode: 'direct official rage',
    onClose: 'tray exit',
  }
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
          if (
            !settingKeys.includes(k) ||
            typeof v !== 'string' ||
            !(k.startsWith('theme')
              ? decode(v)
              : ['accent', 'tint'].includes(k)
                ? /^#[0-9a-f]{6}$/i.test(v)
                : (choices[k] || 'true false').split(' ').includes(v))
          )
            throw Error()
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
