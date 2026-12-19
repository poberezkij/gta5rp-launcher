const versionPattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/
export const resultNames = {
  pending: 'В процессе',
  installed: 'Установлено',
  cancelled: 'Отменено',
  failed: 'Ошибка',
  interrupted: 'Прервано',
}

export function attempts(storage) {
  try {
    const rows = JSON.parse(storage.getItem('updateAttempts'))
    return rows.filter((item) => typeof item?.version === 'string' && versionPattern.test(item.version) &&
      Number.isFinite(item.at) && Object.hasOwn(resultNames, item.result)).slice(0, 20)
  } catch { return [] }
}

export function recordUpdate(storage, version, result) {
  const rows = attempts(storage)
  if (result === 'pending') {
    if (!versionPattern.test(version)) return
    rows.unshift({ version, result, at: Date.now() })
  } else {
    const latest = rows[0]
    if (latest?.result !== 'pending') return
    if (result === 'startup') latest.result = latest.version === version ? 'installed' : 'interrupted'
    else if (['failed', 'cancelled'].includes(result)) latest.result = result
    else return
  }
  try { storage.setItem('updateAttempts', JSON.stringify(rows.slice(0, 20))) } catch {}
}

export function launchInProgress(s) {
  return !s.runningEdition && !!(s.gameStarting || s.pendingServer || s.launchChecking || s.rageInstalling || s.rageRunning)
}

export function canDefer(s, version) {
  return (!!s.runningEdition || launchInProgress(s)) && !!version && version === s.availableVersion &&
    s.updateProgress === null && versionPattern.test(version)
}

export function deferredReady(s) {
  return !!s.afterGame && s.availableVersion === s.afterGame &&
    !s.runningEdition && !launchInProgress(s) && s.updateProgress === null
}

export function transferLabel(s) {
  const phase = {
    check: 'Проверяем выпуск…',
    repair: 'Проверяем лаунчер…',
    retry: 'Повтор загрузки…',
    verify: 'Проверяем файл…',
    install: 'Установка…',
    restart: 'Перезапуск…',
  }[s.updatePhase]
  if (s.cancelling) return { text: 'Отменяем…' }
  if (phase) return { text: phase, detail: s.updatePhase === 'retry' ? s.downloadSource : '' }
  const text = 'Загрузка ' + s.updateProgress + '%'
  if (!(s.downloadSize > 0)) return { text }
  const mb = bytes => (bytes / 1048576).toFixed(1).replace('.', ',')
  const size = mb(s.updateBytes) + ' из ' + mb(s.downloadSize) + ' МБ'
  const speed = s.updateSpeed > 0
    ? s.updateSpeed < 1048576 ? Math.ceil(s.updateSpeed / 1024) + ' КБ/с' : mb(s.updateSpeed) + ' МБ/с'
    : ''
  const eta = s.updateEta > 0
    ? '~' + (s.updateEta >= 60 ? Math.ceil(s.updateEta / 60) + ' мин' : s.updateEta + ' с')
    : ''
  return { text, detail: [size, speed, eta].filter(Boolean).join(' · ') }
}
