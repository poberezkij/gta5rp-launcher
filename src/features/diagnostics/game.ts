import type { ComponentCheck, GameDiagnostics, OrbitEvent } from '../../bridge/ipc'
import type { Edition } from '../../../ui/domain/gameStatus'

export interface GameReport {
  diagnostics: GameDiagnostics
  running?: OrbitEvent['stores']
  selected: Edition | ''
  repair: boolean
}

export type PathTarget = 'pickRage' | `pickGame:${Edition}`
export interface ComponentRow {
  name: string
  detail: string
  ok?: boolean
  target?: PathTarget
}

const storeNames = { Steam: 'Steam', Epic: 'Epic Games Launcher', Rockstar: 'Rockstar Games Launcher' }
const storeIds = { Steam: 'steam', Epic: 'egs', Rockstar: 'rgl' } as const
const executable = { Legacy: 'GTA5.exe', Enhanced: 'GTA5_Enhanced.exe' }
const fileStatus: Record<ComponentCheck, string> = {
  ready: 'Файл доступен',
  missing: 'Файл не найден',
  incomplete: 'Проверьте файлы в магазине',
  unknown: 'Проверьте доступ к файлу',
}

export function gameReport({ diagnostics, running, selected, repair }: GameReport) {
  const { games, stores, rage, updater } = diagnostics
  const active = games.find(game => game.edition === selected)
  const checks: ComponentRow[] = games.map(({ edition, store, status }) => {
    const current = edition === selected
    const location = store === 'Unknown' ? '' : ' · ' + storeNames[store]
    return {
      name: 'GTA V ' + edition,
      ok: status === 'ready' ? true : current ? false : undefined,
      detail: status === 'missing' && selected && !current
        ? 'Не найдена. Для ' + selected + ' не требуется.'
        : (status === 'ready' ? executable[edition] : fileStatus[status] + ' · ' + executable[edition]) + location,
      target: status === 'ready' ? undefined : `pickGame:${edition}`,
    }
  })
  const client: Record<ComponentCheck, string> = {
    ready: 'ragemp_v.exe доступен',
    incomplete: 'Нужна полная установка клиента',
    missing: 'ragemp_v.exe не найден',
    unknown: 'Не удалось прочитать ragemp_v.exe',
  }
  const installer: Record<ComponentCheck, string> = {
    ready: 'Контрольная сумма совпадает',
    incomplete: 'Файл не прошёл проверку',
    missing: 'Файл не найден рядом с клиентом',
    unknown: 'Не удалось проверить файл',
  }
  checks.push(
    { name: 'RAGE MP', detail: client[rage], ok: rage === 'ready',
      target: rage !== 'ready' || updater !== 'ready' ? 'pickRage' : undefined },
    { name: 'updater.exe', detail: installer[updater], ok: updater === 'ready' },
  )

  const clients: ComponentRow[] = stores.map(({ name, status }) => {
    const open = running?.[storeIds[name]]
    const process = open === true ? 'Запущен' : open === false ? 'Не запущен' : 'Запуск не проверен'
    const required = active?.store === name || name === 'Rockstar'
    return {
      name: storeNames[name],
      detail: (status === 'incomplete' ? 'Проверьте установку' : fileStatus[status]) + ' · ' + process,
      ok: status === 'ready' ? true : required ? false : undefined,
    }
  })

  const storeIssue = clients.find(row => row.ok === false)
  let text: string
  if (!active) text = 'Укажите папку одной из версий GTA V.'
  else if (active.status !== 'ready') text = 'Проверьте папку выбранной GTA V ' + active.edition + '.'
  else if (rage !== 'ready' || updater !== 'ready') text = repair
    ? 'В панели запуска нажмите «Восстановить» или укажите другой клиент RAGE MP.'
    : rage === 'missing' && (updater === 'ready' || updater === 'missing')
      ? 'Для установки RAGE MP нажмите «Играть» или укажите готовый клиент.'
      : 'Проверьте доступ к файлам RAGE MP или укажите исправный клиент.'
  else if (active.store === 'Unknown') text = 'Магазин GTA V ' + active.edition + ' не определён. Откройте его и войдите в аккаунт с игрой.'
  else if (storeIssue) text = 'Проверьте установку ' + storeIssue.name + ' для GTA V ' + active.edition + '.'
  else text = 'Файлы GTA V ' + active.edition + ' и RAGE MP найдены. Проверьте вход в ' + storeNames[active.store] + '.'

  return { text, checks, clients, attention: !!storeIssue }
}
