export function startupTracker(paint: (count: number, label: string) => void) {
  const startupSteps = new Set<string>()
  function startupProgress(d: Record<string, unknown>, offline: boolean) {
    const previous = startupSteps.size
    if (previous === 4) return
    if (d.desktop) startupSteps.add('desktop')
    if (d.list || d.offline) startupSteps.add('servers')
    if (d.project) startupSteps.add('news')
    if (d.patches) startupSteps.add('blog')
    if (previous === startupSteps.size) return
    const label = !startupSteps.has('desktop')
      ? 'Проверяем установку GTA V'
      : !startupSteps.has('servers')
        ? 'Получаем серверы'
        : !startupSteps.has('news')
          ? 'Загружаем новости'
          : !startupSteps.has('blog')
            ? 'Читаем Dev Blog'
            : offline
              ? 'Автономный режим'
              : 'Готово'
    paint(startupSteps.size, label)
  }
  return { startupSteps, startupProgress }
}
