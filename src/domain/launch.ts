import type { LaunchState } from '../features/launch/state.ts'
import type { Server } from '../features/servers/model.ts'
import { isEdition, type Edition, type GameInstallation, type GameStatusState } from './gameStatus.ts'
import { portalMessage, type ServerFeed } from './portalStatus.ts'
import { remedy } from './remedies.ts'
import { freshSample } from './serverFreshness.ts'

export type LaunchView = Pick<LaunchState, 'phase' | 'action' | 'label' | 'hint'> & { disabled?: boolean }
interface LauncherStatus extends GameStatusState {
  games: readonly GameInstallation[]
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
  feed: ServerFeed,
  choice: GameInstallation | null | undefined,
  ready: boolean,
  missing = false,
  preferred: Edition | '' = '',
): LaunchView {
  if (s.runningEdition)
    return {
      label: 'Игра запущена',
      hint: 'GTA V ' + s.runningEdition,
      action: 'В игре',
      disabled: true,
      phase: 'running',
    }
  const download = s.rageSetupStage === 'download'
  const consent = s.rageSetupStage === 'confirm'
  const updater = (s.rageInstalling || consent) && !s.rageRunning && !s.gameStarting
  if (download || (updater && !s.rage)) {
    return {
      label: download ? 'Загрузка RAGE MP' : consent ? 'Подтверждение установки' : 'Установка RAGE MP',
      hint: download ? 'Скачиваем и проверяем установщик' : consent ? 'Проверьте запрос Windows' : 'Дождитесь завершения в окне RAGE MP',
      action: 'Установка RAGE MP…',
      phase: 'pending',
      disabled: true,
    }
  }
  if (s.pendingServer || s.launchChecking || s.gameStarting || updater) {
    const checking = s.launchChecking && !consent
    return {
      label: checking ? 'Проверка запуска' : 'Запуск GTA V',
      hint: consent ? 'Проверьте запрос Windows' : checking ? 'Проверяем файлы и сервер' : 'Ожидаем окно игры',
      action: checking ? 'Проверка…' : 'Запуск…',
      phase: 'pending',
      disabled: true,
    }
  }
  if (s.rageRunning)
    return {
      label: 'Клиент уже запущен',
      hint: 'Проверьте загрузку и запуск в окне RAGE MP',
      action: 'RAGE MP открыт',
      phase: 'waiting',
      disabled: true,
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
  if (!ready && !feed.offline && !feed.lastRefresh && feed.servers?.length === 0)
    return {
      label: 'Получаем список серверов',
      hint: 'Для запуска нужен адрес сервера',
      action: 'Обновить',
      phase: 'refresh',
    }
  if (!ready && !feed.offline && feed.servers?.length && !freshSample(feed.lastRefresh, Date.now()))
    return {
      label: 'Данные серверов устарели',
      hint: 'Обновите список перед запуском',
      action: 'Обновить',
      phase: 'refresh',
    }
  if (!ready)
    return {
      label: feed.offline ? portalMessage(feed.serverIssue) : 'Сервер недоступен',
      hint: feed.offline ? 'Для входа нужен свежий список серверов' : 'Обновите список серверов',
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
  if (s.issue) {
    const [code, reason] = remedy(s.issue.message, s.issue.source)
    return { label: reason, hint: 'Подробности · ' + code, action: 'Играть', phase: 'failed' }
  }
  return {
    label: s.rage ? 'Готово к запуску' : 'Нужен RAGE MP',
    hint: 'GTA V ' + choice.edition + (s.rage ? ' · RAGE MP' : ' · установим при запуске'),
    action: 'Играть',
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
