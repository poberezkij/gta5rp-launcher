export function launchView(s, direct, choice, ready) {
  if (s.runningEdition)
    return {
      label: 'GTA V ' + s.runningEdition + ' запущена',
      hint: 'Выбор для следующего входа',
      action: s.gamePid ? 'Закрыть игру' : 'В игре',
      disabled: !s.gamePid,
      phase: 'running',
    }
  if (s.pendingServer)
    return {
      label: s.pendingServer + ' · ' + (s.launchChecking ? 'Проверка' : 'Запуск'),
      hint: s.launchChecking
        ? 'Проверяем файлы и сервер'
        : s.launchElapsed >= 45
          ? 'Проверьте вход в игровой магазин'
          : s.rageRunning
            ? 'RAGE MP запущен · ждём GTA V'
            : 'Ожидаем запуск GTA V',
      action: s.launchChecking ? 'Проверка…' : 'Запуск · ' + s.launchElapsed + ' с',
      phase: 'pending',
      disabled: true,
    }
  if (!direct)
    return {
      label: 'Официальный клиент',
      hint: s.official ? 'GTA5RP' : 'Укажите файл лаунчера',
      action: s.official ? 'Играть' : 'Настроить',
      phase: s.official ? 'ready' : 'setup',
    }
  if (!choice || !s.rage)
    return {
      label: 'Настроить игру',
      hint: !choice ? 'GTA V не найдена' : 'Укажите ragemp_v.exe',
      action: !choice ? 'Указать папку' : 'Настроить',
      phase: 'setup',
    }
  if (s.rageRunning)
    return {
      label: 'RAGE MP открыт',
      hint: s.retry ? 'GTA V не запустилась · проверьте окно клиента' : 'Закройте клиент перед повторным запуском',
      action: 'Открыть RAGE MP',
      phase: 'waiting',
    }
  if (!ready)
    return {
      label: 'Сервер недоступен',
      hint: 'Обновите список серверов',
      action: 'Обновить',
      phase: 'refresh',
    }
  return {
    label: 'Готово к запуску',
    hint: 'GTA V ' + choice.edition + ' · RAGE MP',
    action: s.retry ? 'Повторить' : 'Играть',
    phase: 'ready',
  }
}
