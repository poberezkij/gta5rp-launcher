import { canDefer, deferredReady, recordUpdate } from '../domain/updateHistory.js'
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
function beginUpdate(offered, deferred = false) {
  if (!offered || offered !== state.availableVersion || state.updateProgress !== null) {
    toast('Список обновлений изменился. Проверьте доступную версию.')
    return
  }
  state.afterGame = ''
  state.updatePhase = 'check'
  state.updateSpeed = 0
  state.updateProgress = 0
  if (!window.orbitPreview) recordUpdate(localStorage, offered, 'pending')
  updateBar()
  post((deferred ? 'installAfter:' : 'install:') + offered)
}

export function checkDeferred() {
  if (!state.afterGame) return
  if (state.afterGame !== state.availableVersion) {
    state.afterGame = ''
    toast('Выпуск изменился. Выберите обновление заново.')
  } else if (deferredReady(state)) beginUpdate(state.afterGame, true)
}

function updateBar() {
  const cancel = $('cancelDownload')
  cancel.hidden = !state.downloadId || state.updateProgress === null || state.updateProgress >= 100
  cancel.disabled = state.cancelling
  cancel.onclick = () => {
    if (!state.downloadId || state.cancelling) return
    state.cancelling = true
    post('cancelDownload:' + state.downloadId)
    updateBar()
  }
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
    const phases = { check: 'Проверяем выпуск…', retry: 'Повтор загрузки…', verify: 'Проверяем файл…', install: 'Установка…', restart: 'Перезапуск…' }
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
  if (state.afterGame) {
    btn.textContent = 'После игры · ' + state.afterGame
    btn.dataset.tip = 'Изменить время установки'
  }
  if (state.cancelling && state.updateProgress < 100) btn.textContent = 'Отменяем…'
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
  if (Object.values(groups).flat().length > highlights.length) {
    const details = node('details', '', 'allChanges')
    details.append(node('summary', 'Все изменения'))
    for (const [heading, lines] of Object.entries(groups)) {
      if (!lines.length) continue
      const list = node('ul')
      for (const line of lines) list.append(node('li', line))
      details.append(node('b', heading), list)
    }
    details.ontoggle = () => { panel.querySelector(':scope > ul').hidden = details.open }
    panel.append(details)
  }
  const note = state.afterGame === offered
    ? 'Установка начнётся после выхода из GTA V, пока лаунчер открыт.'
    : state.runningEdition
    ? 'Лаунчер перезапустится. Игра останется открытой.'
    : 'После установки лаунчер перезапустится.'
  const footer = node('div', '', 'releaseActions')
  const install = button(
    'Обновить',
    () => {
      dialog.close()
      beginUpdate(offered)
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
  if (state.afterGame === offered) {
    footer.append(button('Отменить отложенное', () => {
      state.afterGame = ''
      dialog.close()
      updateBar()
      toast('Отложенная установка отменена')
    }))
  } else {
    footer.append(button('Позже', () => dialog.close()))
    if (canDefer(state, offered)) {
      const after = button('После игры', () => {
        dialog.close()
        if (!canDefer(state, offered)) return toast('Статус изменился. Откройте обновление ещё раз.')
        state.afterGame = offered
        updateBar()
        toast('Установим после выхода из GTA V. Оставьте лаунчер открытым.')
      }, 'afterGame')
      footer.append(after)
    }
  }
  footer.append(install)
  panel.append(node('small', note), footer)
  popup('Обновление лаунчера', [panel])
  $('title').tabIndex = -1
  $('title').focus({ preventScroll: true })
}
function updateNote() {
  if (state.updateProgress !== null) return 'Обновление…'
  if (state.checkingRelease) return 'Проверяем обновления…'
  if (state.releaseFailed) {
    if (state.releaseRetryAt > Date.now()) {
      const time = new Date(state.releaseRetryAt).toLocaleTimeString('ru-RU')
      return 'Лимит запросов GitHub · повторите после ' + time
    }
    return 'Не удалось проверить обновления'
  }
  if (!state.releases) return 'Проверка ещё не выполнялась'
  if (!state.releases.length) return 'Нет данных об обновлениях'
  if (state.unsigned) return 'Новый выпуск без проверенной подписи'
  return state.availableVersion ? 'Доступна версия ' + state.availableVersion : 'Установлена актуальная версия'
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
