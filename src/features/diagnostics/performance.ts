import type { Diagnostic } from '../../bridge/ipc'
import { SERVER_FRESH_MS } from '../../domain/serverFreshness'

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

export function serverCheck({ safeMode, network }: Diagnostic) {
  if (safeMode) return { label: 'Отключены' }
  if (network.portal === false)
    return { label: 'Нет связи', advice: 'Не удалось получить список серверов. Проверьте подключение и обновите список в разделе «Серверы».' }
  if (network.portal === null || !network.servers || network.ageSeconds === null)
    return { label: 'Нет данных', advice: 'Откройте раздел «Серверы» и обновите список серверов.' }
  if (network.ageSeconds * 1000 >= SERVER_FRESH_MS)
    return { label: 'Устарело', advice: 'Список серверов устарел. Обновите его в разделе «Серверы».' }
  return { label: String(network.servers) }
}

export function webviewStatus({ resources, startup }: Performance) {
  if (resources?.status === 'measured') return 'Процессы обнаружены'
  return startup?.windowReadyMs != null ? 'Окно создано' : 'Нет данных'
}

export function recommendations(data: Diagnostic) {
  const { safeMode, clients, network, update, operations } = data
  const advice: string[] = []
  if (!safeMode) {
    const servers = serverCheck(data)
    if (servers.advice) advice.push(servers.advice)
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
      advice.push('Запуск не удался. Откройте подробности ошибки рядом с кнопкой «Играть».')
    if (launch?.event === 'launchAccessDenied')
      advice.push('Windows отказала в доступе при запуске. Проверьте права на папки игры и RAGE MP.')
    if (launch?.event === 'launchFileMissing')
      advice.push('При запуске Windows не нашла файл или путь. Проверьте папки GTA V и RAGE MP в настройках игры.')
    if (launch?.event === 'launchFileBusy')
      advice.push('Файл занят другой программой. Дождитесь окончания обновлений игры и RAGE MP перед повторным запуском.')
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
