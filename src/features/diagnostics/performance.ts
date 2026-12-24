import type { Diagnostic } from '../../bridge/ipc'

type Performance = Diagnostic['performance']

export function duration(ms: number | null): string {
  return ms === null ? 'Нет данных' : ms.toLocaleString('ru') + ' мс'
}

export function startupRows({ startup, shellReadyMs }: Performance) {
  if (!startup) return []
  const { coreReadyMs, windowStartMs, windowReadyMs, frontendReadyMs } = startup
  const difference = (start: number | null, end: number | null) =>
    start === null || end === null ? null : end - start
  const rows = [
    { name: 'Подготовка ядра и трея', ms: coreReadyMs },
    { name: 'До открытия окна', ms: difference(coreReadyMs, windowStartMs) },
    { name: 'Создание окна WebView2', ms: difference(windowStartMs, windowReadyMs) },
    { name: 'Загрузка интерфейса и настроек', ms: difference(windowReadyMs, frontendReadyMs) },
    { name: 'Подготовка оболочки', ms: difference(frontendReadyMs, shellReadyMs) },
  ]
  return rows.filter((row, i) => i !== 1 || row.ms !== 0)
}

export function summary(data: Performance): string {
  const sample = data.resources
  if (sample?.status === 'measured') return 'ЦП ' + sample.cpuPercent.toLocaleString('ru') + ' % · ' + sample.privateMiB.toLocaleString('ru') + ' МиБ'
  if (sample?.status === 'unavailable') return 'Замер недоступен'
  return data.shellReadyMs === null ? 'Нет данных' : 'Старт за ' + duration(data.shellReadyMs)
}

export function recommendations({ safeMode, clients, network, update, operations }: Diagnostic) {
  const advice: string[] = []
  if (!safeMode) {
    if (network.portal === false)
      advice.push('Не удалось получить список серверов. Проверьте подключение и обновите список в разделе «Серверы».')
    else if (network.lastPingMs === 'timeout')
      advice.push('Сервер не ответил вовремя. Повторите проверку задержки или выберите другой сервер.')
    if (update === 'updateError')
      advice.push('Не удалось проверить обновление. Проверьте подключение и повторите проверку в разделе «Обновления».')
    if (update === 'installError')
      advice.push('Обновление не установлено. Закройте игру, проверьте свободное место и повторите установку.')
    const launch = operations?.slice().reverse().find(op => op.event.startsWith('launch') || op.event === 'gameRunning')
    if (launch?.event === 'launchTimeout')
      advice.push('Окно игры не появилось вовремя. Проверьте, открылся ли RAGE MP, прежде чем запускать игру повторно.')
    if (launch?.event === 'launchFailed')
      advice.push('Запуск не удался. Проверьте пути к GTA V и RAGE MP в настройках игры.')
  }
  if (clients.rage === 'missing' || clients.rage === 'incomplete')
    advice.push('Не найдена полная установка RAGE MP. Укажите папку клиента или установите его заново.')
  else if (clients.rage === 'ready' && clients.updater === 'missing')
    advice.push('Не найден файл обновления RAGE MP. Восстановите клиент из официального источника.')
  else if (clients.updater === 'incomplete')
    advice.push('Файл обновления RAGE MP не прошёл проверку. Восстановите клиент из официального источника.')
  if (clients.legacy === 'missing' && clients.enhanced === 'missing')
    advice.push('Лаунчер не нашёл GTA V. Укажите папку одной из установленных версий игры.')
  else if (clients.legacy === 'incomplete' || clients.enhanced === 'incomplete')
    advice.push('Если нужная версия GTA V отмечена «Проверьте файлы», проверьте её целостность в магазине игры.')
  return advice
}
