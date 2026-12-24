const sections = new Map([
  ['home', 'Главная'], ['profile', 'Профиль'], ['servers', 'Серверы'],
  ['news', 'Новости'], ['updates', 'Обновления'], ['settings', 'Настройки'],
])

// The renderer may stall even when the native message loop remains responsive.
export function observeDelays(
  Observer: typeof PerformanceObserver | undefined,
  context: () => { visible: boolean; page: string },
  log: (section: string, message: string) => void,
) {
  if (!Observer?.supportedEntryTypes?.includes('longtask')) return
  let next = 0
  const observer = new Observer(batch => {
    const { visible, page } = context()
    if (!visible) return
    for (const { startTime, duration } of batch.getEntries()) {
      if (startTime < next || duration < 2000) continue
      next = startTime + duration + 60000
      log('Интерфейс', (sections.get(page) || 'Лаунчер') + ' · долгая задача ' +
        (duration / 1000).toFixed(1) + ' с')
    }
  })
  observer.observe({ type: 'longtask' })
  return () => observer.disconnect()
}
