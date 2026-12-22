import type { Machine } from '../diagnostics/model'
import { disclaimer, launcherName, projectStatus } from '../../domain/identity.ts'
import type { Choice } from '../../components/ui/choices'

export type PaneId = 'game' | 'launcher' | 'appearance' | 'interface' | 'computer' | 'about' | 'developer'
type Game = { edition: string; platform?: string; dir?: string }
type Command = () => void
type Swatch = Record<'accent' | 'bg' | 'surface' | 'text' | 'line' | 'side' | 'hint', string>
export type ThemeSample = { id: string; name: string; colors: Swatch }
export type ThemeModel = {
  presets: ThemeSample[]
  skin: string
  safeMode: boolean
  restore: Command
  select: (id: string) => string
}
export type SettingsModel = {
  pane: PaneId
  query: string
  display: (pane: PaneId, query: string) => void
  prefs: Pick<Storage, 'getItem'>
  scanned: boolean
  games: readonly Game[]
  choice?: Game | null
  preferred: string
  running: boolean
  rage: boolean
  ragePath?: string
  rageRepair: boolean
  startup: boolean
  available: boolean
  checking: boolean
  updating: boolean
  integrity?: string
  note: string
  afterLaunch: string
  cacheBytes?: number | null
  theme: ThemeModel
  winter: boolean
  version: string
  hardware: () => Machine
  post: (command: string) => void
  toggle: (key: string, value: boolean) => void
  change: (key: string, value: string) => void
  edition: (edition: string) => void
  action: Record<'checkPaths' | 'check' | 'repair' | 'transfer' | 'cache' | 'reset' | 'documents'
    | 'hide' | 'services' | 'history' | 'journal' | 'copy' | 'save', Command>
}

type Action = {
  kind: 'button'
  text: string
  click: Command
  icon?: string
  disabled?: boolean
  className?: string
  arrow?: boolean
}
type Switch = { kind: 'switch'; checked: boolean; change: (checked: boolean) => void }
type Tabs = { kind: 'tabs'; options: Choice[]; value: string; change: (value: string) => void }
export type Control = Action | Switch | Tabs
type Row = { title: string; description: string; controls: Control[]; icon?: string }
export type Block = {
  rows: Row[]
  details?: { id: string; title: string; icon: string }
  extra?: 'winter' | 'theme' | 'hardware'
}
export type Pane = { id: PaneId; title: string; icon: string; blocks: Block[] }

function button(text: string, click: Command, icon?: string, disabled = false): Action {
  return { kind: 'button', text, icon, click, disabled }
}
function tabs(options: Record<string, string>, value: string, change: (value: string) => void): Tabs {
  return { kind: 'tabs', value, options: Object.entries(options).map(([id, label]) => ({ id, label })), change }
}
function row(title: string, description: string, controls: Control | Control[], icon?: string): Row {
  return { title, description, controls: Array.isArray(controls) ? controls : [controls], icon }
}

function gamePane(m: SettingsModel, ping: Switch): Block[] {
  const { choice, preferred, games, post, edition } = m
  const diagnostic = row('Проверка запуска', 'GTA V Legacy и Enhanced, RAGE MP, Steam, Epic Games и Rockstar',
    { ...button('Проверить', m.action.checkPaths, 'refresh-cw'), className: 'checkPaths' }, 'package-check')
  const rows: Row[] = []
  if (!m.scanned) {
    return [{ rows: [
      row('Проверяем GTA V и RAGE MP…', 'Ищем установленные компоненты', [], 'gamepad-2'),
      diagnostic,
      row('Пинг сервера', 'Показывать время ответа сервера в миллисекундах', ping, 'activity'),
    ] }]
  }
  if (!choice) {
    rows.push(row(preferred ? 'GTA V ' + preferred + ' не найдена' : 'GTA V не найдена',
      preferred ? 'Проверьте подключение диска или укажите папку игры.' : 'Выберите папку с GTA5.exe или GTA5_Enhanced.exe',
      button('Указать папку', () => post(preferred ? 'pickGame:' + preferred : 'pickGame'), 'folder'), 'gamepad-2'))
    const available = games.length === 1 && games[0]?.edition
    if (available) rows.push(row('GTA V ' + available, 'Сменить издание для этого сервера',
      button('Выбрать ' + available, () => edition(available)), 'gamepad-2'))
  } else {
    const editions = Object.fromEntries(games.map(game => [game.edition, game.edition]))
    const missing = choice.edition === 'Legacy' ? 'Enhanced' : 'Legacy'
    rows.push(row(games.length === 1 ? 'GTA V ' + choice.edition : 'Версия GTA V',
      m.running ? 'Для следующего запуска игры' : 'Запоминается отдельно для каждого сервера',
      Object.keys(editions).length > 1 ? tabs(editions, choice.edition, edition)
        : button('Добавить ' + missing, () => post('pickGame:' + missing)), 'gamepad-2'))
  }
  rows.push(diagnostic,
    row('Пинг сервера', 'Показывать время ответа сервера в миллисекундах', ping, 'activity'))

  const stores: Record<string, string> = { steam: 'Steam', egs: 'Epic Games', rgl: 'Rockstar' }
  const paths = games.map(g => {
    const platform = stores[g.platform ?? '']
    return row('GTA V ' + g.edition + (platform ? ' · ' + platform : ''), g.dir ?? '',
      button('Изменить', () => post('pickGame:' + g.edition), 'folder'))
  })
  const hint = m.rage ? m.ragePath || 'Установлен'
    : m.rageRepair ? 'Проверьте папку клиента или нажмите «Восстановить» в панели запуска.'
      : 'Установится по кнопке «Играть». Можно выбрать готовый клиент.'
  const rage = row('RAGE Multiplayer', hint, button(m.rage ? 'Изменить' : 'Выбрать',
    () => post('pickRage'), m.rage ? 'folder' : undefined), 'folder')
  if (m.rage) paths.push(rage)
  else rows.push(rage)
  const blocks: Block[] = [{ rows }]
  if (paths.length) blocks.push({ rows: paths, details: { id: 'gamePaths', title: 'Пути к файлам', icon: 'folder' } })
  return blocks
}

export function panes(m: SettingsModel): Pane[] {
  const { prefs, action, post } = m
  const toggle = (key: string, defaultOn = false): Switch => ({
    kind: 'switch', checked: (prefs.getItem(key) ?? String(defaultOn)) === 'true',
    change: checked => m.toggle(key, checked),
  })
  const options = (key: string, values: Record<string, string>, fallback: string) =>
    tabs(values, prefs.getItem(key) || fallback, value => m.change(key, value))

  const launcher: Block[] = [
    { rows: [
      row('Автозапуск с Windows', 'Открывать лаунчер в трее при входе в систему',
        { kind: 'switch', checked: m.startup, change: on => post(on ? 'autoOn' : 'autoOff') }, 'rocket'),
      row('При закрытии окна', 'Что делать при нажатии на крестик',
        options('onClose', { exit: 'Выйти', tray: 'В трей' }, 'exit'), 'panel-top'),
      row('После запуска игры', 'Что делать с окном лаунчера, когда откроется GTA V',
        tabs({ open: 'Оставить открытым', min: 'Свернуть', tray: 'В трей' }, m.afterLaunch,
          value => m.change('afterLaunch', value)), 'gamepad-2'),
    ] },
    { rows: [
      row('Проверять обновления автоматически', m.note,
        [button(m.available ? 'Обновить' : 'Проверить', action.check, m.available ? 'download' : 'refresh-cw',
          m.checking || m.updating), toggle('check', true)], 'clock'),
      row('Восстановление лаунчера', m.integrity || 'Проверка файла и замена при повреждении',
        button('Проверить и восстановить', action.repair, undefined, m.updating), 'package-check'),
      row('Центр диагностики', 'Проверка компонентов и локальный отчёт без личных путей',
        button('Открыть диагностику', action.save, 'activity'), 'activity'),
    ] },
    { details: { title: 'Данные и настройки', icon: 'hard-drive', id: 'launcherData' }, rows: [
      row('Перенос настроек', 'Скопируйте или вставьте код. Пути и автозапуск останутся на этом ПК.',
        button('Перенести', action.transfer)),
      row('Кэш новостей', m.cacheBytes == null ? 'Обложки и публикации' : (m.cacheBytes / 1048576).toFixed(1) + ' МБ на диске',
        button('Очистить', action.cache)),
      row('Сброс настроек', 'Пути и избранное сохранятся', button('Восстановить', action.reset)),
    ] },
  ]
  const look: Block = { rows: [
    row('Прозрачность', 'Размывать фон за диалогами и уведомлениями', toggle('glass', true), 'palette'),
    row('Зимнее оформление', 'Автоматически с декабря по февраль',
      options('season', { auto: 'Авто', on: 'Вкл', off: 'Выкл' }, 'auto'), 'snowflake'),
  ] }
  if (m.winter) {
    look.extra = 'winter'
    look.rows.push(row('Снегопад', 'Интенсивность на баннере и в меню',
      options('snowDensity', { soft: 'Лёгкий', normal: 'Обычный', heavy: 'Густой' }, 'normal'), 'sliders-horizontal'))
  }

  const groups: Pane[] = [
    { id: 'game', title: 'Игра', icon: 'gamepad-2', blocks: gamePane(m, toggle('ping')) },
    { id: 'launcher', title: 'Лаунчер', icon: 'rocket', blocks: launcher },
    { id: 'appearance', title: 'Оформление', icon: 'paintbrush', blocks: [{ rows: [], extra: 'theme' }, look] },
    { id: 'interface', title: 'Интерфейс', icon: 'sliders-horizontal', blocks: [{ rows: [
      row('Масштаб', 'Размер интерфейса',
        options('scale', { 90: '90%', 100: '100%', 110: '110%', 120: '120%' }, '100'), 'monitor'),
      row('Анимации', 'Движение логотипа и переходы между разделами',
        options('motion', { system: 'Как в системе', true: 'Все', false: 'Минимум' }, 'system'), 'sparkles'),
      row('Заставка', 'Показывать логотип при запуске', toggle('intro', true), 'play'),
      row('Счётчик уведомлений', 'Показывать число непрочитанных событий', toggle('alerts', true), 'bell'),
    ] }] },
    { id: 'computer', title: 'Компьютер', icon: 'monitor', blocks: [{ rows: [], extra: 'hardware' }] },
    { id: 'about', title: 'О лаунчере', icon: 'info', blocks: [{ rows: [
      row(launcherName + ' ' + m.version, projectStatus + ' проект · poberezkij · Windows x64',
        { ...button('GitHub', () => post('release')), arrow: true }, 'info'),
      row('Документы и права', 'Соглашение, конфиденциальность, лицензии и контакты разработчика. ' + disclaimer,
        { ...button('Документы', action.documents, 'scroll-text'), className: 'legalLink' }, 'shield-check'),
    ] }] },
  ]
  if (prefs.getItem('developerSettings') === 'true') groups.push({
    id: 'developer', title: 'Для разработчиков', icon: 'wrench', blocks: [
      { rows: [row('Связь с сервисами', 'Серверы GTA5RP, новости, Dev Blog и обновления',
        button('Проверить', action.services, 'refresh-cw'), 'globe')] },
      { rows: [
        row('История версий', 'Установленные версии и результаты обновлений', button('Открыть', action.history), 'clock'),
        row('Журнал диагностики', 'Последние 40 ошибок на этом компьютере', button('Открыть', action.journal), 'scroll-text'),
        row('Сводка диагностики', 'Без путей, имён и истории игры',
          [button('Скопировать', action.copy), button('Просмотреть', action.save, 'download')], 'activity'),
      ] },
    ],
  })
  return groups
}
