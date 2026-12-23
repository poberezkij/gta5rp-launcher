import { flushSettings, savePreference } from '../../src/core/storage.ts'
import { runtime } from '../../src/core/runtime.ts'
import { launchStatus } from '../../src/features/launch/controller.ts'
import { previousResult } from '../../src/features/diagnostics/maintenance.ts'
import { updates } from '../../src/features/updates/state.ts'
import { newsFeed } from '../../src/features/news/state.ts'
import { windowState } from '../../src/core/windowState.ts'
import { serverState } from '../../src/features/servers/state.ts'
import { $, content, dialog } from '../../src/core/dom.ts'
import { navigate, pages } from '../../src/core/navigation.ts'
import { report, pause } from './common.js'

// A short, repeatable WebView2 run for CI. Never starts the game or an update.
export async function smoke(receive) {
  try {
    const screens = {}
    const before = await runtime.ipc.read()
    if (!before || before.schema !== 1) throw Error('Missing local settings')
    savePreference('server', 'server26')
    await flushSettings()
    const saved = await runtime.ipc.read()
    if (saved?.values.server !== 'server26' || 'directNoticeV1' in saved.values)
      throw Error('Invalid settings roundtrip')
    launchStatus()
    if (!$('play').disabled || $('play').dataset.phase !== 'scanning') throw Error('Play enabled before scan')
    receive({ games: [], rage: false })
    if ($('play').dataset.phase !== 'setup' || !$('editions').querySelector('.setupScan'))
      throw Error('Missing first-launch directory and scan actions')
    const server = {id:'server26', name:'Mirror', players:321, max:2000, online:true}
    receive({ games: [{ edition: 'Legacy', active: true }], rage: true })
    updates.releases = []
    newsFeed.patches = []
    receive({offline:true, portalIssue:'format', snapshot:{time:Date.now()-60000, rows:[server]}})
    function checkSaved(reason) {
      const status = $('status')
      if (!/Копия.*\d\d:\d\d/.test(status.textContent) || !status.title.includes(reason) || status.classList.contains('on'))
        throw Error('Missing saved time or reason: ' + status.textContent + ' / ' + status.title)
      if ($('play').dataset.phase !== 'refresh' || !$('play').textContent.includes('Обновить'))
        throw Error('Stale address offered for play')
    }
    checkSaved('Формат')
    receive({offline:true, portalIssue:'network'})
    checkSaved('Не удалось обновить данные')
    for (const page of pages) {
      navigate(page)
      const start = performance.now()
      const first = content.firstElementChild
      $(page).click()
      if (!first || first !== content.firstElementChild || windowState.page !== page || !content.clientWidth)
        throw Error('Unstable page ' + page)
      if (page === 'servers' && (!content.querySelector('.serverCount')?.textContent.includes('321 / 2 000 · ранее') ||
          !content.textContent.includes('Копия') || content.querySelector('.capacityBar')))
        throw Error('Missing saved count')
      if (page === 'settings') {
        if (content.querySelector('.settingsPane[hidden] .block')) throw Error('Inactive tabs initialized')
        const search = content.querySelector('.subnav input')
        search.value = 'Перенос'
        search.dispatchEvent(new Event('input'))
        const transfer = [...content.querySelectorAll('#launcherData button')].find(el => el.textContent === 'Перенести')
        transfer.focus()
        transfer.click()
        const field = dialog.querySelector('textarea')
        if (!dialog.open || dialog.getAttribute('aria-labelledby') !== 'title' ||
            !field?.labels?.length || field.getAttribute('aria-describedby') !== 'settingsNote')
          throw Error('Missing settings labels')
        field.value = '{'
        const apply = [...dialog.querySelectorAll('button')].find(el => el.textContent === 'Импортировать')
        apply.click()
        if (!$('settingsNote').textContent.includes('Проверьте код')) throw Error('Invalid settings error')
        dialog.close()
        if (document.activeElement !== transfer) throw Error('Transfer dialog focus')
        search.value = 'кэш'
        search.dispatchEvent(new Event('input'))
        if (!document.getElementById('launcherData')?.open) throw Error('Missing lazy settings')
        search.value = ''
        search.dispatchEvent(new Event('input'))
        if (!document.getElementById('settings-launcher').hidden || document.getElementById('launcherData').open)
          throw Error('Search did not reset')
      }
      screens[page] = Math.round(performance.now()-start)
    }
    navigate('home')
    receive({list:[server],news:[]})
    if (serverState.offline || serverState.savedAt || !$('status').title.includes('Обновлено в') ||
        !$('status').classList.contains('on') || !$('play').textContent.includes('Играть'))
      throw Error('Refresh did not restore play')
    const wait = {game:'', pending:'Mirror', waitId:'ui-test', rageRunning:true}
    for (const gameStarting of [false, true]) {
      receive({...wait, gameStarting})
      const play = $('play')
      if (!play.disabled || play.dataset.phase !== 'pending' || play.textContent.trim() !== 'Запуск игры…' ||
          play.scrollWidth > play.clientWidth || !$('stopWait').offsetWidth)
        throw Error('Missing passive launch status or stop waiting action')
    }
    receive({game:'', cancelled:'ui-test'})
    if ($('stopWait')?.offsetWidth || $('play').disabled) throw Error('Launch wait not cleared')
    for (const game of ['Legacy', 'Enhanced']) {
      receive({game})
      if (!$('play').disabled || $('play').textContent.trim() !== 'Игра запущена' || $('play').dataset.phase !== 'running')
        throw Error('Expected passive game status for ' + game)
      receive({game:''})
      if ($('play').disabled || !$('play').textContent.includes('Играть')) throw Error('Play did not return after exit')
    }
    for (const local of [true,false]) {
      const lookup = document.createElement('p')
      lookup.id = 'previousLookup'
      $('body').replaceChildren(lookup)
      dialog.showModal()
      previousResult('0.8.70', null, local)
      if (!dialog.textContent.includes(local ? 'Восстановить с компьютера' : 'Скачать и восстановить'))
        throw Error('Recovery source not shown')
      dialog.close()
    }
    const start = performance.now()
    await pause(0)
    await report({screens, readyMs:window.agreementReadyMs, eventMs:Math.round(performance.now()-start),
      documentMs:Math.round(window.agreementReadyMs+Number(window.previewStarted)-performance.timeOrigin),
      settingsRoundtrip:true, offlineRecovery:true, staleServers:true, launchStatus:true})
  } catch (error) {
    await report({error:String(error)})
  }
}
