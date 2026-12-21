import { appStorage as localStorage } from '../../src/core/storage.ts'
import { updates } from '../../src/features/updates/state.ts'
import { windowState } from '../../src/core/windowState.ts'
import { serverState } from '../../src/features/servers/state.ts'
import { newsFeed } from '../../src/features/news/state.ts'
import { slide } from '../../src/features/home/carousel.ts'
import { launch } from '../../src/features/launch/session.ts'
import { $, brand } from '../../src/core/dom.ts'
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
  if (updates.previewUpdate) {
    if (
      !$('title').textContent.includes(updates.version) ||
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
    duplicate: !!windowState.duplicate,
    updateNotes: !!updates.previewUpdate,
    version: updates.version,
    offline: serverState.offline,
    cacheNews: newsFeed.cacheNews,
    cacheBlog: newsFeed.cacheBlog,
    slide: slide,
    logo: brand.naturalWidth,
    servers: serverState.servers.length,
    news: newsFeed.projectNews.length,
    patches: newsFeed.patches.length,
    games: launch.games.map((g) => g.edition),
    rage: launch.rage,
    releases: updates.releases.length,
    imported: localStorage.orbitImported,
  }
}
