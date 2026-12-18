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

export function canDefer(s, version) {
  return !!s.runningEdition && !!version && version === s.availableVersion &&
    s.updateProgress === null && versionPattern.test(version)
}

export function deferredReady(s) {
  return !!s.afterGame && s.availableVersion === s.afterGame &&
    !s.runningEdition && !s.pendingServer && !s.launchChecking && s.updateProgress === null
}
