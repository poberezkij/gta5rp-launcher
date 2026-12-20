// The same failure can be opened from storage after the game or download has
// stopped. Interpret the recorded reason, never current process state. Commands
// and labels come from this fixed set, not from potentially stale error text.
const labels = {
  close: 'Понятно',
  settings: 'Открыть настройки',
  history: 'Проверить обновления',
  pickRage: 'Выбрать RAGE MP',
  pickGame: 'Выбрать папку GTA V',
  focusRage: 'Открыть RAGE MP',
  refresh: 'Обновить серверы',
} as const

type Code =
  | 'APP-01' | 'NET-01' | 'NET-02' | 'GTA-01' | 'GTA-02' | 'GTA-04'
  | 'RAGE-01' | 'RAGE-02' | 'RAGE-03' | 'RAGE-04' | 'RAGE-05' | 'RAGE-06' | 'RAGE-07' | 'RAGE-08'
  | 'UPD-01' | 'UPD-02' | 'UPD-03' | 'UPD-04' | 'UPD-05' | 'UPD-06' | 'UPD-07'

type Action = keyof typeof labels
export type Remedy = readonly [code: Code, title: string, advice: string, label: typeof labels[Action], action: Action]

function suggest(code: Code, title: string, advice: string, action: Action): Remedy {
  return [code, title, advice, labels[action], action]
}

function update(message: string): Remedy {
  if (/Восстановлена предыдущая версия/i.test(message))
    return suggest('UPD-03', 'Откат выполнен',
      'Можно продолжать пользоваться лаунчером. Повторите обновление позже.', 'close')
  if (/Дождитесь завершения запуска игры/i.test(message))
    return suggest('UPD-06', 'Игра запускается',
      'Повторите обновление после выхода из игры.', 'close')
  if (/Предыдущий подписанный выпуск не найден|Нет проверенной (локальной )?копии|Предыдущий выпуск изменился/i.test(message))
    return suggest('UPD-07', 'Предыдущая версия недоступна',
      'Проверьте соединение. В окне «Безопасный запуск» выберите «Восстановить предыдущую версию».', 'close')
  if (/недостаточно места/i.test(message)) {
    // The executable and the unpacked runtime can live on different volumes.
    const location = /LocalAppData/i.test(message) ? 'на диске с папкой %LOCALAPPDATA%' : 'на диске с лаунчером'
    return suggest('UPD-02', 'Недостаточно места',
      'Освободите место ' + location + ', затем повторите обновление.', 'history')
  }
  if (/подпис[ьи]|целостност|SHA-256|размер обновления|проверки установленного файла|резервная копия изменилась|размер копии изменился/i.test(message))
    return suggest('UPD-04', 'Файл не прошёл проверку',
      'Повторно запросите выпуск. Установка доступна только для проверенного файла.', 'history')
  if (/записать|доступ к папке|заменить файл|создать резервную ссылку|прочитать файл лаунчера/i.test(message))
    return suggest('UPD-05', 'Не удалось прочитать или заменить файл',
      'Закройте другие копии лаунчера и проверьте права на запись в его папку.', 'close')
  return suggest('UPD-01', 'Обновление не установлено',
    'Проверьте подключение к сети и свободное место. Повторно запросите подписанный релиз.', 'history')
}

function startupTimeout(message: string): Remedy {
  // Retain the old explicit action for historic notices. The current native
  // timeout fires only when there is no active client to focus.
  if (/проверьте окно RAGE MP/i.test(message) && !/нет активного клиента|не запустил|недоступно/i.test(message))
    return suggest('GTA-02', 'GTA V не запустилась',
      'Откройте RAGE MP и проверьте, нет ли запроса на вход в магазин игры.', 'focusRage')
  return suggest('GTA-02', 'Время ожидания запуска истекло',
    'Проверьте вход в магазин игры. В настройках игры найдите «Проверка запуска» и нажмите «Проверить».', 'settings')
}

export function remedy(raw: unknown, source: unknown = ''): Remedy {
  const message = typeof raw === 'string' ? raw.trim().slice(0, 2048) : ''
  if (source === 'install') return update(message)
  if (source === 'timeout') return startupTimeout(message)

  if (/Не удалось сохранить установщик RAGE MP/i.test(message))
    return suggest('RAGE-06', 'Не удалось сохранить RAGE MP',
      'Проверьте свободное место и доступ к папке приложений.', 'close')
  if (/Изменился установщик RAGE MP/i.test(message))
    return suggest('RAGE-03', 'Загрузчик RAGE MP изменился',
      'Скачанный файл отличается от проверенной версии. Запуск остановлен до проверки нового файла разработчиком.', 'history')
  if (/Локальный updater\.exe|Файлы RAGE MP изменились/i.test(message))
    return suggest('RAGE-07', 'Проверьте папку RAGE MP',
      'Нажмите «Восстановить» в панели запуска или укажите рабочий клиент.', 'pickRage')
  if (/Сервер загрузки RAGE MP/i.test(message))
    return suggest('RAGE-04', 'Загрузка RAGE MP недоступна',
      'Проверьте соединение и повторите запуск игры.', 'close')
  if (/Windows не запустила установщик/i.test(message))
    return suggest('RAGE-05', 'Не удалось открыть RAGE MP',
      'Проверьте доступ к updater.exe в папке клиента и повторите запуск.', 'settings')
  if (/Не удалось полностью восстановить настройки RAGE MP/i.test(message))
    return suggest('RAGE-08', 'Не все настройки RAGE MP восстановлены',
      'Перед повторной попыткой проверьте выбранное издание GTA V и пути к игре и RAGE MP.', 'settings')
  if (/Не удалось получить состояние игры/i.test(message))
    return suggest('GTA-04', 'Не удалось проверить запуск игры',
      'Проверьте, открылась ли игра. Если она не запустилась, повторите проверку запуска в настройках.', 'settings')
  if (/обновлени[ея] лаунчера|установленного файла|Восстановлена предыдущая версия лаунчера/i.test(message))
    return update(message)
  if (/90 секунд/i.test(message)) return startupTimeout(message)
  if (/GTA V уже запущена/i.test(message))
    return suggest('RAGE-02', 'Игра уже запущена',
      'Переключитесь в окно игры. Для нового подключения сначала выйдите из текущей игры.', 'close')
  if (/уже запущен|Идёт запуск (RAGE|клиента)/i.test(message))
    return suggest('RAGE-02', 'Клиент уже запущен',
      'Переключитесь в открытый клиент. Дождитесь запуска или закройте его перед повторной попыткой.', 'close')
  if (/Выбранный сервер отсутствует в свежем списке/i.test(message))
    return suggest('NET-02', 'Сервера нет в списке GTA5RP',
      'Ваш выбор сохранён. Обновите список или выберите другой сервер.', 'refresh')
  if (/сервер|соединение/i.test(message))
    return suggest('NET-01', 'Не удалось подключиться к серверу',
      'Проверьте подключение к интернету и запросите актуальный список серверов.', 'refresh')
  if (/ragemp_v|RAGE MP/i.test(message))
    return suggest('RAGE-01', 'Проверьте RAGE MP',
      'Выберите ragemp_v.exe в папке с updater.exe или начните установку из панели запуска.', 'pickRage')
  if (/GTA V|версию игры/i.test(message))
    return suggest('GTA-01', 'Проверьте папку игры',
      'Укажите каталог выбранной версии GTA V. Настройки другой версии сохранятся.', 'pickGame')
  return suggest('APP-01', 'Ошибка лаунчера',
    'Проверьте параметры лаунчера. Подробности доступны в журнале диагностики.', 'settings')
}
