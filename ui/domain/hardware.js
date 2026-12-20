function processorLevel(cpu = '', enhanced) {
  const name = String(cpu).toUpperCase()
  if (/\b(Q6600|PHENOM.*9850)\b/.test(name)) return enhanced ? 0 : 1
  if (/\b(FX[- ]?8350|I5-3470)\b/.test(name)) return enhanced ? 0 : 2
  if (/\b(FX[- ]?9590|I7-4770)\b/.test(name)) return enhanced ? 1 : 2
  if (
    /\b(CORE.*ULTRA [579] \d{3}H|I[579]-(?:1[2-4])\d{3}(?:H|HX|K|KF|F)?|I[79]-(?:9\d{3}|1[01]\d{3})(?:K|KF|F|H)?|I5-(?:9600K|10[456]\d\d|11[456]\d\d)(?:F|K)?|RYZEN [579] (?:3[6789]\d\d|[45789][6-9]\d\d)(?:X|G|X3D|H|HS|HX)?)\b/.test(
      name,
    )
  )
    return 2
  if (/\b(?:I[57]-[4-8]\d{3}[KF]?|RYZEN [357] [12]\d{3}X?)\b/.test(name)) return enhanced ? null : 2
  return null
}
function graphicsLevel(card, enhanced) {
  const name = card.name.toUpperCase()
  const mobile = /LAPTOP|MOBILE/.test(name)
  let tier = null
  if (/\b(?:9800 GT|HD ?4870)\b/.test(name)) tier = enhanced ? 0 : 1
  if (/\b(?:GTX ?(?:660|7[67]0|9[567]0)|HD ?7870)\b/.test(name)) tier = enhanced ? 0 : 2
  if (
    /\b(?:GTX ?(?:10[5678]0|16[356]0)|RTX ?(?:20[678]0|3050)|RX ?(?:5[789]0|5[567]00|6[45]00|6600))\b/.test(
      name,
    )
  )
    tier = enhanced ? 1 : 2
  if (
    /\bRTX ?(?:30[6789]0|40[56789]0|50[56789]0)\b/.test(name) ||
    /\bRX ?(?:6600 ?XT|6[789]00|7[6789]00|90[67]0)\b/.test(name)
  )
    tier = 2
  if (enhanced && mobile && /RTX ?(?:3060|4050|5050)\b/.test(name)) tier = 1
  if (tier === null || !card.vram) return null
  // DXGI can report slightly less than the nominal VRAM.
  const size = Math.round(card.vram)
  return Math.min(tier, size >= (enhanced ? 8 : 2) ? 2 : size >= (enhanced ? 4 : 1) ? 1 : 0)
}
function assess(pc, edition, installed) {
  const enhanced = edition === 'Enhanced'
  const disk = pc.scanned === false ? undefined : pc.volumes?.[installed ? edition : 'default']
  const gpu = (Array.isArray(pc.gpu) ? pc.gpu : [])
    .filter((g) => typeof g?.name === 'string' && g.name.trim())
    .map((g) => ({ ...g, level: graphicsLevel(g, enhanced) }))
    .sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || b.vram - a.vram)[0]
  const os =
    pc.build >= 22000
      ? 'Windows 11'
      : pc.build >= 10240
        ? 'Windows 10'
        : pc.build
          ? 'Windows до 10'
          : 'Нет данных'
  const ram = enhanced ? 16 : 8
  const required = enhanced ? 105 : 125
  const diskLevel = !disk || (!installed && (!Number.isFinite(disk.free) || disk.free < 0))
    ? null
    : !installed && disk.free < required
      ? 0
      : !enhanced
        ? 2
        : disk.ssd == null
          ? null
          : disk.ssd
            ? 2
            : 0
  const rows = [
    [
      'cpu',
      'Процессор',
      pc.cpu?.replace(/\(R\)|\(TM\)| CPU/gi, '').trim(),
      processorLevel(pc.cpu, enhanced),
      enhanced ? 'i5-9600K / Ryzen 5 3600' : 'i5-3470 / FX-8350',
    ],
    [
      'monitor',
      'Видеокарта',
      gpu &&
        gpu.name.replace('NVIDIA GeForce ', '').replace('Laptop GPU', 'Laptop') +
          (gpu.vram >= 0.5 ? ' · ' + Math.round(gpu.vram) + ' ГБ' : ''),
      gpu?.level ?? null,
      enhanced ? 'RTX 3060 / RX 6600 XT · 8 ГБ' : 'GTX 660 / HD 7870 · 2 ГБ',
    ],
    [
      'memory-stick',
      'Оперативная память',
      pc.ram ? pc.ram + ' ГБ' : null,
      !pc.ram ? null : pc.ram >= ram ? 2 : pc.ram >= ram / 2 ? 1 : 0,
      ram + ' ГБ' + (enhanced ? ' · два канала' : ''),
    ],
    [
      'hard-drive',
      'Накопитель',
      disk
        ? (disk.ssd == null ? 'Диск' : disk.ssd ? 'SSD' : 'HDD') +
          ' ' +
          disk.drive +
          (installed ? ' · игра установлена' : ' · системный диск')
        : null,
      diskLevel,
      required + ' ГБ при установке' + (enhanced ? ' · SSD' : ''),
    ],
    [
      'monitor',
      'Система',
      os,
      !pc.build ? null : pc.build < 10240 ? 0 : enhanced && pc.build < 22000 ? 1 : 2,
      enhanced ? 'Windows 11' : 'Windows 10 или новее',
    ],
  ]
  const levels = rows.map((r) => r[3])
  const tier = levels.includes(0) ? 0 : levels.includes(null) ? null : Math.min(...levels)
  const advice = []
  if (levels[2] === 0 || levels[2] === 1)
    advice.push('Для рекомендуемого уровня нужно ' + ram + ' ГБ оперативной памяти.')
  if (diskLevel === 0)
    advice.push(
      !installed && disk.free < required
        ? 'Выберите диск со свободными ' + required + ' ГБ.'
        : 'Перенесите Enhanced на SSD.',
    )
  if (levels[1] === 0 || levels[1] === 1)
    advice.push('Снизьте качество текстур и теней.' + (enhanced ? ' Можно попробовать Legacy.' : ''))
  if (levels[0] === 0 || levels[0] === 1)
    advice.push('Уменьшите дальность прорисовки и плотность населения.')
  if (levels[4] === 0 || levels[4] === 1) advice.push('Рекомендуется ' + rows[4][4] + '.')
  if (levels.includes(null))
    advice.push(
      'Сверьте вручную с требованиями Rockstar — ' +
        rows
          .filter((r) => r[3] === null)
          .map((r) => r[1].toLowerCase())
          .join(', ') +
        '.',
    )
  if (Number.isFinite(pc.available) && pc.available >= 0 && pc.available < 2 && pc.usable)
    advice.push('Свободно меньше 2 ГБ памяти. Закройте лишние приложения.')
  if (installed && Number.isFinite(disk?.free) && disk.free >= 0 && disk.free < 15) advice.push('Освободите место для обновлений на диске игры.')
  if (pc.scanned !== false) {
    if (!installed) advice.push('Укажите папку GTA V в настройках игры.')
    if (pc.rageRepair) advice.push('Проверьте папку RAGE MP или нажмите «Восстановить» в панели запуска.')
    else if (!pc.rage) advice.push('Нажмите «Играть», чтобы начать установку RAGE MP.')
  }
  if (enhanced)
    advice.push('Двухканальный режим ОЗУ и поддержка DirectStorage требуют отдельной проверки.')
  if (!advice.length)
    advice.push(
      'Основные компоненты проверены. Производительность зависит от настроек игры и нагрузки на ПК.',
    )
  return { rows, tier, disk, advice }
}

export { assess }
