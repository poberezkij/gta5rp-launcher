// Coordinates and tints from https://wiki.gta5rp.com/map (16 columns, 256 markers per sheet).
// Each faction keeps its map ID even when a server has no current leader.
const markers = {
  gov: [191], ems: [13, '#f7171a'], wn: [87, '#ff2d2e'],
  fib: [29, '#3c2c82'], lspd: [12, '#1779f1'], lssd: [12, '#dd7950'],
  ng: [1, '#d52fff'], saspa: [458, '#436efe'],
  esb: [27, '#c63797'], fam: [27, '#99ff99'], mg: [27, '#4ad0ff'],
  bsg: [27, '#ff2222'], lsv: [27, '#ffda27'],
  rm: [401], im: [401, '#ffb200'], am: [401, '#8d0707'], mm: [401, '#257c25'], ym: [401, '#ff2222'],
}

export function markerFor(code) {
  if (!Object.hasOwn(markers, code)) return null
  const [id, tint] = markers[code]
  return { sheet: 1 + Math.floor(id / 256), column: id % 16, row: Math.floor(id / 16) % 16, tint }
}

export const categories = { all: 'Все', state: 'Государственные', crime: 'Криминальные' }
export const divisions = {
  civil: { parent: 'state', name: 'Гражданские организации', codes: ['gov','ems','wn'] },
  force: { parent: 'state', name: 'Силовые структуры', codes: ['fib','lspd','lssd','ng','saspa'] },
  office: { parent: 'state', name: 'Государственные должности',
    codes: ['chief_justice','justice_minister','prosecutor','judiciary','justice_dept'] },
  gang: { parent: 'crime', name: 'Уличные группировки', codes: ['esb','fam','mg','bsg','lsv'] },
  mafia: { parent: 'crime', name: 'Мафии', codes: ['rm','im','am','mm','ym'] },
}
const byCode = new Map(Object.entries(divisions).flatMap(([key, group]) => group.codes.map(code => [code, key])))

// History can outlive a position in the current roster.
export function divisionOf(row) {
  return byCode.get(row.position_code) ?? (row.kind === 'governor' ? 'civil' : row.kind)
}

export function inGroup(row, filter) {
  const division = divisionOf(row)
  return filter === 'all' || filter === division || divisions[division]?.parent === filter
}
