import { boot } from '../../ui/main.js'
import { desktop } from '../bridge/ipc'
import { LocalSettings } from '../features/settings/store'
import { renderProfile, destroyProfile } from '../features/profile/render'
import { controls, mountShell } from './controls'

const ipc = desktop(window.__TAURI__)
boot({ ipc, openSettings: LocalSettings.open, renderProfile, destroyProfile, controls, notify: mountShell() })
