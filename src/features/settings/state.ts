import type { PaneId } from './model.ts'
import type { Hardware, OrbitEvent } from '../../bridge/ipc.ts'
import type { GameInstallation } from '../../domain/gameStatus.ts'

interface SettingsState {
  settingsPane: PaneId
  settingsQuery: string
  desktop: Readonly<NonNullable<OrbitEvent['desktop']>>
  hardware: Readonly<Hardware>
  cacheBytes: number | null
}

const data: SettingsState = {
  settingsPane: 'game', settingsQuery: '', desktop: {}, hardware: {}, cacheBytes: null,
}
export const settingsState: Readonly<SettingsState> = data

export function selectPane(pane: PaneId, query = '') {
  data.settingsPane = pane
  data.settingsQuery = query
}

export function setDesktop(desktop: SettingsState['desktop']) {
  data.desktop = desktop
}

export function setCacheBytes(bytes: number | null) {
  data.cacheBytes = bytes
}

export function setPaths(paths: NonNullable<OrbitEvent['paths']>) {
  data.hardware = { ...data.hardware, ...paths }
}

export function setHardwareGames(games: GameInstallation[]) {
  data.hardware = { ...data.hardware, games }
}

// A slow system probe must not overwrite more recent game and RAGE MP paths.
export function setSystem(system: Hardware | undefined, games: readonly GameInstallation[]) {
  data.hardware = { ...data.hardware, ...system, games, ragePath: data.hardware.ragePath }
}
