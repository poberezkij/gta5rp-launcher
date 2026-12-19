import { boot } from '../../ui/main.js'
import { desktop } from '../bridge/ipc'
import { LocalSettings } from '../features/settings/store'
import { renderProfile, destroyProfile } from '../features/profile/render'
import { mountDialog, prompts } from './dialog'
import { icon } from '../components/ui/glyph'
import { opening } from './intro'
import { slideMarker } from './frame'
import { syncSnow } from './snow'
import { mountShell } from './controls'
import { homeUi } from '../features/home'
import { legalUi } from '../features/legal'
import { settingsUi } from '../features/settings'
import { newsUi } from '../features/news'
import { updatesUi } from '../features/updates'
import { serversUi } from '../features/servers'
import { launchUi } from '../features/launch'

const ipc = desktop(window.__TAURI__)
const shell = mountShell()
function clearPage() {
  homeUi.clear()
  newsUi.clear()
  updatesUi.clear()
  serversUi.clear()
  settingsUi.clear()
}
boot({ ipc, openSettings: LocalSettings.open, renderProfile, destroyProfile, ...shell,
  mountDialog, prompts, icon, opening, slideMarker, syncSnow, clearPage, homeUi, legalUi, settingsUi, newsUi, updatesUi, serversUi, launchUi })
