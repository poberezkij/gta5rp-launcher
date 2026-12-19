export function resolveServer(servers, id) {
  if (id) return servers.find((item) => item.id === id)
  return servers.find((item) => item.name === 'Mirror') || servers.find((item) => item.online) || servers[0]
}

export function gameForServer(games, preferred, fallback) {
  return games.find((g) => g.edition === preferred) ||
    games.find((g) => g.edition === fallback) || games.find((g) => g.active) || games[0]
}

export function launchView(s, direct, choice, ready, missing = false) {
  if (s.runningEdition)
    return {
      label: 'GTA V ' + s.runningEdition + ' запущена',
      hint: 'Выбор сервера действует при следующем запуске',
      action: s.gamePid ? 'Закрыть игру' : 'Запущена',
      disabled: !s.gamePid,
      phase: 'running',
    }
  if (s.pendingServer)
    return {
      label: s.pendingServer + ' · ' + (s.launchChecking ? 'Проверка' : s.rageRunning ? 'Ожидание GTA V' : 'Запуск клиента'),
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
  if (!direct && (s.officialStarting || s.officialRunning || s.rageRunning))
    return {
      label: s.officialStarting ? 'Запускаем клиент…' : s.rageRunning ? 'RAGE MP открыт' : 'GTA5RP открыт',
      hint: s.officialStarting ? 'Дождитесь открытия окна' : 'Переключитесь в окно клиента',
      action: s.rageRunning ? 'Открыть RAGE MP' : s.officialStarting ? 'Запуск…' : 'Запущен',
      phase: 'waiting',
      disabled: !s.rageRunning,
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
  if (missing)
    return {
      label: 'Сервер пропал из списка',
      hint: 'Выбор сохранён. Можно выбрать другой сервер',
      action: 'Серверы',
      phase: 'choose',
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

export function launchChecks(s, direct, game) {
  return [
    { name: 'GTA V', file: game ? game.edition : 'GTA5.exe или GTA5_Enhanced.exe',
      ok: !!game, required: direct, command: 'pickGame' },
    { name: 'RAGE MP', file: 'ragemp_v.exe', ok: s.rage, required: direct, command: 'pickRage' },
    { name: 'Официальный клиент', file: 'GTA5RPLauncher.exe',
      ok: s.official, required: !direct, command: 'choose' },
  ]
}
