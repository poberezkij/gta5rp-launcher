export type Values = Record<string, string>
export type Snapshot = { schema: 1; revision: number; values: Values; recovered?: true }
export type Sample = { time: number; players: number }

// Startup can combine several fields in a single event. Additional fields are
// consumed by the JavaScript screens until those domains are migrated.
type OrbitEvent = Record<string, unknown> & {
  version?: string
  inTray?: boolean
  rage?: boolean
  gameStarting?: boolean
  games?: { edition: string }[]
  list?: { id: string; name: string }[]
  error?: string
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function isEvent(value: unknown): value is OrbitEvent {
  if (!record(value)) return false
  for (const key of ['version', 'error', 'command', 'phase', 'downloadId', 'articleId', 'articleRequest']) {
    if (key in value && typeof value[key] !== 'string') return false
  }
  for (const key of ['rage', 'inTray', 'gameStarting']) {
    if (key in value && typeof value[key] !== 'boolean') return false
  }
  if ('progress' in value && (typeof value.progress !== 'number' ||
    !Number.isInteger(value.progress) || value.progress < 0 || value.progress > 100)) return false
  if ('history' in value && !(Array.isArray(value.history) && value.history.every(row =>
    record(row) && typeof row.tag === 'string' && typeof row.date === 'string' &&
    typeof row.body === 'string'))) return false
  if ('articleId' in value && !strings(value.lines)) return false
  for (const key of ['project', 'news', 'patches']) {
    const rows = value[key]
    if (key in value && !(Array.isArray(rows) && rows.every(row => record(row) &&
      typeof row.id === 'string' && typeof row.title === 'string' && typeof row.date === 'string' &&
      (key !== 'patches' || strings(row.lines))))) return false
  }
  if ('games' in value && !(Array.isArray(value.games) &&
    value.games.every(game => record(game) && typeof game.edition === 'string'))) return false
  if ('list' in value && !(Array.isArray(value.list) &&
    value.list.every(row => record(row) && typeof row.name === 'string' && typeof row.id === 'string'))) return false
  return true
}

type Commands = {
  settings_read: [undefined, Snapshot | null]
  settings_save: [{ expectedRevision: number; values: Values }, number]
  agreement: [{ action: 'accept' | 'shown' | 'status' }, boolean]
  legacy: [undefined, boolean]
  population: [{ server: `server${number}`; range: '24h' | '7d' | '30d' }, Sample[]]
  // Legacy screens still send dynamic link IDs and compound commands.
  dispatch: [{ message: string }, void]
  report: [{ data: Record<string, unknown> }, void]
  capture: [{ name: string }, void]
}
type Native = {
  core: { invoke: (name: string, args?: object) => Promise<unknown> }
  event: { listen: (name: string, cb: (event: { payload: unknown }) => void) => Promise<() => void> }
}
declare global {
  interface Window { __TAURI__: Native }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validate(name: keyof Commands, value: unknown): boolean {
  switch (name) {
    case 'agreement': case 'legacy': return typeof value === 'boolean'
    case 'settings_read':
      return value === null || (record(value) && value.schema === 1 &&
        Number.isSafeInteger(value.revision) && Number(value.revision) > 0 &&
        record(value.values) && Object.values(value.values).every(item => typeof item === 'string') &&
        (value.recovered === undefined || value.recovered === true))
    case 'settings_save': return Number.isSafeInteger(value) && Number(value) > 0
    case 'population':
      return Array.isArray(value) && value.every(item => record(item) &&
        Number.isSafeInteger(item.time) && Number.isSafeInteger(item.players) && Number(item.players) >= 0)
    default: return value == null
  }
}

export function desktop(native: Native) {
  async function invoke<K extends keyof Commands>(name: K,
    ...args: Commands[K][0] extends undefined ? [] : [Commands[K][0]]
  ): Promise<Commands[K][1]> {
    const value = await native.core.invoke(name, args[0])
    if (!validate(name, value)) throw Error('Некорректный ответ ядра для ' + name)
    return value as Commands[K][1]
  }
  function listen(receive: (data: OrbitEvent) => void) {
    return native.event.listen('orbit', ({ payload }) => {
      if (isEvent(payload)) receive(payload)
      else if (record(payload) && 'history' in payload) receive({ releaseError: true })
    })
  }
  return {
    invoke, listen,
    onPreviewTick: (tick: () => void) => native.event.listen('preview-tick', tick),
    read: () => invoke('settings_read'),
    save: (expectedRevision: number, values: Values) => invoke('settings_save', { expectedRevision, values }),
  }
}
export type Desktop = ReturnType<typeof desktop>
