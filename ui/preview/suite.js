import { appStorage as localStorage } from '../core/storage.js'
import { state } from '../core/state.js'
import { $, brand } from '../core/dom.js'
import { checkPrompts } from './welcome.js'
import { checkServers } from './servers.js'
import { checkSettings } from './settings.js'
import { checkAssets, checkNavigation, checkCommunity, checkProfileGrowth } from './navigation.js'
import { checkArchive, checkReleases } from './updates.js'
import { checkHome } from './home.js'
import { checkWinter } from './winter.js'
import { checkNews } from './news.js'
import { checkAppearance, checkDiagnostics } from './appearance.js'

// The full preview follows the user's navigation order. Each scenario
// returns only measurements, keeping DOM references local to that screen.
export async function runSuite(readyMs) {
  await checkAssets()
  if (state.previewUpdate) {
    if (
      !$('title').textContent.includes(state.version) ||
      !document.querySelector('.releasePrompt li')
    )
      throw Error('Missing update notes')
    document.querySelector('.releaseActions button').click()
  }
  await checkPrompts()
  await checkServers()
  await checkSettings()
  const navigation = await checkNavigation()
  const last = await checkArchive()
  const home = await checkHome()
  await checkWinter()
  await checkCommunity()
  await checkReleases()
  const story = await checkNews()
  const appearanceResult = await checkAppearance()
  const diagnosticsResult = await checkDiagnostics()
  const nodeCounts = await checkProfileGrowth()
  return {
    ...navigation,
    ...home,
    ...appearanceResult,
    ...diagnosticsResult,
    readyMs, last, story, nodeCounts,
    recoveryTest: true,
    duplicate: !!state.duplicate,
    updateNotes: !!state.previewUpdate,
    version: state.version,
    offline: state.offline,
    cacheNews: state.cacheNews,
    cacheBlog: state.cacheBlog,
    slide: state.slide,
    log: !!document.querySelector('.logText'),
    logo: brand.naturalWidth,
    servers: state.servers.length,
    news: state.projectNews.length,
    patches: state.patches.length,
    games: state.games.map((g) => g.edition),
    rage: state.rage,
    releases: state.releases.length,
    imported: localStorage.orbitImported,
  }
}
