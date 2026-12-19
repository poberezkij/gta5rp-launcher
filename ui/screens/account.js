import { account } from '../core/bridge.js'
import { button, content, dialog, icon, node, popup, toast } from '../core/dom.js'
import { state } from '../core/state.js'
import { forgetTemporaryPreferences, preference, savePreference } from '../core/storage.js'
import { launchInProgress } from '../domain/updateHistory.js'
import { render } from '../core/navigation.js'
import { changes, fields, restore, snapshot } from '../domain/cloud.js'
import { appearance } from './appearance.js'
import { documentsButton } from './legal.js'

let user, pending = '', failure = '', checked = 0
const errors = {
  offline: 'Нет связи с 5RP Hub. Игра и локальный профиль доступны.',
  browser: 'Не удалось открыть вход в браузере.',
  discord: 'Discord не подтвердил вход. Повторите попытку.',
  timeout: 'Время входа истекло. Попробуйте ещё раз.',
  storage: 'Не удалось сохранить данные на этом компьютере.',
  partial: 'Часть настроек могла измениться. Проверьте свободное место и повторите восстановление.',
  conflict: 'Данные изменились. Обновите профиль и проверьте копию ещё раз.',
  limit: 'Слишком много запросов. Повторите позже.',
  expired: 'Сеанс завершён. Войдите заново.',
  invalid: 'Не удалось проверить данные копии.',
}
const date = value => new Date(value).toLocaleString('ru-RU', { dateStyle:'medium', timeStyle:'short' })
const clock = () => performance.now()
function paint() {
  const panel = content.querySelector('.hubAccount')
  if (panel) panel.replaceWith(accountPanel())
}

async function request(op, body = {}, message = '') {
  if (pending) return
  pending = op
  failure = ''
  paint()
  try {
    const result = await account(op, body)
    if (op === 'restore') {
      if (state.page === 'profile' && !dialog.open) preview(result.data)
    } else {
      user = result
      if (message) toast(message)
    }
  } catch (error) {
    const code = error?.message || String(error)
    if (code === 'expired' || op === 'me' || op === 'login') user = null
    if (code !== 'cancelled') failure = Object.hasOwn(errors, code) ? code : 'offline'
    if (failure) toast(errors[failure])
  } finally {
    pending = ''
    checked = clock()
    paint()
  }
}

function confirm(title, detail, label, run, danger = false) {
  popup(title, [
    node('p', detail),
    button(label, () => {
      dialog.close()
      run()
    }, danger ? 'accountDanger' : 'installRelease'),
    button('Отмена', () => dialog.close()),
  ])
}

const hideIdentity = () => preference('hideStats') === 'true'
const accountName = () => user && !hideIdentity() ? user.name : '5RP Hub'

function manage() {
  const items = [
    node('p', (hideIdentity() ? '' : accountName() + ' · ') + 'В 5RP Hub с ' + date(user.created)),
    node('small', 'Последний вход · ' + date(user.lastLogin)),
    node('b', 'Активные сеансы · ' + user.sessions.length, 'accountSection'),
  ]
  for (const session of user.sessions) {
    const row = node('div', '', 'sessionInfo')
    row.append(icon('monitor'), node('span', session.current ? 'Этот ПК' : 'Другой сеанс'), node('small', date(session.since)))
    items.push(row)
  }
  if (user.sessions.length > 1) items.push(button('Завершить другие сеансы', () =>
    confirm('Завершить другие сеансы?', 'На других устройствах потребуется повторный вход.', 'Завершить',
      () => request('revoke', {}, 'Другие сеансы завершены'))))
  items.push(button(hideIdentity() ? 'Показывать имя и аватар' : 'Скрыть имя и аватар', () => {
    savePreference('hideStats', !hideIdentity())
    dialog.close()
    paint()
  }))
  items.push(documentsButton('privacy', 'Конфиденциальность'), button('Выйти на этом ПК', () => {
    dialog.close()
    request('logout', {}, 'Вы вышли из 5RP Hub')
  }), button('Удалить аккаунт 5RP Hub', () =>
    confirm('Удалить аккаунт 5RP Hub?', 'Все сеансы, привязка Discord и облачная копия будут удалены без возможности восстановления. Аккаунт Discord и настройки на ПК сохранятся.',
      'Удалить аккаунт навсегда', () => request('delete', {}, 'Аккаунт 5RP Hub удалён'), true), 'accountDanger'))
  popup('Аккаунт 5RP Hub', items)
}

const names = { original:'Оригинал', oled:'OLED', white:'Белая', true:'Вкл', false:'Выкл',
  system:'Как в системе', auto:'Авто', on:'Вкл', off:'Выкл', soft:'Мало', normal:'Обычно', heavy:'Много' }
const serverName = id => state.servers.find(s => s.id === id)?.name || id
function describe(key, value) {
  if (value === null) return 'По умолчанию'
  if (key === 'favorites') return JSON.parse(value).map(serverName).join(', ') || 'Нет'
  if (key === 'server') return serverName(value)
  if (key === 'scale') return value + '%'
  return names[value] || value
}

function preview(data) {
  const plan = changes(localStorage, data)
  if (!plan.length) return toast('Настройки уже совпадают с копией')
  const rows = node('div', '', 'restoreList')
  for (const {key,old,value} of plan) {
    const row = node('div')
    const label = fields[key] || ({server:'Сервер',favorites:'Избранное'})[key] || serverName(key.slice(8))
    row.append(node('b', label), node('small', describe(key,old) + ' → ' + describe(key,value)))
    rows.append(row)
  }
  popup('Проверить изменения', [
    node('p', 'Слева текущие значения, справа значения из копии. Пути к игре сохранятся.'),
    rows,
    button('Применить изменения', () => {
      if (state.runningEdition || launchInProgress(state)) return toast('Закройте GTA V и RAGE MP перед восстановлением настроек')
      if (state.updateProgress !== null) return toast('Дождитесь завершения обновления')
      try {
        restore(localStorage, data, plan)
        forgetTemporaryPreferences(['server', 'favorites', ...Object.keys(fields)])
      } catch (error) {
        return toast(errors[error.message] || errors.invalid)
      }
      state.favorites = new Set(data.favorites)
      dialog.close()
      appearance()
      render()
      toast('Настройки и избранное восстановлены')
    }, 'installRelease'),
    button('Отмена', () => dialog.close()),
  ])
}

function backups() {
  const revision = user.revision
  let local
  try { local = snapshot(localStorage) } catch { /* Keep access to the remote copy. */ }
  const items = [
    node('b', user.saved ? 'Сохранено · ' + date(user.saved) : 'Копий пока нет'),
    node('p', local ? 'На этом ПК · ' + (local.server ? serverName(local.server) : 'Сервер не выбран')
      + ' · В избранном ' + local.favorites.length + ' · Настроек ' + Object.keys(local.settings).length
      : 'Не удалось прочитать локальные настройки. Загрузка в облако недоступна.'),
    node('small', 'Копируем настройки интерфейса, избранное, сервер и выбор издания GTA V. Пути, данные входа и согласия остаются на ПК.'),
  ]
  function upload() {
    try {
      const data = snapshot(localStorage)
      if (JSON.stringify(data) !== JSON.stringify(local)) return toast(errors.conflict)
      dialog.close()
      request('backup', { revision, data }, 'Копия сохранена')
    } catch { toast(errors.invalid) }
  }
  if (revision) items.push(button('Восстановить из копии', () => {
    dialog.close()
    request('restore', { revision })
  }, 'installRelease'))
  if (local) items.push(button(revision ? 'Обновить копию' : 'Сохранить копию', () => {
    if (!revision) return upload()
    confirm('Заменить копию?', 'Вместо копии от ' + date(user.saved) + ' сохранятся текущие настройки этого ПК.', 'Заменить', upload)
  }, revision ? '' : 'installRelease'))
  if (revision) items.push(button('Удалить копию', () =>
    confirm('Удалить облачную копию?', 'Настройки на компьютере сохранятся.', 'Удалить копию',
      () => request('clear', { revision }, 'Копия удалена'), true), 'accountDanger'))
  popup('Облачная копия', items)
}

function enter() {
  popup('Войти в 5RP Hub', [
    node('p', 'Discord откроется в браузере. Для аккаунта 5RP Hub нужны ваш Discord ID, имя и аватар. Лаунчер не запрашивает пароль.'),
    node('small', 'Вход добровольный. Настройки попадут в облако только при ручном сохранении.'),
    documentsButton('privacy', 'Как обрабатываются данные'),
    button('Продолжить в браузере', () => {
      dialog.close()
      request('login')
    }, 'installRelease'),
  ])
}

export function accountPanel() {
  if (user === undefined && !pending && !checked) queueMicrotask(() => { if (!checked) request('me') })
  const panel = node('section', '', 'hubAccount')
  panel.setAttribute('aria-label', 'Аккаунт 5RP Hub')
  const avatar = node('div', '', 'hubAvatar')
  avatar.append(icon('discord'))
  const hidden = hideIdentity()
  if (user?.avatar && !hidden && /^https:\/\/cdn\.discordapp\.com\/avatars\/\d+\/(a_)?[a-f0-9]{32}\.png\?size=128$/.test(user.avatar)) {
    const img = node('img')
    img.alt = ''
    img.referrerPolicy = 'no-referrer'
    img.onerror = () => img.remove()
    img.src = user.avatar
    avatar.append(img)
  }
  const info = node('div', '', 'hubInfo')
  const hint = node('small')
  hint.setAttribute('role','status')
  hint.textContent = user ? (user.saved ? 'Облачная копия · ' + date(user.saved) : '5RP Hub · Копий пока нет')
    : 'Войдите, чтобы перенести настройки и избранное на другой ПК.'
  info.append(node('b', accountName()), hint)
  const actions = node('div', '', 'hubActions')
  if (pending) {
    hint.textContent = pending === 'login' ? 'Подтвердите вход в браузере…' : 'Подождите…'
    if (pending === 'login') actions.append(button('Отменить', () => account('cancel')))
  } else if (failure && !['discord','timeout','expired','browser'].includes(failure)) {
    hint.textContent = errors[failure]
    actions.append(button('Повторить', () => request('me')))
    if (failure !== 'conflict') actions.append(button('Выйти на ПК', () =>
      confirm('Забыть сеанс на этом ПК?', 'Локальный ключ будет удалён. Завершить этот сеанс на сервере можно с другого устройства.', 'Забыть сеанс', () => request('forget'))))
  } else if (user) {
    actions.append(button('Облачная копия', backups), button('Аккаунт', manage))
    const refresh = button('', () => request('me'))
    refresh.title = 'Обновить профиль'
    refresh.setAttribute('aria-label',refresh.title)
    refresh.append(icon('refresh-cw'))
    actions.append(refresh)
  } else {
    if (failure) hint.textContent = errors[failure]
    const login = button('Войти через Discord', enter, 'hubLogin')
    actions.append(login)
  }
  panel.append(avatar,info,actions)
  return panel
}
