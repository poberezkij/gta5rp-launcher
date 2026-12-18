import { current, direct, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { $, icon, node, segments, toast } from '../core/dom.js'
import { render, settings } from '../core/navigation.js'

function refreshPing() {
  const selected = current()
  if (localStorage.ping === 'true' && selected?.online && !state.offline) post('ping:' + selected.id)
}
function pingText() {
  const value = state.timings[current()?.id]
  return localStorage.ping !== 'true' || state.offline
    ? ''
    : value == null
      ? ' · ICMP —'
      : ' · ' + value + ' мс'
}
function selectEdition(value) {
  if (state.pendingServer) return toast('Дождитесь запуска игры')
  if (!state.games.some((g) => g.edition === value)) return
  localStorage.edition = value
  render()
  if (state.runningEdition) toast(value + ' выбрана для следующего запуска')
}
function launchStatus() {
  const ready = current()?.online && !state.offline,
    choice = selectedGame()
  const missing = direct() ? !choice || !state.rage : !state.official
  const dock = $('editions'),
    play = $('play')
  dock.replaceChildren()
  dock.hidden = !direct() || !choice
  if (direct() && choice) {
    if (state.games.length > 1) {
      const picker = segments({ Legacy: 'Legacy', Enhanced: 'Enhanced' }, choice.edition, selectEdition)
      picker.setAttribute('role', 'group')
      picker.setAttribute('aria-label', 'Версия GTA V для следующего запуска')
      for (const b of picker.children) {
        b.disabled = !!state.pendingServer
        b.setAttribute('aria-pressed', String(b.classList.contains('chosen')))
      }
      dock.append(picker)
    } else dock.append(node('b', choice.edition))
  }
  play.disabled = !!state.runningEdition || !!state.pendingServer || (direct() && !missing && !ready)
  play.classList.toggle('running', !!state.runningEdition)
  play.textContent = state.runningEdition
    ? 'В игре'
    : state.pendingServer
      ? 'Запуск…'
      : direct() && !choice
        ? 'Указать папку'
        : missing
          ? 'Настроить'
          : state.retry
            ? 'Повторить'
            : 'Играть'
  if (!play.disabled && !missing) play.prepend(icon('play'))
  const label = state.runningEdition
    ? 'GTA V ' + state.runningEdition + ' запущена'
    : state.pendingServer
      ? 'Запуск · ' + state.pendingServer
      : missing
        ? 'Настроить игру'
        : direct()
          ? 'Прямой вход'
          : 'Официальный клиент'
  const hint = state.runningEdition
    ? 'Выбор для следующего входа'
    : state.pendingServer
      ? 'Ожидаем GTA V'
      : direct()
        ? !choice
          ? 'GTA V не найдена'
          : !state.rage
            ? 'Укажите ragemp_v.exe'
            : !ready
              ? 'Сервер недоступен'
              : 'RAGE MP'
        : 'GTA5RP'
  $('mode').replaceChildren(node('b', label), node('small', hint + (direct() ? pingText() : '')))
}

export { launchStatus, refreshPing, selectEdition }

export function bindLaunch() {
  $('mode').onclick = $('settings').onclick = settings
  $('play').onclick = () => {
    if (state.runningEdition || state.pendingServer) return
    if (direct()) {
      if (!selectedGame()) return post('pickGame')
      if (!state.rage) {
        settings()
        return toast('Укажите ragemp_v.exe в настройках игры')
      }
      if (!current()?.online || state.offline) return toast('Нет актуального адреса доступного сервера')
      state.pendingServer = current().name
      launchStatus()
      post(current().id + ':' + selectedGame().edition)
    } else if (state.official) post('official')
    else settings()
  }
}
