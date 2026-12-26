import type { Diagnostic } from '../../bridge/ipc'
import { recommendations, serverCheck, summary, webviewStatus } from './performance'

export const checks = { ready: 'Готово', missing: 'Не найдено', incomplete: 'Проверьте файлы', unknown: 'Нет данных' }

// Keep the clipboard independent of the full JSON schema, raw operations and machine details.
export function clipboardSummary(data: Diagnostic) {
  const { clients, performance } = data
  const lines = [
    '5RP Launcher ' + data.version + (data.safeMode ? ' · Безопасный запуск' : ''),
    'Серверы — ' + serverCheck(data).label,
    'GTA V Legacy — ' + checks[clients.legacy],
    'GTA V Enhanced — ' + checks[clients.enhanced],
    'RAGE MP — ' + checks[clients.rage],
    'Обновление RAGE MP — ' + checks[clients.updater],
    'WebView2 — ' + webviewStatus(performance),
    'Запуск и ресурсы — ' + summary(performance),
  ]
  const advice = recommendations(data)
  if (advice.length) lines.push('', 'Что проверить', ...advice.map(item => '• ' + item))
  return lines.join('\n')
}
