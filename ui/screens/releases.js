import { changes } from '../domain/changelog.js'
import { post } from '../core/bridge.js'
import { state } from '../core/state.js'
import { render } from '../core/navigation.js'
import { $, button, dialog, icon, node, popup, toast } from '../core/dom.js'

function syncReleaseMonitor() {
  const enabled = localStorage.check !== 'false'
  post(enabled ? 'watchReleases' : 'stopReleases')
  if (enabled) checkUpdates()
}
function checkUpdates(manual = false) {
  if (state.updateProgress !== null || state.checkingRelease) return
  state.manualUpdateCheck = manual
  state.checkingRelease = true
  post('history')
  if (state.page === 'settings') render()
}
function updateBar() {
  const btn = $('updateNow')
  btn.classList.toggle('downloading', state.updateProgress !== null)
  btn.style.setProperty('--progress', (state.updateProgress || 0) + '%')
  btn.setAttribute('aria-live', 'polite')
  btn.hidden = !state.availableVersion && state.updateProgress === null
  btn.disabled = state.updateProgress !== null
  btn.classList.toggle('available', !!state.availableVersion)
  btn.textContent =
    state.updateProgress === null
      ? state.availableVersion
        ? 'Обновить до ' + state.availableVersion
        : ''
      : state.updateProgress < 100
        ? 'Загрузка  ' + state.updateProgress + '%'
        : 'Перезапуск…'
  if (state.updateProgress !== null) {
    const phases = { retry: 'Повтор загрузки…', verify: 'Проверяем файл…', install: 'Установка…', restart: 'Перезапуск…' }
    btn.textContent = phases[state.updatePhase] || btn.textContent
  }
  delete btn.dataset.tip
  if (state.updateProgress !== null && state.updateProgress < 100 && state.updateSpeed) {
    const speed =
      state.updateSpeed < 1048576
        ? Math.ceil(state.updateSpeed / 1024) + ' КБ/с'
        : (state.updateSpeed / 1048576).toFixed(1) + ' МБ/с'
    const eta = state.updateEta >= 60 ? Math.ceil(state.updateEta / 60) + ' мин' : state.updateEta + ' с'
    btn.textContent = state.updateProgress + '% · ' + speed + ' · ~' + eta
    btn.dataset.tip = 'Загрузка обновления · ' + speed + ' · осталось около ' + eta
  }
  if (btn.hidden) return
  btn.prepend(icon('download'))
  const offered = state.availableVersion
  btn.onclick = () => showRelease(offered)
}
export function showRelease(offered) {
  const release = state.releases?.find((r) => r.tag === 'v' + offered)
  const panel = node('div', '', 'releasePrompt')
  const version = node('div', '', 'versionPath')
  version.append(node('span', state.version), icon('arrow-right'), node('strong', offered))
  const verified = node('span', 'Подпись проверена', 'verifiedRelease')
  verified.prepend(icon('shield-check'))
  version.append(verified)
  panel.append(version)
  const { groups, intro } = changes(release?.body || '')
  const highlights = Object.values(groups)
    .map((group) => group[0])
    .filter(Boolean)
    .slice(0, 3)
  if (highlights.length) {
    const list = node('ul')
    for (const text of highlights) list.append(node('li', text))
    panel.append(list)
  } else if (intro) panel.append(node('p', intro))
  const note = state.runningEdition
    ? 'Лаунчер перезапустится. Игра останется открытой.'
    : 'После установки лаунчер перезапустится.'
  const footer = node('div', '', 'releaseActions')
  const install = button(
    'Обновить',
    () => {
      dialog.close()
      if (offered === state.availableVersion && state.updateProgress === null) post('install:' + offered)
      else toast('Список обновлений изменился. Проверьте доступную версию.')
    },
    'installRelease',
  )
  install.prepend(icon('download'))
  if (state.updateSize > 0)
    install.append(
      node(
        'span',
        (state.updateSize / 1048576).toLocaleString('ru', { maximumFractionDigits: 1 }) + ' МБ',
      ),
    )
  footer.append(
    button('Позже', () => dialog.close()),
    install,
  )
  panel.append(node('small', note), footer)
  popup('Обновление лаунчера', [panel])
  $('title').tabIndex = -1
  $('title').focus({ preventScroll: true })
}
function updateNote() {
  return state.updateProgress !== null
    ? 'Обновление…'
    : state.checkingRelease
      ? 'Проверяем GitHub…'
      : state.releaseFailed
        ? 'Не удалось проверить GitHub'
        : !state.releases
          ? 'Проверка ещё не выполнялась'
          : !state.releases.length
            ? 'GitHub недоступен'
            : state.unsigned
              ? 'Новый выпуск без проверенной подписи'
              : state.availableVersion
                ? 'Доступна версия ' + state.availableVersion
                : 'Установлена актуальная версия'
}

export { checkUpdates, syncReleaseMonitor, updateBar, updateNote }

export function whatsNew(notes) {
  if (localStorage.seenNotes === state.version) return
  function show() {
    if (!$('intro').hidden || dialog.open || state.inTray) {
      setTimeout(show, 600)
      return
    }
    const { intro, groups } = changes(notes)
    const panel = node('div', '', 'releasePrompt')
    const list = node('ul')
    for (const line of Object.values(groups).flat()) list.append(node('li', line))
    const actions = node('div', '', 'releaseActions')
    actions.append(button('Понятно', () => dialog.close(), 'installRelease'))
    panel.append(node('p', intro), list, actions)
    popup('Что нового в ' + state.version, [panel])
    localStorage.seenNotes = state.version
  }
  setTimeout(show, 1000)
}
