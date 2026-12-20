import type { LaunchState } from '../../src/features/launch/state.ts'
import type { Server } from '../../src/features/servers/model.ts'
import { isEdition, type Edition, type GameInstallation, type GameStatusState } from './gameStatus.ts'
import { portalMessage } from './portalStatus.ts'
import { freshSample } from './serverFreshness.ts'

export type LaunchView = Pick<LaunchState, 'phase' | 'action' | 'label' | 'hint'> & { disabled?: boolean }
interface LauncherStatus extends GameStatusState {
  games: GameInstallation[]
  servers: Server[]
  offline: boolean
  serverIssue: string
  lastRefresh: number
  rageRepair: boolean
}

export function resolveServer(servers: readonly Server[], id?: string | null) {
  if (id) return servers.find((item) => item.id === id)
  return servers.find((item) => item.name === 'Mirror') || servers.find((item) => item.online) || servers[0]
}

export function gameForServer(games: readonly GameInstallation[], preferred?: string | null, fallback?: string | null) {
  const choice = preferred || fallback
  if (isEdition(choice)) return games.find(g => g.edition === choice)
  return games.find(g => g.active && isEdition(g.edition)) || games.find(g => isEdition(g.edition))
}

export function launchView(
  s: LauncherStatus,
  choice: GameInstallation | null | undefined,
  ready: boolean,
  missing = false,
  preferred: Edition | '' = '',
): LaunchView {
  const slow = s.pendingServer && s.launchElapsed >= 90 && !s.launchChecking && !s.rageSetupStage
  const guidance = 'Проверьте окно RAGE MP, загрузку и вход в магазин'
  if (s.runningEdition)
    return {
      label: 'GTA V ' + s.runningEdition,
      hint: 'Выбор сервера действует при следующем запуске',
      action: 'Игра запущена',
      disabled: true,
      phase: 'running',
    }
  if (s.gameStarting || (s.pendingServer && s.launchProgress?.seen?.includes('eac'))) {
    return {
      label: (s.pendingServer ? s.pendingServer + ' · ' : '') + (s.gameStarting ? 'Запуск GTA V' : 'Easy Anti-Cheat запущен'),
      hint: slow ? guidance : s.gameStarting ? 'Ожидаем окно игры' : 'Ожидаем запуск GTA V',
      action: s.pendingServer ? 'Запуск · ' + s.launchElapsed + ' с' : 'Запуск…',
      disabled: true, phase: 'pending',
    }
  }
  if (s.rageSetupStage || (s.rageInstalling && !s.rageRunning)) {
    const download = s.rageSetupStage === 'download'
    const consent = s.rageSetupStage === 'confirm'
    return {
      label: download ? 'Загрузка RAGE MP' : consent ? 'Запуск RAGE MP' : 'Проверка файлов RAGE MP',
      hint: slow ? guidance : download ? 'Скачиваем и проверяем установщик' : consent ? 'Проверьте запрос Windows' : 'Дождитесь завершения в окне RAGE MP',
      action: download ? 'Загрузка…' : consent ? 'Ожидание…' : 'Подготовка…',
      phase: 'pending',
      disabled: true,
    }
  }
  if (s.pendingServer || s.launchChecking)
    return {
      label: (s.pendingServer ? s.pendingServer + ' · ' : '') + (s.launchChecking ? 'Проверка' : s.rageRunning ? 'Ожидание GTA V' : 'Запуск клиента'),
      hint: slow ? guidance : s.launchChecking
        ? 'Проверяем файлы и сервер'
        : s.rageRunning
          ? 'RAGE MP открыт · возможна загрузка файлов'
          : s.launchElapsed >= 45 ? 'Проверьте вход в игровой магазин' : 'Ожидаем запуск GTA V',
      action: s.launchChecking ? 'Проверка…' : 'Запуск · ' + s.launchElapsed + ' с',
      phase: 'pending',
      disabled: true,
    }
  if (s.rageRunning)
    return {
      label: 'RAGE MP открыт',
      hint: 'Проверьте загрузку и запуск в окне клиента',
      action: 'Открыть RAGE MP',
      phase: 'waiting',
    }
  if (!choice && !s.games?.some(g => isEdition(g.edition)))
    return {
      label: 'Настроить игру',
      hint: preferred ? 'GTA V ' + preferred + ' не найдена' : 'GTA V не найдена',
      action: 'Указать папку',
      phase: 'setup',
    }
  if (missing)
    return {
      label: 'Сервер пропал из списка',
      hint: 'Выбор сохранён. Можно выбрать другой сервер',
      action: 'Серверы',
      phase: 'choose',
    }
  if (!ready && !s.offline && !s.lastRefresh && s.servers?.length === 0)
    return {
      label: 'Получаем список серверов',
      hint: 'Для запуска нужен адрес сервера',
      action: 'Обновить',
      phase: 'refresh',
    }
  if (!ready && !s.offline && s.servers?.length && !freshSample(s.lastRefresh, Date.now()))
    return {
      label: 'Данные серверов устарели',
      hint: 'Обновите список перед запуском',
      action: 'Обновить',
      phase: 'refresh',
    }
  if (!ready)
    return {
      label: s.offline ? portalMessage(s.serverIssue) : 'Сервер недоступен',
      hint: s.offline ? 'Для входа нужен свежий список серверов' : 'Обновите список серверов',
      action: 'Обновить',
      phase: 'refresh',
    }
  if (!choice) return {
    label: 'GTA V ' + preferred + ' не найдена',
    hint: 'Укажите папку или запустите другую версию один раз',
    action: 'Выбрать версию',
    phase: 'edition',
  }
  if (!s.rage && s.rageRepair) return {
    label: 'Проверьте RAGE MP',
    hint: 'Выберите другую папку или восстановите клиент',
    action: 'Восстановить',
    phase: 'ready',
  }
  return {
    label: s.rage ? 'Готово к запуску' : 'Нужен RAGE MP',
    hint: 'GTA V ' + choice.edition + (s.rage ? ' · RAGE MP' : ' · установим при запуске'),
    action: s.retry ? 'Повторить' : 'Играть',
    phase: 'ready',
  }
}

export function storeCheck(
  game?: Pick<GameInstallation, 'platform'> | null,
  stores?: Partial<Record<'steam' | 'rgl' | 'egs', boolean>> | null,
) {
  const platform = game?.platform
  const names = { steam: 'Steam', egs: 'Epic Games Launcher', rgl: 'Rockstar Games Launcher' }
  if (platform !== 'steam' && platform !== 'egs' && platform !== 'rgl') return { name: 'Магазин', detail: 'Не определён. Откройте магазин, где куплена GTA V.' }
  const open = stores?.[platform]
  return {
    name: names[platform],
    detail: typeof open !== 'boolean' ? 'Не удалось проверить запуск клиента'
      : open ? 'Клиент открыт. Проверьте вход в аккаунт с GTA V.'
      : 'Клиент не обнаружен. Откройте его и войдите в аккаунт с GTA V.',
  }
}

export function launchChecks(
  s: Pick<LauncherStatus, 'rage' | 'rageRepair'>,
  game?: GameInstallation | null,
  preferred: Edition | '' = '',
) {
  return [
    { name: 'GTA V', file: game?.edition || preferred || 'GTA5.exe или GTA5_Enhanced.exe',
      ok: !!game, command: preferred ? 'pickGame:' + preferred : 'pickGame' },
    { name: 'RAGE MP', file: s.rageRepair ? 'Требуется восстановление клиента' : 'ragemp_v.exe и updater.exe',
      ok: !!s.rage, command: 'pickRage' },
  ]
}
