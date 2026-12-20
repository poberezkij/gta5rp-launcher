import type { LaunchState } from '../../src/features/launch/state.ts'
import type { GameStatusState } from './gameStatus.ts'

type Step = LaunchState['steps'][number]
const stores = { steam: 'Steam', egs: 'Epic Games Launcher' }

// Only native observations can mark a component as seen. A timeout is a hint,
// never proof of a launch, a successful anti-cheat check or a server login.
export function launchSteps(s: GameStatusState) {
  const { platform, edition, already = [], seen = [] } = s.launchProgress || {}
  const rows: Step[] = []
  const add = (name: string, status: string, tone: Step['tone'] = 'idle') => rows.push({name, status, tone})
  const observed = (key: string, name: string) => {
    if (already.includes(key)) add(name, 'Уже открыт', 'done')
    else if (seen.includes(key)) add(name, 'Запущен', 'done')
    else add(name, '—')
  }
  const preparing = s.launchChecking && !s.rageSetupStage
  const started = s.gameStarting || seen.includes('process')
  const client = s.rageRunning || seen.includes('rage')
  const checking = s.rageSetupStage === 'confirm'
  const download = s.rageSetupStage === 'download'
  const handoff = client || seen.includes('eac') || started
  if (preparing) add('Сервер и файлы игры', 'Проверяем', 'active')
  else add('Сервер и файлы игры', 'Проверены', 'done')
  if (checking) add('RAGE Multiplayer', 'Запрос Windows', 'active')
  else if (download) add('RAGE Multiplayer', 'Скачиваем', 'active')
  else if (client) add('RAGE Multiplayer', 'Запущен', 'done')
  else if (!preparing && !handoff) add('RAGE Multiplayer', s.rageInstalling ? 'Подготовка' : 'Запуск', 'active')
  else add('RAGE Multiplayer', '—')
  if (platform === 'steam' || platform === 'egs') observed(platform, stores[platform])
  observed('rockstar', 'Rockstar Games Launcher')
  observed('eac', 'Easy Anti-Cheat')
  const game = 'GTA V' + (edition ? ' ' + edition : '')
  if (s.gameStarting) add(game, 'Ждём окно игры', 'active')
  else if (handoff) add(game, 'Ожидание запуска', 'active')
  else add(game, '—')
  return rows
}
