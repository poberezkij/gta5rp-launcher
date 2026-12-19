import { appStorage as localStorage } from '../core/storage.js'
import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'

function opening() {
  return runtime.opening(localStorage.intro === 'false' || !!window.startInTray)
}

const startupSteps = new Set()
function startupProgress(d) {
  if (d.desktop) startupSteps.add('desktop')
  if (d.list || d.offline) startupSteps.add('servers')
  if (d.project) startupSteps.add('news')
  if (d.patches) startupSteps.add('blog')
  const label = !startupSteps.has('desktop')
    ? 'Проверяем установку GTA V'
    : !startupSteps.has('servers')
      ? 'Получаем серверы'
      : !startupSteps.has('news')
        ? 'Загружаем новости'
        : !startupSteps.has('blog')
          ? 'Читаем Dev Blog'
          : state.offline
            ? 'Автономный режим'
            : 'Готово'
  runtime.bootProgress(startupSteps.size, label)
}

export { opening, startupProgress, startupSteps }
