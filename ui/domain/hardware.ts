// The IPC snapshot may omit an individual reading. Do not turn missing
// measurements into a low score or recommend an installation based on them.
type Level = 0 | 1 | 2 | null
type Edition = 'Legacy' | 'Enhanced'
type Component = [icon: string, label: string, name: string | null, level: Level, target: string]
interface Volume { drive: string; total: number; free: number; ssd: boolean | null }
interface Adapter { name: string; vram: number; level: Level }

export interface HardwareAssessment {
  tier: Level
  rows: Component[]
  disk?: Volume
  advice: string[]
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function amount(free: unknown, total: number): free is number {
  return typeof free === 'number' && free >= 0 && free <= total
}

function volume(raw: unknown): Volume | undefined {
  if (!record(raw)) return
  const { drive, total, free, ssd } = raw
  if (typeof drive !== 'string' || !drive.trim() || !positive(total) || !amount(free, total)) return
  // GetVolumePathNameW may return a directory mount point. Do not expose
  // the local directory in the compact drive label.
  const label = /^[a-z]:[\\/]?$/i.test(drive) ? drive : ''
  return { drive: label, free, total, ssd: typeof ssd === 'boolean' ? ssd : null }
}

function nameOf(value: unknown) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 256) : ''
}

function processorLevel(cpu: string, enhanced: boolean): Level {
  const name = cpu.toUpperCase()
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

function graphicsLevel(model: string, vram: number, enhanced: boolean): Level {
  const name = model.toUpperCase()
  const mobile = /LAPTOP|MOBILE/.test(name)
  let tier: Level = null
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
  if (tier === null || !vram) return null
  // DXGI can report slightly less than the nominal VRAM.
  const size = Math.round(vram)
  const memory: Level = size >= (enhanced ? 8 : 2) ? 2 : size >= (enhanced ? 4 : 1) ? 1 : 0
  return tier < memory ? tier : memory
}

function bestAdapter(snapshot: unknown, enhanced: boolean): Adapter | undefined {
  if (!Array.isArray(snapshot)) return
  let best: Adapter | undefined
  // Match the native DXGI enumeration limit, without sorting or changing its result.
  for (const card of snapshot.slice(0, 32)) {
    if (!record(card)) continue
    const name = nameOf(card.name)
    if (!name) continue
    const vram = positive(card.vram) ? card.vram : 0
    const level = graphicsLevel(name, vram, enhanced)
    const score = level ?? 0
    if (!best || score > (best.level ?? 0) || (score === (best.level ?? 0) && vram > best.vram)) {
      best = { name, vram, level }
    }
  }
  return best
}

function storageLevel(disk: Volume | undefined, needsSpace: boolean, enhanced: boolean): Level {
  if (!disk) return null
  if (needsSpace) return 0
  if (!enhanced) return 2
  if (disk.ssd === null) return null
  return disk.ssd ? 2 : 0
}

export function assess(snapshot: unknown, edition: Edition, installed: boolean): HardwareAssessment {
  if ((edition !== 'Legacy' && edition !== 'Enhanced') || typeof installed !== 'boolean') {
    return { tier: null, rows: [], advice: ['Проверьте выбранное издание GTA V в настройках.'] }
  }
  const pc = record(snapshot) ? snapshot : {}
  const scanned = pc.scanned === true || pc.scanned === undefined
  const enhanced = edition === 'Enhanced'
  const disk = scanned && record(pc.volumes) ? volume(pc.volumes[installed ? edition : 'default']) : undefined
  const gpu = bestAdapter(pc.gpu, enhanced)
  const cpu = nameOf(pc.cpu)
  const build = positive(pc.build) && Number.isSafeInteger(pc.build) ? pc.build : 0
  const ram = positive(pc.ram) && Number.isSafeInteger(pc.ram) ? pc.ram : 0
  const required = enhanced ? 105 : 125
  const recommended = enhanced ? 16 : 8
  const needsSpace = !!disk && !installed && disk.free < required
  const diskLevel = storageLevel(disk, needsSpace, enhanced)
  const cpuLevel = processorLevel(cpu, enhanced)
  const ramLevel: Level = !ram ? null : ram >= recommended ? 2 : ram >= recommended / 2 ? 1 : 0
  const osLevel: Level = !build ? null : build < 10240 ? 0 : enhanced && build < 22000 ? 1 : 2
  const os = !build ? null : build >= 22000 ? 'Windows 11' : build >= 10240 ? 'Windows 10' : 'Windows до 10'
  const windows = enhanced ? 'Windows 11' : 'Windows 10 или новее'
  const rows: Component[] = [
    [
      'cpu',
      'Процессор',
      cpu.replace(/\(R\)|\(TM\)| CPU/gi, '').trim() || null,
      cpuLevel,
      enhanced ? 'i5-9600K / Ryzen 5 3600' : 'i5-3470 / FX-8350',
    ],
    [
      'monitor',
      'Видеокарта',
      gpu ? gpu.name.replace('NVIDIA GeForce ', '').replace('Laptop GPU', 'Laptop') +
        (gpu.vram >= 0.5 ? ' · ' + Math.round(gpu.vram) + ' ГБ' : '') : null,
      gpu?.level ?? null,
      enhanced ? 'RTX 3060 / RX 6600 XT · 8 ГБ' : 'GTX 660 / HD 7870 · 2 ГБ',
    ],
    [
      'memory-stick',
      'Оперативная память',
      ram ? ram + ' ГБ' : null,
      ramLevel,
      recommended + ' ГБ' + (enhanced ? ' · два канала' : ''),
    ],
    [
      'hard-drive',
      'Накопитель',
      disk ? (disk.ssd == null ? 'Диск' : disk.ssd ? 'SSD' : 'HDD') +
        (disk.drive ? ' ' + disk.drive : '') +
        (installed ? ' · игра установлена' : ' · диск данных лаунчера') : null,
      diskLevel,
      required + ' ГБ при установке' + (enhanced ? ' · SSD' : ''),
    ],
    ['monitor', 'Система', os, osLevel, windows],
  ]
  const levels = rows.map((row) => row[3])
  const tier = levels.includes(0) ? 0 : levels.includes(null) ? null : levels.includes(1) ? 1 : 2
  const advice: string[] = []
  if (ramLevel === 0 || ramLevel === 1)
    advice.push('Для рекомендуемого уровня нужно ' + recommended + ' ГБ оперативной памяти.')
  if (needsSpace) advice.push('Выберите диск со свободными ' + required + ' ГБ.')
  if (enhanced && disk?.ssd === false)
    advice.push(installed ? 'Перенесите Enhanced на SSD.' : 'Для установки Enhanced выберите SSD.')
  if (gpu?.level === 0 || gpu?.level === 1)
    advice.push('Снизьте качество текстур и теней.' + (enhanced ? ' Можно попробовать Legacy.' : ''))
  if (cpuLevel === 0 || cpuLevel === 1)
    advice.push('Уменьшите дальность прорисовки и плотность населения.')
  if (osLevel === 0 || osLevel === 1) advice.push('Рекомендуется ' + windows + '.')
  if (levels.includes(null)) {
    const unknown = rows.filter(row => row[3] === null).map(row => row[1].toLowerCase())
    advice.push('Сверьте вручную с требованиями Rockstar — ' + unknown.join(', ') + '.')
  }
  if (positive(pc.usable) && amount(pc.available, pc.usable) && pc.available < 2)
    advice.push('Свободно меньше 2 ГБ памяти. Закройте лишние приложения.')
  if (installed && disk && disk.free < 15) advice.push('Освободите место для обновлений на диске игры.')
  if (scanned) {
    if (!installed) advice.push('Укажите папку GTA V в настройках игры.')
    if (pc.rage !== true && pc.rageRepair === true) advice.push('Проверьте папку RAGE MP или нажмите «Восстановить» в панели запуска.')
    else if (pc.rage === false) advice.push('Запустите игру из нижней панели, чтобы начать установку RAGE MP.')
  }
  if (enhanced)
    advice.push('Двухканальный режим ОЗУ и поддержка DirectStorage требуют отдельной проверки.')
  if (!advice.length)
    advice.push('Основные компоненты проверены. Производительность зависит от настроек игры и нагрузки на ПК.')
  return { rows, tier, disk, advice }
}
